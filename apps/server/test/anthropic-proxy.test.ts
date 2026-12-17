import type { IncomingMessage, ServerResponse } from 'node:http';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from '@vibench/test-kit';
import { AnthropicHttp, anthropicHttpsFetch } from '../src/domain/anthropic-http.ts';
import {
  type Certificate,
  type FakeProxyOptions,
  fakeProxy,
  fakeTarget,
  testCertificate,
} from './support/fake-proxy.ts';

// 「测试 Claude API Key」goes through its proxy on both runtimes (server-on-bun M1, kb/docs/claude-safety.md). The real
// transport runs against a fake CONNECT proxy that tunnels to a fake api.anthropic.com. Under Bun, run these with the
// network cut off (a transport that ignored the proxy would connect to Anthropic itself).

const KEY = 'sk-ant-fixture-proxy-1234';
const NETWORK = { ok: false, error: { code: 'network' } };

let certificate: Certificate;
beforeAll(() => {
  certificate = testCertificate(['api.anthropic.com']);
});
afterAll(() => certificate.remove());

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

function message(response: ServerResponse): void {
  response.writeHead(200, { 'content-type': 'application/json' });
  response.end(JSON.stringify({ type: 'message' }));
}

async function setup(
  options: {
    answer?: (request: IncomingMessage, response: ServerResponse) => void;
    proxy?: FakeProxyOptions;
    userinfo?: string;
    /** Runs when the transport has the reply, before its body is read. */
    replied?: () => void;
  } = {},
) {
  const target = await fakeTarget(certificate, options.answer ?? ((_, response) => message(response)));
  const proxy = await fakeProxy({ target: target.port, ...options.proxy });
  const transport = anthropicHttpsFetch({ ca: certificate.cert });
  const client = new AnthropicHttp(`http://${options.userinfo ?? ''}127.0.0.1:${proxy.port}`, async (url, init) => {
    const reply = await transport(url, init);
    options.replied?.();
    return reply;
  });
  cleanups.push(
    () => target.close(),
    () => proxy.close(),
    () => client.close(),
  );
  return { target, proxy, client };
}

/** Sets variables of this process for one test: Bun reads NO_PROXY when the request is made. */
function environment(variables: Record<string, string>): void {
  for (const [name, value] of Object.entries(variables)) {
    const before = process.env[name];
    process.env[name] = value;
    cleanups.push(() => {
      if (before === undefined) delete process.env[name];
      else process.env[name] = before;
    });
  }
}

describe('Anthropic 连接测试经代理', () => {
  it('假代理收到 CONNECT，请求只经隧道到达上游，带着 Key', async () => {
    const { target, proxy, client } = await setup();

    expect(await client.testKey(KEY)).toEqual({ ok: true });

    expect(proxy.requests.map((request) => request.line)).toEqual(['CONNECT api.anthropic.com:443 HTTP/1.1']);
    expect(target.requests).toHaveLength(1);
    const [request] = target.requests;
    expect(request).toMatchObject({ method: 'POST', url: '/v1/messages' });
    expect(request!.headers).toMatchObject({
      host: 'api.anthropic.com',
      'x-api-key': KEY,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
      'content-length': String(Buffer.byteLength(request!.body)),
    });
    expect(JSON.parse(request!.body)).toMatchObject({ model: 'claude-haiku-5-5', max_tokens: 1 });
    expect(proxy.requests[0]!.headers['x-api-key']).toBeUndefined();
    expect(proxy.requests[0]!.headers['proxy-authorization']).toBeUndefined();
  });

  it.each([
    ['NO_PROXY=*', { NO_PROXY: '*', no_proxy: '*' }],
    ['NO_PROXY=目标主机', { NO_PROXY: 'api.anthropic.com', no_proxy: 'api.anthropic.com' }],
  ])('环境里设了 %s 时仍经代理', async (_label, variables) => {
    environment(variables);
    const { target, proxy, client } = await setup();

    expect(await client.testKey(KEY)).toEqual({ ok: true });

    expect(proxy.requests).toHaveLength(1);
    expect(target.requests).toHaveLength(1);
  });

  it('代理带用户名密码：认证只在给代理的 CONNECT 上，上游收到的头里没有它', async () => {
    const { target, proxy, client } = await setup({ userinfo: 'fixture%2Buser:fixture%40password@' });

    expect(await client.testKey(KEY)).toEqual({ ok: true });

    const basic = `Basic ${Buffer.from('fixture+user:fixture@password').toString('base64')}`;
    expect(proxy.requests.map((request) => request.headers['proxy-authorization'])).toEqual([basic]);
    expect(target.requests).toHaveLength(1);
    expect(target.requests[0]!.headers['proxy-authorization']).toBeUndefined();
    expect(JSON.stringify(target.requests[0]!.headers)).not.toContain(basic.slice('Basic '.length));
  });

  it.each([
    ['401', 'HTTP/1.1 401 Unauthorized', '{"error":{"type":"authentication_error"}}'],
    ['200 之外的成功码', 'HTTP/1.1 201 Created', '{"type":"message"}'],
    ['502', 'HTTP/1.1 502 Bad Gateway', 'upstream down'],
  ])('代理对 CONNECT 回 %s：是网络错误，代理的回复不当成上游的', async (_label, status, body) => {
    const reply = `${status}\r\nContent-Length: ${body.length}\r\nConnection: close\r\n\r\n${body}`;
    const { target, client } = await setup({ proxy: { reply } });

    expect(await client.testKey(KEY)).toMatchObject(NETWORK);

    expect(target.requests).toHaveLength(0);
  });

  it('上游回跳转：不跟过去，是网络错误', async () => {
    const { target, proxy, client } = await setup({
      answer: (_, response) => {
        response.writeHead(307, { location: 'https://api.anthropic.com/elsewhere' });
        response.end();
      },
    });

    expect(await client.testKey(KEY)).toMatchObject(NETWORK);

    expect(target.requests.map((request) => request.url)).toEqual(['/v1/messages']);
    expect(proxy.requests).toHaveLength(1);
  });

  it('回复超过 16 KB：停下不读完，算上游错误', async () => {
    const { client } = await setup({
      answer: (_, response) => {
        response.writeHead(200, { 'content-type': 'application/json' });
        // Never ended: only the limit lets the test finish.
        response.write(`{"type":"message","padding":"${'x'.repeat(20 * 1024)}`);
      },
    });

    expect(await client.testKey(KEY)).toMatchObject({ ok: false, error: { code: 'upstream' } });
  });

  it('代理一直不回 CONNECT：中止后马上返回网络错误，连代理的连接也关掉', async () => {
    const { proxy, client } = await setup({ proxy: { hang: true } });
    const abort = new AbortController();
    const closed = proxy.closed();

    const result = client.testKey(KEY, abort.signal);
    while (proxy.requests.length === 0) await new Promise((resolve) => setImmediate(resolve));
    abort.abort();

    expect(await result).toMatchObject(NETWORK);
    await closed;
    expect(proxy.open()).toBe(0);
  });

  it('回复读到一半被中止：返回网络错误', async () => {
    const abort = new AbortController();
    const { client } = await setup({
      answer: (_, response) => {
        response.writeHead(200, { 'content-type': 'application/json' });
        // Never ended: the rest of the body is not coming.
        response.write('{"type":');
      },
      replied: () => setImmediate(() => abort.abort()),
    });

    expect(await client.testKey(KEY, abort.signal)).toMatchObject(NETWORK);
  });

  it.each([
    ['读完', (body: ReadableStream<Uint8Array>) => new Response(body).text()],
    ['不读、直接取消', (body: ReadableStream<Uint8Array>) => body.cancel()],
  ])('回复%s之后，不再挂在中止信号上', async (_label, finish) => {
    const { proxy } = await setup();
    const { signal } = new AbortController();
    const added = vi.spyOn(signal, 'addEventListener');
    const removed = vi.spyOn(signal, 'removeEventListener');

    const reply = await anthropicHttpsFetch({ ca: certificate.cert })('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
      redirect: 'error',
      signal,
      proxy: new URL(`http://127.0.0.1:${proxy.port}`),
    });
    await finish(reply.body!);

    const [, listener] = added.mock.calls.find(([type]) => type === 'abort')!;
    await vi.waitFor(() => expect(removed).toHaveBeenCalledWith('abort', listener), { interval: 5 });
  });

  it('关闭时中止在途的请求', async () => {
    const { proxy, client } = await setup({ proxy: { hang: true } });

    const result = client.testKey(KEY);
    while (proxy.requests.length === 0) await new Promise((resolve) => setImmediate(resolve));
    await client.close();

    expect(await result).toMatchObject(NETWORK);
  });
});
