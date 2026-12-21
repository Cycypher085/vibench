// What the management commands keep under run/ (spec 数据变动 1) and the version links: run/state.json
// (the installed versions and the upgrade history rollback reads), run/upgrade.json (an upgrade or rollback
// in progress, with its phase, so that the next command can recover), run/vibench.lock (one management
// command at a time), and `current`/`previous` (relative links to versions/<version>, switched atomically).
import { randomBytes } from 'node:crypto';
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  ftruncateSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readlinkSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import { basename, join } from 'node:path';
import type { AdminPaths } from './home.ts';

interface HistoryEntry {
  kind: 'upgrade' | 'rollback';
  from: string;
  to: string;
  /**
   * The snapshot taken before the change, relative to the home: for an upgrade the database of `from`
   * (what rollback restores when `to` changed the tables); for a rollback the database it left
   * (before-rollback-<UTC>). null when there was no database yet.
   */
  snapshot: string | null;
  /** A rollback that put an upgrade's snapshot back: that snapshot. */
  restored?: string | null;
  at: string;
}

export interface HostState {
  current: string;
  previous: string | null;
  history: HistoryEntry[];
}

export type Phase = 'stopping' | 'snapshotting' | 'switching' | 'starting' | 'reverting';

/** run/upgrade.json: only while an upgrade or a rollback is under way. */
export interface Marker {
  kind: 'upgrade' | 'rollback';
  from: string;
  to: string;
  /** What `previous` pointed at before, to put it back. */
  previous: string | null;
  phase: Phase;
  /** The snapshot of this change (relative to the home), and how many migrations its database had. */
  snapshot: string | null;
  snapshotMigrations: number | null;
  /** versions/<to> was made by this upgrade: a revert removes it. */
  createdVersion: boolean;
  startedAt: string;
}

/** The version a link (`current`, `previous`) points at: versions/<version>. Undefined without the link. */
export function linkedVersion(link: string): string | undefined {
  if (!existsSync(link) && !isLink(link)) return undefined;
  return basename(readlinkSync(link));
}

function isLink(path: string): boolean {
  try {
    readlinkSync(path);
    return true;
  } catch {
    return false;
  }
}

/** Points `current` or `previous` at versions/<version> (a relative link, as install.sh makes it), or removes it. */
export function pointLink(paths: AdminPaths, name: 'current' | 'previous', version: string | null): void {
  const link = join(paths.root, name);
  if (version === null) return void rmSync(link, { force: true });
  const temp = join(paths.root, `.${name}-${process.pid}-${randomBytes(3).toString('hex')}`);
  symlinkSync(join('versions', version), temp);
  renameSync(temp, link);
}

export function versionDir(paths: AdminPaths, version: string): string {
  return join(paths.versions, version);
}

/** run/state.json, or what the links say when there is none yet (a fresh install has none). */
export function readState(paths: AdminPaths): HostState {
  if (existsSync(paths.state)) {
    const state = JSON.parse(readFileSync(paths.state, 'utf8')) as HostState;
    return { current: state.current, previous: state.previous ?? null, history: state.history ?? [] };
  }
  const current = linkedVersion(paths.current);
  if (!current) throw new Error(`${paths.current} 不存在：这不是安装版的目录`);
  return { current, previous: linkedVersion(paths.previous) ?? null, history: [] };
}

export function writeState(paths: AdminPaths, state: HostState): void {
  writeJson(paths.state, state);
}

export function readMarker(paths: AdminPaths): Marker | undefined {
  if (!existsSync(paths.upgrade)) return undefined;
  return JSON.parse(readFileSync(paths.upgrade, 'utf8')) as Marker;
}

export function writeMarker(paths: AdminPaths, marker: Marker): void {
  writeJson(paths.upgrade, marker);
}

export function clearMarker(paths: AdminPaths): void {
  rmSync(paths.upgrade, { force: true });
}

/** What every management command but the recovering ones says when an upgrade or rollback was cut short. */
export function interruptedNotice(marker: Marker): string {
  const what = `${marker.kind === 'upgrade' ? '升级' : '回滚'}（${marker.from} → ${marker.to}）`;
  return `上次的${what}在「${marker.phase}」阶段中断了（开始于 ${marker.startedAt}）。先运行 vibench upgrade --recover（或 vibench rollback）回到 ${marker.from}`;
}

/**
 * Runs `fn` holding run/vibench.lock: one management command that changes the installation at a time. The
 * lock is a file holding the pid; one left by a process that no longer runs is taken over.
 */
export async function withLock<T>(paths: AdminPaths, fn: (assertHeld: () => void) => Promise<T>): Promise<T> {
  mkdirSync(paths.run, { recursive: true, mode: 0o700 });
  // Darwin O_EXLOCK (as in login.ts). Keep the inode open through cleanup, including stale pid takeover.
  const flags = constants.O_CREAT | constants.O_RDWR | constants.O_NOFOLLOW | constants.O_NONBLOCK | 0x20;
  let fd: number;
  try {
    fd = openSync(paths.lock, flags, 0o600);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EAGAIN')
      throw new Error('另一个 vibench 管理命令正在运行，等它结束再试');
    throw error;
  }
  const file = fstatSync(fd);
  const ownsLock = () => {
    const current = lstatSync(paths.lock, { throwIfNoEntry: false });
    return current?.ino === file.ino && current.dev === file.dev;
  };
  let acquired = false;
  try {
    if (!file.isFile() || file.nlink !== 1 || file.uid !== process.getuid!() || !ownsLock())
      throw new Error('无法确认管理锁归属');
    const holder = Number(readFileSync(paths.lock, 'utf8').trim());
    if (Number.isSafeInteger(holder) && holder > 0 && alive(holder))
      throw new Error(`另一个 vibench 管理命令（pid ${holder}）正在运行，等它结束再试`);
    ftruncateSync(fd, 0);
    writeSync(fd, `${process.pid}\n`);
    acquired = true;
    return await fn(() => {
      if (!ownsLock()) throw new Error('管理锁有变化，已中止。请核对其他管理命令是否正在运行');
    });
  } finally {
    try {
      if (acquired && ownsLock()) rmSync(paths.lock, { force: true });
    } finally {
      closeSync(fd);
    }
  }
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

function writeJson(path: string, value: unknown): void {
  mkdirSync(join(path, '..'), { recursive: true, mode: 0o700 });
  const temp = `${path}.tmp-${process.pid}-${randomBytes(3).toString('hex')}`;
  writeFileSync(temp, JSON.stringify(value, null, 2) + '\n', { mode: 0o600 });
  renameSync(temp, path);
}
