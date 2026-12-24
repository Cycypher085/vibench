import { describe, expect, it } from '@vibench/test-kit';
import { PASSWORD, USERNAME, startTestServer } from './support/harness.ts';

const DAY = 24 * 60 * 60 * 1000;
const MINUTE = 60 * 1000;

describe('登录（PRD 5.11）', () => {
  it('用户名和密码正确时登录成功，之后的请求带着登录状态', async () => {
    const server = await startTestServer();
    const client = server.anonymous();

    const login = await client.login();

    expect(login.status).toBe(200);
    expect(login.body.user).toMatchObject({ username: USERNAME });
    const me = await client.get('/api/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.user.username).toBe(USERNAME);
  });

  it('登录 cookie 是 HttpOnly 的，并且长期有效', async () => {
    const server = await startTestServer({ loginTtlMs: 180 * DAY });

    const login = await server.anonymous().login();

    const cookie = login.headers.get('set-cookie') ?? '';
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain(`Max-Age=${180 * 24 * 60 * 60}`);
  });

  it('通过 HTTPS 访问时，cookie 带 Secure', async () => {
    const server = await startTestServer();

    const response = await fetch(`${server.url}/api/auth/login`, {
      method: 'POST',
      headers: { ...server.anonymous().headers(), 'content-type': 'application/json', 'x-forwarded-proto': 'https' },
      body: JSON.stringify({ username: USERNAME, password: PASSWORD }),
    });

    expect(response.headers.get('set-cookie')).toContain('Secure');
  });

  it.each([
    ['密码错误', USERNAME, 'wrong password'],
    ['用户名错误', 'someone', PASSWORD],
  ])('%s时登录失败，两种情况的答复相同', async (_label, username, password) => {
    const server = await startTestServer();
    const client = server.anonymous();

    const login = await client.login(username, password);

    expect(login.status).toBe(401);
    expect(login.body.error).toEqual({ code: 'invalid_credentials', message: '用户名或密码不正确' });
    expect(client.cookie).toBeUndefined();
  });

  it('未登录时访问接口得到 401', async () => {
    const server = await startTestServer();
    const client = server.anonymous();

    for (const path of ['/api/auth/me', '/api/projects', '/api/devices', '/api/stream']) {
      const response = await client.get(path);
      expect(response.status, path).toBe(401);
      expect(response.body.error.code).toBe('unauthorized');
    }
  });

  it('伪造的 cookie 无效', async () => {
    const server = await startTestServer();
    const client = server.anonymous();
    client.cookie = 'vibench_session=forged';

    expect((await client.get('/api/auth/me')).status).toBe(401);
  });

  it('退出后登录状态失效', async () => {
    const server = await startTestServer();
    const client = server.anonymous();
    await client.login();
    const cookie = client.cookie;

    const logout = await client.post('/api/auth/logout');

    expect(logout.status).toBe(204);
    client.cookie = cookie;
    expect((await client.get('/api/auth/me')).status).toBe(401);
  });

  it('登录状态在有效期内一直可用，每次访问会顺延', async () => {
    const server = await startTestServer({ loginTtlMs: 180 * DAY });
    const client = server.anonymous();
    await client.login();

    server.clock.advance(170 * DAY);
    expect((await client.get('/api/auth/me')).status).toBe(200);
    server.clock.advance(170 * DAY);

    expect((await client.get('/api/auth/me')).status).toBe(200);
  });

  it('超过有效期没有访问时，登录状态失效', async () => {
    const server = await startTestServer({ loginTtlMs: 180 * DAY });
    const client = server.anonymous();
    await client.login();

    server.clock.advance(181 * DAY);

    expect((await client.get('/api/auth/me')).status).toBe(401);
  });

  it('Server 重启后数据库里只有密码的哈希，没有密码和 cookie 的原文', async () => {
    const server = await startTestServer();
    const cookieValue = server.api.cookie?.split('=')[1] ?? '';

    const dump = JSON.stringify(server.runtime.auth.debugDump());

    expect(dump).toContain('$argon2id$');
    expect(dump).not.toContain(PASSWORD);
    expect(dump).not.toContain(cookieValue);
  });
});

describe('限制连续失败的登录尝试（PRD 5.11）', () => {
  it('连续失败达到上限后锁定，锁定期间正确的密码也不能登录', async () => {
    const server = await startTestServer({ loginMaxFailures: 3, loginLockMs: 10 * MINUTE });
    const client = server.anonymous();
    for (let i = 0; i < 3; i++) expect((await client.login(USERNAME, 'wrong')).status).toBe(401);

    const locked = await client.login(USERNAME, PASSWORD);

    expect(locked.status).toBe(429);
    expect(locked.body.error.code).toBe('login_locked');
    expect(locked.headers.get('retry-after')).toBe('600');
  });

  it.each([true, false])('回环和非回环分别节流，锁住回环=%s', async (loopback) => {
    const server = await startTestServer({ loginMaxFailures: 1, loginLockMs: MINUTE });
    const login = (local: boolean, password = PASSWORD) => server.runtime.auth.login(USERNAME, password, local);
    await expect(login(loopback, 'wrong')).rejects.toMatchObject({ status: 401 });
    await expect(login(loopback)).rejects.toMatchObject({ status: 429 });
    await expect(login(!loopback)).resolves.toHaveProperty('token');
    await expect(login(loopback)).rejects.toMatchObject({ status: 429 });
    server.clock.advance(MINUTE);
    await expect(login(loopback)).resolves.toHaveProperty('token');
  });

  it('锁定对同一类来源生效，换一个客户端也不能绕过', async () => {
    const server = await startTestServer({ loginMaxFailures: 3, loginLockMs: 10 * MINUTE });
    for (let i = 0; i < 3; i++) await server.anonymous().login('someone', 'wrong');

    expect((await server.anonymous().login()).status).toBe(429);
  });

  it('锁定不影响已经登录的客户端', async () => {
    const server = await startTestServer({ loginMaxFailures: 3, loginLockMs: 10 * MINUTE });
    for (let i = 0; i < 3; i++) await server.anonymous().login(USERNAME, 'wrong');

    expect((await server.api.get('/api/auth/me')).status).toBe(200);
  });

  it('锁定期过后可以再次登录', async () => {
    const server = await startTestServer({ loginMaxFailures: 3, loginLockMs: 10 * MINUTE });
    const client = server.anonymous();
    for (let i = 0; i < 3; i++) await client.login(USERNAME, 'wrong');

    server.clock.advance(10 * MINUTE + 1000);

    expect((await client.login()).status).toBe(200);
  });

  it('锁定期过后再输错一次，立即重新锁定', async () => {
    const server = await startTestServer({ loginMaxFailures: 3, loginLockMs: 10 * MINUTE });
    const client = server.anonymous();
    for (let i = 0; i < 3; i++) await client.login(USERNAME, 'wrong');
    server.clock.advance(10 * MINUTE + 1000);

    expect((await client.login(USERNAME, 'wrong')).status).toBe(401);

    expect((await client.login()).status).toBe(429);
  });

  it('登录成功后失败次数清零', async () => {
    const server = await startTestServer({ loginMaxFailures: 3, loginLockMs: 10 * MINUTE });
    const client = server.anonymous();
    await client.login(USERNAME, 'wrong');
    await client.login(USERNAME, 'wrong');
    await client.login();

    await client.login(USERNAME, 'wrong');
    await client.login(USERNAME, 'wrong');

    expect((await client.login()).status).toBe(200);
  });
});
