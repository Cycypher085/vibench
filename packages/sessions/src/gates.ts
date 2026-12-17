import type { Ctx } from './context.ts';
import type { SessionRow } from './schema.ts';
import type { Unreachable } from './types.ts';

// The gates every start and input passes (kb/plans/coordinator/sessions-recovery.md「方案」, K26): the
// device can be reached (online, its Dispatcher not going away, Claude not paused there for a Claude
// session), its welcome is out, the session's old events are resent. The lane and the recovery queue
// both ask here. A stop and an interrupt only need the device reachable: a pause does not hold them.

/** Why the device cannot take the session's start or input now; null when it can. */
export function blockedOf(ctx: Ctx, deviceId: string, agent: SessionRow['agent']): Unreachable | null {
  if (!ctx.host.runner.online(deviceId) || ctx.shuttingDown.has(deviceId)) return 'device_offline';
  if (agent === 'claude' && ctx.host.claudeBlocked(deviceId)) return 'claude_halted';
  return null;
}

/** Whether any command may go to the session: online, past the welcome, its old events resent. */
export function reachable(ctx: Ctx, row: SessionRow): boolean {
  return ctx.host.runner.online(row.deviceId) && !ctx.notReady.has(row.deviceId) && !ctx.replays.has(row.id);
}

/**
 * Whether the session cannot do without the server and the server cannot be reached (sessions-on-device.md
 * D18): it has MCP servers (all of them the server's, required or not) or uses the Claude API. Holds only its
 * start and its inputs, silently: no wait is recorded nor reported. Asked in three places: the lane's start,
 * before the queued inputs go, and the recovery queue's consider.
 */
export function serverHeld(ctx: Ctx, row: SessionRow): boolean {
  if (!ctx.host.serverReachable || ctx.host.serverReachable()) return false;
  return (row.launch.mcpServers?.length ?? 0) > 0 || row.provider === 'api';
}

/**
 * Whether a start or an input may go now. unreachable: the device cannot be reached (a wait the package
 * records and reports); wait: it will be shortly (before the welcome, while the old events are resent).
 */
export function gate(ctx: Ctx, row: SessionRow): Unreachable | 'wait' | null {
  const blocked = blockedOf(ctx, row.deviceId, row.agent);
  if (blocked) return blocked;
  return reachable(ctx, row) ? null : 'wait';
}
