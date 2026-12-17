import type { JsonObject } from '@vibench/protocol';

/** Claude takes a declined request as a deny of the tool use, with the reason as its message. */
export function claudeDecline(reason: string): JsonObject {
  return { behavior: 'deny', message: reason };
}
