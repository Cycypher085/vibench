// Frozen pre-1.0 client examples and the reader for messages returned to those clients.
export const hostId = `rh_${'a'.repeat(43)}`;
export const credential = `rc_${'b'.repeat(43)}`;
export const generation = 'c'.repeat(22);
export const connectionId = 'd'.repeat(22);
export const attachToken = 'e'.repeat(43);
export const versions = { apiVersion: 1, tunnelVersion: 1, dispatcherProtocolVersion: 10, build: 'test' };
export const clientMessages = [
  { kind: 'join', relayProtocol: 1, invite: `ri_${'f'.repeat(43)}` },
  { kind: 'host', relayProtocol: 1, hostId, credential, versions },
  { kind: 'device', relayProtocol: 1, hostId },
  { kind: 'attach', relayProtocol: 1, hostId, generation, connectionId, attachToken },
  { kind: 'reject', connectionId, code: 'tunnel_unavailable' },
  { kind: 'ping', nonce: 'n' }, { kind: 'pong', nonce: 'n' },
  { kind: 'device_state', connectionId, state: 'authenticated' },
];
export const serverMessages = [
  { kind: 'joined', hostId, credential, joinedAt: '2026-10-29T00:00:00.000Z' },
  { kind: 'host_ready', generation, heartbeatMs: 20000 },
  { kind: 'paired', connectionId, versions },
  { kind: 'incoming', generation, connectionId, attachToken },
  { kind: 'ping', nonce: 'n' }, { kind: 'pong', nonce: 'n' },
  { kind: 'error', code: 'capacity', retryAfterMs: 1000 },
];

import { z } from 'zod';
export const RELAY_SUBPROTOCOL = 'vibench-relay-v1';
function stableReader() {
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
  const ping = z.strictObject({ kind: z.literal('ping'), nonce: z.string().min(1).max(128) });
  const pong = z.strictObject({ kind: z.literal('pong'), nonce: z.string().min(1).max(128) });
  const relayErrorCodes = [
    'invalid_message', 'unsupported_relay_protocol', 'invite_invalid', 'invite_expired', 'invite_used', 'invite_revoked',
    'host_unauthorized', 'host_revoked', 'host_offline', 'attach_invalid', 'host_replaced', 'rate_limited', 'capacity',
    'service_unavailable', 'timeout',
  ] as const;
  return z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('joined'), hostId, credential, joinedAt: z.iso.datetime() }),
    z.strictObject({ kind: z.literal('host_ready'), generation, heartbeatMs: z.literal(20000) }),
    z.strictObject({ kind: z.literal('paired'), connectionId, versions }),
    z.strictObject({ kind: z.literal('incoming'), generation, connectionId, attachToken }),
    ping, pong,
    z.strictObject({ kind: z.literal('error'), code: z.enum(relayErrorCodes), retryAfterMs: z.number().int().min(1).max(60000).optional() }),
  ]);
}
export const relayServerSchema = stableReader();
