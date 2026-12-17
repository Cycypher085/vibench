import type { JsonObject } from '@vibench/protocol';
export function agyDecline(): JsonObject {
  return { action: 'cancel' };
}
