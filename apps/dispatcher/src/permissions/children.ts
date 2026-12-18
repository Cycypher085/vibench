import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { once } from 'node:events';
import {
  permissionCheckResult,
  permissionId,
  permissionRequestResult,
  type PermissionProbeInput,
  type PermissionRequest,
  type PermissionResult,
  type PermissionCheck,
} from '@vibench/protocol';
import { agentEnvironment } from '../agents/environment.ts';
import { lifetime } from './probe.ts';

function command() {
  if (process.env.VIBENCH_PERMISSION_PROBE) return [process.env.VIBENCH_PERMISSION_PROBE];
  const source = import.meta.dirname.startsWith('/$bunfs/') ? [] : [join(import.meta.dirname, '../main.ts')];
  return [process.execPath, ...source, 'permission-probe'];
}
function timer(cb: () => void, ms: number) {
  const handle = setTimeout(cb, ms);
  return () => clearTimeout(handle);
}
export class Probes {
  private children = new Map<() => void, Promise<void>>();
  private active = new Set<string>();
  private stopped = false;
  private cmd: string[];
  private schedule: typeof timer;
  constructor(cmd = command(), schedule = timer) {
    this.cmd = cmd;
    this.schedule = schedule;
  }
  get size() {
    return this.children.size;
  }
  async stop() {
    this.stopped = true;
    for (const kill of this.children.keys()) kill();
    await Promise.all(this.children.values());
  }
  async check(): Promise<PermissionCheck> {
    try {
      return permissionCheckResult.parse(await this.launch({ op: 'check' }));
    } catch {
      return {
        holder: { name: '未知', path: '', bundleId: null },
        screenLocked: false,
        items: permissionId.options.map((id) => ({ id, status: 'unknown' })),
      };
    }
  }
  async request(input: PermissionRequest): Promise<PermissionResult> {
    if (this.active.has(input.id)) return { outcome: 'prompted' };
    return permissionRequestResult.parse(await this.launch({ op: 'request', ...input }));
  }
  private async launch(input: PermissionProbeInput) {
    if (this.stopped) throw Error('stopping');
    const env = agentEnvironment();
    if (process.env.VIBENCH_PERMISSION_PROBE && process.env.VIBENCH_FAKE_PERMISSIONS)
      env.VIBENCH_FAKE_PERMISSIONS = process.env.VIBENCH_FAKE_PERMISSIONS;
    const child = spawn(this.cmd[0]!, this.cmd.slice(1), { env, stdio: ['pipe', 'pipe', 'ignore'] });
    const kill = () => {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    };
    const lines = createInterface({ input: child.stdout });
    const line = Promise.race([once(lines, 'line').then(([s]) => s), once(lines, 'close').then(() => undefined)]);
    child.stdin.on('error', kill);
    const exited = once(child, 'exit').then(
      () => {},
      () => lines.close(),
    );
    let cancel = () => {};
    if (input.op === 'request') {
      this.active.add(input.id);
      lifetime(false, (ms) => {
        cancel = this.schedule(kill, ms);
      });
    }
    const deadline = this.schedule(kill, 5000);
    this.children.set(
      kill,
      exited.finally(() => {
        cancel();
        deadline();
        this.children.delete(kill);
        if (input.op === 'request') this.active.delete(input.id);
      }),
    );
    child.stdin.end(JSON.stringify(input));
    const first = await line;
    if (input.op === 'check') {
      await exited;
      if (child.exitCode !== 0) throw Error('check failed');
    }
    deadline();
    if (!first) throw Error('no permission result');
    return JSON.parse(first);
  }
}
