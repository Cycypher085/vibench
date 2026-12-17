// A stand-in for the real Server's dispatcher gateway: accepts the connection, does the
// handshake, sends commands taken from the protocol fixtures, and can drop the connection on demand. Every frame the dispatcher sends is checked against
// the protocol; violations are collected so tests can assert there are none.
import type { ServerWebSocket } from 'bun';
import {
  CLOSE_CODES,
  DISPATCHER_WS_PATH,
  PROTOCOL_VERSION,
  dispatcherMessageSchema,
  type DispatcherMessage,
  type Hello,
  type Result,
} from '@vibench/protocol';
import { fixture } from './fixtures.ts';

export interface FakeServerOptions {
  token?: string;
  /** protocolVersion sent in welcome. */
  protocolVersion?: number;
  /** Do not answer hello, to test the welcome timeout. */
  silent?: boolean;
  /** Close the connection with this code instead of answering hello. */
  closeOnHello?: { code: number; reason: string };
  /** Answer every upgrade with this HTTP status, like a server that is down behind a proxy. */
  refuseUpgradeStatus?: number;
  port?: number;
}

interface SocketData {
  /** The upgrade request carried the right token. */
  authorized: boolean;
}

export class FakeServer {
  readonly token: string;
  readonly hellos: Hello[] = [];
  readonly messages: DispatcherMessage[] = [];
  readonly results: Result[] = [];
  /** Frames that broke the protocol. */
  readonly violations: string[] = [];
  /** Authorization header of every upgrade attempt. */
  readonly authHeaders: (string | null)[] = [];
  connections = 0;
  pings = 0;
  /** Called for every ping the dispatcher sends. */
  tapPing?: () => void;
  protocolVersion: number;
  silent: boolean;
  closeOnHello?: { code: number; reason: string };

  private socket?: ServerWebSocket<SocketData>;
  private server!: ReturnType<typeof Bun.serve>;
  private nextCommandId = 1;

  private constructor(options: FakeServerOptions) {
    this.token = options.token ?? 'test-token';
    this.protocolVersion = options.protocolVersion ?? PROTOCOL_VERSION;
    this.silent = options.silent ?? false;
    this.closeOnHello = options.closeOnHello;
  }

  static start(options: FakeServerOptions = {}): FakeServer {
    const fake = new FakeServer(options);
    fake.server = Bun.serve({
      port: options.port ?? 0,
      hostname: '127.0.0.1',
      fetch: (req, server) => {
        if (new URL(req.url).pathname !== DISPATCHER_WS_PATH) return new Response('not found', { status: 404 });
        const auth = req.headers.get('authorization');
        fake.authHeaders.push(auth);
        if (options.refuseUpgradeStatus) return new Response('refused', { status: options.refuseUpgradeStatus });
        // Like the real server: a wrong secret still gets the upgrade, then the close code 4401.
        const authorized = auth === `Bearer ${fake.token}`;
        if (server.upgrade(req, { data: { authorized } })) return undefined;
        return new Response('upgrade failed', { status: 400 });
      },
      websocket: {
        data: {} as SocketData,
        open: (ws) => {
          if (!ws.data.authorized) return ws.close(CLOSE_CODES.unauthorized, 'wrong secret');
          fake.connections += 1;
          fake.socket = ws;
        },
        message: (ws, frame) => fake.receive(ws, String(frame)),
        close: (ws) => {
          if (fake.socket === ws) fake.socket = undefined;
        },
        ping: () => {
          fake.pings += 1;
          fake.tapPing?.();
        },
      },
    });
    return fake;
  }

  /** Base URL, as it would appear in the dispatcher's config. */
  get url(): string {
    return `http://127.0.0.1:${this.server.port}`;
  }

  get port(): number {
    return this.server.port!;
  }

  get connected(): boolean {
    return this.socket !== undefined;
  }

  /**
   * Sends the named fixture command with a fresh id, after letting `patch` adjust it,
   * and resolves with the dispatcher's result.
   */
  async command(name: string, patch?: (command: any) => void, timeoutMs = 30_000): Promise<Result> {
    const command = fixture(`command.${name}`);
    command.id = `cmd_${this.nextCommandId++}`;
    patch?.(command);
    this.send(command);
    return this.waitFor(() => this.results.find((r) => r.id === command.id), `result of ${command.id}`, timeoutMs);
  }

  send(message: unknown): void {
    if (!this.socket) throw new Error('no dispatcher connected');
    this.socket.send(typeof message === 'string' ? message : JSON.stringify(message));
  }

  disconnect(code = 1001, reason = 'going away'): void {
    this.socket?.close(code, reason);
  }

  async waitFor<T>(probe: () => T | undefined | false, what = 'condition', timeoutMs = 5000): Promise<T> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const value = probe();
      if (value) return value;
      await Bun.sleep(5);
    }
    throw new Error(`timed out waiting for ${what}`);
  }

  stop(): void {
    this.server.stop(true);
  }

  private receive(ws: ServerWebSocket<SocketData>, frame: string) {
    const parsed = dispatcherMessageSchema.safeParse(JSON.parse(frame));
    if (!parsed.success) {
      this.violations.push(`${frame}\n${parsed.error.message}`);
      return;
    }
    const message: DispatcherMessage = JSON.parse(frame);
    this.messages.push(message);
    if (message.kind === 'hello') return this.onHello(ws, message);
    if (message.kind === 'result') this.results.push(message);
  }

  private onHello(ws: ServerWebSocket<SocketData>, hello: Hello) {
    this.hellos.push(hello);
    if (this.closeOnHello) return ws.close(this.closeOnHello.code, this.closeOnHello.reason);
    if (this.silent) return;
    ws.send(
      JSON.stringify({
        kind: 'welcome',
        protocolVersion: this.protocolVersion,
        serverTime: new Date().toISOString(),
        sync: [],
        sessionsConfig: fixture('welcome').sessionsConfig,
      }),
    );
  }
}
