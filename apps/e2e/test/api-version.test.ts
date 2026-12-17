// Real HTTP/version gate, without Dispatcher, Claude, Codex or Web.
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { API_VERSION, API_VERSION_HEADER, TUNNEL_VERSION, TUNNEL_VERSION_HEADER, parseVersionInfo } from '@vibench/connection/version';
import { Api } from '../src/api.ts';
import { E2E_DIR, Run } from '../src/run.ts';
import { startServer, type ServerHandle } from '../src/server.ts';
import { PushRecorder } from '../src/stream.ts';
import { waitFor } from '../src/wait.ts';

describe('e2e/stack 请求助手通过真实 Server 版本闸门（不启动 Agent）', () => {
  let run: Run;
  let server: ServerHandle;
  const streams: PushRecorder[] = [];
  beforeAll(async () => {
    run = new Run({ prefix: 'vibench-api-version-', logsIn: join(E2E_DIR, 'tmp', 'api-version') });
    server = await startServer(run);
  });
  afterAll(async () => {
    for (const stream of streams) stream.close();
    if (!run) return;
    const cleanup = await run.stopAll();
    run.remove();
    expect(cleanup.remaining).toEqual([]);
  });
  async function loggedIn(): Promise<Api> {
    const api = new Api(server.url);
    await api.login(server.username, server.password);
    return api;
  }
  it('密码登录带版本，仍保存 cookie；原生缺版本请求仍被拒绝', async () => {
    const missing = await fetch(`${server.url}/api/auth/login`, { method: 'POST' });
    expect(missing.status).toBe(428);
    expect(await missing.json()).toMatchObject({ error: { code: 'version_required' } });
    const api = await loggedIn();
    expect(api.cookie).toMatch(/^vibench_session=.+/);
    const me = await api.request<{ user: { username: string } }>('GET', '/api/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.user.username).toBe(server.username);
  });
  it('通用 JSON 读写和无正文 204 保持原来的状态/正文语义', async () => {
    const api = await loggedIn();
    expect(await api.projects()).toEqual([]);
    const invalid = await api.request('POST', '/api/issues/preview', {});
    expect(invalid.status).toBe(400);
    expect(invalid.body).toMatchObject({ error: { code: 'invalid_request' } });
    expect(await api.request('POST', '/api/auth/logout')).toEqual({ status: 204, body: null });
  });
  it('文件下载带版本，返回文件路由的 404 和原始字节，而不是版本错误', async () => {
    const api = await loggedIn();
    const file = await api.file('iss_missing', 'fil_missing');
    expect(file.status).toBe(404);
    expect(file.headers.get(API_VERSION_HEADER)).toBe(String(API_VERSION));
    expect(file.headers.get(TUNNEL_VERSION_HEADER)).toBe(String(TUNNEL_VERSION));
    expect(JSON.parse(file.bytes.toString())).toMatchObject({ error: { code: 'not_found' } });
  });
  it('推送带版本 query，能收到真实 ready 并关闭连接', async () => {
    const api = await loggedIn();
    const recorder = new PushRecorder(server.url, api.cookie);
    streams.push(recorder);
    await recorder.open();
    const ready = await waitFor('versioned ready', () => recorder.messages.find(message => message.data.type === 'ready'), { timeoutMs: 3000, everyMs: 20 });
    expect(parseVersionInfo(ready.data.versions)).toMatchObject({ apiVersion: API_VERSION, tunnelVersion: TUNNEL_VERSION });
    recorder.close();
  });
});
