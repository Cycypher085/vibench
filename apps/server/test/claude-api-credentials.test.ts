import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it, vi } from '@vibench/test-kit';
import { loadConfig } from '../src/config.ts';
import { AnthropicHttp } from '../src/domain/anthropic-http.ts';
import { ClaudeApiCredentialsService, maskApiKey } from '../src/domain/claude-api-credentials.ts';
import { PASSWORD, startTestServer, type TestServer } from './support/harness.ts';
import { hostedServer, PASSKEY, registerDevice } from './support/passkeys.ts';
import { openStream } from './support/stream.ts';

const PATH = '/api/claude-api-credentials';
const KEY = 'sk-ant-fixture-one-1234';
const OTHER_KEY = 'sk-ant-fixture-two-5678';
const EMPTY = { configured: false, keyPreview: null, unreadable: false, balanceLowAt: null, updatedAt: null };
const SUCCESS = () => Response.json({ type: 'message' });

function accountId(server: TestServer): string {
  return String(server.runtime.db.$client.prepare("SELECT id FROM users WHERE username = 'admin'").get()?.id);
}

function pausedJson(body: object) {
  const reading = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const stream = new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        reading.resolve();
        await resume.promise;
        controller.enqueue(new TextEncoder().encode(JSON.stringify(body)));
        controller.close();
      },
    },
    { highWaterMark: 0 },
  );
  return { stream, reading: reading.promise, resume: resume.resolve };
}

describe('Claude API 凭证', () => {
  it('保存的 Key 加密，换派生密钥或换账号后无法读取；GET、删除和推送都只用凭证视图', async () => {
    const server = await startTestServer();
    const { api, runtime } = server;
    const user = accountId(server);
    const stream = await openStream(server);
    expect((await api.get(PATH)).body).toEqual(EMPTY);
    const saved = await api.put(PATH, { apiKey: KEY });
    expect(saved.status).toBe(200);
    expect(saved.headers.get('cache-control')).toBe('no-store');
    expect(saved.body).toEqual({
      ...EMPTY,
      configured: true,
      keyPreview: 'sk-ant-…1234',
      updatedAt: expect.any(String),
    });
    expect(await stream.waitForEvent('claude_api.updated')).toEqual({
      type: 'claude_api.updated',
      credentials: saved.body,
    });
    expect((await api.get(PATH)).body).toEqual(saved.body);
    const db = runtime.db.$client;
    const row = db.prepare('SELECT * FROM claude_api_credentials').get()!;
    expect(row.apiKeyEncrypted).toMatch(/^v1:[\w-]+:[\w-]+:[\w-]+$/);
    expect(JSON.stringify(row)).not.toContain(KEY);
    expect(runtime.claudeApiCredentials.resolveKey(user)).toEqual({
      ok: true,
      apiKey: KEY,
      credentialVersion: expect.any(String),
    });

    const rotated = new ClaudeApiCredentialsService(
      runtime.db,
      runtime.bus,
      'rotated-test-key',
      server.clock.now,
      async () => ({ ok: true }),
    );
    expect(rotated.resolveKey(user)).toEqual({ ok: false, reason: 'unreadable' });
    expect(rotated.getView(user)).toEqual({ ...saved.body, unreadable: true });

    db.prepare(
      "INSERT INTO users SELECT 'other-user', 'other', passwordHash, createdAt, updatedAt FROM users WHERE id = ?",
    ).run(user);
    const otherApi = server.anonymous();
    expect((await otherApi.login('other', PASSWORD)).status).toBe(200);
    const otherStream = await openStream({ ...server, api: otherApi });
    expect((await otherApi.get(PATH)).body).toEqual(EMPTY);
    expect((await otherApi.delete(PATH)).status).toBe(204);
    expect((await otherApi.post(`${PATH}/test`, {})).body.error.code).toBe('claude_api_key_missing');
    const otherSaved = await otherApi.put(PATH, { apiKey: OTHER_KEY, userId: user });
    expect(otherSaved.body.keyPreview).toBe('sk-ant-…5678');
    expect((await api.get(PATH)).body).toEqual(saved.body);
    db.prepare('UPDATE claude_api_credentials SET apiKeyEncrypted = ? WHERE userId = ?').run(
      row.apiKeyEncrypted!,
      'other-user',
    );
    expect((await otherApi.get(PATH)).body.unreadable).toBe(true);
    db.prepare('DELETE FROM users WHERE id = ?').run('other-user');
    expect(db.prepare('SELECT userId FROM claude_api_credentials').all()).toEqual([{ userId: user }]);
    expect((await api.delete(PATH)).status).toBe(204);
    expect(await stream.waitForEvent('claude_api.updated', (event) => !event.credentials.configured)).toEqual({
      type: 'claude_api.updated',
      credentials: EMPTY,
    });
    expect(otherStream.events.filter((event) => event.type === 'claude_api.updated')).toEqual([
      { type: 'claude_api.updated', credentials: otherSaved.body },
    ]);
    expect(stream.events.filter((event) => event.type === 'claude_api.updated')).toEqual([
      { type: 'claude_api.updated', credentials: saved.body },
      { type: 'claude_api.updated', credentials: EMPTY },
    ]);
    expect((await server.anonymous().get(PATH)).status).toBe(401);
  });

  it('拒绝空和异常输入，短 Key 全遮住，上游正文和异常都不出现在响应或日志', async () => {
    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const fetcher = vi
      .fn<NonNullable<ConstructorParameters<typeof AnthropicHttp>[1]>>()
      .mockResolvedValueOnce(Response.json({ error: { type: 'authentication_error', message: KEY } }, { status: 401 }))
      .mockRejectedValueOnce(new Error(KEY));
    const { api } = await startTestServer({}, undefined, { anthropicFetch: fetcher, logger });
    for (const apiKey of ['', null, 42, {}, '   ', ` ${KEY}`, KEY + '\r\n', '非 ASCII', 'a'.repeat(1025)]) {
      expect((await api.put(PATH, { apiKey })).status).toBe(400);
      expect((await api.post(`${PATH}/test`, { apiKey })).status).toBe(400);
    }
    const badJson = await fetch(api.baseUrl + PATH, {
      method: 'PUT',
      headers: api.headers(),
      body: `{"apiKey":"${KEY}", invalid`,
    });
    expect(badJson.status).toBe(400);
    expect(await badJson.text()).not.toContain(KEY);
    expect(fetcher).not.toHaveBeenCalled();
    expect((await api.put(PATH, { apiKey: 'abc' })).body.keyPreview).toBe('…');
    for (const code of ['invalid_key', 'network']) {
      const response = await api.post(`${PATH}/test`, { apiKey: KEY });
      expect(response).toMatchObject({ status: 200, body: { ok: false, error: { code } } });
      expect(JSON.stringify(response.body)).not.toContain(KEY);
    }
    expect(JSON.stringify([logger.info.mock.calls, logger.warn.mock.calls, logger.error.mock.calls])).not.toContain(
      KEY,
    );
  });

  it('只用已保存 Key 的成功清余额告警，保留开始测试后传入的告警和换 Key 后的状态', async () => {
    const fetcher = vi
      .fn<NonNullable<ConstructorParameters<typeof AnthropicHttp>[1]>>()
      .mockImplementation(async () => SUCCESS());
    const server = await startTestServer({}, undefined, { anthropicFetch: fetcher });
    const { api, clock, runtime } = server;
    const credentials = runtime.claudeApiCredentials;
    const user = accountId(server);
    const instant = () => clock.now().toISOString();
    clock.freeze();
    const saved = (await api.put(PATH, { apiKey: KEY })).body;
    clock.advance(1);
    const low = instant();
    credentials.markBalanceLow(user, low);
    credentials.clearBalanceLow(user, low);
    expect((await api.get(PATH)).body.balanceLowAt).toBe(low);
    clock.advance(1);
    expect((await api.post(`${PATH}/test`, { apiKey: OTHER_KEY })).body).toEqual({ ok: true });
    expect((await api.get(PATH)).body).toEqual({ ...saved, balanceLowAt: low });
    expect(new Headers(fetcher.mock.calls[0]![1].headers).get('x-api-key')).toBe(OTHER_KEY);

    const reply = Promise.withResolvers<Response>();
    const started = Promise.withResolvers<void>();
    fetcher.mockImplementationOnce(async () => {
      started.resolve();
      return reply.promise;
    });
    const pending = api.post(`${PATH}/test`, {});
    await started.promise;
    clock.advance(1);
    const newer = instant();
    credentials.markBalanceLow(user, newer);
    reply.resolve(SUCCESS());
    expect((await pending).body).toEqual({ ok: true });
    expect((await api.get(PATH)).body.balanceLowAt).toBe(newer);
    expect(new Headers(fetcher.mock.calls[1]![1].headers).get('x-api-key')).toBe(KEY);

    clock.advance(1);
    expect((await api.post(`${PATH}/test`, {})).body).toEqual({ ok: true });
    credentials.markBalanceLow(user, newer);
    expect((await api.get(PATH)).body).toEqual(saved);

    const oldReply = Promise.withResolvers<Response>();
    const oldStarted = Promise.withResolvers<void>();
    fetcher.mockImplementationOnce(async () => {
      oldStarted.resolve();
      return oldReply.promise;
    });
    const oldTest = api.post(`${PATH}/test`);
    await oldStarted.promise;
    const previous = credentials.resolveKey(user);
    if (!previous.ok) throw new Error('missing saved fixture');
    const replacement = (await api.put(PATH, { apiKey: OTHER_KEY })).body;
    credentials.markBalanceLow(user, instant(), previous.credentialVersion);
    expect((await api.get(PATH)).body).toEqual(replacement);
    credentials.markBalanceLow(user, instant());
    oldReply.resolve(SUCCESS());
    expect((await oldTest).body).toEqual({ ok: true });
    expect((await api.get(PATH)).body).toEqual({ ...replacement, balanceLowAt: instant() });
  });

  it('托管登录在五分钟边界要求补验，测已保存 Key 可以继续，经 WebAuthn 补验后恢复', async () => {
    const fetcher = vi.fn(async () => SUCCESS());
    const server = await hostedServer({}, { anthropicFetch: fetcher });
    server.clock.freeze();
    const { device, authenticator } = await registerDevice(server);
    expect((await device.json('PUT', PATH, { apiKey: KEY })).status).toBe(200);
    server.clock.advance(300_000);
    for (const [method, path, body] of [
      ['PUT', PATH, {}],
      ['DELETE', PATH, undefined],
      ['POST', `${PATH}/test`, { apiKey: OTHER_KEY }],
    ] as const) {
      const result = await device.json(method, path, body);
      expect(result).toMatchObject({ status: 403, body: { error: { code: 'passkey_verification_required' } } });
    }
    expect(fetcher).not.toHaveBeenCalled();
    expect((await device.json('GET', PATH)).body.keyPreview).toBe('sk-ant-…1234');
    expect((await device.json('POST', `${PATH}/test`, {})).body).toEqual({ ok: true });
    const options = await device.json('POST', `${PASSKEY}/verify/options`);
    expect(
      (
        await device.json(
          'POST',
          `${PASSKEY}/verify`,
          authenticator.login({ challenge: options.body.challenge, counter: 1 }),
        )
      ).status,
    ).toBe(200);
    expect((await device.json('POST', `${PATH}/test`, { apiKey: OTHER_KEY })).body).toEqual({ ok: true });
    expect((await device.json('DELETE', PATH)).status).toBe(204);
  });

  it('同一隧道退出时，等待正文的保存、测试新 Key 和测试已保存 Key 都被拒绝', async () => {
    const fetcher = vi.fn(async () => SUCCESS());
    const server = await hostedServer({}, { anthropicFetch: fetcher });
    const { device } = await registerDevice(server);
    expect((await device.json('PUT', PATH, { apiKey: KEY })).status).toBe(200);
    const saved = (await server.api.get(PATH)).body;
    const uploads = [
      ['PUT', PATH, { apiKey: OTHER_KEY }],
      ['POST', `${PATH}/test`, { apiKey: OTHER_KEY }],
      ['POST', `${PATH}/test`, {}],
    ] as const;
    const pending = uploads.map(([method, path, body]) => {
      const upload = pausedJson(body);
      return { ...upload, result: device.json(method, path, upload.stream) };
    });
    let logout;
    try {
      await Promise.all(pending.map(({ reading }) => reading));
      logout = await device.json('POST', '/api/auth/logout');
    } finally {
      for (const upload of pending) upload.resume();
    }
    const results = await Promise.all(pending.map(({ result }) => result));
    expect(logout.status).toBe(204);
    expect(results.map(({ status, body }) => [status, body.error?.code])).toEqual(
      uploads.map(() => [401, 'unauthorized']),
    );
    expect((await server.api.get(PATH)).body).toEqual(saved);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('保存正文上传期间完成通行密钥补验，保存使用当前的补验时间', async () => {
    const server = await hostedServer();
    server.clock.freeze();
    const { device, authenticator } = await registerDevice(server);
    const upload = pausedJson({ apiKey: KEY });
    const pending = device.json('PUT', PATH, upload.stream);
    try {
      await upload.reading;
      server.clock.advance(300_000);
      const options = await device.json('POST', `${PASSKEY}/verify/options`);
      const verified = await device.json(
        'POST',
        `${PASSKEY}/verify`,
        authenticator.login({ challenge: options.body.challenge, counter: 1 }),
      );
      expect(verified.status).toBe(200);
    } finally {
      upload.resume();
    }
    expect((await pending).status).toBe(200);
  });
});

describe('Anthropic 连接测试', () => {
  it.each([
    { label: '无认证', userinfo: '', decoded: undefined },
    { label: '仅用户名', userinfo: 'fixture%2Buser@', decoded: 'fixture+user:' },
    { label: '仅密码', userinfo: ':fixture%40password@', decoded: ':fixture@password' },
    { label: '用户名和密码', userinfo: 'fixture%2Buser:fixture%40password@', decoded: 'fixture+user:fixture@password' },
  ])('代理认证（$label）仅用于 CONNECT，CONNECT 不带上游 Key', async ({ userinfo, decoded }) => {
    const seen: unknown[] = [];
    const expectedAuth = decoded === undefined ? undefined : `Basic ${Buffer.from(decoded).toString('base64')}`;
    const proxy = createServer();
    proxy.on('connect', (request, socket) => {
      seen.push([
        request.url,
        request.headers['x-api-key'] === undefined,
        request.headers['proxy-authorization'] === expectedAuth,
      ]);
      socket.end('HTTP/1.1 407 Proxy Authentication Required\r\nConnection: close\r\n\r\n');
    });
    proxy.listen(0, '127.0.0.1');
    await once(proxy, 'listening');
    const { port } = proxy.address() as AddressInfo;
    const client = new AnthropicHttp(`http://${userinfo}127.0.0.1:${port}`);
    try {
      expect(await client.testKey(KEY)).toMatchObject({ ok: false, error: { code: 'network' } });
      expect(seen).toEqual([['api.anthropic.com:443', true, true]]);
    } finally {
      await client.close();
      await new Promise<void>((resolve) => proxy.close(() => resolve()));
    }
  });

  it('推送代理认证字段无法解码时 Server 照常启动，连接测试返回网络错误且不直连', async () => {
    const proxy = 'http://fixture:%ZZ@127.0.0.1:9';
    const config = loadConfig({ VIBENCH_DISPATCHER_SECRET: 'synthetic', VIBENCH_PUSH_PROXY: proxy });
    const fetcher = vi.fn(async () => SUCCESS());
    const { api } = await startTestServer(
      { anthropicProxy: config.anthropicProxy, pushProxy: config.pushProxy },
      undefined,
      { anthropicFetch: fetcher },
    );
    expect((await api.get(PATH)).status).toBe(200);
    expect(await api.post(`${PATH}/test`, { apiKey: KEY })).toMatchObject({
      status: 200,
      body: { ok: false, error: { code: 'network' } },
    });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('使用固定的 HTTPS Messages 入口和一个输出 token，代理按专用、推送、无代理的顺序配置', async () => {
    const base = { VIBENCH_DISPATCHER_SECRET: 'synthetic' };
    const push = 'http://localhost:1234';
    const dedicated = 'https://fixture@localhost:4321';
    expect(loadConfig(base).anthropicProxy).toBeUndefined();
    expect(loadConfig({ ...base, VIBENCH_PUSH_PROXY: push }).anthropicProxy).toBe(push);
    const config = loadConfig({ ...base, VIBENCH_PUSH_PROXY: push, VIBENCH_ANTHROPIC_PROXY: dedicated });
    expect(config).toMatchObject({ anthropicProxy: dedicated, pushProxy: push });
    expect(() => loadConfig({ ...base, VIBENCH_ANTHROPIC_PROXY: 'socks5://localhost:3210' })).toThrow();
    const call = vi.fn<NonNullable<ConstructorParameters<typeof AnthropicHttp>[1]>>(async () => SUCCESS());
    const client = new AnthropicHttp(config.anthropicProxy, call);
    try {
      expect(await client.testKey(KEY)).toEqual({ ok: true });
      const [url, request] = call.mock.calls[0]!;
      expect(url).toBe('https://api.anthropic.com/v1/messages');
      expect(request).toMatchObject({ method: 'POST', redirect: 'error', proxy: new URL(dedicated) });
      expect(JSON.parse(String(request.body))).toMatchObject({ model: 'claude-haiku-5-5', max_tokens: 1 });
      const headers = new Headers(request.headers);
      expect(headers.get('x-api-key')).toBe(KEY);
      expect(headers.has('proxy-authorization')).toBe(false);
    } finally {
      await client.close();
    }
  });

  it.each([
    [401, 'authentication_error', 'invalid x-api-key', 'invalid_key'],
    [402, 'billing_error', 'Payment needed', 'balance_low'],
    [400, 'invalid_request_error', 'Your credit balance is too low to access the Anthropic API.', 'balance_low'],
    [400, 'invalid_request_error', 'The input mentions credit balance.', 'upstream'],
    [407, undefined, undefined, 'network'],
    [429, 'rate_limit_error', 'Too many requests', 'upstream'],
    [529, 'overloaded_error', 'Busy', 'upstream'],
    [502, undefined, undefined, 'upstream'],
  ])('分类 HTTP %s %s', async (status, type, message, code) => {
    const response = type
      ? Response.json({ type: 'error', error: { type, message } }, { status })
      : new Response('<html>', { status });
    const client = new AnthropicHttp(undefined, async () => response);
    expect(await client.testKey(KEY)).toMatchObject({ ok: false, error: { code } });
  });
});

it('遮罩至多显示前七位和后四位，固定种子覆盖短值、边界和长值', () => {
  for (let n = 0; n < 200; n++) {
    const input = createHash('sha256').update(`mask-20261204:${n}`).digest('hex').repeat(4).slice(0, n);
    const masked = maskApiKey(input);
    expect(masked).toBe(n <= 11 ? '…' : `${input.slice(0, 7)}…${input.slice(-4)}`);
    if (input) expect(masked).not.toContain(input);
  }
});
