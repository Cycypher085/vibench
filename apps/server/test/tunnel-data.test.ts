import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from '@vibench/test-kit';
// Bun's vi.mock replaces the exports of a module that is already loaded, so it need not come before the imports.
import { createInitiator, type SecureTransport } from '@vibench/noise';
import {
  decodeDiscovery,
  decodeFrame,
  encodeDiscovery,
  encodeFrame,
  TUNNEL_LIMITS,
  type TunnelMetadata,
} from '@vibench/connection/tunnel';
import { API_VERSION, TUNNEL_VERSION } from '@vibench/connection/version';
import { loadNoiseIdentity } from '../src/relay/identity.ts';
import { acquireOwner } from '../src/relay/state.ts';
import type { DispatchTunnel } from '../src/relay/ingress.ts';

const sockets = vi.hoisted(() => [] as any[]);
vi.mock('ws-npm', () => ({
  default: class extends EventEmitter {
    bufferedAmount = 0;
    closed = false;
    fail = false;
    hold = false;
    sent: any[] = [];
    callbacks: (() => void)[] = [];
    constructor(...args: unknown[]) {
      super();
      (this as any).args = args;
      sockets.push(this);
    }
    send(data: any, callback?: (error?: Error) => void) {
      if (this.fail) throw Error('send failure with secret');
      this.sent.push(data);
      if (this.hold && callback) this.callbacks.push(callback);
      else callback?.();
    }
    terminate() {
      if (!this.closed) {
        this.closed = true;
        this.emit('close');
      }
    }
  },
}));

import { DATA_LIMITS, RelayData } from '../src/relay/data.ts';
import { StreamRegistry } from '../src/relay/streams.ts';

const versions = {
  apiVersion: API_VERSION,
  tunnelVersion: TUNNEL_VERSION,
  dispatcherProtocolVersion: 1,
  build: 'test',
};
const registration = {
  schema: 1 as const,
  relayUrl: 'ws://127.0.0.1/ws',
  hostId: 'rh_' + 'h'.repeat(43),
  credential: 'rc_' + 'c'.repeat(43),
  enabled: true,
  membership: 'joined' as const,
  generation: 1,
};
const request = (id: number, path = '/api/version', method: 'GET' | 'POST' = 'GET'): TunnelMetadata => ({
  kind: 'request',
  id,
  method,
  path,
  headers: [],
  apiVersion: API_VERSION,
  tunnelVersion: TUNNEL_VERSION,
});
const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const close of cleanup.splice(0).reverse()) close();
  sockets.length = 0;
  vi.useRealTimers();
});

function setup(dispatch: DispatchTunnel = async () => new Response('ok')) {
  const logs: { message: string; fields?: Record<string, unknown> }[] = [];
  const logger = { info() {}, error() {}, warn: (message: string, fields?: Record<string, unknown>) => { logs.push({ message, fields }); } };
  const dir = mkdtempSync(join(tmpdir(), 'data-test-'));
  const owner = acquireOwner(dir);
  const identity = loadNoiseIdentity(dir);
  const controls: any[] = [];
  const streams = new StreamRegistry();
  const data = new RelayData({ privateKey: identity.privateKey, versions, streams, dispatch, logger });
  cleanup.push(() => {
    data.close();
    owner.close();
    rmSync(dir, { recursive: true, force: true });
  });
  let id = 0;
  /** Device side: paired → NK → discovery. `stage` stops early. */
  const accept = (stage: 'attached' | 'paired' | 'handshaken' | 'ready' = 'ready', deviceVersions = versions): any => {
    const incoming = {
      generation: 'g'.repeat(22),
      connectionId: String(++id).padStart(22, '0'),
      attachToken: 't'.repeat(43),
    };
    const count = sockets.length;
    data.accept(registration, incoming, (message) => controls.push(message));
    if (sockets.length === count) return undefined;
    const ws = sockets.at(-1)!;
    ws.emit('open');
    if (stage === 'attached') return { ws };
    ws.emit(
      'message',
      Buffer.from(JSON.stringify({ kind: 'paired', connectionId: incoming.connectionId, versions })),
      false,
    );
    if (stage === 'paired') return { ws };
    const initiator = createInitiator(Buffer.from(identity.publicKey, 'base64url'));
    cleanup.push(() => initiator.destroy());
    ws.emit('message', Buffer.from(initiator.start()), true);
    const transport: SecureTransport = initiator.finish(ws.sent[1]);
    const hostVersions = decodeDiscovery(transport.open(ws.sent[2]));
    const peer = {
      ws,
      transport,
      hostVersions,
      connectionId: incoming.connectionId,
      seal: (bytes: Uint8Array) => ws.emit('message', Buffer.from(transport.seal(bytes)), true),
      send: (value: TunnelMetadata, body?: Uint8Array) => peer.seal(encodeFrame(value, body)),
      /** Frames the host sealed after its discovery. */
      /** Opens records as they arrive (each only once: nonces advance); every frame so far. */
      opened: [] as { metadata: TunnelMetadata; body: Uint8Array }[],
      next: 3,
      received: () => {
        while (peer.next < ws.sent.length) {
          const frame = decodeFrame(transport.open(ws.sent[peer.next++]));
          peer.opened.push({ metadata: frame.metadata, body: frame.body.slice() });
        }
        return peer.opened;
      },
      frames: () => peer.received().map((frame) => frame.metadata),
    };
    if (stage === 'handshaken') return peer;
    peer.seal(encodeDiscovery(deviceVersions));
    return peer;
  };
  return { data, controls, streams, accept, logs };
}

const flush = async () => {
  for (let n = 0; n < 5; n++) await Promise.resolve();
};

describe('attach and handshake', () => {
  it('attaches with the relay generation and ticket, then answers the 48-byte NK and leads with its discovery', () => {
    const { accept } = setup();
    const peer = accept()!;
    expect(peer.ws.args.slice(0, 2)).toEqual([registration.relayUrl, 'vibench-relay-v1']);
    expect(JSON.parse(peer.ws.sent[0])).toEqual({
      kind: 'attach',
      relayProtocol: 1,
      hostId: registration.hostId,
      generation: 'g'.repeat(22),
      connectionId: peer.connectionId,
      attachToken: 't'.repeat(43),
    });
    expect(peer.ws.sent[1]).toHaveLength(48);
    expect(peer.hostVersions).toEqual(versions);
  });

  it('a version mismatch dispatches nothing; the host lingers for the device to leave, then closes', async () => {
    vi.useFakeTimers();
    let dispatched = 0;
    const { accept, data } = setup(async () => {
      dispatched++;
      return new Response('x');
    });
    const peer = accept('ready', { ...versions, apiVersion: API_VERSION + 1 })!;
    expect(peer.hostVersions).toEqual(versions);
    expect(peer.ws.closed).toBe(false);
    await vi.advanceTimersByTimeAsync(DATA_LIMITS.lingerMs + 50);
    expect(peer.ws.closed).toBe(true);
    expect(data.size).toBe(0);
    const again = accept('ready', { ...versions, tunnelVersion: TUNNEL_VERSION + 1 })!;
    again.send(request(1));
    await vi.advanceTimersByTimeAsync(10);
    expect(again.ws.closed).toBe(true);
    expect(dispatched).toBe(0);
  });

  it('a business frame instead of the discovery record closes the channel', async () => {
    let dispatched = 0;
    const peer = setup(async () => { dispatched++; return new Response(); }).accept('handshaken')!;
    expect(peer.ws.closed).toBe(false);
    peer.send(request(1));
    await flush();
    expect(peer.ws.closed).toBe(true);
    expect(dispatched).toBe(0);
  });

  it('text after pairing, binary before it, and a wrong paired connection close the channel', () => {
    const one = setup();
    const peer = one.accept()!;
    peer.ws.emit('message', Buffer.from('{"kind":"ping","nonce":"x"}'), false);
    expect(peer.ws.closed).toBe(true);
    const two = setup();
    const early = two.accept('attached')!;
    early.ws.emit('message', Buffer.alloc(48), true);
    expect(early.ws.closed).toBe(true);
    const three = setup();
    const wrong = three.accept('attached')!;
    wrong.ws.emit(
      'message',
      Buffer.from(JSON.stringify({ kind: 'paired', connectionId: 'x'.repeat(22), versions })),
      false,
    );
    expect(wrong.ws.closed).toBe(true);
  });

  it('a paired device that withholds its first handshake message is closed after 3 seconds (security review #6)', async () => {
    vi.useFakeTimers();
    const { accept, data } = setup();
    const paired = accept('paired')!;
    await vi.advanceTimersByTimeAsync(2990);
    expect(paired.ws.closed).toBe(false);
    await vi.advanceTimersByTimeAsync(20);
    expect(paired.ws.closed).toBe(true);
    expect(data.size).toBe(0);
  });

  it('attach, handshake and discovery deadlines close abandoned channels', async () => {
    vi.useFakeTimers();
    const { accept, data } = setup();
    const attached = accept('attached')!;
    await vi.advanceTimersByTimeAsync(DATA_LIMITS.attachMs + 1);
    expect(attached.ws.closed).toBe(true);
    const paired = accept('paired')!;
    await vi.advanceTimersByTimeAsync(DATA_LIMITS.handshakeMs + 1);
    expect(paired.ws.closed).toBe(true);
    expect(data.size).toBe(0);
  });
});

describe('pools', () => {
  it('sixteen anonymous devices, however many still wait for their handshake; more are refused, none evicted (security review #6)', () => {
    // Waiting for a first handshake message is not a separate, smaller pool that a few addresses could keep full.
    const first = setup();
    for (let n = 0; n < 16; n++) expect(first.accept('paired')).toBeDefined();
    expect(first.accept('paired')).toBeUndefined();
    expect(first.controls.at(-1)).toMatchObject({ kind: 'reject', code: 'host_busy' });
    expect(first.data.size).toBe(16);
    const next = setup();
    const established = next.accept()!;
    for (let n = 1; n < 16; n++) next.accept();
    expect(next.data.size).toBe(16);
    expect(next.accept()).toBeUndefined();
    expect(established.ws.closed).toBe(false);
  });

  it('a closed RelayData ends every channel and refuses late incoming devices', () => {
    const { accept, data, controls } = setup();
    const peer = accept()!;
    data.close();
    expect(peer.ws.closed).toBe(true);
    expect(accept()).toBeUndefined();
    expect(controls.at(-1)).toMatchObject({ kind: 'reject' });
  });
});

describe('records and frames', () => {
  it('answers pings, closes on an unknown pong and on a control-frame flood', () => {
    const { accept } = setup();
    const peer = accept()!;
    peer.send({ kind: 'ping', nonce: 'n1' });
    expect(peer.frames()).toEqual([{ kind: 'pong', nonce: 'n1' }]);
    peer.send({ kind: 'pong', nonce: 'unknown' });
    expect(peer.ws.closed).toBe(true);
    const flood = setup().accept()!;
    // The flood arrives within one instant. On the clock, a loaded machine takes long enough over
    // these pings for the bucket to refill (controlPerSecond) and the flood would never empty it (KI-92).
    vi.useFakeTimers({ toFake: ['Date'] });
    let sent = 0;
    while (sent <= DATA_LIMITS.controlBurst && !flood.ws.closed) flood.send({ kind: 'ping', nonce: `n${sent++}` });
    expect(flood.ws.closed).toBe(true);
    expect(sent).toBe(DATA_LIMITS.controlBurst + 1);
  });

  it('a replayed, reordered or tampered record closes the channel', () => {
    for (const mode of ['replay', 'reorder', 'tamper'] as const) {
      const peer = setup().accept()!;
      const one = peer.transport.seal(encodeFrame({ kind: 'ping', nonce: 'a' }));
      const two = peer.transport.seal(encodeFrame({ kind: 'ping', nonce: 'b' }));
      if (mode === 'tamper') one[20] = one[20]! ^ 1;
      const order = mode === 'reorder' ? [two, one] : mode === 'replay' ? [one, one] : [one];
      for (const record of order) peer.ws.emit('message', Buffer.from(record), true);
      expect(peer.ws.closed, mode).toBe(true);
    }
  });

  it('a synchronous send failure after sealing closes the whole channel', async () => {
    const { accept, data } = setup();
    const peer = accept()!;
    peer.ws.fail = true;
    peer.send(request(1));
    peer.send({ kind: 'credit', id: 1, direction: 'response', bytes: 1024 });
    peer.send({ kind: 'end', id: 1, direction: 'request' });
    await flush();
    expect(peer.ws.closed).toBe(true);
    expect(data.size).toBe(0);
  });

  it('records stuck in flight for 30 seconds close the channel', async () => {
    vi.useFakeTimers();
    const { accept, data } = setup();
    const peer = accept()!;
    peer.ws.hold = true;
    peer.send(request(1));
    peer.send({ kind: 'credit', id: 1, direction: 'response', bytes: 1024 });
    peer.send({ kind: 'end', id: 1, direction: 'request' });
    await vi.advanceTimersByTimeAsync(10);
    expect(peer.ws.callbacks.length).toBeGreaterThan(0);
    await vi.advanceTimersByTimeAsync(DATA_LIMITS.stalledMs + 50);
    expect(peer.ws.closed).toBe(true);
    expect(data.size).toBe(0);
    for (const callback of peer.ws.callbacks) callback();
  });

  it('pings every 20 seconds and closes after 60 seconds without the matching pong', async () => {
    vi.useFakeTimers();
    const peer = setup().accept()!;
    await vi.advanceTimersByTimeAsync(20050);
    const ping = peer.frames().find((frame: TunnelMetadata) => frame.kind === 'ping');
    expect(ping).toMatchObject({ kind: 'ping' });
    await vi.advanceTimersByTimeAsync(40000);
    expect(peer.ws.closed).toBe(true);
  });

  it('a full response travels as response, body and end', async () => {
    const peer = setup(async () => new Response('hello', { headers: { 'content-length': '5' } })).accept()!;
    peer.send(request(1));
    peer.send({ kind: 'credit', id: 1, direction: 'response', bytes: 1024 });
    peer.send({ kind: 'end', id: 1, direction: 'request' });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(peer.frames().map((frame: TunnelMetadata) => frame.kind)).toEqual(['response', 'body', 'end']);
  });
});

describe('login state', () => {
  it('after logout the full 204 is sent and the host closes the channel when the device does not', async () => {
    vi.useFakeTimers();
    const { accept } = setup(async (frame, _body, _signal, context) => {
      if (frame.path === '/api/auth/logout') context.logout();
      return new Response(null, { status: 204 });
    });
    const peer = accept()!;
    peer.send(request(1, '/api/auth/logout', 'POST'));
    peer.send({ kind: 'end', id: 1, direction: 'request' });
    await vi.advanceTimersByTimeAsync(50);
    expect(peer.frames().map((frame: TunnelMetadata) => frame.kind)).toEqual(['response', 'end']);
    expect(peer.ws.closed).toBe(false);
    await vi.advanceTimersByTimeAsync(DATA_LIMITS.lingerMs);
    expect(peer.ws.closed).toBe(true);
  });

  it('binding reports authenticated to the relay once, and a revoked login closes the channel', async () => {
    const login = {
      user: { id: 'u', username: 'u' },
      renewed: false,
      loginHash: 'hash',
      passkeyId: 'pk',
      expiresAt: '',
      verifiedAt: null,
    };
    const { accept, controls, streams } = setup(async (_frame, _body, _signal, context) => {
      context.authenticate(login);
      context.authenticate(login);
      return new Response(null, { status: 204 });
    });
    const peer = accept()!;
    peer.send(request(1));
    peer.send({ kind: 'end', id: 1, direction: 'request' });
    await flush();
    expect(controls.filter((message) => message.kind === 'device_state')).toEqual([
      { kind: 'device_state', connectionId: peer.connectionId, state: 'authenticated' },
    ]);
    streams.closeByPasskey('pk');
    expect(peer.ws.closed).toBe(true);
  });
});

const MiB = 1024 * 1024;
/** Reads one response the way a device does: keeps the window at 256 KiB, granting credit as it consumes. */
async function download(peer: any, id: number): Promise<{ kinds: string[]; bytes: Uint8Array }> {
  let granted = 0;
  for (let round = 0; round < 2000; round++) {
    const mine = peer.received().filter((frame: any) => 'id' in frame.metadata && frame.metadata.id === id);
    const consumed = mine.reduce((sum: number, frame: any) => sum + frame.body.length, 0);
    if (mine.some((frame: any) => frame.metadata.kind === 'error' || frame.metadata.kind === 'end' && frame.metadata.direction === 'response') || peer.ws.closed) {
      return { kinds: mine.map((frame: any) => frame.metadata.kind), bytes: Buffer.concat(mine.map((frame: any) => frame.body)) };
    }
    if (granted - consumed <= 128 * 1024) {
      peer.send({ kind: 'credit', id, direction: 'response', bytes: 256 * 1024 - (granted - consumed) });
      granted = consumed + 256 * 1024;
    }
    await new Promise((resolve) => setImmediate(resolve));
  }
  throw new Error('download did not finish');
}

describe('large responses (D1)', () => {
  const budget = TUNNEL_LIMITS.queue - TUNNEL_LIMITS.controlReserve;
  for (const size of [4 * MiB + 1, budget, budget + 1]) {
    it(`a single ${size}-byte source chunk downloads completely; a long stream and the channel stay open`, async () => {
      const big = new Uint8Array(size).fill(5);
      big[size - 1] = 9;
      const { accept, logs } = setup(async (frame) => frame.path === '/api/stream'
        ? new Response(new ReadableStream({ pull() {} }))
        : new Response(new ReadableStream({ start(controller) { controller.enqueue(big); controller.close(); } }), { headers: { 'content-length': String(size) } }));
      const peer = accept()!;
      peer.send(request(1, '/api/stream'));
      peer.send({ kind: 'end', id: 1, direction: 'request' });
      peer.send({ kind: 'credit', id: 1, direction: 'response', bytes: 1024 });
      peer.send(request(2, '/api/big'));
      peer.send({ kind: 'end', id: 2, direction: 'request' });
      const result = await download(peer, 2);
      expect(result.kinds.at(-1)).toBe('end');
      expect(result.bytes.length).toBe(size);
      expect(result.bytes[size - 1]).toBe(9);
      expect(peer.ws.closed).toBe(false);
      expect(peer.frames().filter((frame: TunnelMetadata) => 'id' in frame && frame.id === 1).map((frame: TunnelMetadata) => frame.kind)).toEqual(['response']);
      expect(logs).toEqual([]);
    });
  }

  it('a stream that cannot get queue budget fails alone, with a log line; the channel and control frames go on', async () => {
    let filled = 0;
    const { accept, logs } = setup(async (frame, _body, _signal, context) => {
      if (frame.path === '/api/fill') {
        filled = TUNNEL_LIMITS.queue - TUNNEL_LIMITS.controlReserve - context.budget!.bytes;
        context.budget!.reserve(filled);
        return new Response('x');
      }
      return new Response('ok');
    });
    const peer = accept()!;
    peer.send(request(1, '/api/fill'));
    peer.send({ kind: 'end', id: 1, direction: 'request' });
    await flush();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(peer.frames()).toEqual([{ kind: 'error', id: 1, code: 'internal_error' }]);
    expect(peer.ws.closed).toBe(false);
    expect(logs).toEqual([expect.objectContaining({ message: 'tunnel stream failed' })]);
    expect(JSON.stringify(logs)).not.toContain('/api/fill');
    peer.send({ kind: 'ping', nonce: 'still-here' });
    expect(peer.frames().at(-1)).toEqual({ kind: 'pong', nonce: 'still-here' });
  });
});
