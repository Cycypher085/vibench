import { API_VERSION, TUNNEL_VERSION } from '@vibench/connection/version';
import type { TunnelRequest } from '@vibench/connection/tunnel';
import { ChannelAuth } from '../../src/relay/ingress.ts';
import { TunnelBudget } from '../../src/relay/budget.ts';
import type { TestServer } from './harness.ts';

/**
 * Calls the real app through the in-process device-channel entry, without Noise or a relay, with
 * the same ChannelAuth a DataConnection uses: once bound, the channel is in the stream registry and
 * a revocation closes it. Keeps the cookies the way the hosted Web will.
 */
export class TunnelClient {
  readonly auth: ChannelAuth;
  readonly budget = new TunnelBudget();
  readonly cookies = new Map<string, string>();
  bound = 0;
  closed = 0;
  room = true;
  private server: TestServer;
  private id = 0;
  private unregister: (() => void) | undefined;

  constructor(server: TestServer) {
    this.server = server;
    this.auth = new ChannelAuth(
      'test-channel',
      {
        hasRoom: () => this.room,
        bound: (login) => {
          this.bound++;
          this.unregister = server.runtime.tunnel.streams.register(login, () => this.close());
        },
        loggedOut: () => {
          this.unregister?.();
          this.unregister = undefined;
        },
        close: () => this.close(),
      },
      this.budget,
    );
  }

  /** What DataConnection.close does to the login state: the channel is gone. */
  close(): void {
    this.closed++;
    this.auth.closed = true;
    this.unregister?.();
    this.unregister = undefined;
  }

  async request(
    method: TunnelRequest['method'],
    path: string,
    body?: unknown,
    extra: [string, string][] = [],
    versions = { apiVersion: API_VERSION, tunnelVersion: TUNNEL_VERSION },
  ): Promise<Response> {
    const headers: [string, string][] = [...extra];
    if (this.cookies.size)
      headers.push(['cookie', [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ')]);
    if (body !== undefined) headers.push(['content-type', 'application/json']);
    const frame: TunnelRequest = { kind: 'request', id: ++this.id, method, path, headers, ...versions };
    let stream: ReadableStream<Uint8Array> | undefined;
    if (body instanceof ReadableStream) stream = body;
    else if (body !== undefined) stream = new Response(JSON.stringify(body)).body!;
    const response = await this.server.runtime.tunnel.dispatch(frame, stream, new AbortController().signal, this.auth);
    for (const cookie of response.headers.getSetCookie()) {
      const [pair, ...attributes] = cookie.split(';');
      const index = pair!.indexOf('=');
      const name = pair!.slice(0, index);
      if (attributes.some((attribute) => /^\s*max-age=0\s*$/i.test(attribute)) || pair!.slice(index + 1) === '')
        this.cookies.delete(name);
      else this.cookies.set(name, pair!.slice(index + 1));
    }
    return response;
  }

  async json(method: TunnelRequest['method'], path: string, body?: unknown): Promise<{ status: number; body: any }> {
    const response = await this.request(method, path, body);
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : undefined };
  }
}
