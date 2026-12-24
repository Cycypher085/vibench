import { eq } from 'drizzle-orm';
import type { Tx } from '../db/client.ts';
import type { Command } from '@vibench/protocol';
import { devices } from '../db/schema.ts';
import { AppError } from '../errors.ts';

export function claudeIsBlocked(tx: Tx, deviceId: string, agent: string): boolean {
  if (agent !== 'claude') return false;
  const guard = tx.select({ guard: devices.claudeGuard }).from(devices).where(eq(devices.id, deviceId)).get()?.guard;
  return Boolean(guard && guard.state !== 'clear');
}

export function assertClaudeAllowed(tx: Tx, deviceId: string, agent: string): void {
  if (claudeIsBlocked(tx, deviceId, agent)) throw new AppError(409, 'claude_halted', 'Claude 已暂停，等待保护解除后手动恢复');
}

/**
 * Last synchronous gate, after any awaited preflight and before the WS write. Only a probe or an update of an Agent
 * goes over the wire now; what a session is told runs on the device, where its package holds back while Claude is paused.
 */
export function guardCommand(
  tx: Tx,
  deviceId: string,
  command: Command,
): { code: string; message: string } | undefined {
  const forAgent =
    command.name === 'agent.inspect' || command.name === 'agent.version' || command.name === 'agent.update';
  if (forAgent && claudeIsBlocked(tx, deviceId, command.payload.agent))
    return { code: 'claude_halted', message: 'Claude 已暂停，等待保护解除后手动恢复' };
}
