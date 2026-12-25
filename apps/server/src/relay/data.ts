import WebSocket from 'ws-npm';
import { mobileAgent, mobileTransport } from './mobile-agent.ts';
import {
  RELAY_PROTOCOL,
  RELAY_SUBPROTOCOL,
  parseRelayText,
  relayServerSchema,
  type RelayControl,
} from '@vibench/connection/relay';
import type { Registration } from './state.ts';
import { DeviceChannel, type DeviceChannelOptions } from './device-channel.ts';

export interface Incoming {
  generation: string;
  connectionId: string;
  attachToken: string;
}

/** The largest message the relay may send on a device channel: one Noise record. */
const MAX_RECORD_BYTES = 65535;

export const DATA_LIMITS = {
  /** The relay's per-host anonymous limit; a smaller one here would let fewer addresses keep new devices out. */
  anonymous: 16,
  authenticated: 16,
  attachMs: 10000,
  /**
   * Paired → the device's first NK message, which the page sends the moment it is paired: about one round trip. A device
   * that withholds it holds its anonymous place this long at most (security review #6).
   */
  handshakeMs: 3000,
  discoveryMs: 5000,
  stalledMs: 30000,
  /**
   * The relay drops records still queued when either side closes, so the host never closes right
   * after its last records: after logout or a version mismatch the device closes, or the host does
   * after this long.
   */
  lingerMs: 5000,
  highWater: 512 * 1024,
  lowWater: 128 * 1024,
  controlPerSecond: 100,
  controlBurst: 200,
} as const;

/**
 * Device channels of one control connection (one relay generation). Full pools refuse newcomers and
 * never evict a working device. Closing it ends every channel; late attaches cannot revive one.
 */
export class RelayData {
  private connections = new Set<DataConnection>();
  private options: DeviceChannelOptions;
  private closed = false;
  constructor(options: DeviceChannelOptions) {
    this.options = options;
  }
  get size(): number {
    return this.connections.size;
  }
  get authenticated(): number {
    return [...this.connections].filter((c) => c.authenticated).length;
  }

  /**
   * Waiting for a handshake is not a pool of its own: NK runs synchronously, one at a time, and a smaller pool for it
   * was the one a single address could keep full (security review #6).
   */
  accept(registration: Registration, incoming: Incoming, control: (message: RelayControl) => void): void {
    if (this.closed || [...this.connections].filter((c) => !c.authenticated).length >= DATA_LIMITS.anonymous) {
      control({ kind: 'reject', connectionId: incoming.connectionId, code: 'host_busy' });
      return;
    }
    const connection = new DataConnection(
      registration,
      incoming,
      this.options,
      control,
      () => this.authenticated < DATA_LIMITS.authenticated,
      () => this.connections.delete(connection),
    );
    this.connections.add(connection);
  }

  /** Off, leave, revocation, replacement or a lost control connection: every channel ends now. */
  close(): void {
    this.closed = true;
    for (const connection of [...this.connections]) connection.close();
  }
}

class DataConnection {
  private channel: DeviceChannel;
  private closed = false;
  private paired = false;

  constructor(
    registration: Registration,
    incoming: Incoming,
    options: DeviceChannelOptions,
    control: (message: RelayControl) => void,
    hasRoom: () => boolean,
    onClose: () => void,
  ) {
    let ws: WebSocket;
    let attachDeadline: NodeJS.Timeout;
    this.channel = new DeviceChannel(
      incoming.connectionId,
      options,
      {
        send: (bytes, done) => ws.send(bytes, done),
        get bufferedAmount() {
          return ws.bufferedAmount;
        },
        close: () => {
          if (!ws) return;
          this.closed = true;
          clearTimeout(attachDeadline);
          ws.terminate();
          onClose();
        },
      },
      DATA_LIMITS,
      hasRoom,
      () => control({ kind: 'device_state', connectionId: incoming.connectionId, state: 'authenticated' }),
    );
    try {
      ws = new WebSocket(mobileTransport(registration.relayUrl), RELAY_SUBPROTOCOL, {
        ...mobileAgent(registration.relayUrl),
        perMessageDeflate: false,
        maxPayload: MAX_RECORD_BYTES,
        handshakeTimeout: 5000,
        followRedirects: false,
      });
    } catch (error) {
      this.channel.close();
      throw error;
    }
    attachDeadline = setTimeout(() => this.close(), DATA_LIMITS.attachMs);
    ws.on('open', () =>
      ws.send(
        JSON.stringify({
          kind: 'attach',
          relayProtocol: RELAY_PROTOCOL,
          hostId: registration.hostId,
          generation: incoming.generation,
          connectionId: incoming.connectionId,
          attachToken: incoming.attachToken,
        }),
      ),
    );
    ws.on('message', (data, binary) => {
      // Network boundary: exception text may carry secrets and is never logged or returned.
      try {
        if (this.closed) return;
        if (!this.paired) {
          if (binary) throw Error('invalid_message');
          const message = parseRelayText(data.toString(), relayServerSchema);
          if (message.kind !== 'paired' || message.connectionId !== incoming.connectionId)
            throw Error('invalid_message');
          this.paired = true;
          clearTimeout(attachDeadline);
          this.channel.startHandshake();
          return;
        }
        if (!binary || !Buffer.isBuffer(data)) throw Error('invalid_message');
        this.channel.receive(data);
      } catch {
        this.close();
      }
    });
    ws.on('error', () => this.close());
    ws.on('close', () => this.close());
  }

  get authenticated(): boolean {
    return this.channel.authenticated;
  }

  close(): void {
    this.channel.close();
  }
}
