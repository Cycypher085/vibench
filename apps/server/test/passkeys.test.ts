import { join } from 'node:path';
import { passkeyUserHandle } from '@vibench/connection/passkey';
import { describe, expect, it, vi } from '@vibench/test-kit';
import { ChallengeStore } from '../src/auth/challenges.ts';
import { PASSWORD, USERNAME } from './support/harness.ts';
import { HOST_ID, OTHER_HOST_ID, joinedHost, stateDir, writeRegistration } from './support/host.ts';
import {
  HOST_NAME,
  PASSKEY,
  count,
  hostedServer,
  loginDevice,
  makeLink,
  passkeyLogin,
  registerDevice,
} from './support/passkeys.ts';
import { SoftAuthenticator } from './support/soft-authenticator.ts';
import { TunnelClient } from './support/tunnel-client.ts';

describe('user handle', () => {
  it('注册选项的 user.id 是本主机的 handle，名字带主机名；库里存 handle 和主机 ID', async () => {
    const server = await hostedServer();
    const token = await makeLink(server);
    const device = new TunnelClient(server);
    const options = (await device.json('POST', `${PASSKEY}/register/options`, { token })).body;
    const user = (await server.api.get('/api/auth/me')).body.user;
    const handle = await passkeyUserHandle(HOST_ID, user.id);
    expect(options.user).toEqual({
      id: handle,
      name: `${USERNAME} @ ${HOST_NAME}`,
      displayName: `${USERNAME} @ ${HOST_NAME}`,
    });
    expect(options.authenticatorSelection).toMatchObject({ residentKey: 'required', userVerification: 'required' });
    const authenticator = new SoftAuthenticator();
    const result = await device.json('POST', `${PASSKEY}/register`, {
      token,
      name: 'phone',
      response: authenticator.register(options),
    });
    expect(result.status).toBe(200);
    expect(server.runtime.db.$client.prepare('SELECT userHandle, hostId, rpId FROM passkeys').get()).toEqual({
      userHandle: handle,
      hostId: HOST_ID,
      rpId: 'i.vibench.dev',
    });
  });

  it('登录要求回应里的 handle 非空且等于记录值', async () => {
    const server = await hostedServer();
    const { authenticator } = await registerDevice(server);
    for (const userHandle of [null, Buffer.from('other').toString('base64url'), authenticator.userHandle + 'A']) {
      const device = new TunnelClient(server);
      const refused = await passkeyLogin(device, authenticator, 0, { userHandle });
      expect(refused.status).toBe(401);
      expect(refused.body.error.code).toBe('passkey_failed');
      expect(device.bound).toBe(0);
    }
    expect((await loginDevice(server, authenticator)).result.status).toBe(200);
  });
});

describe('通行密钥经设备通道注册与登录', () => {
  it('注册直接登录；退出后用真实签名登录，更新计数和使用时间；列表有 usable，不露凭据', async () => {
    const server = await hostedServer();
    const { device, authenticator } = await registerDevice(server, undefined, ' iPhone ');
    expect(device.bound).toBe(1);
    expect((await device.request('GET', '/api/auth/me')).status).toBe(200);
    expect((await device.request('POST', '/api/auth/logout')).status).toBe(204);
    server.clock.advance(1000);
    const { device: again, result } = await loginDevice(server, authenticator, 1);
    expect(result.status).toBe(200);
    expect(again.bound).toBe(1);
    const row = server.runtime.db.$client.prepare('SELECT * FROM passkeys').get()!;
    expect(row).toMatchObject({ counter: 1, rpId: 'i.vibench.dev', backedUp: 1, deviceType: 'multiDevice' });
    expect(row.lastUsedAt).not.toBeNull();
    const list = (await server.api.get('/api/passkeys')).body.passkeys;
    expect(Object.keys(list[0]).sort()).toEqual(['createdAt', 'id', 'lastUsedAt', 'name', 'usable']);
    expect(list[0]).toMatchObject({ name: ' iPhone ', usable: true });
    expect((await again.json('GET', '/api/passkeys')).body.passkeys).toEqual(list);
    expect((await server.api.patch(`/api/passkeys/${list[0].id}`, { name: ' 新名字 ' })).body.passkey).toMatchObject({
      name: ' 新名字 ',
      usable: true,
    });
  });

  it.each(['used', 'revoked', 'expired', 'invalid'])('链接 %s：兑换、取选项、注册都有明确错误', async (state) => {
    const server = await hostedServer();
    let token = state === 'used' ? (await registerDevice(server)).token : await makeLink(server);
    if (state === 'revoked') await makeLink(server);
    if (state === 'expired') server.clock.advance(16 * 60_000);
    if (state === 'invalid') token = 'A'.repeat(43);
    const device = new TunnelClient(server);
    for (const endpoint of ['link', 'register/options', 'register']) {
      const result = await device.json('POST', `${PASSKEY}/${endpoint}`, { token, name: 'phone', response: {} });
      expect(result.status).toBe(state === 'invalid' ? 404 : 410);
      expect(result.body.error.code).toBe(`passkey_link_${state}`);
    }
  });

  it('错误 challenge 不消耗链接，别的链接的 challenge 不能用；并发兑换只有一个成功', async () => {
    const server = await hostedServer();
    const authenticator = new SoftAuthenticator();
    const old = await makeLink(server);
    const device = new TunnelClient(server);
    const stale = (await device.json('POST', `${PASSKEY}/register/options`, { token: old })).body;
    const token = await makeLink(server);
    const wrong = await device.json('POST', `${PASSKEY}/register`, {
      token,
      name: 'phone',
      response: authenticator.register(stale),
    });
    expect(wrong.body.error.code).toBe('passkey_failed');
    expect((await device.json('POST', `${PASSKEY}/link`, { token })).status).toBe(200);
    const devices = [new TunnelClient(server), new TunnelClient(server)];
    const requests = await Promise.all(
      devices.map(async (one) => {
        const options = (await one.json('POST', `${PASSKEY}/register/options`, { token })).body;
        return { token, name: 'phone', response: authenticator.register(options) };
      }),
    );
    const results = await Promise.all(
      requests.map((body, index) => devices[index]!.json('POST', `${PASSKEY}/register`, body)),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 410]);
    expect(results.find((r) => r.status === 410)!.body.error.code).toBe('passkey_link_used');
    expect(count(server, 'passkeys')).toBe(1);
  });

  it.each([{ origin: 'https://evil.example' }, { rpId: 'evil.example' }, { uv: false }, { challenge: 'wrong' }])(
    '注册和登录拒绝不合要求的认证数据 %j',
    async (override) => {
      const server = await hostedServer();
      const authenticator = new SoftAuthenticator();
      const token = await makeLink(server);
      const device = new TunnelClient(server);
      const options = (await device.json('POST', `${PASSKEY}/register/options`, { token })).body;
      const failed = await device.json('POST', `${PASSKEY}/register`, {
        token,
        name: 'phone',
        response: authenticator.register({ ...options, ...override }),
      });
      expect(failed.status).toBe(401);
      expect(failed.body.error.code).toBe('passkey_failed');
      expect((await device.json('POST', `${PASSKEY}/link`, { token })).status).toBe(200);
      await registerDevice(server, authenticator);
      const result = await passkeyLogin(new TunnelClient(server), authenticator, 0, override);
      expect(result.status).toBe(401);
      expect(result.body.error.code).toBe('passkey_failed');
    },
  );

  it('challenge 过期或重放、签名损坏、格式错误都不能登录', async () => {
    const server = await hostedServer();
    const { authenticator } = await registerDevice(server);
    const device = new TunnelClient(server);
    const options = (await device.json('POST', `${PASSKEY}/login/options`)).body;
    const response = authenticator.login({ challenge: options.challenge });
    server.clock.advance(300_000);
    expect((await device.json('POST', `${PASSKEY}/login`, response)).body.error.code).toBe('passkey_failed');
    const fresh = (await device.json('POST', `${PASSKEY}/login/options`)).body;
    const valid = authenticator.login({ challenge: fresh.challenge });
    expect((await device.json('POST', `${PASSKEY}/login`, valid)).status).toBe(200);
    const other = new TunnelClient(server);
    other.cookies.set('vibench_preauth_login', device.cookies.get('vibench_preauth_login')!);
    expect((await other.json('POST', `${PASSKEY}/login`, valid)).body.error.code).toBe('passkey_failed');
    const damaged = authenticator.login({
      challenge: (await other.json('POST', `${PASSKEY}/login/options`)).body.challenge,
    });
    damaged.response.signature = Buffer.alloc(70).toString('base64url');
    expect((await other.json('POST', `${PASSKEY}/login`, damaged)).body.error.code).toBe('passkey_failed');
    expect((await other.json('POST', `${PASSKEY}/login`, { id: authenticator.id })).body.error.code).toBe(
      'passkey_failed',
    );
  });

  it('列表按添加时间排序；空白和超长名字被拒；重复凭据不消耗链接；排除列表只列本主机可用的', async () => {
    const server = await hostedServer();
    const first = await registerDevice(server, undefined, 'first');
    server.clock.advance(1000);
    await registerDevice(server, undefined, 'second');
    server.runtime.db.$client
      .prepare(
        `INSERT INTO passkeys SELECT 'pk_other', userId, 'other-credential', publicKey, counter, transports, deviceType, backedUp, rpId, 'other host', '2099-01-01T00:00:00.000Z', lastUsedAt, userHandle, '${OTHER_HOST_ID}' FROM passkeys LIMIT 1`,
      )
      .run();
    const list = (await server.api.get('/api/passkeys')).body.passkeys;
    expect(list.map((p: { name: string; usable: boolean }) => [p.name, p.usable])).toEqual([
      ['first', true],
      ['second', true],
      ['other host', false],
    ]);
    const token = await makeLink(server);
    const device = new TunnelClient(server);
    for (const name of ['', ' \n\t　', 'x'.repeat(61)]) {
      expect((await device.json('POST', `${PASSKEY}/register`, { token, name, response: {} })).status).toBe(400);
      expect((await server.api.patch(`/api/passkeys/${list[0].id}`, { name })).status).toBe(400);
    }
    const options = (await device.json('POST', `${PASSKEY}/register/options`, { token })).body;
    expect(options.excludeCredentials.map((c: { id: string }) => c.id)).not.toContain('other-credential');
    expect(options.excludeCredentials).toHaveLength(2);
    const result = await device.json('POST', `${PASSKEY}/register`, {
      token,
      name: 'duplicate',
      response: first.authenticator.register(options),
    });
    expect(result.status).toBe(409);
    expect(result.body.error.code).toBe('passkey_exists');
    expect((await device.json('POST', `${PASSKEY}/link`, { token })).status).toBe(200);
  });

  it('换了 RP 或主机身份，旧钥匙留在列表里但不可用、不能登录；改密码清除全部登录', async () => {
    const dir = joinedHost();
    const dbPath = join(stateDir(), 'db.sqlite');
    const first = await hostedServer({ relayStateDir: dir, dbPath });
    const { authenticator } = await registerDevice(first);
    await first.close();
    const moved = await hostedServer({ relayStateDir: dir, dbPath, webOrigin: 'https://other.vibench.dev' });
    await moved.api.login();
    expect((await moved.api.get('/api/passkeys')).body.passkeys[0].usable).toBe(false);
    await moved.close();
    writeRegistration(dir, { hostId: OTHER_HOST_ID });
    const server = await hostedServer({ relayStateDir: dir, dbPath });
    await server.api.login();
    expect((await server.api.get('/api/passkeys')).body.passkeys[0].usable).toBe(false);
    const refused = await passkeyLogin(new TunnelClient(server), authenticator);
    expect(refused.status).toBe(401);
    expect(refused.body.error.code).toBe('passkey_other_host');
    expect(refused.body.error).not.toHaveProperty('userId');
    const options = (
      await new TunnelClient(server).json('POST', `${PASSKEY}/register/options`, { token: await makeLink(server) })
    ).body;
    expect(options.excludeCredentials).toEqual([]);
    await registerDevice(server);
    await server.runtime.auth.setUser(USERNAME, PASSWORD, { memory: 64, passes: 1, parallelism: 1 });
    expect(count(server, 'logins')).toBe(0);
  });

  it('验签期间通行密钥被删：不复活，不建登录', async () => {
    const server = await hostedServer();
    const { authenticator } = await registerDevice(server);
    const logins = count(server, 'logins');
    const check = ChallengeStore.prototype.check;
    const spy = vi.spyOn(ChallengeStore.prototype, 'check').mockImplementation(function (
      this: ChallengeStore,
      ...args
    ) {
      if (args[1] === 'login') server.runtime.db.$client.prepare('DELETE FROM passkeys').run();
      return check.apply(this, args);
    });
    const device = new TunnelClient(server);
    const result = await passkeyLogin(device, authenticator);
    spy.mockRestore();
    expect(result.status).toBe(401);
    expect(count(server, 'logins')).toBeLessThanOrEqual(logins);
    expect(count(server, 'logins', 'passkeyId IS NOT NULL')).toBe(0);
    expect(device.bound).toBe(0);
  });
});

describe('共用一个 RP：别的主机的钥匙不当成本机删掉的', () => {
  it('本机当前身份做的钥匙已被删除：passkey_unknown 带 userId，网页用自己固定的 hostId 复算得出回应里的 handle', async () => {
    const server = await hostedServer();
    const { authenticator } = await registerDevice(server);
    const user = (await server.api.get('/api/auth/me')).body.user;
    const [passkey] = (await server.api.get('/api/passkeys')).body.passkeys;
    expect((await server.api.delete(`/api/passkeys/${passkey.id}`)).status).toBe(204);
    const refused = await passkeyLogin(new TunnelClient(server), authenticator);
    expect(refused.status).toBe(401);
    expect(refused.body.error).toEqual({ code: 'passkey_unknown', message: expect.any(String), userId: user.id });
    expect(await passkeyUserHandle(HOST_ID, refused.body.error.userId)).toBe(authenticator.userHandle);
  });

  it('注册没有完成的钥匙（主机从没收下）同样是本机的：passkey_unknown', async () => {
    const server = await hostedServer();
    const token = await makeLink(server);
    const device = new TunnelClient(server);
    const options = (await device.json('POST', `${PASSKEY}/register/options`, { token })).body;
    const orphan = new SoftAuthenticator();
    orphan.register(options);
    const refused = await passkeyLogin(new TunnelClient(server), orphan);
    expect(refused.body.error.code).toBe('passkey_unknown');
    expect(await passkeyUserHandle(HOST_ID, refused.body.error.userId)).toBe(orphan.userHandle);
    expect(count(server, 'passkeys')).toBe(0);
  });

  it('同一个 web origin 上另一台主机的钥匙：passkey_other_host，不带 userId；两台主机都不受影响', async () => {
    const hostA = await hostedServer();
    const hostB = await hostedServer({ relayStateDir: joinedHost({ hostId: OTHER_HOST_ID }) });
    await registerDevice(hostA);
    const { authenticator } = await registerDevice(hostB);
    const refused = await passkeyLogin(new TunnelClient(hostA), authenticator);
    expect(refused.status).toBe(401);
    expect(refused.body.error).toEqual({ code: 'passkey_other_host', message: expect.any(String) });
    expect(count(hostA, 'passkeys')).toBe(1);
    expect(count(hostA, 'logins', 'passkeyId IS NOT NULL')).toBe(1);
    expect((await loginDevice(hostB, authenticator, 1)).result.status).toBe(200);
  });

  it('没有 handle 或 handle 是编的：passkey_other_host，不透露 userId', async () => {
    const server = await hostedServer();
    await registerDevice(server);
    const stranger = new SoftAuthenticator();
    for (const userHandle of [null, Buffer.alloc(32, 7).toString('base64url')]) {
      const refused = await passkeyLogin(new TunnelClient(server), stranger, 0, { userHandle });
      expect(refused.status).toBe(401);
      expect(refused.body.error).toEqual({ code: 'passkey_other_host', message: expect.any(String) });
    }
  });
});

describe('预认证与挑战', () => {
  it.each(['register', 'login'] as const)('SEC-01：128 次匿名挑战申请不影响尚未过期的 %s', async (purpose) => {
    const server = await hostedServer();
    const authenticator = new SoftAuthenticator();
    if (purpose === 'login') await registerDevice(server, authenticator);
    const victim = new TunnelClient(server);
    const token = purpose === 'register' ? await makeLink(server) : undefined;
    const options = (await victim.json('POST', `${PASSKEY}/${purpose}/options`, { token })).body;
    const attacker = new TunnelClient(server);
    for (let n = 0; n < 128; n++) expect((await attacker.json('POST', `${PASSKEY}/login/options`)).status).toBe(200);
    const result =
      purpose === 'register'
        ? await victim.json('POST', `${PASSKEY}/register`, {
            token,
            name: 'victim',
            response: authenticator.register(options),
          })
        : await victim.json('POST', `${PASSKEY}/login`, authenticator.login(options));
    expect(result.status, JSON.stringify(result.body)).toBe(200);
    expect((await victim.request('GET', '/api/auth/me')).status).toBe(200);
  });

  it('预认证 cookie 短期、HttpOnly、只在通行密钥路径；换一个浏览器的 cookie 兑换不了', async () => {
    const server = await hostedServer({ cookieSecure: true });
    const victim = new TunnelClient(server);
    const stranger = new TunnelClient(server);
    const token = await makeLink(server);
    const key = new SoftAuthenticator();
    const options = await victim.request('POST', `${PASSKEY}/register/options`, { token });
    const cookie = options.headers.get('set-cookie')!;
    for (const part of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Max-Age=300', 'Path=/api/auth/passkey'])
      expect(cookie).toContain(part);
    expect(options.headers.get('cache-control')).toBe('no-store');
    const body = { token, name: 'phone', response: key.register((await options.json()) as { challenge: string }) };
    expect((await stranger.json('POST', `${PASSKEY}/register`, body)).body.error.code).toBe('passkey_failed');
    await stranger.json('POST', `${PASSKEY}/register/options`, { token });
    expect((await stranger.json('POST', `${PASSKEY}/register`, body)).body.error.code).toBe('passkey_failed');
    expect((await victim.json('POST', `${PASSKEY}/register`, body)).status).toBe(200);
  });

  it('无效签名不消耗挑战；同一零计数签名并发兑换只有一个成功', async () => {
    const server = await hostedServer();
    const { authenticator } = await registerDevice(server);
    const first = new TunnelClient(server);
    const options = (await first.json('POST', `${PASSKEY}/login/options`)).body;
    const response = authenticator.login(options);
    const invalid = structuredClone(response);
    invalid.response.signature = Buffer.alloc(70).toString('base64url');
    for (let n = 0; n < 70; n++)
      expect((await first.json('POST', `${PASSKEY}/login`, invalid)).body.error.code).toBe('passkey_failed');
    const second = new TunnelClient(server);
    second.cookies.set('vibench_preauth_login', first.cookies.get('vibench_preauth_login')!);
    const results = await Promise.all([
      first.json('POST', `${PASSKEY}/login`, response),
      second.json('POST', `${PASSKEY}/login`, response),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 401]);
  });
});
