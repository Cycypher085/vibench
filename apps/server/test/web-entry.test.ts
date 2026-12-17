import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { type AddressInfo, createConnection } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from '@vibench/test-kit';
import { API_VERSION, TUNNEL_VERSION } from '@vibench/connection/version';
import { loadConfig } from '../src/config.ts';
import { validateTunnelPath } from '../src/relay/ingress.ts';
import { SECRET, createIssue, createProject, startTestServer, type TestServer, USERNAME, PASSWORD } from './support/harness.ts';
import { waitFor } from './support/wait.ts';

function makeDist(): string {
  const dist = mkdtempSync(join(tmpdir(), 'vibench-web-dist-'));
  mkdirSync(join(dist, 'assets'));
  writeFileSync(join(dist, 'index.html'), '<!doctype html><title>Vibench</title>');
  writeFileSync(join(dist, 'sw.js'), 'self.skipWaiting();');
  writeFileSync(join(dist, 'manifest.webmanifest'), '{"name":"Vibench"}');
  writeFileSync(join(dist, 'assets', 'x.js'), 'console.log(1);');
  return dist;
}

async function webServer(): Promise<{ server: TestServer; web: string; webPort: number }> {
  const server = await startTestServer({ webDist: makeDist(), webPort: 0 });
  const address = server.runtime.webServer?.address() as AddressInfo;
  return { server, web: `http://127.0.0.1:${address.port}`, webPort: address.port };
}

const versions = { 'X-Vibench-Api-Version': String(API_VERSION), 'X-Vibench-Tunnel-Version': String(TUNNEL_VERSION) };

it('浏览器入口：/api/auth/me 未登录是 401，登录接口能到达 Server，登录后能用', async () => {
  const { web } = await webServer();
  expect((await fetch(`${web}/api/auth/me`, { headers: versions })).status).toBe(401);
  const wrong = await fetch(`${web}/api/auth/login`, {
    method: 'POST',
    headers: { ...versions, 'content-type': 'application/json' },
    body: JSON.stringify({ username: USERNAME, password: 'wrong' }),
  });
  expect(wrong.status).toBe(401);
  const login = await fetch(`${web}/api/auth/login`, {
    method: 'POST',
    headers: { ...versions, 'content-type': 'application/json' },
    body: JSON.stringify({ username: USERNAME, password: PASSWORD }),
  });
  expect(login.status).toBe(200);
  const cookie = login.headers.getSetCookie()[0]!.split(';')[0]!;
  expect((await fetch(`${web}/api/auth/me`, { headers: { ...versions, cookie } })).status).toBe(200);
});

it('浏览器入口：推送流每一条事件在流结束前就收到', async () => {
  const { server, web } = await webServer();
  const abort = new AbortController();
  const response = await fetch(`${web}/api/stream?apiVersion=${API_VERSION}&tunnelVersion=${TUNNEL_VERSION}`, {
    headers: { ...server.api.headers(), accept: 'text/event-stream' },
    signal: abort.signal,
  });
  expect(response.status).toBe(200);
  let text = '';
  const reading = (async () => {
    const decoder = new TextDecoder();
    for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) text += decoder.decode(chunk, { stream: true });
  })().catch(() => undefined);
  await waitFor(() => text.includes('"ready"'), 'ready event');
  const before = text.length;
  await server.connectDispatcher();
  const project = await createProject(server);
  await createIssue(server, project.id);
  await waitFor(() => text.length > before, 'a later event on the open stream');
  abort.abort();
  await reading;
});

it('页面和 sw.js no-cache 带 ETag，带 If-None-Match 得 304；/ 之外的页面路径回落 index.html', async () => {
  const { web } = await webServer();
  for (const path of ['/', '/some/page', '/sw.js']) {
    const first = await fetch(web + path);
    expect(first.status).toBe(200);
    expect(first.headers.get('cache-control')).toBe('no-cache');
    const etag = first.headers.get('etag');
    expect(etag).toBeTruthy();
    const second = await fetch(web + path, { headers: { 'if-none-match': etag! } });
    expect(second.status).toBe(304);
  }
  expect(await (await fetch(`${web}/some/page`)).text()).toContain('<title>Vibench</title>');
  expect((await fetch(`${web}/manifest.webmanifest`)).headers.get('content-type')).toContain('application/manifest+json');
});

it('/assets/ 下的文件 immutable；缺失的 404、不回落、不带缓存头', async () => {
  const { web } = await webServer();
  const found = await fetch(`${web}/assets/x.js`);
  expect(found.status).toBe(200);
  expect(found.headers.get('cache-control')).toContain('immutable');
  expect(found.headers.get('cache-control')).toContain('max-age=31536000');
  const missing = await fetch(`${web}/assets/gone.js`);
  expect(missing.status).toBe(404);
  expect(missing.headers.get('cache-control')).toBeNull();
  expect(await missing.text()).not.toContain('<title>');
  expect((await fetch(`${web}/other.js`)).status).toBe(404);
});

it('申请返回正在监听的本机浏览器入口，批准页直接打开可加载 Web', async () => {
  const { server, web } = await webServer();
  const request = await server.anonymous().post('/api/cli/authorizations', { name: 'local' });
  expect(request.body.localUrl).toBe(web + '/account/cli/authorize?code=' + request.body.userCode);
  expect(await (await fetch(request.body.localUrl)).text()).toContain('<title>Vibench</title>');
});

it('内部接口在浏览器入口上是 404', async () => {
  const { web } = await webServer();
  for (const path of ['/dispatcher/x', '/agent/v1/issues', '/cli/download', '/healthz', '/cli/x', '/cli/authorize', '/mcp/crd_test/router'])
    expect((await fetch(web + path)).status, path).toBe(404);
});

/** A request written by hand: fetch would normalise the dot segments before sending. */
function raw(port: number, path: string, method = 'GET'): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = createConnection({ host: '127.0.0.1', port }, () =>
      socket.write(
        `${method} ${path} HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\nContent-Type: application/json\r\n` +
          `Content-Length: 2\r\nX-Vibench-Api-Version: ${API_VERSION}\r\nX-Vibench-Tunnel-Version: ${TUNNEL_VERSION}\r\n\r\n{}`,
      ),
    );
    let text = '';
    socket.on('data', (chunk) => (text += chunk));
    socket.on('end', () => resolve(text));
    socket.on('error', reject);
  });
}

it.each([
  ['GET', '/api/../healthz'],
  ['GET', '/api/%2e%2e/cli/download/darwin-arm64'],
  ['GET', '/api/v1/../../dispatcher/download/darwin-arm64'],
  ['POST', '/api/.%2E/dispatcher/pair'],
  ['GET', '/api/../agent/v1/issue'],
  ['GET', '//x/api/../../../healthz'],
  ['GET', 'http://127.0.0.1/api/../healthz'],
])('经点号路径从 /api/ 绕到内部接口（%s %s，Server 会把它规范成内部路径）：仍是 404', async (method, path) => {
  const { webPort } = await webServer();
  const answer = await raw(webPort, path, method);
  expect(answer.split('\r\n')[0]).toBe('HTTP/1.1 404 Not Found');
  expect(answer).not.toMatch(/"ok":true|"error"/);
});

it('规范化之后仍是 /api/ 的照常到 Server', async () => {
  const { webPort } = await webServer();
  for (const path of ['/api/./auth/me', '/assets/../api/auth/me'])
    expect((await raw(webPort, path)).split('\r\n')[0], path).toBe('HTTP/1.1 401 Unauthorized');
});

it('设了 dist 时 4630 上 GET / 仍是 404；隧道仍拒绝静态路径', async () => {
  const { server } = await webServer();
  expect((await fetch(`${server.url}/`)).status).toBe(404);
  expect((await fetch(`${server.url}/index.html`)).status).toBe(404);
  for (const path of ['/index.html', '/', '/assets/x.js', '/sw.js']) expect(() => validateTunnelPath(path)).toThrow();
});

it('三个安全头都在，API 已有的 X-Frame-Options 不被覆盖', async () => {
  const { server, web } = await webServer();
  for (const path of ['/', '/assets/x.js', '/assets/gone.js', '/healthz', '/api/auth/me']) {
    const response = await fetch(web + path, { headers: versions });
    expect(response.headers.get('x-content-type-options'), path).toBe('nosniff');
    expect(response.headers.get('referrer-policy'), path).toBe('same-origin');
    expect(response.headers.get('x-frame-options'), path).toBeTruthy();
  }
  void server;
});

it('访问日志一行文本，不含 Cookie 和 Authorization', async () => {
  const lines: string[] = [];
  const server = await startTestServer({ webDist: makeDist(), webPort: 0 }, undefined, {
    webLog: (line) => lines.push(line),
  });
  const { port } = server.runtime.webServer!.address() as AddressInfo;
  await fetch(`http://127.0.0.1:${port}/some/page`, { headers: { cookie: 'vibench_session=SECRET-VALUE', authorization: 'Bearer TOP' } });
  await waitFor(() => lines.length > 0, 'an access log line');
  expect(lines[0]).toMatch(/^GET \/some\/page 200 \d+ms$/);
  expect(lines.join('\n')).not.toMatch(/SECRET-VALUE|TOP/);
});

it('浏览器入口只监听 127.0.0.1', async () => {
  const { server } = await webServer();
  expect((server.runtime.webServer!.address() as AddressInfo).address).toBe('127.0.0.1');
});

it('两项配置：都不设时不开第二个端口，只设一项时报错', async () => {
  expect(loadConfig({ VIBENCH_DISPATCHER_SECRET: SECRET }).webDist).toBeUndefined();
  expect(() => loadConfig({ VIBENCH_DISPATCHER_SECRET: SECRET, VIBENCH_WEB_PORT: '4638' })).toThrow();
  expect(() => loadConfig({ VIBENCH_DISPATCHER_SECRET: SECRET, VIBENCH_WEB_DIST: makeDist() })).toThrow();
  const both = loadConfig({ VIBENCH_DISPATCHER_SECRET: SECRET, VIBENCH_WEB_DIST: makeDist(), VIBENCH_WEB_PORT: '4638' });
  expect(both.webPort).toBe(4638);
  const plain = await startTestServer();
  expect(plain.runtime.webServer).toBeUndefined();
});

it('dist 里没有 index.html 时启动报错', async () => {
  const empty = mkdtempSync(join(tmpdir(), 'vibench-web-empty-'));
  expect(() => loadConfig({ VIBENCH_DISPATCHER_SECRET: SECRET, VIBENCH_WEB_DIST: empty, VIBENCH_WEB_PORT: '4638' })).toThrow(/index\.html/);
});

