// A TCP relay in front of the server, between it and a dispatcher or the web. Cutting it drops the
// connections the way a network outage would; pausing it stops them silently, the way a tunnel that
// died without closing anything would. Neither touches the processes on either side.
import { type Server, type Socket, connect, createServer } from 'node:net';
import type { AddressInfo } from 'node:net';

export class TcpProxy {
  /** Connections that were relayed to the server. */
  relayed = 0;
  /** Connections dropped on arrival while blocked. */
  dropped = 0;
  private readonly open = new Set<Socket>();
  private blocked = false;
  private paused = false;
  private readonly server: Server;
  private readonly targetPort: number;

  private constructor(server: Server, targetPort: number) {
    this.server = server;
    this.targetPort = targetPort;
    server.on('connection', (client) => this.onConnection(client));
  }

  static async start(targetPort: number): Promise<TcpProxy> {
    const server = createServer();
    const proxy = new TcpProxy(server, targetPort);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    return proxy;
  }

  get url(): string {
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  /** Drops every open connection. */
  cut(): void {
    for (const socket of this.open) socket.destroy();
    this.open.clear();
  }

  /** From now on, connections are dropped as soon as they arrive. */
  block(): void {
    this.blocked = true;
  }

  unblock(): void {
    this.blocked = false;
  }

  /** Isolate an outage: even a failed assertion or wait must leave the shared relay usable. */
  async withBlocked<T>(run: () => Promise<T>): Promise<T> {
    this.block();
    try {
      this.cut();
      return await run();
    } finally {
      this.unblock();
    }
  }

  /** Nothing is relayed in either direction until resume(); connections stay open, new ones are held. */
  pause(): void {
    this.paused = true;
    for (const socket of this.open) socket.pause();
  }

  resume(): void {
    this.paused = false;
    for (const socket of this.open) socket.resume();
  }

  async close(): Promise<void> {
    this.cut();
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }

  private onConnection(client: Socket): void {
    if (this.blocked) {
      this.dropped += 1;
      client.destroy();
      return;
    }
    this.relayed += 1;
    const upstream = connect(this.targetPort, '127.0.0.1');
    for (const [from, to] of [
      [client, upstream],
      [upstream, client],
    ] as const) {
      this.open.add(from);
      from.pipe(to);
      from.on('error', () => to.destroy());
      from.on('close', () => {
        this.open.delete(from);
        to.destroy();
      });
      if (this.paused) from.pause();
    }
  }
}
