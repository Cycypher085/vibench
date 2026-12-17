import { generateKeyPairSync } from 'node:crypto';
import {
  decodeDiscovery,
  decodeFrame,
  encodeDiscovery,
  encodeFrame,
  type TunnelMetadata,
} from '@vibench/connection/tunnel';
import type { VersionInfo } from '@vibench/http';
import { createResponder, type SecureTransport } from '@vibench/noise';
import type { SocketLike } from '../../src/lib/tunnel/channel.ts';

// A relay and host for the tunnel's logic tests, in one object: the device's socket talks to it as
// it would talk to relay.vibench.dev with the host attached (packages/connection/AGENTS.md), with a
// real Noise NK responder, so the device's handshake, discovery and records are the real ones.

export const HOST_ID = `rh_${'h'.repeat(43)}`;

export function hostKeys(): { publicKey: Uint8Array; privateKey: Uint8Array } {
  const { publicKey, privateKey } = generateKeyPairSync('x25519');
  const raw = (jwk: { x?: string; d?: string }, field: 'x' | 'd') =>
    new Uint8Array(Buffer.from(jwk[field]!, 'base64url'));
  return {
    publicKey: raw(publicKey.export({ format: 'jwk' }), 'x'),
    privateKey: raw(privateKey.export({ format: 'jwk' }), 'd'),
  };
}

export const HOST_VERSIONS: VersionInfo = {
  apiVersion: 1,
  tunnelVersion: 1,
  dispatcherProtocolVersion: 3,
  build: 'host-build',
};

export interface FakeHostOptions {
  privateKey: Uint8Array;
  versions?: VersionInfo;
  /** How the relay answers the device's hello: paired, or an error that closes the socket. */
  relay?: 'paired' | { error: string; retryAfterMs?: number };
  /** The socket never opens. */
  unreachable?: boolean;
  /** Hold the handshake reply back. */
  silentHost?: boolean;
  /** Send the handshake reply this long after the device's first record (a fake clock's setTimeout). */
  replyAfterMs?: number;
}

/** One device socket's far end. */
export class FakeSocket implements SocketLike {
  static readonly OPEN = 1;
  binaryType = 'blob';
  readyState = 0;
  bufferedAmount = 0;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: { code: number; reason: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  readonly url: string;
  readonly protocol: string;
  /** What the device sent: text as parsed JSON, and records once decrypted. */
  readonly texts: unknown[] = [];
  readonly frames: TunnelMetadata[] = [];
  readonly frameBodies: Uint8Array[] = [];
  deviceVersions: VersionInfo | undefined;
  closedBy: 'device' | 'far' | undefined;
  transport: SecureTransport | undefined;
  private readonly options: FakeHostOptions;
  private responder: ReturnType<typeof createResponder> | undefined;
  private discovered = false;

  constructor(url: string, protocol: string, options: FakeHostOptions) {
    this.url = url;
    this.protocol = protocol;
    this.options = options;
    if (!options.unreachable)
      queueMicrotask(() => {
        this.readyState = 1;
        this.onopen?.();
      });
  }

  send(data: string | Uint8Array): void {
    if (this.readyState !== 1) throw new Error('not open');
    if (typeof data === 'string') {
      this.texts.push(JSON.parse(data));
      const relay = this.options.relay ?? 'paired';
      queueMicrotask(() => {
        if (relay === 'paired') this.text({ kind: 'paired', connectionId: 'c'.repeat(22), versions: HOST_VERSIONS });
        else {
          this.text({
            kind: 'error',
            code: relay.error,
            ...(relay.retryAfterMs ? { retryAfterMs: relay.retryAfterMs } : {}),
          });
          this.farClose(4400);
        }
      });
      return;
    }
    const record = new Uint8Array(data);
    if (!this.transport) {
      if (this.options.silentHost) return;
      this.responder = createResponder(this.options.privateKey);
      const { reply, transport } = this.responder.accept(record);
      this.transport = transport;
      const answer = () => {
        if (this.readyState !== 1) return;
        this.binary(reply);
        this.binary(transport.seal(encodeDiscovery(this.options.versions ?? HOST_VERSIONS)));
      };
      if (this.options.replyAfterMs !== undefined) setTimeout(answer, this.options.replyAfterMs);
      else queueMicrotask(answer);
      return;
    }
    const plain = this.transport.open(record);
    if (!this.discovered) {
      this.discovered = true;
      this.deviceVersions = decodeDiscovery(plain);
      return;
    }
    const frame = decodeFrame(plain);
    this.frames.push(frame.metadata);
    this.frameBodies.push(frame.body.slice());
    this.onDeviceFrame?.(frame.metadata, frame.body.slice());
  }

  /** Called with each frame the device sends, after the discovery. */
  onDeviceFrame: ((metadata: TunnelMetadata, body: Uint8Array) => void) | undefined;

  close(): void {
    if (this.readyState >= 2) return;
    this.closedBy ??= 'device';
    this.readyState = 3;
    queueMicrotask(() => this.onclose?.({ code: 1000, reason: '' }));
  }

  /** The host sends a frame to the device. */
  hostSend(metadata: TunnelMetadata, body?: Uint8Array): void {
    this.binary(this.transport!.seal(encodeFrame(metadata, body)));
  }

  text(value: unknown): void {
    this.onmessage?.({ data: JSON.stringify(value) });
  }

  binary(bytes: Uint8Array): void {
    const copy = bytes.slice();
    this.onmessage?.({ data: copy.buffer });
  }

  farClose(code = 1000, reason = 'closed'): void {
    if (this.readyState >= 2) return;
    this.closedBy = 'far';
    this.readyState = 3;
    queueMicrotask(() => this.onclose?.({ code, reason }));
  }
}
