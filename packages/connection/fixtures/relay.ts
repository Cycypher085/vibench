export const hostId = `rh_${'a'.repeat(43)}`;
export const credential = `rc_${'b'.repeat(43)}`;
export const generation = 'c'.repeat(22);
export const connectionId = 'd'.repeat(22);
export const attachToken = 'e'.repeat(43);
export const versions = { apiVersion: 1, tunnelVersion: 1, dispatcherProtocolVersion: 10, build: 'test' };
export const vbJoin = { kind: 'join', relayProtocol: 1, invite: 'vb_2x4y6z8a0b1c2d3e4f5g6h7j8k' } as const;
export const validInvites = [
  vbJoin.invite,
  'vb_' + '0'.repeat(26),
  'vb_7' + 'z'.repeat(25),
  'ri_A-z_' + '9'.repeat(39),
];
export const invalidInvites = [
  'vb_8' + '0'.repeat(25),
  'VB_' + '0'.repeat(26),
  ...[...'ilouA-_ '].map((char) => 'vb_0' + char + '0'.repeat(24)),
  vbJoin.invite.slice(0, -1),
  vbJoin.invite + '0',
  ' ' + vbJoin.invite,
  vbJoin.invite + '\n',
  'ri_' + 'a'.repeat(42),
  'ri_' + 'a'.repeat(44),
];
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
// Join outcomes the relay may send only to a client that offered RELAY_JOIN_OUTCOMES. None of them consumed the code.
export const joinOutcomeCodes = [
  'relay_full', 'relay_waiting', 'relay_full_manual', 'invite_expired_linked', 'relay_checking',
] as const;
