import { expect, it } from '@vibench/test-kit';
import { loadConfig } from '../src/config.ts';
import { ApiClient, startTestServer } from './support/harness.ts';
import { ORIGIN, PASSKEY, hostedServer } from './support/passkeys.ts';
import { TunnelClient } from './support/tunnel-client.ts';

const FORGED = [{ 'x-vibench-ingress': 'public' }, { 'x-vibench-ingress': 'tunnel' }, { 'x-forwarded-for': '1.2.3.4' }];

it('登录方式只看可信上下文：本机入口是 local，设备通道是 tunnel；伪造的头不改变', async () => {
  const server = await hostedServer();
  for (const headers of [{}, ...FORGED])
    expect((await new ApiClient(server.url, headers).get('/api/auth/methods')).body).toEqual({
      ingress: 'local',
      password: true,
      passkey: false,
      webOrigin: ORIGIN,
      accountMissing: false,
    });
  expect((await new TunnelClient(server).json('GET', '/api/auth/methods')).body).toEqual({
    ingress: 'tunnel',
    password: false,
    passkey: true,
    webOrigin: ORIGIN,
    accountMissing: false,
  });
  const missing = await startTestServer();
  expect((await new TunnelClient(missing).json('GET', '/api/auth/methods')).body).toEqual({
    ingress: 'tunnel',
    password: false,
    passkey: false,
    webOrigin: null,
    accountMissing: false,
  });
});

it('本机入口在还没有账号时报 accountMissing，建了账号就不报；伪造的头不改变', async () => {
  const server = await startTestServer();
  const reported = async (headers = {}) =>
    (await new ApiClient(server.url, headers).get('/api/auth/methods')).body.accountMissing;
  server.runtime.db.$client.exec('DELETE FROM users');
  for (const headers of [{}, ...FORGED]) expect(await reported(headers)).toBe(true);
  await server.runtime.auth.setUser('alice', 'a-long-password', { memory: 64, passes: 1, parallelism: 1 });
  for (const headers of [{}, ...FORGED]) expect(await reported(headers)).toBe(false);
});

it('本机入口带什么头都能用密码登录，通行密钥接口一律 403 tunnel_required，不发预认证 cookie', async () => {
  const server = await hostedServer();
  for (const headers of [{}, ...FORGED]) {
    const client = new ApiClient(server.url, headers);
    expect((await client.login()).status).toBe(200);
    for (const path of ['login/options', 'login', 'link', 'register/options', 'register']) {
      const result = await new ApiClient(server.url, headers).post(`${PASSKEY}/${path}`, { token: 'A'.repeat(43) });
      expect(result.status).toBe(403);
      expect(result.body.error.code).toBe('tunnel_required');
      expect(result.headers.get('set-cookie')).toBeNull();
    }
  }
});

it('设备通道：密码登录在应用层也被拒（路由层本来就不放行），密码 cookie 不算登录', async () => {
  const server = await hostedServer();
  const device = new TunnelClient(server);
  await expect(device.request('POST', '/api/auth/login', { username: 'admin', password: 'x' })).rejects.toThrow(
    'route_not_allowed',
  );
  device.cookies.set('vibench_session', server.api.cookie!.split('=')[1]!);
  for (const path of ['/api/auth/me', '/api/passkeys', '/api/relay/status'])
    expect((await device.request('GET', path)).status).toBe(401);
  expect((await device.request('POST', '/api/passkey-links')).status).toBe(401);
  for (const path of ['/api/passkeys', '/api/passkey-links', '/api/relay/status'])
    expect((await server.anonymous().get(path)).status).toBe(401);
});

it.each([
  'http://example.com',
  'https://example.com/path',
  'https://a:b@example.com',
  'https://example.com/?a=1',
  'https://example.com/#x',
])('拒绝无效的 web origin %s', (origin) => {
  expect(() => loadConfig({ VIBENCH_DISPATCHER_SECRET: 'test', VIBENCH_WEB_ORIGIN: origin })).toThrow();
});
it.each(['http://localhost:4621/', 'https://i.vibench.dev/'])('规范化 web origin %s', (origin) => {
  expect(loadConfig({ VIBENCH_DISPATCHER_SECRET: 'test', VIBENCH_WEB_ORIGIN: origin }).webOrigin).toBe(
    new URL(origin).origin,
  );
});
