import { spawn, type SpawnOptions } from 'node:child_process';
import type { RecordProcess } from '../../orphans.ts';
import type { ClaudeGuard } from './guard.ts';

/**
 * Every Claude child owns a process group, including probes and uninitialised queries. record hands
 * the group to <state_dir>/agent-processes at once, before anything can kill this dispatcher.
 */
export function spawnClaude(command: string, args: string[], options: SpawnOptions, guard: ClaudeGuard, record?: RecordProcess) {
  guard.assertAllowed();
  const child = spawn(command, args, { ...options, detached: true, stdio: 'pipe' });
  if (child.pid) record?.(child.pid, 'claude');
  const group = new ClaudeProcessGroup(child.pid);
  const release = guard.register(() => group.stop());
  child.once('error', () => { if (!child.pid) release(); });
  // Keep ownership until the group is empty: a parent can exit before its tools.
  // Descendants may keep stdio open after the parent exits; do not wait for close.
  child.once('exit', () => {
    void group.stop().then(release, () => {
      /* retain ownership for the guard */
    });
  });
  return Object.assign(child, { stopGroup: () => group.stop() });
}

export class ClaudeProcessGroup {
  private stopping?: Promise<void>;
  constructor(
    private readonly pid: number | undefined,
    private readonly graceMs = 3000,
  ) {}
  stop(): Promise<void> {
    return (this.stopping ??= this.terminate());
  }
  private async terminate(): Promise<void> {
    if (!this.pid) return;
    await this.signal('SIGTERM');
    const deadline = Date.now() + this.graceMs;
    while (this.alive() && Date.now() < deadline) await Bun.sleep(25);
    if (this.alive()) await this.signal('SIGKILL');
    const killedDeadline = Date.now() + 3000;
    while (this.alive() && Date.now() < killedDeadline) await Bun.sleep(25);
    if (this.alive()) throw new Error(`Claude process group ${this.pid} did not exit`);
  }
  private alive(): boolean {
    // macOS can briefly report EPERM for a group whose terminating children are being reaped.
    const probe = Bun.spawnSync(['/bin/kill', '-0', '--', `-${this.pid}`], {
      env: { LC_ALL: 'C' },
      stdout: 'ignore',
      stderr: 'pipe',
    });
    if (probe.exitCode === 0) return true;
    if (probe.stderr.toString().includes('Operation not permitted')) return true;
    if (probe.stderr.toString().includes('No such process')) return false;
    throw new Error(`Cannot inspect Claude process group ${this.pid}: ${probe.stderr.toString()}`);
  }
  private async signal(signal: 'SIGTERM' | 'SIGKILL'): Promise<void> {
    const command = Bun.spawn(['/bin/kill', `-${signal.slice(3)}`, '--', `-${this.pid}`], {
      env: { LC_ALL: 'C' },
      stdout: 'ignore',
      stderr: 'ignore',
    });
    // An already exiting group may reject the signal; final liveness confirmation is authoritative.
    await command.exited;
  }
}
