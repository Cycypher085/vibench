import { createECDH, randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { once } from 'node:events';
import { writeFileSync } from 'node:fs';
import { WebSocketServer } from 'ws-npm';
import { RELAY_SUBPROTOCOL } from '@vibench/connection/relay';
import { afterEach, describe, expect, it, vi } from '@vibench/test-kit';
import { API_PASSKEY_VERIFICATION } from '../src/http/api-contract.ts';
import { loadConfig, type Config } from '../src/config.ts';
import type { PushSender } from '../src/domain/push.ts';
import { createRuntime } from '../src/runtime.ts';
import { SECRET, type TestServer } from './support/harness.ts';
import { OTHER_HOST_ID, joinedHost, runCli, stateDir, writeRegistration } from './support/host.ts';
import { HOST_NAME, ORIGIN, PASSKEY, count, hostedServer, loginDevice, registerDevice } from './support/passkeys.ts';
import { SoftAuthenticator } from './support/soft-authenticator.ts';
import { TunnelClient } from './support/tunnel-client.ts';

const MINUTE = 60_000;
const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

function passkeyLogins(server: TestServer): number {
  return count(server, 'logins', 'passkeyId IS NOT NULL');
}

/**
 * The Server started again on the same files. Not startTestServer: it sets the password, which ends
 * every login, and the logins that are left are the point here.
 */
async function restarted(overrides: Partial<Config>): Promise<TestServer> {
  const config = { ...loadConfig({ VIBENCH_DISPATCHER_SECRET: SECRET }), host: '127.0.0.1', port: 0, webOrigin: ORIGIN, hostName: HOST_NAME, ...overrides };
  const runtime = createRuntime(config, { logger: { info() {}, warn() {}, error() {} } });
  await runtime.listen();
  let closing: Promise<void> | undefined;
  const close = () => (closing ??= runtime.close());
  cleanups.push(close);
  return { runtime, close } as TestServer;
}

/** The cookie of a device channel, sent to this Mac's own entrance instead. */
function localWith(server: TestServer, device: TunnelClient) {
  const client = server.anonymous();
  client.cookie = `vibench_session=${device.cookies.get('vibench_session')}`;
  return client;
}

/** A fresh user verification for the login of this channel, with the key it logged in with. */
async function verify(device: TunnelClient, authenticator: SoftAuthenticator, counter: number, override = {}) {
  const options = await device.json('POST', `${PASSKEY}/verify/options`);
  expect(options.status, JSON.stringify(options.body)).toBe(200);
  return device.json(
    'POST',
    `${PASSKEY}/verify`,
    authenticator.login({ challenge: options.body.challenge, counter, ...override }),
  );
}

describe('本机入口只认密码登录（安全审阅第 12 条）', () => {
  it('通行密钥登录的 cookie 在本机入口当作没登录：401，不续期、不删行；同一 cookie 经设备通道照常', async () => {
    const server = await hostedServer();
    const { device } = await registerDevice(server);
    server.clock.advance(2 * HOUR);
    const before = server.runtime.auth.debugDump();
    const local = localWith(server, device);
    for (const path of ['/api/auth/me', '/api/projects', '/api/passkeys']) {
      const result = await local.get(path);
      expect([path, result.status, result.body.error.code]).toEqual([path, 401, 'unauthorized']);
    }
    expect((await local.post('/api/passkey-links')).status).toBe(401);
    expect(server.runtime.auth.debugDump()).toEqual(before);
    expect((await device.request('GET', '/api/projects')).status).toBe(200);
    // The password login of the same Mac is not affected.
    expect((await server.api.get('/api/auth/me')).status).toBe(200);
  });

  it('Server 启动时撤销不属于当前主机身份的通行密钥登录；密码登录留着', async () => {
    const dir = joinedHost();
    const dbPath = join(stateDir(), 'db.sqlite');
    const first = await hostedServer({ relayStateDir: dir, dbPath });
    await registerDevice(first);
    await loginDevice(first, (await registerDevice(first, undefined, 'second')).authenticator);
    expect(passkeyLogins(first)).toBe(3);
    await first.close();
    // Changed while the Server was stopped, e.g. a backup of the state directory put back.
    writeRegistration(dir, { hostId: OTHER_HOST_ID });
    const server = await restarted({ relayStateDir: dir, dbPath });
    // Already gone when the Server listens.
    expect(passkeyLogins(server)).toBe(0);
    expect(count(server, 'logins', 'passkeyId IS NULL')).toBe(1);
    expect(count(server, 'passkeys')).toBe(2);
  });

  it('启动时当前身份的通行密钥登录留着；换了 web origin（RP）的撤销', async () => {
    const dir = joinedHost();
    const dbPath = join(stateDir(), 'db.sqlite');
    const first = await hostedServer({ relayStateDir: dir, dbPath });
    const { device } = await registerDevice(first);
    const cookie = device.cookies.get('vibench_session')!;
    await first.close();
    const same = await restarted({ relayStateDir: dir, dbPath });
    expect(passkeyLogins(same)).toBe(1);
    const again = new TunnelClient(same);
    again.cookies.set('vibench_session', cookie);
    expect((await again.request('GET', '/api/projects')).status).toBe(200);
    await same.close();
    const moved = await restarted({ relayStateDir: dir, dbPath, webOrigin: 'https://app.vibench.dev' });
    expect(passkeyLogins(moved)).toBe(0);
    expect(count(moved, 'logins', 'passkeyId IS NULL')).toBe(1);
  });

  it('主机状态读不出（注册文件坏了）时启动不撤销：不知道当前身份', async () => {
    const dir = joinedHost();
    const dbPath = join(stateDir(), 'db.sqlite');
    const first = await hostedServer({ relayStateDir: dir, dbPath });
    await registerDevice(first);
    await first.close();
    writeFileSync(join(dir, 'registration.json'), '{ damaged', { mode: 0o600 });
    const server = await restarted({ relayStateDir: dir, dbPath });
    expect(passkeyLogins(server)).toBe(1);
  });

  it('离线 leave：命令行带着 VIBENCH_DB_PATH 时当场删掉全部通行密钥登录，密码登录留着', async () => {
    const dir = joinedHost();
    const dbPath = join(stateDir(), 'db.sqlite');
    const first = await hostedServer({ relayStateDir: dir, dbPath });
    await registerDevice(first);
    await first.close();
    const result = await runCli('relay.ts', ['leave', '--yes'], {
      VIBENCH_RELAY_STATE_DIR: dir,
      VIBENCH_DB_PATH: dbPath,
    });
    expect(result.code, result.stderr).toBe(0);
    const db = new DatabaseSync(dbPath);
    expect(db.prepare('SELECT COUNT(*) AS n FROM logins WHERE passkeyId IS NOT NULL').get()?.n).toBe(0);
    expect(db.prepare('SELECT COUNT(*) AS n FROM logins WHERE passkeyId IS NULL').get()?.n).toBe(1);
    expect(db.prepare('SELECT COUNT(*) AS n FROM passkeys').get()?.n).toBe(1);
    db.close();
  });

  it('离线 join 同样当场删掉；没有 VIBENCH_DB_PATH 时照常 leave，说明留到 Server 下次启动', async () => {
    const relay = await fakeRelay();
    const dir = joinedHost();
    const dbPath = join(stateDir(), 'db.sqlite');
    const first = await hostedServer({ relayStateDir: dir, dbPath });
    await registerDevice(first);
    await first.close();
    const left = await runCli('relay.ts', ['leave', '--yes'], { VIBENCH_RELAY_STATE_DIR: dir });
    expect(left.code, left.stderr).toBe(0);
    expect(left.stderr).toContain('Server 下次启动');
    const db = new DatabaseSync(dbPath);
    expect(db.prepare('SELECT COUNT(*) AS n FROM logins WHERE passkeyId IS NOT NULL').get()?.n).toBe(1);
    db.close();
    const joined = await runCli(
      'relay.ts',
      ['join', '--url', relay.url, '--invite-stdin'],
      { VIBENCH_RELAY_STATE_DIR: dir, VIBENCH_DB_PATH: dbPath },
      relay.invite + '\n',
    );
    expect(joined.code, joined.stderr).toBe(0);
    const after = new DatabaseSync(dbPath);
    expect(after.prepare('SELECT COUNT(*) AS n FROM logins WHERE passkeyId IS NOT NULL').get()?.n).toBe(0);
    expect(after.prepare('SELECT COUNT(*) AS n FROM logins WHERE passkeyId IS NULL').get()?.n).toBe(1);
    after.close();
  });
});

describe('通行密钥登录 30 天，使用时续期；密码登录不变（B-O1）', () => {
  it('通行密钥登录的 cookie 和库里的到期都是 30 天；密码登录仍按 loginTtlMs', async () => {
    const server = await hostedServer();
    expect(server.runtime.config.passkeyLoginTtlMs).toBe(30 * DAY);
    const device = new TunnelClient(server);
    const authenticator = new SoftAuthenticator();
    const { device: registered } = await registerDevice(server, authenticator);
    const row = server.runtime.db.$client
      .prepare('SELECT createdAt, expiresAt FROM logins WHERE passkeyId IS NOT NULL')
      .get()!;
    expect(Date.parse(String(row.expiresAt)) - Date.parse(String(row.createdAt))).toBe(30 * DAY);
    expect((await registered.request('POST', '/api/auth/logout')).status).toBe(204);
    const response = await device.request('POST', `${PASSKEY}/login/options`);
    expect(response.status).toBe(200);
    const options = (await response.json()) as { challenge: string };
    const result = await device.request(
      'POST',
      `${PASSKEY}/login`,
      authenticator.login({ challenge: options.challenge, counter: 1 }),
    );
    expect(result.status).toBe(200);
    const cookie = result.headers.getSetCookie().find((one) => one.startsWith('vibench_session='))!;
    expect(cookie).toContain(`Max-Age=${30 * 24 * 60 * 60}`);
    const local = await server.anonymous().login();
    expect(local.headers.getSetCookie().find((one) => one.startsWith('vibench_session='))).toContain(
      `Max-Age=${server.runtime.config.loginTtlMs / 1000}`,
    );
  });

  it('使用时续期 30 天（最多每小时写一次），续期的 cookie 也是 30 天；闲置满 30 天到期、通道关闭', async () => {
    const server = await hostedServer();
    const { device } = await registerDevice(server);
    server.clock.advance(20 * DAY);
    const renewed = await device.request('GET', '/api/projects');
    expect(renewed.status).toBe(200);
    expect(renewed.headers.getSetCookie().find((one) => one.startsWith('vibench_session='))).toContain(
      `Max-Age=${30 * 24 * 60 * 60}`,
    );
    server.clock.advance(30 * DAY - HOUR);
    server.runtime.tunnel.streams.sweep();
    expect(device.closed).toBe(0);
    expect((await device.request('GET', '/api/projects')).status).toBe(200);
    server.clock.advance(30 * DAY + MINUTE);
    server.runtime.tunnel.streams.sweep();
    expect(device.closed).toBe(1);
    const again = new TunnelClient(server);
    again.cookies.set('vibench_session', device.cookies.get('vibench_session')!);
    expect((await again.request('GET', '/api/projects')).status).toBe(401);
  });
});

describe('敏感操作要求 5 分钟内做过一次用户验证（B-O1）', () => {
  it('登录本身算一次：5 分钟内可以生成配对链接；之后 403 passkey_verification_required，什么都不写', async () => {
    const server = await hostedServer();
    const { device } = await registerDevice(server);
    server.clock.advance(4 * MINUTE);
    expect((await device.json('POST', '/api/passkey-links')).status).toBe(200);
    server.clock.advance(MINUTE + 1);
    const links = count(server, 'passkey_links');
    const refused = await device.json('POST', '/api/passkey-links');
    expect([refused.status, refused.body.error.code]).toEqual([403, 'passkey_verification_required']);
    expect(count(server, 'passkey_links')).toBe(links);
    // Not a logout: the channel stays and ordinary requests go on.
    expect(device.closed).toBe(0);
    expect((await device.request('GET', '/api/projects')).status).toBe(200);
  });

  it('清单里的每个敏感操作都要求，在找对象和读正文之前；别的写操作不要求；本机密码登录都不要求', async () => {
    const server = await hostedServer();
    const { device } = await registerDevice(server);
    const id = String(server.runtime.db.$client.prepare('SELECT id FROM passkeys').get()?.id);
    server.clock.advance(10 * MINUTE);
    expect(API_PASSKEY_VERIFICATION.routes.map((route) => `${route.method} ${route.path}`).sort()).toEqual([
      'DELETE /api/claude-api-credentials',
      'DELETE /api/passkeys/:id',
      'POST /api/cli/authorizations/:code/approve',
      'POST /api/devices/pairings',
      'POST /api/passkey-links',
      'PUT /api/claude-api-credentials',
      'PUT /api/devices/:subId/access/:masterId',
    ]);
    // Objects that do not exist: the check comes before looking them up.
    const concrete = (path: string) =>
      path.replace(':id', 'pk_missing').replace(':subId', 'dsp_a').replace(':masterId', 'dsp_b');
    const local = {
      DELETE: (path: string) => server.api.delete(path),
      POST: (path: string, body: unknown) => server.api.post(path, body),
      PUT: (path: string, body: unknown) => server.api.put(path, body),
    };
    for (const route of API_PASSKEY_VERIFICATION.routes) {
      const result = await device.json(route.method, concrete(route.path), {});
      expect([route.path, result.status, result.body?.error?.code]).toEqual([route.path, 403, 'passkey_verification_required']);
      const unchecked = await local[route.method](concrete(route.path), {});
      expect([route.path, unchecked.body?.error?.code]).not.toEqual([route.path, 'passkey_verification_required']);
    }
    expect(count(server, 'passkeys')).toBe(1);
    expect((await device.json('PATCH', `/api/passkeys/${id}`, { name: 'renamed' })).status).toBe(200);
    for (const [method, path, body] of [
      ['DELETE', '/api/devices/dsp_a/access/dsp_b', undefined],
      ['DELETE', '/api/devices/dsp_missing', undefined],
      ['PATCH', '/api/devices/dsp_missing', { sshTarget: null }],
    ] as const)
      expect([path, (await device.json(method, path, body)).body?.error?.code]).not.toEqual([path, 'passkey_verification_required']);
  });

  it('补验：取这个登录的钥匙的选项，用它验证后 5 分钟内可以做；响应给出 verifiedUntil，计数器更新', async () => {
    const server = await hostedServer();
    const { device, authenticator } = await registerDevice(server);
    const credentialId = authenticator.id;
    // verifiedUntil is compared with the clock below: no wall time may pass in between.
    server.clock.freeze();
    server.clock.advance(6 * MINUTE);
    const options = await device.json('POST', `${PASSKEY}/verify/options`);
    expect(options.status).toBe(200);
    expect(options.body.userVerification).toBe('required');
    expect(options.body.allowCredentials.map((one: { id: string }) => one.id)).toEqual([credentialId]);
    const verified = await device.json(
      'POST',
      `${PASSKEY}/verify`,
      authenticator.login({ challenge: options.body.challenge, counter: 1 }),
    );
    expect(verified.status, JSON.stringify(verified.body)).toBe(200);
    expect(Object.keys(verified.body)).toEqual(['verifiedUntil']);
    expect(Date.parse(verified.body.verifiedUntil) - server.clock.now().getTime()).toBe(5 * MINUTE);
    expect(server.runtime.db.$client.prepare('SELECT counter FROM passkeys').get()?.counter).toBe(1);
    const id = String(server.runtime.db.$client.prepare('SELECT id FROM passkeys').get()?.id);
    expect((await device.json('POST', '/api/passkey-links')).status).toBe(200);
    server.clock.advance(5 * MINUTE);
    expect((await device.json('DELETE', `/api/passkeys/${id}`)).body.error.code).toBe('passkey_verification_required');
    expect((await verify(device, authenticator, 2)).status).toBe(200);
    expect((await device.json('DELETE', `/api/passkeys/${id}`)).status).toBe(204);
  });

  it('补验的验证只认这个登录的钥匙、这个登录的挑战、要求 UV，挑战只能用一次；失败不改验证时间', async () => {
    const server = await hostedServer();
    const a = await registerDevice(server, undefined, 'A');
    const b = await registerDevice(server, undefined, 'B');
    server.clock.advance(6 * MINUTE);
    const refuse = async (response: { status: number; body: any }) => {
      expect([response.status, response.body.error.code]).toEqual([401, 'passkey_failed']);
      expect((await a.device.json('POST', '/api/passkey-links')).body.error.code).toBe('passkey_verification_required');
    };
    // Another key of the same account.
    await refuse(await verify(a.device, b.authenticator, 1));
    // A challenge issued to another login.
    const others = await b.device.json('POST', `${PASSKEY}/verify/options`);
    await refuse(
      await a.device.json(
        'POST',
        `${PASSKEY}/verify`,
        a.authenticator.login({ challenge: others.body.challenge, counter: 1 }),
      ),
    );
    // A login challenge is not a verification challenge.
    const login = await new TunnelClient(server).json('POST', `${PASSKEY}/login/options`);
    await refuse(
      await a.device.json(
        'POST',
        `${PASSKEY}/verify`,
        a.authenticator.login({ challenge: login.body.challenge, counter: 1 }),
      ),
    );
    // Without user verification.
    await refuse(await verify(a.device, a.authenticator, 1, { uv: false }));
    // Used once.
    const options = await a.device.json('POST', `${PASSKEY}/verify/options`);
    const response = a.authenticator.login({ challenge: options.body.challenge, counter: 1 });
    expect((await a.device.json('POST', `${PASSKEY}/verify`, response)).status).toBe(200);
    const replay = await a.device.json(
      'POST',
      `${PASSKEY}/verify`,
      a.authenticator.login({ challenge: options.body.challenge, counter: 2 }),
    );
    expect([replay.status, replay.body.error.code]).toEqual([401, 'passkey_failed']);
  });

  it('补验只在设备通道里：本机入口 403 tunnel_required；没登录 401', async () => {
    const server = await hostedServer();
    for (const path of [`${PASSKEY}/verify/options`, `${PASSKEY}/verify`]) {
      const local = await server.api.post(path, {});
      expect([path, local.status, local.body.error.code]).toEqual([path, 403, 'tunnel_required']);
      const anonymous = await new TunnelClient(server).json('POST', path, {});
      expect([path, anonymous.status, anonymous.body.error.code]).toEqual([path, 401, 'unauthorized']);
    }
  });

  it('补验期间钥匙被删：登录随之结束，验证不会补上', async () => {
    const server = await hostedServer();
    const { device, authenticator } = await registerDevice(server);
    server.clock.advance(6 * MINUTE);
    const options = await device.json('POST', `${PASSKEY}/verify/options`);
    const id = String(server.runtime.db.$client.prepare('SELECT id FROM passkeys').get()?.id);
    expect((await server.api.delete(`/api/passkeys/${id}`)).status).toBe(204);
    const late = new TunnelClient(server);
    late.cookies.set('vibench_session', device.cookies.get('vibench_session')!);
    const result = await late.json(
      'POST',
      `${PASSKEY}/verify`,
      authenticator.login({ challenge: options.body.challenge, counter: 1 }),
    );
    expect([result.status, result.body.error.code]).toEqual([401, 'unauthorized']);
    expect(count(server, 'logins', 'verifiedAt IS NOT NULL')).toBe(0);
  });
});

/** A relay that answers a join with a new host ID, the way relay-host.test.ts fakes it. */
async function fakeRelay() {
  const server = new WebSocketServer({ port: 0, host: '127.0.0.1', handleProtocols: () => RELAY_SUBPROTOCOL });
  await once(server, 'listening');
  server.on('connection', (ws) =>
    ws.on('message', (data) => {
      const message = JSON.parse(data.toString());
      if (message.kind === 'join')
        ws.send(
          JSON.stringify({
            kind: 'joined',
            hostId: 'rh_' + 'n'.repeat(43),
            credential: 'rc_' + 'n'.repeat(43),
            joinedAt: new Date().toISOString(),
          }),
        );
    }),
  );
  cleanups.push(async () => {
    for (const ws of server.clients) ws.terminate();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  return { url: `ws://127.0.0.1:${(server.address() as { port: number }).port}/ws`, invite: 'ri_' + 'i'.repeat(43) };
}

describe('新建托管推送订阅也要新近 UV；重交同一订阅的钥匙不要（决定 46，T22b）', () => {
  const SUBS = '/api/push/subscriptions';
  const endpoint = (name: string) => `https://web.push.apple.com/${name}`;
  function input(name: string) {
    const ec = createECDH('prime256v1');
    ec.generateKeys();
    return {
      endpoint: endpoint(name),
      name: '手机',
      keys: { p256dh: ec.getPublicKey().toString('base64url'), auth: randomBytes(16).toString('base64url') },
    };
  }
  async function pushServer() {
    const sender = vi.fn<PushSender>(async () => {});
    return { sender, server: await hostedServer({}, { pushSender: sender }) };
  }
  const rows = (server: TestServer) =>
    server.runtime.db.$client
      .prepare('SELECT endpoint, p256dh, auth, deliveryScope, passkeyId, authorizationRevision FROM push_subscriptions ORDER BY endpoint')
      .all();

  it('清单：只在新建时要求的是 POST /api/push/subscriptions', () => {
    expect(API_PASSKEY_VERIFICATION.creating.map((route) => `${route.method} ${route.path}`)).toEqual(['POST /api/push/subscriptions']);
  });

  it('登录后 5 分钟内可以新建；之后新建 403 passkey_verification_required，什么都不写、不发 enabled；补验后可以', async () => {
    const { sender, server } = await pushServer();
    const { device, authenticator } = await registerDevice(server);
    server.clock.advance(4 * MINUTE);
    expect((await device.json('POST', SUBS, input('first'))).status).toBe(200);
    expect(sender).toHaveBeenCalledTimes(1);
    server.clock.advance(MINUTE + 1);
    const before = rows(server);
    const refused = await device.json('POST', SUBS, input('second'));
    expect([refused.status, refused.body.error.code]).toEqual([403, 'passkey_verification_required']);
    expect(rows(server)).toEqual(before);
    expect(sender).toHaveBeenCalledTimes(1);
    expect(device.closed).toBe(0);
    expect((await verify(device, authenticator, 1)).status).toBe(200);
    expect((await device.json('POST', SUBS, input('second'))).status).toBe(200);
    expect(sender).toHaveBeenCalledTimes(2);
  });

  it('账号页重交同一订阅（同 endpoint、同一把钥匙开的）不要求 UV：钥匙不变原样返回，变了只换钥匙；都不新建、不发 enabled', async () => {
    const { sender, server } = await pushServer();
    const { device } = await registerDevice(server);
    const first = input('kept');
    expect((await device.json('POST', SUBS, first)).status).toBe(200);
    server.clock.advance(DAY);
    const same = await device.json('POST', SUBS, first);
    expect(same.status, JSON.stringify(same.body)).toBe(200);
    const rotated = { ...first, keys: input('other').keys };
    const changed = await device.json('POST', SUBS, rotated);
    expect(changed.status, JSON.stringify(changed.body)).toBe(200);
    expect(rows(server)).toEqual([
      expect.objectContaining({ endpoint: first.endpoint, p256dh: rotated.keys.p256dh, auth: rotated.keys.auth, authorizationRevision: 2 }),
    ]);
    expect(sender).toHaveBeenCalledTimes(1);
  });

  it('借不了重交的路：过期的登录拿别的钥匙开的或本机开的 endpoint 是 409、什么都不改；新 endpoint 要 UV', async () => {
    const { server } = await pushServer();
    const a = await registerDevice(server, undefined, 'A');
    expect((await a.device.json('POST', SUBS, input('of-a'))).status).toBe(200);
    expect((await server.api.post(SUBS, input('local'))).status).toBe(200);
    const b = await registerDevice(server, undefined, 'B');
    server.clock.advance(10 * MINUTE);
    const before = rows(server);
    for (const name of ['of-a', 'local']) {
      const taken = await b.device.json('POST', SUBS, { ...input('x'), endpoint: endpoint(name) });
      expect([name, taken.status, taken.body.error.code]).toEqual([name, 409, 'push_subscription_scope_mismatch']);
    }
    expect((await b.device.json('POST', SUBS, input('attacker'))).body.error.code).toBe('passkey_verification_required');
    expect(rows(server)).toEqual(before);
  });

  it('本机密码登录新建订阅从不要求', async () => {
    const { server } = await pushServer();
    server.clock.advance(DAY);
    expect((await server.api.post(SUBS, input('local'))).status).toBe(200);
  });
});
