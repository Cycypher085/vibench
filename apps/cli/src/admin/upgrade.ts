// `vibench upgrade`, `rollback` and `upgrade --recover` (spec T8, 逻辑变动 upgrade/rollback): a transaction
// the running (old) vibench orchestrates. Preflight changes nothing but versions/.incoming-<pid>; then, with
// run/upgrade.json recording the phase, stop (Dispatcher first), snapshot the database with the old version's
// db-tools (node-admin.ts), switch current/previous and bin/, start (Server first) and check health. Any failure from stopping on
// reverts: stop what came up, put the snapshot back when the database's migrations no longer match it, switch
// back and start the old version. A command cut short (the process died) leaves run/upgrade.json, and the next
// `upgrade --recover` or `rollback` does that same revert.
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  statfsSync,
  writeFileSync,
  chmodSync,
  lstatSync,
} from 'node:fs';
import { join, relative } from 'node:path';
import { isVersion } from '../version.ts';
import { installApp } from './app.ts';
import { readConfig, settings } from './config.ts';
import { requireMacos, type AdminContext } from './context.ts';
import { placeDevices, pruneDevices, takeDevices } from './devices.ts';
import { affectsPhone, download } from './download.ts';
import { serverStatus } from './owner.ts';
import { confirmStop } from './io.ts';
import { dbTools } from './node-admin.ts';
import {
  installBinaries,
  locatePackage,
  openPackage,
  parseBuild,
  TEST_PACKAGE_VARIABLE,
  type BuildManifest,
  type OpenedPackage,
} from './package.ts';
import { dispatcherConfigured, dispatcherOnline, logOf, serverHealthy, stopAll, waitFor } from './services.ts';
import { checkSigners, IDENTIFIERS, rollbackNotice, SIGNER_CHANGE_VARIABLE } from './signature.ts';
import {
  clearMarker,
  pointLink,
  readMarker,
  readState,
  versionDir,
  withLock,
  writeMarker,
  writeState,
  interruptedNotice,
  type HostState,
  type Marker,
  type Phase,
} from './state.ts';

/** Thrown when a test hook stops the transaction as if the process had died: nothing after it runs. */
class Interrupted extends Error {}

const DATABASE_FILES = ['vibench.sqlite', 'vibench.sqlite-wal', 'vibench.sqlite-shm'];
/** backups/<UTC>-<version>: the snapshots `upgrade` takes, the only ones it ever removes. */
const UPGRADE_SNAPSHOT = /^\d{8}T\d{6}(?:\.\d{3})?Z-(.+)$/;

export interface UpgradeOptions {
  from?: string;
  check?: boolean;
  json?: boolean;
  yes: boolean;
  /** Installs the version that is already current again. Never past the downgrade guard. */
  force: boolean;
}

export async function upgrade(ctx: AdminContext, options: UpgradeOptions): Promise<void> {
  const { paths, io } = ctx;
  if (!options.check) requireMacos(ctx.system);
  await withLock(paths, async () => {
    const pending = readMarker(paths);
    if (pending) throw new Error(interruptedNotice(pending));
    const state = readState(paths);
    const from = state.current;
    const incoming = join(paths.versions, `.incoming-${process.pid}`);
    // Next to it, for revert() to find both.
    const incomingDevices = `${incoming}-devices`;
    const discard = () => {
      for (const dir of [incoming, incomingDevices]) rmSync(dir, { recursive: true, force: true });
    };
    discard();
    let checked: Preflight;
    try {
      const source = options.from === undefined ? await download(ctx, from, options) : locatePackage(options.from);
      if (!source) return;
      checked = preflight(ctx, source, incoming, incomingDevices, from, options.force, options.from === undefined);
    } catch (error) {
      discard();
      throw error;
    } finally {
      if (options.from === undefined)
        rmSync(join(paths.run, 'download-' + process.pid), { recursive: true, force: true });
    }
    const { opened, reuse, devices } = checked;
    const to = opened.release.version;
    try {
      const counts = await serverStatus(paths.relay, 1500).then(
        (s) => s.sessions,
        () => undefined,
      );
      const detail = counts ? `（本机有 ${counts.working} 条会话在工作，${counts.waiting} 条在等你）` : '';
      await confirmStop(io, `升级 ${from} → ${to}${detail}`, options.yes);
    } catch (error) {
      discard();
      throw error;
    }
    const marker: Marker = {
      kind: 'upgrade',
      from,
      to,
      previous: state.previous,
      phase: 'stopping',
      snapshot: null,
      snapshotMigrations: null,
      createdVersion: !reuse,
      startedAt: new Date().toISOString(),
    };
    try {
      enter(ctx, marker, 'stopping');
      await stopAll(ctx.services);
      enter(ctx, marker, 'snapshotting');
      takeSnapshot(ctx, marker, join(paths.backups, `${stamp()}-${from}`), {
        kind: 'upgrade',
        fromBuild: currentBuild(ctx).build,
      });
      enter(ctx, marker, 'switching');
      if (reuse) rmSync(incoming, { recursive: true, force: true });
      else renameSync(incoming, versionDir(paths, to));
      placeDevices(incomingDevices, join(paths.deviceBinaries, to));
      switchTo(ctx, to, from);
      enter(ctx, marker, 'starting');
      await startAndCheck(ctx);
    } catch (error) {
      if (error instanceof Interrupted) throw error;
      return failed(ctx, marker, error, '升级');
    }
    const history: HostState['history'] = [
      ...state.history,
      { kind: 'upgrade', from, to, snapshot: marker.snapshot, at: new Date().toISOString() },
    ];
    writeState(paths, { current: to, previous: from, history });
    clearMarker(paths);
    const pruned = prune(ctx, { current: to, previous: from, history });
    io.out(
      `已升级到 ${to}（构建 ${opened.build.build.slice(0, 12)}）。上一个版本 ${from} 留着，vibench rollback 可以回去。\n`,
    );
    if (devices.length) io.out(`设备程序：${devices.join('、')}，放在 ${join(paths.deviceBinaries, to)}\n`);
    if (marker.snapshot) io.out(`升级前的快照：${join(ctx.home, marker.snapshot)}\n`);
    if (pruned.length) io.out(`清理了：${pruned.join('、')}\n`);
  });
}

export async function rollback(ctx: AdminContext, options: { yes: boolean }): Promise<void> {
  const { paths, io } = ctx;
  await withLock(paths, async () => {
    const pending = readMarker(paths);
    if (pending) return recoverLocked(ctx, pending);
    const state = readState(paths);
    const from = state.current;
    const to = state.previous;
    if (!to) throw new Error('没有上一个版本可以回去（还没有升级过）');
    const toDir = versionDir(paths, to);
    if (!existsSync(join(toDir, 'build.json')))
      throw new Error(`上一个版本 ${to} 的目录 ${toDir} 已经不在了，不能回去`);
    const toBuild = parseBuild(readFileSync(join(toDir, 'build.json'), 'utf8'), join(toDir, 'build.json'));
    const fromBuild = currentBuild(ctx);
    const signers = rollbackNotice(
      ctx.system.signature(join(paths.bin, 'vibench')),
      ctx.system.signature(join(toDir, 'bin', 'vibench')),
      to,
    );
    if (signers) io.err(`${signers}\n`);
    const before = join(paths.backups, `before-rollback-${stamp()}`);
    const restore = existsSync(paths.database) ? snapshotToRestore(ctx, state, from, to, toBuild) : undefined;
    if (restore)
      io.err(
        `${to} 的表结构比现在的库旧（库有 ${restore.applied} 条迁移，${to} 只认 ${toBuild.migrations} 条）：` +
          `要把库恢复成升级到 ${from} 之前的快照（${restore.at}）。快照之后写入的数据（Issue、会话、配置变更）会丢，` +
          `丢失的库留在 ${before}\n`,
      );
    await confirmStop(io, `回滚 ${from} → ${to}`, options.yes);
    const marker: Marker = {
      kind: 'rollback',
      from,
      to,
      previous: to,
      phase: 'stopping',
      snapshot: null,
      snapshotMigrations: null,
      createdVersion: false,
      startedAt: new Date().toISOString(),
    };
    try {
      enter(ctx, marker, 'stopping');
      await stopAll(ctx.services);
      enter(ctx, marker, 'snapshotting');
      takeSnapshot(ctx, marker, before, { kind: 'before-rollback', fromBuild: currentBuild(ctx).build });
      enter(ctx, marker, 'switching');
      if (restore) putDatabase(ctx, join(restore.dir, 'vibench.sqlite'));
      switchTo(ctx, to, from);
      enter(ctx, marker, 'starting');
      await startAndCheck(ctx);
    } catch (error) {
      if (error instanceof Interrupted) throw error;
      return failed(ctx, marker, error, '回滚');
    }
    const restored = restore ? relative(ctx.home, restore.dir) : null;
    const history: HostState['history'] = [
      ...state.history,
      { kind: 'rollback', from, to, snapshot: marker.snapshot, restored, at: new Date().toISOString() },
    ];
    writeState(paths, { current: to, previous: from, history });
    clearMarker(paths);
    io.out(`已回到 ${to}。${from} 留着，可以 vibench upgrade --from <包> 再升上去。\n`);
    if (affectsPhone(fromBuild, toBuild)) io.out('手机要等 Mac 再升级后才能用，Mac 上的浏览器不受影响。\n');
    if (restore) io.out(`库已恢复成 ${restore.at} 的快照；回滚前的库留在 ${before}\n`);
    else io.out('表结构没变，库没有动。\n');
  });
}

/** `upgrade --recover`: an upgrade or rollback cut short goes back to where it started. */
export async function recover(ctx: AdminContext): Promise<void> {
  await withLock(ctx.paths, async () => {
    const marker = readMarker(ctx.paths);
    if (!marker) return void ctx.io.out('没有中断的升级或回滚，不用恢复。\n');
    await recoverLocked(ctx, marker);
  });
}

async function recoverLocked(ctx: AdminContext, marker: Marker): Promise<void> {
  ctx.io.err(`${interruptedNotice(marker).split('。')[0]}；现在回到 ${marker.from}。\n`);
  const outcome = await revert(ctx, marker);
  report(ctx, marker, outcome);
  if (!outcome.healthy)
    throw new Error(
      `已回到 ${marker.from} 的文件，但它没有起来：${outcome.problem}。看 vibench status 和 ${logOf(ctx, 'server')}`,
    );
}

interface Preflight {
  opened: OpenedPackage;
  /** versions/<to> is already there with this very package (e.g. upgrading again to a version kept since). */
  reuse: boolean;
  /** The platforms whose device programs were next to the package. */
  devices: string[];
}

/**
 * Everything that can be checked with the services running; changes nothing but `incoming` and `incomingDevices`,
 * which gets the device programs next to the package. Who signed the new programs is checked before any of them
 * runs (P19, signature.ts). The new package's own program runs its
 * migrations on a copy of the live database (a snapshot by the current version's db-tools), removed after.
 */
function preflight(
  ctx: AdminContext,
  source: ReturnType<typeof locatePackage>,
  incoming: string,
  incomingDevices: string,
  from: string,
  force: boolean,
  downloaded: boolean,
): Preflight {
  const { paths, io } = ctx;
  const allowTestOnly = ctx.env[TEST_PACKAGE_VARIABLE] === '1';
  const opened = openPackage(source, incoming, { allowTestOnly });
  const to = opened.release.version;
  if (opened.build.testOnly)
    io.err(
      `\n!!! 警告：${to} 是只给测试用的坏包（testOnly，它的 Server 起不来）。因为设了 ${TEST_PACKAGE_VARIABLE}=1 才接受它，升级会失败并自动退回 ${from} !!!\n\n`,
    );
  if (to === from && !force) throw new Error(`已经是 ${to} 了。要重新装同一个版本，加 --force`);
  const target = versionDir(paths, to);
  let reuse = false;
  if (existsSync(target)) {
    const existing = parseBuild(readFileSync(join(target, 'build.json'), 'utf8'), join(target, 'build.json'));
    if (existing.contentId !== opened.build.contentId)
      throw new Error(`${target} 已经有另一个也叫 ${to} 的包（内容不同），不能覆盖；先删掉它或换一个版本号的包`);
    reuse = true;
  }
  const devices = takeDevices(source, opened, incomingDevices);
  // Before the new bin/vibench runs at all: a program signed by someone else is not executed.
  const current = ctx.system.signature(join(paths.bin, 'vibench'));
  const hasApp = existsSync(join(incoming, 'app'));
  if (downloaded) {
    if (!existsSync(join(incoming, 'app/Vibench.app'))) throw new Error('稳定版缺少 Vibench.app');
    for (const dir of reuse ? [incoming, target] : [incoming]) {
      for (const [path, id] of Object.entries(IDENTIFIERS)) {
        const requirement = `anchor apple generic and certificate leaf[field.1.2.840.113635.100.6.1.13] exists and certificate leaf[subject.OU] = "YU3FMV36N2" and identifier "${id}"`;
        if (
          ctx.system.run(['/usr/bin/codesign', '--verify', '--strict', '-R=' + requirement, join(dir, path)], 15000)
            .code !== 0
        )
          throw new Error(`${path} 签名团队或标识不符（${id}）`);
      }
    }
  }
  const inspect = (dir: string) =>
    checkSigners({
      home: ctx.home,
      version: to,
      current,
      incoming: Object.fromEntries(
        Object.keys(IDENTIFIERS)
          .filter((path) => path !== 'app/Vibench.app' || hasApp)
          .map((path) => [path, ctx.system.signature(join(dir, path))]),
      ),
      declared: opened.build.signing,
      allow: ctx.env[SIGNER_CHANGE_VARIABLE] === '1',
    });
  const signers = inspect(incoming);
  if (reuse) {
    // The incoming code runs the rehearsal, the retained copy is installed by switchTo.
    if (existsSync(join(target, 'app')) !== hasApp) throw new Error(`${target} 的 App 与新包不一致`);
    inspect(target);
  }
  if (signers.warning) io.err(signers.warning);
  if (signers.notice) io.err(`${signers.notice}\n`);
  const said = Bun.spawnSync([...ctx.runtime.binary(join(incoming, 'bin', 'vibench')), '--version'], {
    stdout: 'pipe',
    stderr: 'pipe',
    env: { PATH: '/usr/bin:/bin', HOME: ctx.osHome },
  });
  const version = said.stdout.toString().trim();
  if (said.exitCode !== 0 || version !== to)
    throw new Error(`新包的 bin/vibench --version 报的是「${version || said.stderr.toString().trim()}」，不是 ${to}`);
  if (existsSync(paths.database)) {
    const current = dbTools(ctx, versionDir(paths, from));
    const applied = current.migrations(paths.database);
    if (opened.build.migrations < applied)
      throw new Error(
        `${to} 比现在的库旧：库已经有 ${applied} 条迁移，${to} 只有 ${opened.build.migrations} 条，装上会让旧 Server 跑在新表结构上（--force 也不行）。` +
          `要回到旧版本用 vibench rollback（它会恢复升级前的快照）`,
      );
    checkDiskSpace(ctx);
    const copy = join(paths.run, `precheck-${process.pid}`);
    try {
      const snapshot = current.snapshot(paths.database, copy);
      dbTools(ctx, incoming).migrateCheck(snapshot.path, join(incoming, 'server', 'drizzle'));
    } finally {
      rmSync(copy, { recursive: true, force: true });
    }
  }
  return { opened, reuse, devices };
}

/** The preflight copy and the snapshot exist at the same time: room for two databases, or stop here. */
function checkDiskSpace(ctx: AdminContext): void {
  const size = DATABASE_FILES.map((name) => join(ctx.paths.data, name))
    .filter((file) => existsSync(file))
    .reduce((sum, file) => sum + statSync(file).size, 0);
  const fs = statfsSync(ctx.paths.data);
  const free = fs.bavail * fs.bsize;
  if (free < size * 2) throw new Error(`磁盘剩余 ${mib(free)}，升级要放两份库（${mib(size)} 一份）：先腾出空间`);
}

function mib(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(1)} MiB`;
}

function currentBuild(ctx: AdminContext): BuildManifest {
  return parseBuild(readFileSync(ctx.paths.build, 'utf8'), ctx.paths.build);
}

/**
 * The upgrade snapshot rollback restores when the target is older than the database: the one taken when this
 * version was installed over `to`.
 */
function snapshotToRestore(ctx: AdminContext, state: HostState, from: string, to: string, toBuild: BuildManifest) {
  const applied = dbTools(ctx, versionDir(ctx.paths, from)).migrations(ctx.paths.database);
  if (applied <= toBuild.migrations) return undefined;
  const entry = [...state.history]
    .reverse()
    .find((item) => item.kind === 'upgrade' && item.from === to && item.to === from && item.snapshot);
  const dir = entry?.snapshot ? join(ctx.home, entry.snapshot) : undefined;
  if (!dir || !existsSync(join(dir, 'vibench.sqlite')))
    throw new Error(
      `库已经有 ${applied} 条迁移，${to} 只认 ${toBuild.migrations} 条，要恢复升级到 ${from} 之前的快照，但找不到它` +
        `${dir ? `（${dir}）` : ''}，不能回去`,
    );
  const info = JSON.parse(readFileSync(join(dir, 'backup.json'), 'utf8')) as { at?: string };
  return { dir, applied, at: info.at ?? entry!.at };
}

/** Records the phase; a test hook may stop here as if the process died. */
function enter(ctx: AdminContext, marker: Marker, phase: Phase): void {
  marker.phase = phase;
  writeMarker(ctx.paths, marker);
  if (ctx.hooks?.phase?.(phase) === 'crash') throw new Interrupted(`interrupted at ${phase}`);
}

/**
 * The database (when there is one) with the current version's db-tools into `dir`, with config.toml and
 * dispatcher.toml and backup.json; the marker knows the folder first and the migrations once it is complete.
 */
function takeSnapshot(
  ctx: AdminContext,
  marker: Marker,
  dir: string,
  about: { kind: string; fromBuild: string },
): void {
  const { paths } = ctx;
  if (!existsSync(paths.database)) return;
  marker.snapshot = relative(ctx.home, dir);
  writeMarker(paths, marker);
  const taken = dbTools(ctx, versionDir(paths, marker.from)).snapshot(paths.database, dir);
  for (const file of [paths.config, paths.dispatcherToml])
    if (existsSync(file)) {
      copyFileSync(file, join(dir, file === paths.config ? 'config.toml' : 'dispatcher.toml'));
      chmodSync(join(dir, file === paths.config ? 'config.toml' : 'dispatcher.toml'), 0o600);
    }
  const backup = {
    kind: about.kind,
    from: marker.from,
    fromBuild: about.fromBuild,
    to: marker.to,
    migrations: taken.migrations,
    at: new Date().toISOString(),
  };
  writeFileSync(join(dir, 'backup.json'), JSON.stringify(backup, null, 2) + '\n', { mode: 0o600 });
  marker.snapshotMigrations = taken.migrations;
  writeMarker(paths, marker);
}

/** current → versions/<to>, previous → versions/<previous>, and bin/ from versions/<to>/bin. */
function switchTo(ctx: AdminContext, to: string, previous: string | null): void {
  pointLink(ctx.paths, 'previous', previous);
  pointLink(ctx.paths, 'current', to);
  installBinaries(versionDir(ctx.paths, to), ctx.paths.bin);
  installApp(ctx);
}

/**
 * Starts the Server and waits until it is healthy (the new Server migrates now), then the Dispatcher until it
 * is online; each within service.health_seconds. Without config.toml (setup has not run) nothing is started.
 */
async function startAndCheck(ctx: AdminContext): Promise<void> {
  if (!existsSync(ctx.paths.config)) return void ctx.io.err('还没运行过 vibench setup：只换了版本，没有启动服务。\n');
  const s = settings(readConfig(ctx.paths.config).config);
  const seconds = s.service.healthSeconds;
  await ctx.services.start('server');
  if (!(await waitFor(() => serverHealthy(s), seconds)))
    throw new Error(
      `Server ${seconds} 秒内没有起来（http://127.0.0.1:${s.server.port}/healthz、浏览器入口 ${s.server.webPort}），见 ${logOf(ctx, 'server')}`,
    );
  if (!dispatcherConfigured(ctx)) return;
  await ctx.services.start('dispatcher');
  if (!(await waitFor(() => dispatcherOnline(ctx), seconds)))
    throw new Error(`本机的 Dispatcher ${seconds} 秒内没有连上 Server，见 ${logOf(ctx, 'dispatcher')}`);
}

interface RevertOutcome {
  healthy: boolean;
  problem?: string;
  /** Where the database the failed version had touched went, when the snapshot was put back. */
  failedDatabase?: string;
}

/**
 * Back to `marker.from`: stop what runs, put the snapshot back when the database's migrations differ from it
 * (or cannot be read), switch current/previous and bin/ back, remove what this change installed, start.
 */
async function revert(ctx: AdminContext, marker: Marker): Promise<RevertOutcome> {
  const { paths } = ctx;
  marker.phase = 'reverting';
  writeMarker(paths, marker);
  await stopAll(ctx.services);
  const failedDatabase = restoreIfChanged(ctx, marker);
  if (marker.snapshot && marker.snapshotMigrations === null)
    rmSync(join(ctx.home, marker.snapshot), { recursive: true, force: true });
  switchTo(ctx, marker.from, marker.previous);
  if (marker.createdVersion && marker.to !== marker.from)
    for (const dir of [versionDir(paths, marker.to), join(paths.deviceBinaries, marker.to)])
      rmSync(dir, { recursive: true, force: true });
  for (const name of existsSync(paths.versions) ? readdirSync(paths.versions) : [])
    if (name.startsWith('.incoming-')) rmSync(join(paths.versions, name), { recursive: true, force: true });
  clearMarker(paths);
  try {
    await startAndCheck(ctx);
    return { healthy: true, failedDatabase };
  } catch (error) {
    return { healthy: false, problem: (error as Error).message, failedDatabase };
  }
}

/** Puts the marker's snapshot back unless the database still has its number of migrations. */
function restoreIfChanged(ctx: AdminContext, marker: Marker): string | undefined {
  const { paths } = ctx;
  if (!marker.snapshot || marker.snapshotMigrations === null) return undefined;
  let applied: number | undefined;
  try {
    applied = dbTools(ctx, versionDir(paths, marker.from)).migrations(paths.database);
  } catch {
    applied = undefined;
  }
  if (applied === marker.snapshotMigrations) return undefined;
  const failedDir = join(paths.data, `failed-${stamp()}`);
  mkdirSync(failedDir, { recursive: true, mode: 0o700 });
  for (const name of DATABASE_FILES)
    if (existsSync(join(paths.data, name))) renameSync(join(paths.data, name), join(failedDir, name));
  putDatabase(ctx, join(ctx.home, marker.snapshot, 'vibench.sqlite'));
  return failedDir;
}

/** data/vibench.sqlite becomes a copy of `snapshot` (0600); the old one's -wal and -shm go. */
function putDatabase(ctx: AdminContext, snapshot: string): void {
  const { paths } = ctx;
  for (const name of DATABASE_FILES) rmSync(join(paths.data, name), { force: true });
  const temp = join(paths.data, `.vibench.sqlite.restore-${process.pid}`);
  copyFileSync(snapshot, temp);
  chmodSync(temp, 0o600);
  renameSync(temp, paths.database);
}

/** A failed upgrade or rollback: revert, then say what happened; the command fails either way. */
async function failed(ctx: AdminContext, marker: Marker, error: unknown, what: string): Promise<never> {
  const reason = error instanceof Error ? error.message : String(error);
  ctx.io.err(`${what}失败（${marker.phase}）：${reason}\n正在退回 ${marker.from}……\n`);
  let outcome: RevertOutcome;
  try {
    outcome = await revert(ctx, marker);
  } catch (revertError) {
    throw new Error(
      `${what}失败，退回 ${marker.from} 时也出错：${(revertError as Error).message}。run/upgrade.json 还在，修好后运行 vibench upgrade --recover`,
    );
  }
  report(ctx, marker, outcome);
  throw new Error(
    outcome.healthy
      ? `${what}没有成功（${reason}），已退回 ${marker.from}`
      : `${what}没有成功（${reason}）；已换回 ${marker.from} 的文件，但它也没有起来（${outcome.problem}），停在这里。看 vibench status 和 ${logOf(ctx, 'server')}`,
  );
}

function report(ctx: AdminContext, marker: Marker, outcome: RevertOutcome): void {
  const { io } = ctx;
  if (outcome.healthy) io.err(`已回到 ${marker.from}，服务正常。\n`);
  io.err(`日志：${logOf(ctx, 'server')}、${logOf(ctx, 'dispatcher')}\n`);
  if (outcome.failedDatabase)
    io.err(`库已从快照 ${join(ctx.home, marker.snapshot!)} 恢复；改动过的库留在 ${outcome.failedDatabase}\n`);
}

/** Old versions and upgrade snapshots beyond service.keep_versions and keep_snapshots; what went. */
function prune(ctx: AdminContext, state: HostState): string[] {
  const s = settings(readConfig(ctx.paths.config).config);
  const keep = latestUpgradeSnapshot(state);
  return [
    ...pruneVersions(ctx.paths.versions, s.service.keepVersions, [
      state.current,
      ...(state.previous ? [state.previous] : []),
    ]),
    ...pruneDevices(ctx.paths.deviceBinaries, ctx.paths.versions),
    ...pruneSnapshots(ctx.paths.backups, s.service.keepSnapshots, keep ? [keep] : []).map((name) => `backups/${name}`),
  ];
}

/** The snapshot rollback needs: the one taken when the current version was installed. */
function latestUpgradeSnapshot(state: HostState): string | undefined {
  const entry = [...state.history].reverse().find((item) => item.kind === 'upgrade' && item.to === state.current);
  return entry?.snapshot ? relative('backups', entry.snapshot) : undefined;
}

/**
 * Removes the versions beyond the newest `keep` (by when they were installed: their release.json), never the
 * ones in `protect` (current, previous). Folders starting with a dot (install.sh's and upgrade's temporary ones)
 * are left alone. Returns `versions/<version>` for each removed.
 */
export function pruneVersions(versions: string, keep: number, protect: string[]): string[] {
  if (!existsSync(versions)) return [];
  const installed = readdirSync(versions)
    .filter((name) => !name.startsWith('.') && existsSync(join(versions, name, 'release.json')))
    .map((name) => ({ name, at: statSync(join(versions, name, 'release.json')).mtimeMs }))
    .sort((a, b) => b.at - a.at);
  const removed: string[] = [];
  for (const [index, { name }] of installed.entries()) {
    if (index < keep || protect.includes(name)) continue;
    rmSync(join(versions, name), { recursive: true, force: true });
    removed.push(`versions/${name}`);
  }
  return removed;
}

/**
 * Removes upgrade snapshots beyond the newest `keep`: only folders this command made (`<UTC>-<version>` with a
 * backup.json), never `protect` (the one rollback needs), links (archived elsewhere), identity-*, pre-*,
 * before-rollback-* or anything else. Returns the names removed.
 */
export function pruneSnapshots(backups: string, keep: number, protect: string[]): string[] {
  if (!existsSync(backups)) return [];
  const ours = readdirSync(backups)
    .filter((name) => {
      const match = UPGRADE_SNAPSHOT.exec(name);
      if (!match || !isVersion(match[1]!)) return false;
      const path = join(backups, name);
      return lstatSync(path).isDirectory() && existsSync(join(path, 'backup.json'));
    })
    .sort()
    .reverse();
  const removed: string[] = [];
  for (const [index, name] of ours.entries()) {
    if (index < keep || protect.includes(name)) continue;
    rmSync(join(backups, name), { recursive: true, force: true });
    removed.push(name);
  }
  return removed;
}

/** UTC to the millisecond, for folder names: 20261113T221530.123Z. */
export function stamp(date = new Date()): string {
  return date.toISOString().replace(/[-:]/g, '');
}
