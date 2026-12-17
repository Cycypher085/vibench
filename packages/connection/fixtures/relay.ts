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
