import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import { RELAY_RECORD_MAX_BYTES } from '@vibench/connection/relay';
import WebSocket, { WebSocketServer } from 'ws-npm';
import { endAfterDrain } from '../http/end-after-drain.ts';
import { DATA_LIMITS } from './data.ts';
import { DeviceChannel, type DeviceChannelOptions } from './device-channel.ts';

const SUBPROTOCOL = 'vibench-direct.v1';
export const DIRECT_LIMITS = { anonymousPerSource: 4, anonymousMs: 60_000, httpMs: 5000, maxHeaderSize: 8192, socketGlobal: 2048 };

type Deadline = (ms: number, expire: () => void) => () => void;

const schedule: Deadline = (ms, expire) => {
  const timer = setTimeout(expire, ms);
  return () => clearTimeout(timer);
};

export class DirectEntry {
  private readonly options: DeviceChannelOptions;
  private readonly origin: string;
  private readonly limits: typeof DIRECT_LIMITS;
  private readonly deadline: Deadline;
  private server?: Server;
  private sockets = new Map<Socket, () => void>();
  private channels = new Map<DeviceChannel, string>();
  // A channel keeps its login slot through the logout response, until close.
  private bound = new Set<DeviceChannel>();

  constructor(options: DeviceChannelOptions, origin: string, limits: Partial<typeof DIRECT_LIMITS> & { deadline?: Deadline } = {}) {
    this.options = options;
    this.origin = origin;
    this.deadline = limits.deadline ?? schedule;
    this.limits = { ...DIRECT_LIMITS, ...limits };
  }

  state(): { port: number | null; devices: number } {
    const address = this.server?.address() as AddressInfo | null;
    return { port: address?.port ?? null, devices: this.channels.size };
  }

  async start(port: number, mountPath: string): Promise<number> {
    if (this.server) throw Error('already_listening');
    const { httpMs, maxHeaderSize, socketGlobal } = this.limits;
    const wss = new WebSocketServer({
      noServer: true, clientTracking: false, maxPayload: RELAY_RECORD_MAX_BYTES,
      autoPong: false, perMessageDeflate: false,
      handleProtocols: protocols => protocols.has(SUBPROTOCOL) ? SUBPROTOCOL : false,
    });
    const server = createServer({ maxHeaderSize, headersTimeout: httpMs, requestTimeout: httpMs },
      endAfterDrain((_req, res) => res.writeHead(404, { Connection: 'close', 'Content-Length': '0' }).end()));
    this.server = server;
    server.maxConnections = socketGlobal;
    server.timeout = httpMs;
    server.on('connection', socket => {
      // The HTTP parser checks headersTimeout periodically. Bound the entire header read from accept.
      const cancel = this.deadline(httpMs, () => socket.destroy());
      this.sockets.set(socket, cancel);
      socket.once('close', () => {
        cancel();
        this.sockets.delete(socket);
      });
    });
    server.on('upgrade', (req, socket, head) => {
      if ((req.url !== '/' && req.url !== mountPath) || req.headers.origin !== this.origin ||
          req.headers['sec-websocket-protocol'] !== SUBPROTOCOL) {
        socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
        return;
      }
      // Tailscale Serve replaces X-Forwarded-For with the peer IP on this loopback listener.
      const forwardedFor = req.headers['x-forwarded-for'];
      const source = typeof forwardedFor === 'string' ? forwardedFor : '';
      if (!this.hasAnonymousRoom(source)) {
        socket.end('HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
        return;
      }
      wss.handleUpgrade(req, socket, head, ws => {
        this.sockets.get(req.socket)?.();
        this.accept(ws, source);
      });
    });
    server.once('close', () => wss.close());
    return new Promise((resolve, reject) => {
      const failed = (error: Error) => {
        this.server = undefined;
        wss.close();
        reject(error);
      };
      server.once('error', failed);
      server.listen(port, '127.0.0.1', () => {
        server.off('error', failed);
        resolve((server.address() as AddressInfo).port);
      });
    });
  }

  private hasAnonymousRoom(source: string): boolean {
    if (this.channels.size - this.bound.size >= DATA_LIMITS.anonymous) return false;
    let count = 0;
    for (const [channel, address] of this.channels) {
      if (address === source && !this.bound.has(channel)) count++;
    }
    return count < this.limits.anonymousPerSource;
  }

  private accept(ws: WebSocket, source: string): void {
    // Arm this before the channel creates its heartbeat timer: both have a 60s deadline.
    const cancelAnonymous = this.deadline(this.limits.anonymousMs, () => {
      ws.close(4408);
      channel.close();
    });
    const channel = new DeviceChannel(randomUUID(), this.options, {
      send: (bytes, done) => ws.send(bytes, done),
      get bufferedAmount() { return ws.bufferedAmount; },
      close: () => {
        cancelAnonymous();
        this.channels.delete(channel);
        this.bound.delete(channel);
        // For the 4408 reply ws already owns the close-handshake timeout.
        if (ws.readyState !== WebSocket.CLOSING) ws.terminate();
      },
    }, DATA_LIMITS, () => this.bound.size < DATA_LIMITS.authenticated, () => {
      cancelAnonymous();
      // Registering an already revoked login closes the channel synchronously.
      if (this.channels.has(channel)) this.bound.add(channel);
    });
    this.channels.set(channel, source);
    channel.startHandshake();
    ws.on('message', (data, binary) => {
      try {
        if (!binary || !Buffer.isBuffer(data)) throw Error('invalid_record');
        channel.receive(data);
      } catch {
        channel.close();
      }
    });
    ws.once('error', () => channel.close());
    ws.once('close', () => channel.close());
  }

  async stop(): Promise<void> {
    const server = this.server;
    if (!server) return;
    this.server = undefined;
    const closed = new Promise<void>(resolve => server.close(() => resolve()));
    for (const channel of this.channels.keys()) channel.close();
    for (const socket of this.sockets.keys()) socket.destroy();
    await closed;
  }
}
