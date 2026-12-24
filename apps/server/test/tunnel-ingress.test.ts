import { Hono } from 'hono';
import { describe, expect, it } from '@vibench/test-kit';
import { HttpTunnel } from '../src/relay/http-tunnel.ts';
import { ChannelAuth, createTunnelDispatch, tunnelContextOf, validateTunnelPath } from '../src/relay/ingress.ts';
import { type TestServer } from './support/harness.ts';
import { tokenOf } from './support/host.ts';
import { hostedServer } from './support/passkeys.ts';
import { SoftAuthenticator } from './support/soft-authenticator.ts';
import { TunnelClient } from './support/tunnel-client.ts';
import { API_VERSION, TUNNEL_VERSION } from '@vibench/connection/version';

const origin = 'https://i.vibench.dev';
const request = {
  kind: 'request' as const,
  id: 1,
  method: 'GET' as const,
  path: '/api/version',
  headers: [] as [string, string][],
  apiVersion: API_VERSION,
  tunnelVersion: TUNNEL_VERSION,
};
const context = () => new ChannelAuth('one', { hasRoom: () => true, bound: () => {}, close: () => {} });

describe('raw path validation', () => {
  const refused = [
    '/agent/v1/issues',
    '/dispatcher/pair',
    '/dispatcher/install.sh',
    '/cli/download/darwin-arm64',
    '/healthz',
    '/',
    '/api',
    'https://evil/api/version',
    '//evil/api/version',
    '/api//auth/login',
    '/api/projects//x',
    '/api/auth/login',
    '/api/auth/login/',
    '/api/auth/%6cogin',
    '/api/../healthz',
    '/api/./version',
    '/api/%2e%2e/healthz',
    '/api/%2E/version',
    '/api/%252e%252e/healthz',
    '/api/a%2fb',
    '/api/a%2Fb',
    '/api/a%5cb',
    '/api/a\\b',
    '/api/a#b',
    '/api/a%',
    '/api/a%zz',
    '/api/a%00',
    '/api/a%0a',
    '/api/a%7f',
    '/api/a\n',
    '/api/a b',
    '/api/é',
    '/api/version?x=#fragment',
    '/api/version?x=\n',
    '/api/version?x=\0',
    '/api/version?x=%g0',
    // Security review #14: an encoded unreserved character is a second spelling of a route, and bytes
    // that are not UTF-8 name no route at all.
    '/api/%73tream',
    '/api/%73tream?x=1',
    '/api/auth/%6dethods',
    '/api/issues/%41',
    '/api/issues/a%30',
    '/api/issues/a%2eb',
    '/api/issues/a%2Db',
    '/api/issues/a%5fb',
    '/api/issues/a%7Eb',
    '/api/issues/%ff',
    '/api/issues/%C3',
    '/api/issues/%C3%28',
  ];
  it.each(refused)('refuses %j', (path) => expect(() => validateTunnelPath(path)).toThrow('route_not_allowed'));

  const allowed = [
    '/api/version',
    '/api/projects?q=%E4%B8%AD%E6%96%87',
    '/api/issues/a.b/items',
    '/api/version?url=https://evil/a/../b',
    '/api/stream?sessions=a,b',
    // Characters encodeURIComponent encodes stay encoded; an encoded unreserved one in the query is data.
    '/api/issues/%C3%A9',
    '/api/issues/a%20b%40c%2Bd%3Fe%3Af',
    '/api/projects?q=%7E%41',
  ];
  it.each(allowed)('accepts %j', (path) => expect(() => validateTunnelPath(path)).not.toThrow());

  it('returns the route the path names, decoded the way the router decodes it', () => {
    expect(validateTunnelPath('/api/issues/%C3%A9/items?q=%41')).toBe('/api/issues/é/items');
    expect(validateTunnelPath('/api/stream?sessionId=a')).toBe('/api/stream');
  });
});

describe('one spelling per route (security review #14)', () => {
  function channel(app: Hono) {
    const sent: { kind: string; id?: number; code?: string }[] = [];
    const warnings: unknown[] = [];
    const tunnel = new HttpTunnel({
      versions: { apiVersion: API_VERSION, tunnelVersion: TUNNEL_VERSION, dispatcherProtocolVersion: 1, build: 'test' },
      dispatch: createTunnelDispatch((r) => app.fetch(r), origin),
      context: context(),
      send: (metadata) => void sent.push(metadata),
      close: () => {},
      logger: { info() {}, warn: (...args: unknown[]) => void warnings.push(args), error() {} },
    });
    let id = 0;
    const open = (path: string) => {
      id++;
      tunnel.receive({ ...request, id, path });
      tunnel.receive({ kind: 'end', id, direction: 'request' });
      return id;
    };
    return { tunnel, sent, warnings, open };
  }

  it('an encoded alias of /api/stream cannot open a third push channel on a tunnel', async () => {
    const app = new Hono();
    let opened = 0;
    app.get('/api/stream', () => {
      opened++;
      return new Response(new ReadableStream({ pull() {} }, { highWaterMark: 0 }), {
        headers: { 'content-type': 'text/event-stream' },
      });
    });
    const { tunnel, sent, open } = channel(app);
    for (let n = 0; n < 3; n++) open('/api/stream');
    const aliases = Array.from({ length: 10 }, () => open('/api/%73tream'));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(opened).toBe(2);
    expect(sent.filter((m) => m.kind === 'error')).toEqual([
      { kind: 'error', id: 3, code: 'request_limit' },
      ...aliases.map((id) => ({ kind: 'error', id, code: 'route_not_allowed' })),
    ]);
    expect(tunnel.size).toBe(2);
    tunnel.close();
  });

  it('bytes that are not UTF-8 are route_not_allowed, not an internal error the host logs', async () => {
    const app = new Hono();
    let reached = 0;
    app.get('/api/issues/:id', (c) => {
      reached++;
      return c.text(c.req.param('id'));
    });
    const { tunnel, sent, warnings, open } = channel(app);
    const id = open('/api/issues/%ff');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(sent).toEqual([{ kind: 'error', id, code: 'route_not_allowed' }]);
    expect(warnings).toEqual([]);
    expect(reached).toBe(0);
    tunnel.close();
  });
});

describe('dispatch headers and trusted context', () => {
  it('query URLs are data; origin, versions and context come from the channel, never from device headers', async () => {
    let observed: Request | undefined;
    const ctx = context();
    const dispatch = createTunnelDispatch(async (raw) => {
      observed = raw;
      expect(tunnelContextOf(raw)).toBe(ctx);
      return new Response('ok', {
        headers: {
          location: 'https://evil',
          'x-custom': 'no',
          'set-cookie': 'vibench_session=x; Path=/',
          'content-type': 'text/plain',
          'access-control-allow-origin': '*',
          refresh: '0;url=https://evil',
        },
      });
    }, origin);
    const response = await dispatch(
      {
        ...request,
        path: '/api/version?url=https://evil/a/../b',
        headers: [
          ['x-vibench-ingress', 'local'],
          ['origin', 'https://evil'],
          ['host', 'evil'],
          ['referer', 'https://evil'],
          ['forwarded', 'for=1'],
          ['x-forwarded-for', '127.0.0.1'],
          ['sec-fetch-site', 'same-origin'],
          ['connection', 'upgrade'],
          ['x-vibench-api-version', '999'],
          ['cookie', 'other=secret; vibench_session=yes'],
          ['cookie', 'vibench_preauth_login=two'],
          ['range', 'bytes=0-2'],
          ['accept', 'text/plain'],
        ],
      },
      undefined,
      new AbortController().signal,
      ctx,
    );
    const headers = Object.fromEntries(observed!.headers);
    expect(headers).toEqual({
      origin,
      cookie: 'vibench_session=yes; vibench_preauth_login=two',
      range: 'bytes=0-2',
      accept: 'text/plain',
      'x-vibench-api-version': String(API_VERSION),
      'x-vibench-tunnel-version': String(TUNNEL_VERSION),
    });
    expect(new URL(observed!.url).search).toBe('?url=https://evil/a/../b');
    expect([...response.headers.keys()].sort()).toEqual(['content-type', 'set-cookie']);
    expect(
      tunnelContextOf(new Request('http://localhost/api/version', { headers: { 'x-vibench-ingress': 'tunnel' } })),
    ).toBeUndefined();
  });

  it('redirects, compressed bodies and compressed uploads are refused', async () => {
    for (const response of [
      new Response(null, { status: 302, headers: { location: 'https://evil' } }),
      new Response(null, { status: 307 }),
      new Response('x', { headers: { 'content-encoding': 'gzip' } }),
    ]) {
      const dispatch = createTunnelDispatch(async () => response, origin);
      await expect(dispatch(request, undefined, new AbortController().signal, context())).rejects.toThrow(
        'route_not_allowed',
      );
    }
    let called = 0;
    const dispatch = createTunnelDispatch(async () => {
      called++;
      return new Response();
    }, origin);
    await expect(
      dispatch(
        { ...request, method: 'POST', headers: [['content-encoding', 'gzip']] },
        undefined,
        new AbortController().signal,
        context(),
      ),
    ).rejects.toThrow('route_not_allowed');
    await expect(
      dispatch({ ...request, path: '/api/auth/login' }, undefined, new AbortController().signal, context()),
    ).rejects.toThrow();
    expect(called).toBe(0);
  });
});

async function passkeyDevice(server: TestServer, authenticator = new SoftAuthenticator()) {
  const token = tokenOf((await server.api.post('/api/passkey-links')).body.url);
  const device = new TunnelClient(server);
  const options = await device.json('POST', '/api/auth/passkey/register/options', { token });
  expect(options.status).toBe(200);
  expect(device.auth.authenticated).toBe(false);
  const registered = await device.json('POST', '/api/auth/passkey/register', {
    token,
    name: 'phone',
    response: authenticator.register(options.body),
  });
  expect(registered.status, JSON.stringify(registered.body)).toBe(200);
  return { device, authenticator };
}

function count(server: TestServer, table: string): number {
  return Number(server.runtime.db.$client.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()?.n);
}

describe('the real API behind a device channel', () => {
  it('anonymous: only version, methods and the passkey bootstrap; methods report a device channel', async () => {
    const server = await hostedServer({ webOrigin: origin });
    const device = new TunnelClient(server);
    expect((await device.request('GET', '/api/version')).status).toBe(200);
    expect((await device.json('GET', '/api/auth/methods')).body).toMatchObject({
      ingress: 'tunnel',
      password: false,
      passkey: true,
    });
    for (const path of ['/api/projects', '/api/auth/me', '/api/passkeys', '/api/relay/status', '/api/stream'])
      expect((await device.request('GET', path)).status).toBe(401);
    expect((await device.request('POST', '/api/passkey-links')).status).toBe(401);
    expect(device.bound).toBe(0);
  });

  it('never tells a device channel whether the host has an account', async () => {
    const server = await hostedServer({ webOrigin: origin });
    const device = new TunnelClient(server);
    const reported = async () => (await device.json('GET', '/api/auth/methods')).body.accountMissing;
    expect(await reported()).toBe(false);
    server.runtime.db.$client.exec('DELETE FROM users');
    expect(await reported()).toBe(false);
  });

  it('a password login cookie is refused before renewal or expiry writes, and never binds the channel', async () => {
    const server = await hostedServer({ webOrigin: origin });
    server.clock.advance(2 * 3600000);
    const token = server.api.cookie!.split('=')[1]!;
    const before = server.runtime.auth.debugDump();
    const device = new TunnelClient(server);
    device.cookies.set('vibench_session', token);
    expect((await device.request('GET', '/api/projects')).status).toBe(401);
    expect(server.runtime.auth.debugDump()).toEqual(before);
    expect(device.bound).toBe(0);
    expect(server.runtime.auth.authenticate(token, { local: true })?.renewed).toBe(true);
  });

  it('versions come from the frame; a mismatch or a conflicting query is refused before any side effect', async () => {
    const server = await hostedServer({ webOrigin: origin });
    const device = new TunnelClient(server);
    const links = count(server, 'passkey_links');
    expect(
      (
        await device.request('GET', '/api/auth/methods', undefined, [], {
          apiVersion: API_VERSION + 1,
          tunnelVersion: TUNNEL_VERSION,
        })
      ).status,
    ).toBe(409);
    expect(
      (await device.request('POST', `/api/auth/passkey/link?apiVersion=${API_VERSION + 1}`, { token: 'x' })).status,
    ).toBe(400);
    expect(count(server, 'passkey_links')).toBe(links);
  });

  it('passkey registration binds the channel once; a second login on it is refused before verification', async () => {
    const server = await hostedServer({ webOrigin: origin });
    const { device, authenticator } = await passkeyDevice(server);
    expect(device.bound).toBe(1);
    expect(device.auth.loginHash).toMatch(/.+/);
    expect((await device.request('GET', '/api/projects')).status).toBe(200);
    const passkeys = count(server, 'passkeys');
    const logins = count(server, 'logins');
    const options = await device.json('POST', '/api/auth/passkey/login/options');
    const second = await device.json(
      'POST',
      '/api/auth/passkey/login',
      authenticator.login({ challenge: options.body.challenge, counter: 1 }),
    );
    expect(second).toMatchObject({ status: 401, body: { error: { code: 'unauthorized' } } });
    expect(count(server, 'logins')).toBe(logins);
    expect(count(server, 'passkeys')).toBe(passkeys);
    expect(device.bound).toBe(1);
  });

  it('another login’s cookie on a bound channel is refused without renewing it', async () => {
    const server = await hostedServer({ webOrigin: origin });
    const first = await passkeyDevice(server);
    const other = await passkeyDevice(server);
    first.device.cookies.set('vibench_session', other.device.cookies.get('vibench_session')!);
    server.clock.advance(2 * 3600000);
    const before = server.runtime.auth.debugDump();
    expect((await first.device.request('GET', '/api/projects')).status).toBe(401);
    expect(server.runtime.auth.debugDump()).toEqual(before);
  });

  it('a full authenticated pool refuses a new login before verifying it', async () => {
    const server = await hostedServer({ webOrigin: origin });
    const authenticator = new SoftAuthenticator();
    await passkeyDevice(server, authenticator);
    const device = new TunnelClient(server);
    device.room = false;
    const logins = count(server, 'logins');
    const options = await device.json('POST', '/api/auth/passkey/login/options');
    expect(
      (
        await device.json(
          'POST',
          '/api/auth/passkey/login',
          authenticator.login({ challenge: options.body.challenge, counter: 1 }),
        )
      ).status,
    ).toBe(401);
    expect(count(server, 'logins')).toBe(logins);
  });

  it('logout returns a complete 204, deletes the login and marks the channel for closing', async () => {
    const server = await hostedServer({ webOrigin: origin });
    const { device } = await passkeyDevice(server);
    const response = await device.request('POST', '/api/auth/logout');
    expect(response.status).toBe(204);
    expect(device.auth.loggedOutAt).toBeTypeOf('number');
    expect(device.auth.canLogin()).toBe(false);
    expect((await device.request('GET', '/api/projects')).status).toBe(401);
  });

  it('a tunnel SSE stream starts with ready, holds budget, and closes when its login is revoked', async () => {
    const server = await hostedServer({ webOrigin: origin });
    const { device } = await passkeyDevice(server);
    const response = await device.request('GET', '/api/stream');
    expect(response.headers.get('content-type')).toBe('text/event-stream');
    const reader = response.body!.getReader();
    expect(new TextDecoder().decode((await reader.read()).value)).toMatch(/^data: \{"type":"ready","versions":/);
    expect(device.budget.bytes).toBe(1024 * 1024);
    server.runtime.tunnel.streams.closeByLogin(device.auth.loginHash!);
    await expect(reader.read()).rejects.toThrow('stream_closed');
    expect(device.budget.bytes).toBe(0);
  });
});
