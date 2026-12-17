import { afterEach, expect, it, vi } from '@vibench/test-kit';
import { API_VERSION, TUNNEL_VERSION } from '@vibench/connection/version';
import { encodeFrame, type TunnelMetadata } from '@vibench/connection/tunnel';
import { HttpTunnel } from '../src/relay/http-tunnel.ts';
import { TunnelBudget } from '../src/relay/budget.ts';
import { createEventStream, StreamRegistry } from '../src/relay/streams.ts';

const cleanup: (() => void)[] = [];
afterEach(() => { for (const close of cleanup.splice(0)) close(); vi.useRealTimers(); });
it('两个全局 SSE 名额已满仍能开终端长流，回放和实时帧守住每流预算，15 秒 ping 防止空闲切断', async () => {
  vi.useFakeTimers();
  const budget = new TunnelBudget(), registry = new StreamRegistry();
  const sent: { metadata: TunnelMetadata; body?: Uint8Array }[] = [];
  let sendFrame!: (value: unknown) => void;
  const tunnel = new HttpTunnel({
    versions: { apiVersion: API_VERSION, tunnelVersion: TUNNEL_VERSION, dispatcherProtocolVersion: 14, build: 'test' },
    budget,
    context: { connectionId: 'terminal', loginHash: 'login', canLogin: () => false, authenticate: () => {}, logout: () => {} },
    send: (metadata, body) => { encodeFrame(metadata, body); sent.push({ metadata, body }); }, close: () => {},
    dispatch: async (frame, _body, signal) => new Response(createEventStream({
      ready: frame.path === '/api/stream' ? { type: 'ready' } : { type: 'ready', replay: [{ seq: 1, full: true, width: 120, height: 40, bytes: 'A'.repeat(500 * 1024) }] },
      signal, pingMs: 15000, registry, budget,
      identity: { loginHash: 'login', passkeyId: 'pk', expiresAt: new Date(Date.now() + 3600000).toISOString() },
      subscribe: send => { if (frame.path !== '/api/stream') sendFrame = send; return () => {}; },
    }), { headers: { 'content-type': 'text/event-stream' } }),
  });
  cleanup.push(() => { tunnel.close(); registry.close(); });
  for (const id of [1, 2, 3]) {
    tunnel.receive({ kind: 'request', id, method: 'GET', path: id === 3 ? '/api/herdr/terminal/stream?device=d&pane=p&cols=62&rows=20' : '/api/stream', headers: [], apiVersion: API_VERSION, tunnelVersion: TUNNEL_VERSION });
    tunnel.receive({ kind: 'end', id, direction: 'request' });
  }
  await vi.advanceTimersByTimeAsync(0);
  expect(tunnel.size).toBe(3); expect(budget.bytes).toBeGreaterThanOrEqual(3 * 1024 * 1024);
  expect(sent.filter(s => s.metadata.kind === 'response')).toHaveLength(3);
  sendFrame({ type: 'frame', frame: { seq: 2, full: false, width: 120, height: 40, bytes: 'A'.repeat(10 * 1024) } });
  for (const bytes of [256 * 1024, 256 * 1024]) {
    tunnel.receive({ kind: 'credit', id: 3, direction: 'response', bytes }); await vi.advanceTimersByTimeAsync(0);
  }
  const terminalBytes = sent.filter(s => s.metadata.kind === 'body' && s.metadata.id === 3).flatMap(s => [...s.body!]);
  expect(terminalBytes.length).toBeGreaterThan(510 * 1024);
  expect(budget.peak).toBeLessThan(4 * 1024 * 1024);
  expect(sent.filter(s => s.metadata.kind === 'error')).toEqual([]);
  // A third global SSE is refused, while the terminal remains open as an ordinary stream.
  tunnel.receive({ kind: 'request', id: 4, method: 'GET', path: '/api/stream', headers: [], apiVersion: API_VERSION, tunnelVersion: TUNNEL_VERSION });
  expect(sent.at(-1)!.metadata).toMatchObject({ kind: 'error', id: 4, code: 'request_limit' });
  await vi.advanceTimersByTimeAsync(15000);
  const pings = sent.filter(s => s.metadata.kind === 'body' && s.metadata.id === 3).map(s => new TextDecoder().decode(s.body));
  expect(pings.some(s => s.includes('"type":"ping"'))).toBe(true);
  for (const id of [1, 2, 3]) tunnel.receive({ kind: 'cancel', id, reason: 'aborted' });
  await vi.advanceTimersByTimeAsync(0); expect(budget.bytes).toBe(0); expect(registry.size).toBe(0);
});
