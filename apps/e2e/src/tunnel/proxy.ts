// Stands where TLS ends in front of the relay: every frame between a client (host control, host
// attach or device) and the relay passes here, so tests can search what the relay sees and inject
// faults. Test-only; the production relay has no such port.
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { type AddressInfo } from 'node:net';
import WebSocket, { WebSocketServer } from 'ws';
import { RELAY_SUBPROTOCOL, relayCloseCodes } from '@vibench/connection/relay';

type Role = 'host' | 'attach' | 'device' | 'join' | 'unknown';

export interface RelayFrame {
  connection: number;
  role: Role;
  /** `up`: client → relay; `down`: relay → client. */
  direction: 'up' | 'down';
  binary: boolean;
  bytes: Uint8Array;
}

/** What to do with one binary record. */
export type Verdict = 'forward' | 'drop' | 'close';

/**
 * The faults `pnpm stack relay fault` and the hosted checks inject, all on device pairs (the host's
 * control connection is left alone). Records are counted from when the fault is set, per direction,
 * leaving out each connection's handshake record; `nth` is 1-based.
 *
 * - tamper / replay / reorder: the nth record has one byte flipped / is sent twice / swaps places
 *   with the record after it. Once.
 * - wrong-key: every device gets, instead of the host's handshake reply, what a party without the
 *   host's private key can at best send: a fresh public key and a guessed tag.
 * - drop-response: the first nth−1 records down pass, then the nth is dropped and the device's leg
 *   closed, as a connection lost while a response was on its way. Once.
 * - device-drop / host-drop: closes the device's / the host's (attach) leg of every pair. Once.
 * - half-open: nothing passes either way on device pairs, and nothing is closed.
 * - slow-consumer: records down to devices are let through one per `delayMs`.
 * - quota: a new device is refused the way the relay refuses one over quota (rate_limited).
 * - plain-version: the relay's plaintext `paired` hint claims an API version one higher.
 */
export const FAULT_MODES = [
  'tamper',
  'replay',
  'reorder',
  'wrong-key',
  'drop-response',
  'device-drop',
  'host-drop',
  'half-open',
  'slow-consumer',
  'quota',
  'plain-version',
] as const;
type FaultMode = (typeof FAULT_MODES)[number];

export interface FaultSpec {
  mode: FaultMode;
  /** tamper, replay, reorder: which way; down (to the device) unless said. */
  direction?: 'up' | 'down';
  nth?: number;
  /** slow-consumer: between records; quota: the retryAfterMs the device is told. */
  delayMs?: number;
}

interface Pair {
  connection: number;
  role: Role;
  client: WebSocket;
  upstream: WebSocket;
  /** Binary records seen per direction, the handshake record included. */
  seen: { up: number; down: number };
  held?: { direction: 'up' | 'down'; data: Buffer };
  slow?: { queue: Buffer[]; timer?: NodeJS.Timeout };
}

/** A leg that closed: `client` when the client (device, host) ended it, `relay` when the relay did. */
export interface RelayClose {
  connection: number;
  role: Role;
  by: 'client' | 'relay';
  /** How many frames had been recorded by then. */
  afterFrames: number;
}

export class RecordingProxy {
  readonly frames: RelayFrame[] = [];
  readonly closes: RelayClose[] = [];
  /** Consulted for every binary record before it is forwarded. */
  fault?: (frame: RelayFrame) => Verdict;
  /** Off when only the faults matter: a 500 MiB download would otherwise be kept in memory. */
  recording = true;
  /**
   * How long everything takes one way between a device and its host, for measuring a page as over a distant
   * relay. Opening a connection takes one round trip more (the upgrade; TCP and TLS are not counted).
   */
  delayMs = 0;
  private active?: FaultSpec & { counted: number; spent: boolean };
  private server?: WebSocketServer;
  private readonly pairs = new Set<Pair>();
  private count = 0;

  async start(target: string, port = 0): Promise<string> {
    const server = new WebSocketServer({
      port,
      host: '127.0.0.1',
      perMessageDeflate: false,
      maxPayload: 1 << 20,
      handleProtocols: (protocols) => (protocols.has(RELAY_SUBPROTOCOL) ? RELAY_SUBPROTOCOL : false),
      verifyClient: (_, admit) => this.later(2 * this.delayMs, () => admit(true)),
    });
    this.server = server;
    server.on('connection', (client) => this.pipe(client, target));
    // A fixed port someone else holds fails here instead of waiting forever.
    await new Promise<void>((resolve, reject) => {
      server.once('listening', resolve);
      server.once('error', reject);
    });
    return `ws://127.0.0.1:${(server.address() as AddressInfo).port}/ws`;
  }

  get records(): RelayFrame[] {
    return this.frames.filter((frame) => frame.binary);
  }

  /** The fault now in force, if any; a one-time fault that has happened is no longer in force. */
  get current(): FaultSpec | undefined {
    if (!this.active || this.active.spent) return undefined;
    const { counted: _, spent: __, ...spec } = this.active;
    return spec;
  }

  setFault(spec: FaultSpec): void {
    if (!FAULT_MODES.includes(spec.mode)) throw new Error(`unknown fault ${spec.mode}`);
    this.clearFault();
    this.active = { ...spec, counted: 0, spent: false };
    if (spec.mode === 'device-drop' || spec.mode === 'host-drop') {
      const role = spec.mode === 'device-drop' ? 'device' : 'attach';
      for (const pair of this.pairs) if (pair.role === role) pair.client.terminate();
      this.active.spent = true;
    }
  }

  /** Ends the fault; held and slowed records go on their way. */
  clearFault(): void {
    this.active = undefined;
    for (const pair of this.pairs) {
      if (pair.held) this.send(pair, pair.held.direction, pair.held.data, true);
      pair.held = undefined;
      if (pair.slow) {
        clearInterval(pair.slow.timer);
        for (const record of pair.slow.queue.splice(0)) this.send(pair, 'down', record, true);
        pair.slow = undefined;
      }
    }
  }

  /** Device pairs open now. */
  get devices(): number {
    return [...this.pairs].filter((pair) => pair.role === 'device').length;
  }

  async close(): Promise<void> {
    this.clearFault();
    for (const pair of this.pairs) {
      pair.client.terminate();
      pair.upstream.terminate();
    }
    await new Promise<void>((resolve) => (this.server ? this.server.close(() => resolve()) : resolve()));
  }

  private pipe(client: WebSocket, target: string): void {
    const upstream = new WebSocket(target, RELAY_SUBPROTOCOL, { perMessageDeflate: false, maxPayload: 1 << 20 });
    const pair: Pair = { connection: ++this.count, role: 'unknown', client, upstream, seen: { up: 0, down: 0 } };
    this.pairs.add(pair);
    const pending: [Buffer, boolean][] = [];
    const relay = (direction: 'up' | 'down', data: Buffer, binary: boolean) => {
      if (direction === 'up' && !binary && pair.role === 'unknown') {
        try {
          pair.role = (JSON.parse(data.toString()) as { kind: Role }).kind;
        } catch {
          pair.role = 'unknown';
        }
        if (pair.role === 'device' && this.active?.mode === 'quota') return this.refuse(pair);
      }
      if (this.recording)
        this.frames.push({
          connection: pair.connection,
          role: pair.role,
          direction,
          binary,
          bytes: new Uint8Array(data),
        });
      if (!binary) {
        const text = direction === 'down' && pair.role === 'device' ? this.lie(data) : data;
        if (direction === 'up' && upstream.readyState !== WebSocket.OPEN) pending.push([text, false]);
        else this.send(pair, direction, text, false);
        return;
      }
      const index = pair.seen[direction]++;
      const verdict =
        this.fault?.({ connection: pair.connection, role: pair.role, direction, binary, bytes: data }) ?? 'forward';
      if (verdict === 'close') return client.terminate();
      if (verdict === 'drop') return;
      if (pair.role === 'device' && this.active && !this.active.spent && this.inject(pair, direction, data, index))
        return;
      if (direction === 'up' && upstream.readyState !== WebSocket.OPEN) pending.push([data, true]);
      else this.send(pair, direction, data, true);
    };
    client.on('message', (data, binary) => relay('up', data as Buffer, binary));
    upstream.on('message', (data, binary) => relay('down', data as Buffer, binary));
    upstream.on('open', () => {
      for (const [data, binary] of pending.splice(0)) this.send(pair, 'up', data, binary);
    });
    const end = (other: WebSocket) => (code: number, reason: Buffer) => {
      if (this.pairs.has(pair))
        this.closes.push({ connection: pair.connection, role: pair.role, by: other === upstream ? 'client' : 'relay', afterFrames: this.frames.length });
      this.pairs.delete(pair);
      if (pair.slow) clearInterval(pair.slow.timer);
      // After what was sent before it.
      this.later(pair.role === 'device' ? this.delayMs : 0, () => {
        if (other.readyState === WebSocket.OPEN) other.close(code >= 4000 || code === 1000 ? code : 1000, reason);
        else other.terminate();
      });
    };
    client.on('close', end(upstream));
    upstream.on('close', end(client));
    client.on('error', () => upstream.terminate());
    upstream.on('error', () => client.terminate());
  }

  /** Applies the fault in force to one device record; true when it took the record over. */
  private inject(pair: Pair, direction: 'up' | 'down', data: Buffer, index: number): boolean {
    const fault = this.active!;
    switch (fault.mode) {
      case 'wrong-key':
        if (direction !== 'down' || index !== 0) return false;
        this.send(pair, 'down', forgedReply(), true);
        return true;
      case 'half-open':
        return true;
      case 'slow-consumer': {
        if (direction !== 'down') return false;
        pair.slow ??= { queue: [] };
        pair.slow.queue.push(data);
        pair.slow.timer ??= setInterval(() => {
          const next = pair.slow?.queue.shift();
          if (next) this.send(pair, 'down', next, true);
        }, fault.delayMs ?? 200);
        return true;
      }
      case 'drop-response': {
        if (direction !== 'down' || index === 0) return false;
        if (++fault.counted < (fault.nth ?? 2)) return false;
        fault.spent = true;
        pair.client.terminate();
        return true;
      }
      case 'tamper':
      case 'replay':
      case 'reorder': {
        if (direction !== (fault.direction ?? 'down') || index === 0) return false;
        if (fault.mode === 'reorder' && pair.held) {
          fault.spent = true;
          this.send(pair, direction, data, true);
          this.send(pair, direction, pair.held.data, true);
          pair.held = undefined;
          return true;
        }
        if (++fault.counted !== (fault.nth ?? 1)) return false;
        if (fault.mode === 'reorder') {
          pair.held = { direction, data };
          return true;
        }
        fault.spent = true;
        if (fault.mode === 'tamper') {
          const changed = Buffer.from(data);
          changed[changed.length >> 1]! ^= 1;
          this.send(pair, direction, changed, true);
        } else {
          this.send(pair, direction, data, true);
          this.send(pair, direction, data, true);
        }
        return true;
      }
      default:
        return false;
    }
  }

  /** plain-version: the hint the relay passes on, one API version up. The Web must not act on it. */
  private lie(data: Buffer): Buffer {
    if (this.active?.mode !== 'plain-version') return data;
    const message = JSON.parse(data.toString()) as { kind: string; versions?: { apiVersion: number } };
    if (message.kind !== 'paired' || !message.versions) return data;
    message.versions.apiVersion += 1;
    return Buffer.from(JSON.stringify(message));
  }

  /** quota: what the relay says to a device over its limits, then the matching close code. */
  private refuse(pair: Pair): void {
    pair.upstream.terminate();
    const retryAfterMs = this.active?.delayMs ?? 2000;
    pair.client.send(JSON.stringify({ kind: 'error', code: 'rate_limited', retryAfterMs }));
    pair.client.close(relayCloseCodes.rate_limited, 'rate_limited');
  }

  private send(pair: Pair, direction: 'up' | 'down', data: Buffer, binary: boolean): void {
    const to = direction === 'up' ? pair.upstream : pair.client;
    this.later(pair.role === 'device' ? this.delayMs : 0, () => {
      if (to.readyState === WebSocket.OPEN) to.send(data, { binary });
    });
  }

  /** At once without a delay. Timers of one length fire in the order they were set, so nothing overtakes. */
  private later(ms: number, run: () => void): void {
    if (ms > 0) setTimeout(run, ms);
    else run();
  }
}

/** 48 bytes like an NK reply: a real ephemeral public key, and a tag nobody without the host's key can compute. */
function forgedReply(): Buffer {
  const { publicKey } = generateKeyPairSync('x25519');
  const raw = Buffer.from(publicKey.export({ format: 'jwk' }).x!, 'base64url');
  return Buffer.concat([raw, randomBytes(16)]);
}
