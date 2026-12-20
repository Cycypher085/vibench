import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import fc from 'fast-check';
import { WebSocketServer, type WebSocket } from 'ws-npm';
import { afterEach, expect, it, vi } from '@vibench/test-kit';
import { RELAY_PROTOCOL, RELAY_SUBPROTOCOL } from '@vibench/connection/relay';
import { loadConfig } from '../src/config.ts';
import { HostRelay } from '../src/relay/host.ts';
import { relayCommand } from '../src/relay/management.ts';
import { DEFAULT_RELAY_URL } from '../src/relay/state.ts';
import { removeAfter, SECRET, startTestServer } from './support/harness.ts';
import { HOST_ID, runCli, UNREACHABLE_RELAY } from './support/host.ts';

const code = 'ri_' + 'i'.repeat(43);
const credential = 'rc_' + 'c'.repeat(43);
const path = '/api/relay/join';
const joined = { kind: 'joined', hostId: HOST_ID, credential, joinedAt: '2026-12-19T00:00:00.000Z' };
const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  for (const close of cleanup.splice(0)) await close();
});

// Intercept only the destination at the command boundary. The real queue, socket, WS and disk run locally.
async function fixture(reply: (socket: WebSocket, dir: string) => void = (ws) => ws.send(JSON.stringify(joined))) {
  const dir = removeAfter(mkdtempSync(join(tmpdir(), 'wj-')));
  const webDist = join(dir, 'web');
  mkdirSync(webDist);
  writeFileSync(join(webDist, 'index.html'), 'Web');
  const relay = new WebSocketServer({ port: 0, host: '127.0.0.1', handleProtocols: () => RELAY_SUBPROTOCOL });
  await once(relay, 'listening');
  const url = 'ws://127.0.0.1:' + (relay.address() as AddressInfo).port + '/ws';
  const joins: unknown[] = [];
  relay.on('connection', (ws) =>
    ws.on('message', (data) => {
      const message = JSON.parse(data.toString());
      if (message.kind === 'join') {
        joins.push(message);
        reply(ws, dir);
      }
      if (message.kind === 'host')
        ws.send(JSON.stringify({ kind: 'host_ready', generation: 'g'.repeat(22), heartbeatMs: 20000 }));
    }),
  );
  const commands: unknown[] = [];
  const queued = Promise.withResolvers<void>();
  const command = HostRelay.prototype.command;
  let destination = url;
  vi.spyOn(HostRelay.prototype, 'command').mockImplementation(function (this: HostRelay, input: unknown) {
    const value = input as { command: string; url?: string };
    if (value.command !== 'join') return command.call(this, input);
    commands.push(input);
    if (commands.length === 2) queued.resolve();
    return command.call(this, { ...value, url: destination });
  });
  const logs: unknown[] = [];
  const log = (...args: unknown[]) => {
    logs.push(args);
  };
  const config = loadConfig({ VIBENCH_DISPATCHER_SECRET: SECRET, VIBENCH_PORTLESS_NAME: 'my-mac' });
  const server = await startTestServer(
    {
      relayStateDir: dir,
      webDist,
      webPort: 0,
      deviceBind: '127.0.0.1',
      devicePort: 0,
      portlessName: config.portlessName,
      webOrigin: 'https://app.vibench.dev',
    },
    undefined,
    { logger: { info: log, warn: log, error: log } },
  );
  cleanup.push(async () => {
    await server.close();
    for (const ws of relay.clients) ws.terminate();
    await new Promise<void>((resolve) => relay.close(() => resolve()));
  });
  const web = 'http://127.0.0.1:' + (server.runtime.webServer!.address() as AddressInfo).port;
  const device = 'http://127.0.0.1:' + (server.runtime.deviceServer!.address() as AddressInfo).port;
  const headers = {
    ...server.api.headers(),
    'content-type': 'application/json',
    origin: web,
    'sec-fetch-site': 'same-origin',
  };
  async function post(body: unknown = { code }, overrides: Record<string, string> = {}, base = web, suffix = '') {
    const response = await fetch(base + path + suffix, {
      method: 'POST',
      headers: { ...headers, ...overrides },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
    if (base !== device) expect(response.headers.get('cache-control')).toBe('no-store');
    const text = await response.text();
    expect(text + JSON.stringify(logs)).not.toMatch(new RegExp(code + '|' + credential));
    return { status: response.status, body: text ? JSON.parse(text) : null };
  }
  server.clock.freeze();
  return {
    post,
    server,
    dir,
    device,
    web,
    joins,
    commands,
    url,
    queued,
    offline() {
      destination = UNREACHABLE_RELAY;
    },
  };
}

it('安装版 Web 只向官方中转提交一次，返回 status 视图，后续加入不替换登记', async () => {
  const { post, joins, commands, dir, server, web } = await fixture();
  // The installed launcher's unversioned loopback health probe needs the node-server bindings.
  expect((await fetch(web + '/api/auth/me')).status).toBe(401);
  const result = await post();
  expect(result.status).toBe(200);
  expect(result.body).toEqual({
    ...(await server.api.get('/api/relay/status')).body,
    connection: result.body.connection,
  });
  expect(result.body).toMatchObject({
    membership: 'joined',
    host: { id: HOST_ID },
    enabled: true,
    pairing: { available: true },
  });
  expect(commands).toEqual([{ command: 'join', url: DEFAULT_RELAY_URL, invite: code }]);
  expect(DEFAULT_RELAY_URL).toBe('wss://relay.vibench.dev/ws');
  expect(joins).toEqual([{ kind: 'join', relayProtocol: RELAY_PROTOCOL, invite: code }]);
  const file = join(dir, 'registration.json');
  const saved = readFileSync(file, 'utf8');
  expect(await post()).toMatchObject(failure(409, 'already_joined'));
  expect(readFileSync(file, 'utf8')).toBe(saved);
  expect(joins).toHaveLength(1);
});

function failure(status: number, code: string) {
  return { status, body: { error: { code, message: expect.any(String) } } };
}

it('只允许登录后的 Web 入口、实际 Host 和精确同源，不能靠转发头、会话或混合凭据冒充', async () => {
  const { post, server, device, web, commands } = await fixture();
  expect(await post(undefined, { cookie: '' })).toMatchObject(failure(401, 'unauthorized'));
  expect(await post(undefined, {}, device)).toEqual({ status: 404, body: null });
  const forged = { 'x-vibench-ingress': 'web', 'x-forwarded-host': new URL(web).host, 'x-forwarded-proto': 'http' };
  expect(await post(undefined, { ...forged, host: new URL(web).host }, server.url)).toMatchObject(
    failure(403, 'relay_join_forbidden'),
  );
  for (const headers of [
    { origin: '' },
    { origin: 'null' },
    { origin: web + '/' },
    { origin: server.url },
    { origin: 'https://app.vibench.dev' },
    { origin: 'https://my-mac.localhost' },
    { host: 'evil.localhost', origin: 'https://evil.localhost', ...forged },
    { host: 'my-mac.localhost', origin: 'http://my-mac.localhost' },
    { host: 'evil.example' },
    { 'sec-fetch-site': 'cross-site' },
    { 'sec-fetch-site': 'same-site' },
    { authorization: 'Bearer secret' },
    { 'x-vibench-session': 'session' },
  ] as Record<string, string>[])
    expect(await post(undefined, headers)).toMatchObject(failure(403, 'relay_join_forbidden'));
  expect(commands).toHaveLength(0);
  expect(
    (
      await post(undefined, {
        origin: 'https://my-mac.localhost',
        host: 'my-mac.localhost',
        'x-forwarded-proto': 'https',
      })
    ).status,
  ).toBe(200);
});

it('禁止管理命令、地址、查询、格式错误及过大正文，限流按主机计，假时钟释放名额', async () => {
  const { post, commands, server, web } = await fixture();
  for (const body of [{ code, command: 'leave', yes: true }, { code, url: 'ws://localhost/ws' }, { [code]: code }, '{'])
    expect(await post(body)).toMatchObject(failure(400, 'invalid_request'));
  expect(await post(undefined, {}, web, '?code=' + code)).toMatchObject(failure(400, 'invalid_request'));
  server.clock.advance(60000);
  expect(await post({ code: code.repeat(24) })).toMatchObject(failure(413, 'request_too_large'));
  await fc.assert(
    fc.asyncProperty(
      fc.integer({ min: 0, max: code.length - 1 }),
      fc.constantFrom('', '+', ' ', '中', 'aa'),
      async (i, replacement) => {
        server.clock.advance(60000);
        expect(await post({ code: code.slice(0, i) + replacement + code.slice(i + 1) })).toMatchObject(
          failure(400, 'invite_invalid'),
        );
      },
    ),
    { seed: 20261219, numRuns: 24 },
  );
  server.clock.advance(60000);
  for (let i = 0; i < 5; i++) expect(await post({ code: 'bad' })).toMatchObject(failure(400, 'invite_invalid'));
  expect(await post()).toMatchObject(failure(429, 'rate_limited'));
  expect(commands).toHaveLength(0);
  server.clock.advance(60000);
  expect((await post()).status).toBe(200);
});

it.each(['write-probe', 'registration.json'])('发送前 %s 不可用，不消耗准入码、不覆盖旧登记', async (name) => {
  const { post, dir, joins } = await fixture();
  const file = join(dir, name);
  if (name === 'write-probe') mkdirSync(file);
  else writeFileSync(file, '{broken', { mode: 0o600 });
  expect(await post()).toMatchObject(failure(503, 'relay_state_error'));
  expect(joins).toHaveLength(0);
  if (name === 'registration.json') expect(readFileSync(file, 'utf8')).toBe('{broken');
});

it('CLI 自建中转与网页同时加入，只有队首兑换并保存', async () => {
  const received = Promise.withResolvers<WebSocket>();
  const { post, dir, joins, url, queued } = await fixture((ws) => received.resolve(ws));
  const cli = relayCommand(dir, { command: 'join', invite: code, url });
  const ws = await received.promise;
  const web = post();
  const winner = await Promise.race([
    queued.promise.then(() => 'queued'),
    web.then(
      () => 'web',
      () => 'error',
    ),
  ]);
  ws.send(JSON.stringify(joined));
  expect(await cli).toMatchObject({ membership: 'joined', relayUrl: url });
  expect(winner).toBe('queued');
  expect(await web).toMatchObject(failure(409, 'already_joined'));
  expect(joins).toHaveLength(1);
});

it('只透出固定错误，格式无效、失效、已用和已撤销各有区别，断网未发出', async () => {
  let error = '';
  const { post, joins, server, offline } = await fixture((ws) =>
    ws.send(JSON.stringify({ kind: 'error', code: error })),
  );
  for (const [name, status] of [
    ['invite_invalid', 400],
    ['invite_expired', 410],
    ['invite_used', 409],
    ['invite_revoked', 410],
    ['rate_limited', 429],
  ] as const) {
    error = name;
    expect(await post()).toMatchObject(failure(status, name));
  }
  server.clock.advance(60000);
  error = code;
  expect(await post()).toMatchObject(failure(502, 'join_unknown'));
  offline();
  expect(await post()).toMatchObject(failure(503, 'relay_unreachable'));
  expect(joins).toHaveLength(6);
});

it.each(['lost', 'disk'])('%s 发出后丢回包或写盘失败均不确定，不能自动重试', async (mode) => {
  const { post, joins, server } = await fixture((ws, dir) => {
    if (mode === 'lost') return ws.terminate();
    mkdirSync(join(dir, 'registration.json'));
    ws.send(JSON.stringify(joined));
  });
  expect(await post()).toMatchObject(failure(502, 'join_unknown'));
  expect((await server.api.get('/api/relay/status')).body.membership).toBe('unjoined');
  expect(joins).toHaveLength(1);
});

it('内部 CLI 的不确定结果提示先查本机状态，不回显准入码', async () => {
  const { dir, url } = await fixture((ws) => ws.terminate());
  const result = await runCli(
    'relay.ts',
    ['join', '--invite-stdin', '--url', url],
    { VIBENCH_RELAY_STATE_DIR: dir },
    code,
  );
  expect(result.code).toBe(1);
  expect(result.stderr).toContain('join_unknown');
  expect(result.stderr).toContain('vibench relay status');
  expect(result.stderr + result.stdout).not.toContain(code);
});
