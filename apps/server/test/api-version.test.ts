import { FileServer } from '../src/domain/file-serving.ts';
import { describe, expect, it, vi } from '@vibench/test-kit';
import { PROTOCOL_VERSION } from '@vibench/protocol';
import { API_VERSION, TUNNEL_VERSION } from '@vibench/connection/version';
import { createIssue, createProject, PASSWORD, startSession, startTestServer, USERNAME } from './support/harness.ts';
import { loadConfig } from '../src/config.ts';
import { openStream } from './support/stream.ts';

const headers = { 'X-Vibench-Api-Version': String(API_VERSION), 'X-Vibench-Tunnel-Version': String(TUNNEL_VERSION) };
function expectHeaders(response: Response) {
  expect(response.headers.get('X-Vibench-Api-Version')).toBe(String(API_VERSION));
  expect(response.headers.get('X-Vibench-Tunnel-Version')).toBe(String(TUNNEL_VERSION));
}
describe('Web API 版本闸门', () => {
  it('匿名查询固定版本；不校验请求版本且不缓存', async () => {
    const server = await startTestServer({ buildId: 'test-build' });
    const response = await fetch(server.url + '/api/version', { headers: { 'X-Vibench-Api-Version': 'bad' } });
    expect(response.status).toBe(200); expectHeaders(response);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({ apiVersion: API_VERSION, tunnelVersion: TUNNEL_VERSION, dispatcherProtocolVersion: PROTOCOL_VERSION, build: 'test-build' });
  });
  it.each([
    [{}, 428, 'version_required'],
    [{ 'X-Vibench-Api-Version': String(API_VERSION) }, 428, 'version_required'],
    ...['0', '-1', 'NaN', '1.5', '1e0', '9007199254740992', '1, 1', ''].map(value => [{ ...headers, 'X-Vibench-Api-Version': value }, 400, 'invalid_version'] as const),
    [{ ...headers, 'X-Vibench-Api-Version': String(API_VERSION + 1) }, 409, 'version_mismatch'],
  ] as const)('缺失/畸形/不符有独立错误 %#', async (requestHeaders, status, code) => {
    const server = await startTestServer();
    const response = await fetch(server.url + '/api/projects', { headers: requestHeaders });
    expect(response.status).toBe(status); expectHeaders(response);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({ error: { code, message: expect.any(String) }, versions: expect.objectContaining({ apiVersion: API_VERSION }) });
  });
  it('错版本登录、消息、创建 Issue 在解析正文、鉴权续期及副作用前拒绝', async () => {
    const server = await startTestServer(); const { project, sessionId, dispatcher } = await startSession(server);
    const login = vi.spyOn(server.runtime.auth, 'login');
    const authenticate = vi.spyOn(server.runtime.auth, 'authenticate');
    const before = await server.api.get(`/api/projects/${project.id}/issues`);
    authenticate.mockClear();
    const commands = dispatcher.commands.length;
    for (const path of ['/api/auth/login', `/api/sessions/${sessionId}/messages`, `/api/projects/${project.id}/issues`]) {
      const response = await fetch(server.url + path, { method: 'POST', headers: { ...server.api.headers(), 'X-Vibench-Api-Version': '999' }, body: '{invalid' });
      expect(response.status).toBe(409); expect(response.headers.get('set-cookie')).toBeNull();
    }
    expect(login).not.toHaveBeenCalled(); expect(authenticate).not.toHaveBeenCalled();
    expect(dispatcher.commands).toHaveLength(commands);
    expect((await server.api.get(`/api/projects/${project.id}/issues`)).body).toEqual(before.body);
    expect((await server.anonymous().login()).status).toBe(200);
  });
  it('健康例外只限本机匿名无版本 GET me，看真实的回环连接，不看来源头；cookie/错误版本不豁免', async () => {
    const server = await startTestServer();
    for (const [requestHeaders, expected] of [[{}, 401], [{ cookie: 'vibench_session=bogus' }, 428], [{ 'x-vibench-ingress': 'public' }, 401], [{ ...headers, 'X-Vibench-Api-Version': String(API_VERSION + 1) }, 409]] as const) {
      const response = await fetch(server.url + '/api/auth/me', { headers: requestHeaders });
      expect(response.status).toBe(expected); expectHeaders(response);
    }
    expect((await fetch(server.url + '/healthz')).status).toBe(200);
    expect((await fetch(server.url + '/api/auth/me', { method: 'HEAD' })).status).toBe(428);
  });
  it('普通 JSON 不接受 query 替代头；重复或冲突 query 失败', async () => {
    const server = await startTestServer();
    const cases = [
      [`/api/projects?apiVersion=${API_VERSION}&tunnelVersion=${TUNNEL_VERSION}`, {}, 428],
      [`/api/stream?apiVersion=${API_VERSION}&apiVersion=${API_VERSION}&tunnelVersion=${TUNNEL_VERSION}`, {}, 400],
      [`/api/stream?apiVersion=${API_VERSION + 1}&tunnelVersion=${TUNNEL_VERSION}`, headers, 400],
      [`/api/stream?apiVersion=${API_VERSION + 1}&tunnelVersion=${TUNNEL_VERSION}`, {}, 409],
      [`/api/stream?apiVersion=0&tunnelVersion=${TUNNEL_VERSION}`, {}, 400],
    ] as const;
    const count = server.runtime.bus.subscriberCount();
    for (const [path, versionHeaders, status] of cases) {
      const response = await fetch(server.url + path, { headers: { cookie: server.api.cookie!, ...versionHeaders } });
      expect(response.status).toBe(status); expectHeaders(response);
    }
    expect(server.runtime.bus.subscriberCount()).toBe(count);
  });
  it('401、404、500、204、HEAD 都保留响应头', async () => {
    const server = await startTestServer();
    const responses = [
      await fetch(server.url + '/api/projects', { headers }),
      await fetch(server.url + '/api/missing', { headers: server.api.headers() }),
      await fetch(server.url + '/api/projects', { method: 'HEAD', headers: server.api.headers() }),
    ];
    vi.spyOn(server.runtime.auth, 'authenticate').mockImplementationOnce(() => { throw new Error('injected'); });
    responses.push(await fetch(server.url + '/api/projects', { headers: server.api.headers() }));
    responses.push(await fetch(server.url + '/api/auth/logout', { method: 'POST', headers: server.api.headers() }));
    expect(responses.map(response => response.status)).toEqual([401, 404, 200, 500, 204]);
    for (const response of responses) expectHeaders(response);
    expect(await responses[2]!.text()).toBe(''); expect(await responses[4]!.text()).toBe('');
  });
  it('SSE ready 带完整版本且先于订阅同步触发的业务事件', async () => {
    const server = await startTestServer({ buildId: 'test-build' });
    const original = server.runtime.bus.subscribe.bind(server.runtime.bus);
    vi.spyOn(server.runtime.bus, 'subscribe').mockImplementation(listener => {
      listener({ type: 'issue.updated', issue: { id: 'immediate' } } as any);
      return original(listener);
    });
    const stream = await openStream(server);
    expect(stream.events[0]).toEqual({ type: 'ready', versions: { apiVersion: API_VERSION, tunnelVersion: TUNNEL_VERSION, dispatcherProtocolVersion: PROTOCOL_VERSION, build: 'test-build' }, streamId: expect.any(String) });
    await stream.waitForEvent('issue.updated'); await stream.close();
  });
  it('原生文件 query 可替代头，200/206/304/416/HEAD 的原始响应保留版本头', async () => {
    const server = await startTestServer();
    const path = `/api/issues/i/files/fil_a?apiVersion=${API_VERSION}&tunnelVersion=${TUNNEL_VERSION}`;
    const serve = vi.spyOn(FileServer.prototype, 'serve');
    for (const status of [200, 206, 304, 416]) {
      serve.mockResolvedValueOnce(new Response(status === 304 ? null : 'file', { status, headers: { 'content-type': 'text/plain' } }));
      const response = await fetch(server.url + path, { headers: { cookie: server.api.cookie! } });
      expect(response.status).toBe(status); expectHeaders(response);
      await response.text();
    }
    serve.mockResolvedValueOnce(new Response('file', { status: 200 }));
    const head = await fetch(server.url + path, { method: 'HEAD', headers: { cookie: server.api.cookie! } });
    expect(head.status).toBe(200); expectHeaders(head); expect(await head.text()).toBe('');
    serve.mockClear();
    const rejected = await fetch(server.url + path.replace(`apiVersion=${API_VERSION}`, `apiVersion=${API_VERSION + 1}`), { method: 'HEAD', headers: { cookie: server.api.cookie! } });
    expect(rejected.status).toBe(409); expectHeaders(rejected); expect(await rejected.text()).toBe('');
    expect(serve).not.toHaveBeenCalled(); serve.mockRestore();
  });
  // An <img src>, a new tab: the browser opens a Coordinator's stored file and the file a reply names
  // as it opens an issue's, with no headers of its own (API 92, artifacts.md「给 Web 的接口」).
  it('Coordinator 的两条文件路由（GET、HEAD）也收 query 里的版本；别的路由、方法照旧要头，登录照旧要', async () => {
    const server = await startTestServer();
    const query = `apiVersion=${API_VERSION}&tunnelVersion=${TUNNEL_VERSION}`;
    const cookie = { cookie: server.api.cookie! };
    const passed = [
      ['GET', `/api/coordinators/crd_x/files/cfl_a?${query}`],
      ['GET', `/api/coordinators/crd_x/files/cfl_a?view=page&${query}`],
      ['HEAD', `/api/coordinators/crd_x/files/cfl_a?${query}`],
      ['GET', `/api/coordinators/crd_x/reply-files/1?${query}`],
    ] as const;
    for (const [method, path] of passed) {
      const response = await fetch(server.url + path, { method, headers: cookie });
      // Past the gate: the Coordinator is not there.
      expect([method, path, response.status]).toEqual([method, path, 404]); expectHeaders(response);
      const anonymous = await fetch(server.url + path, { method });
      expect([method, path, anonymous.status]).toEqual([method, path, 401]); expectHeaders(anonymous);
    }
    const refused = [
      ['GET', `/api/coordinators/crd_x/reply-files/1/state?${query}`],
      ['GET', `/api/coordinators/crd_x/files/cfl_a/more?${query}`],
      ['GET', `/api/coordinators/crd_x?${query}`],
      ['GET', `/api/coordinators/crd_x/thread?${query}`],
      ['POST', `/api/coordinators/crd_x/files/cfl_a?${query}`],
      ['DELETE', `/api/coordinators/crd_x/reply-files/1?${query}`],
    ] as const;
    for (const [method, path] of refused) {
      const response = await fetch(server.url + path, { method, headers: cookie });
      expect([method, path, response.status]).toEqual([method, path, 428]); expectHeaders(response);
    }
    const mismatch = await fetch(server.url + `/api/coordinators/crd_x/files/cfl_a?apiVersion=${API_VERSION + 1}&tunnelVersion=${TUNNEL_VERSION}`, { headers: cookie });
    expect(mismatch.status).toBe(409);
  });
  it('build 默认 dev，拒绝不受控字符或超长配置', () => {
    expect(loadConfig({ VIBENCH_DISPATCHER_SECRET: 'test' }).buildId).toBe('dev');
    for (const build of ['bad build', 'a'.repeat(129), '<script>']) expect(() => loadConfig({ VIBENCH_DISPATCHER_SECRET: 'test', VIBENCH_BUILD_ID: build })).toThrow();
  });
});
