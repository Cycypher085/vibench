import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, watch, type FSWatcher } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { ClaudeGuardState } from '@vibench/protocol';
import { CommandError } from '../../errors.ts';

/** IO errors fail closed. This boundary owns both path inspection and diagnostic reads. */
export function readHalt(path: string): { halted: boolean; reason: string } {
  try { lstatSync(path); }
  catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT'
      ? { halted: false, reason: '' } : { halted: true, reason: '无法读取' };
  }
  let fd: number | undefined;
  try {
    // Never follow a link or block on a FIFO substituted between lstat and open.
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > 1024 * 1024) return { halted: true, reason: '无法读取' };
    return { halted: true, reason: readFileSync(fd, 'utf8') || '内容为空' };
  } catch { return { halted: true, reason: '无法读取' }; }
  finally { if (fd !== undefined) closeSync(fd); }
}

export class ClaudeGuard {
  readonly path: string;
  snapshot: ClaudeGuardState = { state: 'clear', reason: '', changedAt: new Date().toISOString() };
  onChange: (state: ClaudeGuardState) => void = () => {};
  onHalt: () => Promise<void> = async () => {};
  private readonly resources = new Set<() => Promise<void>>();
  private stopping?: Promise<void>;
  private timer?: ReturnType<typeof setInterval>;
  private watcher?: FSWatcher;
  constructor(private readonly home = homedir()) { this.path = join(home, '.halt.claude'); }

  assertAllowed(): void {
    const current = readHalt(this.path);
    if (current.halted || this.stopping || this.snapshot.state === 'stopping') {
      void this.refresh();
      throw new CommandError('claude_halted', 'Claude 已暂停，等待保护解除后手动恢复', current.reason || this.snapshot.reason);
    }
  }

  register(stop: () => Promise<void>): () => void {
    this.resources.add(stop);
    return () => void this.resources.delete(stop);
  }

  start(): void {
    void this.refresh();
    this.timer = setInterval(() => void this.refresh(), 1000);
    // Watching is only an acceleration; polling remains authoritative on watcher failure.
    try {
      this.watcher = watch(this.home, (_, name) => { if (!name || name.toString() === '.halt.claude') void this.refresh(); });
      this.watcher.on('error', () => { this.watcher?.close(); this.watcher = undefined; });
    } catch { /* the polling check still fails closed */ }
  }

  refresh(): Promise<void> {
    const current = readHalt(this.path);
    if (this.stopping) return this.stopping;
    if (!current.halted && this.snapshot.state !== 'stopping') { this.update('clear', ''); return Promise.resolve(); }
    if (this.snapshot.state === 'halted' && this.resources.size === 0) {
      this.update('halted', current.reason); return Promise.resolve();
    }
    this.update('stopping', current.reason);
    // onHalt records stop intent synchronously before any process is terminated.
    const cleanup = this.onHalt();
    this.stopping = Promise.allSettled([cleanup, ...[...this.resources].map(stop => stop())]).then(results => {
      this.stopping = undefined;
      const failure = results.find(result => result.status === 'rejected');
      if (failure) { this.update('stopping', `${current.reason}\n停止失败：${String(failure.reason)}`); return; }
      const latest = readHalt(this.path);
      this.update(latest.halted ? 'halted' : 'clear', latest.reason);
    });
    return this.stopping;
  }

  close(): void { clearInterval(this.timer); this.watcher?.close(); }
  private update(state: ClaudeGuardState['state'], reason: string): void {
    if (this.snapshot.state === state && this.snapshot.reason === reason) return;
    this.snapshot = { state, reason, changedAt: new Date().toISOString() };
    this.onChange(this.snapshot);
  }
}
