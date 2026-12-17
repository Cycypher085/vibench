import { z } from 'zod';

export const RELAY_PROTOCOL = 1;
export const RELAY_SUBPROTOCOL = 'vibench-relay-v1';
export const RELAY_JSON_MAX_BYTES = 8192;
export const RELAY_RECORD_MAX_BYTES = 65535;
const opaque = (prefix: string, length: number) => z.string().regex(new RegExp(`^${prefix}[A-Za-z0-9_-]{${length}}$`));
const hostId = opaque('rh_', 43);
const credential = opaque('rc_', 43);
const connectionId = opaque('', 22);
const generation = opaque('', 22);
const attachToken = opaque('', 43);
const versions = z.strictObject({
  apiVersion: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  tunnelVersion: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  dispatcherProtocolVersion: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  build: z.string().min(1).max(128),
});
const protocol = z.literal(RELAY_PROTOCOL);
export const relayFirstSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('join'), relayProtocol: protocol, invite: opaque('ri_', 43) }),
  z.strictObject({ kind: z.literal('host'), relayProtocol: protocol, hostId, credential, versions }),
  z.strictObject({ kind: z.literal('device'), relayProtocol: protocol, hostId }),
  z.strictObject({ kind: z.literal('attach'), relayProtocol: protocol, hostId, generation, connectionId, attachToken }),
]);
const ping = z.strictObject({ kind: z.literal('ping'), nonce: z.string().min(1).max(128) });
const pong = z.strictObject({ kind: z.literal('pong'), nonce: z.string().min(1).max(128) });
export const relayControlSchema = z.discriminatedUnion('kind', [
  ping, pong,
  z.strictObject({ kind: z.literal('reject'), connectionId, code: z.enum(['tunnel_unavailable', 'host_busy']) }),
  z.strictObject({ kind: z.literal('device_state'), connectionId, state: z.enum(['authenticated', 'anonymous']) }),
]);
export const relayErrorCodes = [
  'invalid_message', 'unsupported_relay_protocol', 'invite_invalid', 'invite_expired', 'invite_used', 'invite_revoked',
  'host_unauthorized', 'host_revoked', 'host_offline', 'attach_invalid', 'host_replaced', 'rate_limited', 'capacity',
  'service_unavailable', 'timeout',
] as const;
export type RelayErrorCode = typeof relayErrorCodes[number];
export const relayCloseCodes: Record<RelayErrorCode, number> = {
  invalid_message: 4400, unsupported_relay_protocol: 4406, invite_invalid: 4403, invite_expired: 4403,
  invite_used: 4403, invite_revoked: 4403, host_unauthorized: 4401, host_revoked: 4403, host_offline: 4404,
  attach_invalid: 4401, host_replaced: 4409, rate_limited: 4429, capacity: 4429, service_unavailable: 4503, timeout: 4408,
};
export const relayServerSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('joined'), hostId, credential, joinedAt: z.iso.datetime() }),
  z.strictObject({ kind: z.literal('host_ready'), generation, heartbeatMs: z.literal(20000) }),
  z.strictObject({ kind: z.literal('paired'), connectionId, versions }),
  z.strictObject({ kind: z.literal('incoming'), generation, connectionId, attachToken }),
  ping, pong,
  z.strictObject({ kind: z.literal('error'), code: z.enum(relayErrorCodes), retryAfterMs: z.number().int().min(1).max(60000).optional() }),
]);
export const relayClientSchema = z.union([relayFirstSchema, relayControlSchema]);
export const relayWireSchema = z.union([relayClientSchema, relayServerSchema]);
export type RelayFirst = z.infer<typeof relayFirstSchema>;
export type RelayControl = z.infer<typeof relayControlSchema>;
export type RelayServer = z.infer<typeof relayServerSchema>;

/** Catch parse errors at the connection boundary; never send exception text to peers/logs. */
export function parseRelayText<T extends z.ZodType>(text: string, schema: T): z.infer<T> {
  if (new TextEncoder().encode(text).byteLength > RELAY_JSON_MAX_BYTES) throw new Error('invalid_message');
  const value: unknown = JSON.parse(text);
  if (value && typeof value === 'object' && 'relayProtocol' in value && value.relayProtocol !== RELAY_PROTOCOL) {
    throw new Error('unsupported_relay_protocol');
  }
  const result = schema.safeParse(value);
  if (!result.success) throw new Error('invalid_message');
  return result.data;
}
