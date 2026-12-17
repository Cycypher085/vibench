import { ApiError } from './api/client.ts';
import { providerErrorWords } from './device-error.ts';

/** Matches Server domain/issue-sessions/writes.ts failureDelivery(); update both together. */
const UNKNOWN_DELIVERY = ['send_unknown', 'command_timeout', 'dispatcher_disconnected'];

export function isDeliveryUnknown(error: unknown): error is ApiError {
  return error instanceof ApiError && UNKNOWN_DELIVERY.includes(error.code);
}

/**
 * A resume carrying a message that answered 2xx with a startError of the same codes (KI-132): the start
 * went out and its outcome did not come back, so the message may have reached the agent; the timeline
 * has it as unknown. Any other startError failed for sure.
 */
export function isStartDeliveryUnknown(startError: { code: string } | null): boolean {
  return startError !== null && UNKNOWN_DELIVERY.includes(startError.code);
}

/**
 * The server refused before anything went out: the check of the device's agent before resuming the
 * session got no answer (agent_check_unanswered, KI-122). Not a delivery whose outcome is unknown: what
 * was written is still there and can go again.
 */
export function isCheckUnanswered(error: unknown): error is ApiError {
  return error instanceof ApiError && error.code === 'agent_check_unanswered';
}

/**
 * A submission that failed: its title, and the sentence that goes before what stays and that it can go
 * again. One isCheckUnanswered refused did not go out and says why; any other is titled `failed`.
 */
export function submitFailure(error: unknown, failed: string): { title: string; reason: string } {
  const provider = error instanceof ApiError && providerErrorWords(error.code);
  if (provider) return { title: '没有发出去', reason: provider };
  return isCheckUnanswered(error)
    ? { title: '没有发出去', reason: '检查设备上的 Agent 时没有得到答复。' }
    : { title: failed, reason: '' };
}
