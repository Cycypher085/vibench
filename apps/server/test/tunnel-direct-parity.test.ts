import { once } from 'node:events';
import { gunzipSync } from 'node:zlib';
import { ChannelAuth, createTunnelDispatch } from '../src/relay/ingress.ts';
import type { AddressInfo } from 'node:net';
import { WebSocket, WebSocketServer } from 'ws-npm';
import { RELAY_SUBPROTOCOL } from '@vibench/connection/relay';
import { expect, it } from '@vibench/test-kit';
import { serverVersions } from '../src/http/version.ts';
import { RelayData } from '../src/relay/data.ts';
import { DirectEntry } from '../src/relay/direct.ts';
import { loadNoiseIdentity } from '../src/relay/identity.ts';
import { readRegistration } from '../src/relay/state.ts';
import { joinedHost } from './support/host.ts';
import { ORIGIN, PASSKEY, hostedServer, registerDevice } from './support/passkeys.ts';
import { noiseDevice } from './support/noise-device.ts';

it('隧道只压缩协商过的读取，线上更小，解压后逐字节等同直接读取', async () => {
  const context = new ChannelAuth('test', { hasRoom: () => true, bound() {}, close() {} });
  const path = '/api/coordinators/crd_1?have=x';
  const json = 'application/json; charset=UTF-8';
  const data = JSON.stringify('界'.repeat(2048));
  async function check(
    route: string,
    compressed: boolean,
    text = data,
    type = json,
    method: 'GET' | 'POST' = 'GET',
    status = 200,
    accept = true,
    length = true,
  ) {
    const direct = () =>
      new Response(text, {
        status,
        headers: {
          'content-type': type,
          ...(length ? { 'content-length': String(Buffer.byteLength(text)) } : {}),
        },
      });
    const dispatch = createTunnelDispatch((req) => {
      expect(req.headers.has('accept-encoding')).toBe(false);
      return direct();
    }, ORIGIN);
    const result = await dispatch(
      {
        kind: 'request',
        method,
        path: route,
        apiVersion: 1,
        tunnelVersion: 1,
        id: 1,
        headers: accept ? [['Accept-Encoding', 'gzip']] : [],
      },
      undefined,
      new AbortController().signal,
      context,
    );
    expect(result.headers.get('content-encoding')).toBe(compressed ? 'gzip' : null);
    const wire = Buffer.from(await result.arrayBuffer());
    const original = Buffer.from(await direct().arrayBuffer());
    if (compressed) {
      expect(result.headers.has('content-length')).toBe(false);
      expect(wire.length).toBeLessThan(original.length);
    }
    expect((compressed ? gunzipSync(wire) : wire).equals(original)).toBe(true);
  }
  await check(path, true);
  await check(path, false, data, json, 'GET', 200, false);
  await check(path, false, data, json, 'POST');
  await check(path, false, data, json, 'GET', 400);
  await check('/api/stream', false, data, 'text/event-stream');
  await check(path, false, data, 'text/plain');
  for (const route of [
    '/api/projects',
    '/api/projects/prj_x/issues/refs',
    '/api/deck/issues',
    '/api/sessions/as_x/items',
    '/api/issues/iss_x',
    '/api/issues/iss_x/items/ii_x/versions/1',
  ])
    await check(route, true);
  for (const route of ['/api/auth/me', '/api/passkeys', '/api/issues/iss_x/files/f', '/api/coordinators/crd_1/new', '/api/projects/prj_x/refs'])
    await check(route, false);
  let seed = 84;
  for (let i = 0; i < 16; i++) {
    seed = Math.imul(seed, 1664525) + 1013904223;
    const size = i < 2 ? 1023 + i : 950 + ((seed >>> 0) % 150);
    await check(path, size >= 1024, JSON.stringify('a'.repeat(size - 2)), json, 'GET', 200, true, false);
  }
});

it('取消等待压缩的 JSON 时终止读取', async () => {
  const abort = new AbortController();
  const started = Promise.withResolvers<void>();
  let cancelled = false;
  const dispatch = createTunnelDispatch(
    () =>
      new Response(
        new ReadableStream<Uint8Array>({
          pull() {
            started.resolve();
          },
          cancel() {
            cancelled = true;
          },
        }),
        { headers: { 'content-type': 'application/json' } },
      ),
    ORIGIN,
  );
  const pending = dispatch(
    {
      kind: 'request',
      method: 'GET',
      path: '/api/projects',
      id: 1,
      apiVersion: 1,
      tunnelVersion: 1,
      headers: [['accept-encoding', 'gzip']],
    },
    undefined,
    abort.signal,
    new ChannelAuth('test', { hasRoom: () => true, bound() {}, close() {} }),
  );
  await started.promise;
  abort.abort();
  await expect(pending).rejects.toThrow();
  expect(cancelled).toBe(true);
});

it('中转与直连逐条返回相同的版本、登录、读写、SSE 和登出结果；撤销同时结束两条通道', async () => {
  const dir = joinedHost();
  const server = await hostedServer({ relayStateDir: dir });
  server.clock.freeze();
  const { authenticator } = await registerDevice(server);
  const { id } = (await server.api.get('/api/passkeys')).body.passkeys[0];
  const identity = loadNoiseIdentity(dir, { create: false });
  const versions = serverVersions(server.runtime.config);
  const options = { ...server.runtime.tunnel, privateKey: identity.privateKey, versions };
  const relay = new RelayData(options);
  const direct = new DirectEntry(options, ORIGIN);
  const mount = '/vibench/hhhhhhhh';
  const outer = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  await once(outer, 'listening');
  const relayUrl = 'ws://127.0.0.1:' + (outer.address() as AddressInfo).port + '/ws';
  const registration = { ...readRegistration(dir)!, relayUrl };
  const devices: Awaited<ReturnType<typeof noiseDevice>>[] = [];
  let serial = 0;
  try {
    const port = await direct.start(0, mount);
    async function connect(path: 'relay' | 'direct', source?: string) {
      let socket: WebSocket;
      if (path === 'relay') {
        const accepted = once(outer, 'connection');
        const incoming = {
          generation: 'g'.repeat(22),
          connectionId: String(++serial).padStart(22, '0'),
          attachToken: 't'.repeat(43),
        };
        relay.accept(registration, incoming, () => {});
        [socket] = (await accepted) as [WebSocket];
        expect(socket.protocol).toBe(RELAY_SUBPROTOCOL);
        const [attach] = await once(socket, 'message');
        expect(JSON.parse(attach.toString())).toMatchObject({ kind: 'attach', ...incoming });
        socket.send(JSON.stringify({ kind: 'paired', connectionId: incoming.connectionId, versions }));
      } else {
        socket = new WebSocket('ws://127.0.0.1:' + port + mount, 'vibench-direct.v1', {
          origin: ORIGIN, headers: source ? { 'X-Forwarded-For': source } : {},
        });
        await once(socket, 'open');
        expect(socket.protocol).toBe('vibench-direct.v1');
      }
      const device = await noiseDevice(socket, identity.publicKey, versions);
      devices.push(device);
      return device;
    }
    async function login(device: Awaited<ReturnType<typeof noiseDevice>>) {
      const options = await device.request(PASSKEY + '/login/options', 'POST');
      expect(options).toMatchObject({ status: 200, body: { challenge: expect.any(String) } });
      const result = await device.request(
        PASSKEY + '/login',
        'POST',
        authenticator.login({ challenge: options.body.challenge }),
      );
      expect(result).toMatchObject({ status: 200, body: { user: { username: 'admin' } } });
      return [{ ...options, body: { ...options.body, challenge: '<challenge>' } }, result];
    }
    async function exercise(path: 'relay' | 'direct') {
      const device = await connect(path);
      const version = await device.request('/api/version');
      expect(version).toEqual({ status: 200, body: versions });
      const auth = await login(device);
      const join = await device.request('/api/relay/join', 'POST', { code: 'ri_' + 'x'.repeat(43) });
      expect(join).toMatchObject({ status: 403, body: { error: { code: 'relay_join_forbidden' } } });
      const write = await device.request('/api/passkeys/' + id, 'PATCH', { name: '书房' });
      expect(write).toMatchObject({ status: 200, body: { passkey: { id, name: '书房' } } });
      const read = await device.request('/api/passkeys');
      expect(read).toEqual({ status: 200, body: { passkeys: [write.body.passkey] } });
      const stream = await device.request('/api/stream');
      expect(stream).toMatchObject({ status: 200, body: { type: 'ready', versions } });
      const logout = await device.request('/api/auth/logout', 'POST');
      expect(logout).toEqual({ status: 204, body: null });
      device.close();
      await device.closed;
      return [version, ...auth, write, read, stream, logout];
    }
    const reference = await exercise('relay');
    expect(await exercise('direct')).toEqual(reference);

    // Connections without a forwarded address share one anonymous quota.
    for (let i = 0; i < 4; i++) await connect('direct');
    await expect(connect('direct')).rejects.toThrow(/429/);
    const active = [await connect('relay'), await connect('direct', '100.64.0.2')];
    for (const device of active) await login(device);
    expect((await server.api.delete('/api/passkeys/' + id)).status).toBe(204);
    await Promise.all(active.map((device) => device.closed));
  } finally {
    for (const device of devices) device.close();
    relay.close();
    await direct.stop();
    for (const socket of outer.clients) socket.terminate();
    await new Promise<void>((resolve) => outer.close(() => resolve()));
    identity.privateKey.fill(0);
  }
});
