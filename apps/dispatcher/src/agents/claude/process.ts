import { spawn, type SpawnOptions } from 'node:child_process';
import type { RecordProcess } from '../../orphans.ts';
import { ProcessGroup } from '../process-group.ts';
import type { ClaudeGuard } from './guard.ts';

/**
 * Every Claude child owns a process group, including probes and uninitialised queries. record hands
 * the group to <state_dir>/agent-processes at once, before anything can kill this dispatcher.
 */
export function spawnClaude(command: string, args: string[], options: SpawnOptions, guard: ClaudeGuard, record?: RecordProcess) {
  guard.assertAllowed();
  const child = spawn(command, args, { ...options, detached: true, stdio: 'pipe' });
  if (child.pid) record?.(child.pid, 'claude');
  const group = new ProcessGroup(child.pid, 'Claude');
  // Keep ownership until the group is empty: a parent can exit before its tools. Whoever stopped it finds it released.
  const stopGroup = () => group.stop().then(release);
  const release = guard.register(stopGroup);
  child.once('error', () => { if (!child.pid) release(); });
  // Descendants may keep stdio open after the parent exits; do not wait for close.
  child.once('exit', () => {
    void stopGroup().catch(() => {
      /* retain ownership for the guard */
    });
  });
  return Object.assign(child, { stopGroup });
}
