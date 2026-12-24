import { QueryCache, QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { API_VERSION, TUNNEL_VERSION } from '@vibench/connection/version';
import type { VersionInfo } from '@vibench/http';
import {
  ApiError,
  createApiClient,
  OutcomeUnknownError,
  retryQuery,
  VersionMismatchError,
} from '../src/lib/api/client.ts';
import { onlineWhileVersionsAllow } from '../src/lib/connection/online.ts';
import { keepDataOnVersionError } from '../src/lib/connection/queries.ts';
import { VersionGate, withVersionQuery } from '../src/lib/connection/version-gate.ts';
import { type EventSourceLike, PushStream } from '../src/lib/stream.ts';

// The page uses the server's API only while both say the same API and tunnel version
// (kb/plans/2026-10-29-hosted-pwa-relay/api-version.md「Web 对接与草稿」). The tests play the server.

const SAME: VersionInfo = { apiVersion: 1, tunnelVersion: 1, dispatcherProtocolVersion: 10, build: 'dev' };
const CLIENT = { apiVersion: 1, tunnelVersion: 1 };

interface Asked {
  url: string;
  method: string;
  headers: Headers;
  cache: RequestCache | undefined;
}

/**
 * A server behind fetch: /api/version answers `versions` (or what `query` says), every other path
 * answers `respond`, with the version headers of `versions` unless the response sets its own.
 */
function fakeHost(versions: VersionInfo = SAME) {
  const host = {
    versions,
    asked: [] as Asked[],
    /** The version query: an answer of its own, or the network failing. */
    query: undefined as (() => Response) | 'offline' | undefined,
    respond: (_asked: Asked): Response => json(200, { ok: true }),
    /** Whether a business response carries the version headers. */
    headers: true,
  };
  const fetch = vi.fn(async (input: string, init?: RequestInit) => {
    const asked: Asked = {
      url: input,
      method: init?.method ?? 'GET',
      headers: new Headers(init?.headers),
      cache: init?.cache,
    };
    host.asked.push(asked);
    if (input === '/api/version') {
      if (host.query === 'offline') throw new TypeError('Failed to fetch');
      return host.query?.() ?? json(200, host.versions, versionHeaders(host.versions));
    }
    const response = host.respond(asked);
    if (host.headers) {
      for (const [name, value] of Object.entries(versionHeaders(host.versions))) {
        if (!response.headers.has(name)) response.headers.set(name, value);
      }
    }
    return response;
  });
  return { host, fetch, business: () => host.asked.filter((asked) => asked.url !== '/api/version') };
}

function versionHeaders(versions: { apiVersion: number; tunnelVersion: number }): Record<string, string> {
  return {
    'X-Vibench-Api-Version': String(versions.apiVersion),
    'X-Vibench-Tunnel-Version': String(versions.tunnelVersion),
  };
}

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
}

function versionError(code: string, versions: unknown, status = 409): Response {
  return json(status, { error: { code, message: '页面与主机版本不一致' }, versions });
}

const versionQueries = (asked: Asked[]) => asked.filter((one) => one.url === '/api/version').length;

describe('版本闸门：查询', () => {
  /** A server whose version query answers only once `answer` is called. */
  function slowVersion(versions: VersionInfo = SAME) {
    const server = fakeHost(versions);
    const held = Promise.withResolvers<void>();
    const fetch: typeof server.fetch = vi.fn(async (input: string, init?: RequestInit) => {
      const response = server.fetch(input, init);
      if (input === '/api/version') await held.promise;
      return response;
    });
    return { ...server, fetch, answer: () => held.resolve() };
  }

  it('打开页面：读取和版本查询同时发出，写操作等查到一致才发出；都带上两个版本头；查询自己不带版本、不用缓存', async () => {
    const { host, fetch, answer } = slowVersion();
    const gate = new VersionGate({ fetch, client: CLIENT });
    const write = gate.fetch('/api/projects', { method: 'POST' });

    await gate.fetch('/api/projects');

    expect(gate.state).toEqual({ status: 'checking' });
    expect(host.asked.map((asked) => `${asked.method} ${asked.url}`)).toEqual([
      'GET /api/version',
      'GET /api/projects',
    ]);
    answer();
    await write;
    const [query, ...business] = host.asked;
    expect(query!.headers.has('X-Vibench-Api-Version')).toBe(false);
    expect(query!.cache).toBe('no-store');
    expect(business.map((asked) => asked.method)).toEqual(['GET', 'POST']);
    for (const asked of business) {
      expect(asked.headers.get('X-Vibench-Api-Version')).toBe('1');
      expect(asked.headers.get('X-Vibench-Tunnel-Version')).toBe('1');
    }
    expect(gate.state).toEqual({ status: 'equal', host: SAME });
  });

  it('托管页面不抢先：版本随隧道来，读取也等查到一致', async () => {
    const { fetch, business, answer } = slowVersion();
    const gate = new VersionGate({ fetch, client: CLIENT });
    gate.readsAhead = false;
    const read = gate.fetch('/api/projects');
    await Promise.resolve();
    expect(business()).toHaveLength(0);
    answer();
    await read;
    expect(business()).toHaveLength(1);
  });

  it('抢先发出的读取：版本先查到不一致，迟到的回答也不用；回答自己带着别的版本，当场就知道', async () => {
    const late = Promise.withResolvers<Response>();
    const newer = { ...SAME, apiVersion: 2 };
    const gate = new VersionGate({
      fetch: async (input) => (input === '/api/version' ? json(200, newer) : late.promise),
      client: CLIENT,
    });
    const read = gate.fetch('/api/projects');
    await gate.ready();
    late.resolve(json(200, { projects: [] }, versionHeaders(SAME)));
    await expect(read).rejects.toBeInstanceOf(VersionMismatchError);

    const { fetch, answer } = slowVersion(newer);
    const early = new VersionGate({ fetch, client: CLIENT });
    await expect(early.fetch('/api/projects')).rejects.toBeInstanceOf(VersionMismatchError);
    expect(early.state).toMatchObject({ status: 'mismatch', direction: 'web_older' });
    answer();
  });

  it.each([
    ['断网', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['代理替停掉的 Server 回答 5xx', async () => new Response('', { status: 502 })],
  ])('抢先发出的读取没人回答（%s）：原因由版本查询说，和等着的请求一样', async (_name, respond) => {
    const gate = new VersionGate({ fetch: respond, client: CLIENT });
    const api = createApiClient({ fetch: gate.fetch });
    await expect(api.listProjects()).rejects.toMatchObject({ code: 'network_error', detail: '版本查询没有回答' });
    expect(gate.state).toEqual({ status: 'offline' });
  });

  it('同时发出的请求、反复的检查只查一次版本', async () => {
    const { host, fetch } = fakeHost();
    const gate = new VersionGate({ fetch, client: CLIENT });

    await Promise.all([gate.check(), gate.check(), gate.fetch('/api/a'), gate.fetch('/api/b'), gate.check()]);

    expect(versionQueries(host.asked)).toBe(1);
  });

  it.each([
    ['主机的接口更新：网页落后', { apiVersion: 3, tunnelVersion: 2 }, 'web_older'],
    ['主机的隧道更旧：主机落后', { apiVersion: 2, tunnelVersion: 1 }, 'host_older'],
    ['接口高、隧道低：一高一低不猜方向', { apiVersion: 3, tunnelVersion: 1 }, 'mixed'],
  ] as const)('%s', async (_name, versions, direction) => {
    const { fetch, business } = fakeHost({ ...SAME, ...versions });
    const gate = new VersionGate({ fetch, client: { apiVersion: 2, tunnelVersion: 2 } });

    const state = await gate.check();

    expect(state).toEqual({ status: 'mismatch', direction, host: { ...SAME, ...versions } });
    await expect(gate.fetch('/api/projects')).rejects.toBeInstanceOf(VersionMismatchError);
    expect(business()).toHaveLength(0);
  });

  it('查到的版本带着诊断字段：Dispatcher 协议和构建号不同不算不一致', async () => {
    const { fetch } = fakeHost({ ...SAME, dispatcherProtocolVersion: 11, build: 'abc1234' });
    const gate = new VersionGate({ fetch, client: CLIENT });

    await expect(gate.check()).resolves.toEqual({
      status: 'equal',
      host: { ...SAME, dispatcherProtocolVersion: 11, build: 'abc1234' },
    });
  });

  it.each([
    ['多了字段', { ...SAME, extra: 1 }],
    ['版本是数字字符串', { ...SAME, apiVersion: '1' }],
    ['构建号为空', { ...SAME, build: '' }],
    ['不是对象', 'v1'],
  ])('查询的回答读不懂（%s）：看不懂，不猜方向，业务请求不发出', async (_name, body) => {
    const { host, fetch, business } = fakeHost();
    host.query = () => json(200, body, versionHeaders(SAME));
    const gate = new VersionGate({ fetch, client: CLIENT });

    await expect(gate.check()).resolves.toEqual({ status: 'unreadable' });
    const error = await gate.fetch('/api/projects').catch((thrown: unknown) => thrown);
    expect(error).toBeInstanceOf(VersionMismatchError);
    expect((error as VersionMismatchError).code).toBe('version_unreadable');
    expect(business()).toHaveLength(0);
  });

  it('旧 Server 没有版本查询（404）：看不懂', async () => {
    const { host, fetch } = fakeHost();
    host.query = () => json(404, { error: { code: 'not_found', message: 'Not Found' } });
    const gate = new VersionGate({ fetch, client: CLIENT });

    await expect(gate.check()).resolves.toEqual({ status: 'unreadable' });
  });

  it('查询断网：离线；请求前重新查，仍然断网是 network_error 而不是版本错误；网络回来后先查到一致再发出', async () => {
    const { host, fetch, business } = fakeHost();
    host.query = 'offline';
    const gate = new VersionGate({ fetch, client: CLIENT });
    const api = createApiClient({ fetch: gate.fetch });

    await expect(gate.check()).resolves.toEqual({ status: 'offline' });
    const error = await api.listProjects().catch((thrown: unknown) => thrown);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).not.toBeInstanceOf(VersionMismatchError);
    expect((error as ApiError).code).toBe('network_error');
    expect(business()).toHaveLength(0);

    host.query = undefined;
    host.respond = () => json(200, { projects: [] });
    await expect(api.listProjects()).resolves.toEqual([]);
    expect(gate.state.status).toBe('equal');
    expect(versionQueries(host.asked)).toBe(3);
  });

  it('传输自己说了为什么查不到（托管页面的隧道：中转繁忙）：请求的错误就是它，不说版本查询没有回答；浏览器自己的断网照旧', async () => {
    const { host, fetch } = fakeHost();
    const refused = new ApiError(0, 'network_error', '连不上主机', '中转服务暂时繁忙');
    host.query = () => {
      throw refused;
    };
    const gate = new VersionGate({ fetch, client: CLIENT });
    await expect(gate.check()).resolves.toEqual({ status: 'offline' });
    await expect(gate.admit()).rejects.toBe(refused);

    host.query = 'offline';
    await expect(gate.admit()).rejects.toMatchObject({
      code: 'network_error',
      message: '连不上 Server',
      detail: '版本查询没有回答',
    });
  });

  it('代理替停掉的 Server 回答 5xx（没有版本头）：离线，不是看不懂', async () => {
    const { host, fetch } = fakeHost();
    host.query = () => new Response('', { status: 502 });
    const gate = new VersionGate({ fetch, client: CLIENT });

    await expect(gate.check()).resolves.toEqual({ status: 'offline' });
  });

  it('不一致之后重新检查得到一致（回到前台、网络恢复）：业务请求恢复', async () => {
    const { host, fetch, business } = fakeHost({ ...SAME, apiVersion: 2 });
    const gate = new VersionGate({ fetch, client: CLIENT });
    await gate.check();

    host.versions = SAME;
    await gate.check();

    await expect(gate.fetch('/api/projects')).resolves.toBeInstanceOf(Response);
    expect(business()).toHaveLength(1);
  });

  it('重新检查进行中时，新请求等它回来再决定', async () => {
    const { host, fetch, business } = fakeHost();
    const gate = new VersionGate({ fetch, client: CLIENT });
    await gate.check();

    host.versions = { ...SAME, apiVersion: 2 };
    const checking = gate.check();
    const request = gate.fetch('/api/projects');
    await checking;

    await expect(request).rejects.toBeInstanceOf(VersionMismatchError);
    expect(business()).toHaveLength(0);
  });

  it('不一致或读不懂之后回到一致才算恢复：首次查到一致、离线回来不算', async () => {
    const { host, fetch } = fakeHost();
    const gate = new VersionGate({ fetch, client: CLIENT });
    const recovered = vi.fn();
    gate.onRecover(recovered);

    await gate.check();
    host.query = 'offline';
    await gate.check();
    host.query = undefined;
    await gate.check();
    expect(recovered).not.toHaveBeenCalled();

    host.versions = { ...SAME, apiVersion: 2 };
    await gate.check();
    host.versions = SAME;
    await gate.check();
    expect(recovered).toHaveBeenCalledOnce();
  });

  it('状态变化才通知，同样的结果不重复通知', async () => {
    const { host, fetch } = fakeHost();
    const gate = new VersionGate({ fetch, client: CLIENT });
    const listener = vi.fn();
    gate.watch(listener);

    await gate.check();
    await gate.check();
    expect(listener).toHaveBeenCalledTimes(1);

    host.versions = { ...SAME, apiVersion: 2 };
    await gate.check();
    expect(listener).toHaveBeenCalledTimes(2);
  });
});

it('先发出的版本查询不能解除后来收到的地址拒绝', async () => {
  const pending = Promise.withResolvers<Response>();
  const gate = new VersionGate({ fetch: () => pending.promise, client: CLIENT });
  const earlier = gate.check();
  await gate.inspect(json(403, { error: { code: 'web_host_forbidden' } }, versionHeaders(SAME)));
  pending.resolve(json(200, SAME));
  expect(await earlier).toEqual({ status: 'unreadable', reason: 'web_host_forbidden' });
});

it('本机明确地址拒绝会暂停，保留 API 正文，恢复不重发，代理的 403 仍按原规则处理', async () => {
  const { host, fetch, business } = fakeHost();
  const gate = new VersionGate({ fetch, client: CLIENT });
  const refusal = { error: { code: 'web_host_forbidden', message: 'private' } };
  const refused = { status: 'unreadable', reason: 'web_host_forbidden' };
  host.query = () => new Response('Forbidden', { status: 403 });
  expect(await gate.check()).toEqual({ status: 'unreadable' });
  host.query = () => json(403, refusal, versionHeaders(SAME));
  expect(await gate.check()).toEqual(refused);
  await expect(gate.admit()).rejects.toBeInstanceOf(VersionMismatchError);
  host.query = undefined;
  await gate.check();
  host.respond = () => json(403, refusal);
  const response = await gate.fetch('/api/relay/join', { method: 'POST' });
  expect(gate.state).toEqual(refused);
  expect(await response.json()).toEqual(refusal);
  await expect(gate.fetch('/api/relay/join', { method: 'POST' })).rejects.toBeInstanceOf(VersionMismatchError);
  await gate.check();
  expect(business()).toHaveLength(1);
});

describe('版本闸门：每个响应都核对', () => {
  it('请求发出后 Server 升级：响应头不同就不读业务内容，状态变为不一致，并补查一次完整版本', async () => {
    const { host, fetch } = fakeHost();
    const gate = new VersionGate({ fetch, client: CLIENT });
    const api = createApiClient({ fetch: gate.fetch });
    await gate.check();
    const upgraded = { ...SAME, apiVersion: 2, build: 'new' };
    host.respond = () => {
      host.versions = upgraded;
      return json(200, { projects: [{ id: 'prj_stale' }] });
    };

    const error = await api.listProjects().catch((thrown: unknown) => thrown);

    expect(error).toBeInstanceOf(VersionMismatchError);
    expect(gate.state).toMatchObject({ status: 'mismatch', direction: 'web_older', host: { apiVersion: 2 } });
    await vi.waitFor(() => expect(gate.state).toEqual({ status: 'mismatch', direction: 'web_older', host: upgraded }));
    expect(versionQueries(host.asked)).toBe(2);
  });

  it('401 带着不同的版本：先当版本处理，不去登录页', async () => {
    const { host, fetch } = fakeHost();
    const gate = new VersionGate({ fetch, client: CLIENT });
    const onUnauthorized = vi.fn();
    const api = createApiClient({ fetch: gate.fetch, onUnauthorized });
    await gate.check();
    host.respond = () => {
      host.versions = { ...SAME, apiVersion: 2 };
      return json(401, { error: { code: 'unauthorized', message: '未登录' } });
    };

    await expect(api.me()).rejects.toBeInstanceOf(VersionMismatchError);
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it('版本一致的 401 照常去登录页', async () => {
    const { host, fetch } = fakeHost();
    const gate = new VersionGate({ fetch, client: CLIENT });
    const onUnauthorized = vi.fn();
    const api = createApiClient({ fetch: gate.fetch, onUnauthorized });
    host.respond = () => json(401, { error: { code: 'unauthorized', message: '未登录' } });

    await expect(api.me()).rejects.toMatchObject({ status: 401, code: 'unauthorized' });
    expect(onUnauthorized).toHaveBeenCalledOnce();
  });

  it('409 version_mismatch 信封：在解业务 JSON 之前认出它，用信封里的完整版本', async () => {
    const { host, fetch } = fakeHost();
    const gate = new VersionGate({ fetch, client: CLIENT });
    await gate.check();
    const newer = { ...SAME, apiVersion: 2, build: 'b2' };
    host.respond = () => {
      host.versions = newer;
      return versionError('version_mismatch', newer);
    };

    const error = await gate.fetch('/api/issues/iss_1/move', { method: 'POST' }).catch((thrown: unknown) => thrown);

    expect(error).toBeInstanceOf(VersionMismatchError);
    expect(gate.state).toEqual({ status: 'mismatch', direction: 'web_older', host: newer });
  });

  it('428 version_required 而版本相同（版本头在路上被去掉）：看不懂', async () => {
    const { host, fetch } = fakeHost();
    const gate = new VersionGate({ fetch, client: CLIENT });
    await gate.check();
    host.respond = () => versionError('version_required', SAME, 428);

    await expect(gate.fetch('/api/projects')).rejects.toBeInstanceOf(VersionMismatchError);
    expect(gate.state).toEqual({ status: 'unreadable' });
  });

  it('信封里的版本读不懂：看不懂', async () => {
    const { host, fetch } = fakeHost();
    const gate = new VersionGate({ fetch, client: CLIENT });
    await gate.check();
    host.respond = () => versionError('invalid_version', { apiVersion: 1 }, 400);

    await expect(gate.fetch('/api/projects')).rejects.toBeInstanceOf(VersionMismatchError);
    expect(gate.state).toEqual({ status: 'unreadable' });
  });

  it('业务的 400 照常交给调用方', async () => {
    const { host, fetch } = fakeHost();
    const gate = new VersionGate({ fetch, client: CLIENT });
    const api = createApiClient({ fetch: gate.fetch });
    host.respond = () => json(400, { error: { code: 'invalid_request', message: '标题不能为空' } });

    await expect(api.listProjects()).rejects.toMatchObject({ status: 400, code: 'invalid_request' });
    expect(gate.state.status).toBe('equal');
  });

  it('响应没有版本头的 2xx（不是这一版的 Server）：看不懂，不交出内容', async () => {
    const { host, fetch } = fakeHost();
    const gate = new VersionGate({ fetch, client: CLIENT });
    await gate.check();
    host.headers = false;

    await expect(gate.fetch('/api/projects')).rejects.toBeInstanceOf(VersionMismatchError);
    expect(gate.state).toEqual({ status: 'unreadable' });
  });

  it('没有版本头的 5xx 是代理自己的失败：照常是那个错误，版本状态不变', async () => {
    const { host, fetch } = fakeHost();
    const gate = new VersionGate({ fetch, client: CLIENT });
    const api = createApiClient({ fetch: gate.fetch });
    await gate.check();
    host.headers = false;
    host.respond = () => new Response('Bad Gateway', { status: 502, statusText: 'Bad Gateway' });

    await expect(api.listProjects()).rejects.toMatchObject({ status: 502 });
    expect(gate.state.status).toBe('equal');
  });

  it.each(['abc', '0', '-1', '1.5', '1, 1'])('版本头畸形（%s）：看不懂', async (value) => {
    const { host, fetch } = fakeHost();
    const gate = new VersionGate({ fetch, client: CLIENT });
    await gate.check();
    host.respond = () => json(200, {}, { 'X-Vibench-Api-Version': value });

    await expect(gate.fetch('/api/projects')).rejects.toBeInstanceOf(VersionMismatchError);
    expect(gate.state).toEqual({ status: 'unreadable' });
  });

  it('请求在路上时查到了不一致：回来的响应即使版本头一致也不用', async () => {
    const { host, fetch } = fakeHost();
    let answer: (response: Response) => void = () => undefined;
    const slowFetch = vi.fn(async (input: string, init?: RequestInit) =>
      input === '/api/slow' ? new Promise<Response>((resolve) => (answer = resolve)) : fetch(input, init),
    );
    const gate = new VersionGate({ fetch: slowFetch, client: CLIENT });
    await gate.check();

    const request = gate.fetch('/api/slow');
    await vi.waitFor(() => expect(slowFetch).toHaveBeenCalledWith('/api/slow', expect.anything()));
    host.versions = { ...SAME, apiVersion: 2 };
    await gate.check();
    answer(json(200, { stale: true }, versionHeaders(SAME)));

    await expect(request).rejects.toBeInstanceOf(VersionMismatchError);
  });
});

/**
 * The browser's HTTP cache in front of a server: an answer that says `max-age` is given again for the
 * same address, its headers as they were, without asking the server; not for a request that says no-store.
 */
function behindHttpCache(fetch: (input: string, init?: RequestInit) => Promise<Response>) {
  const held = new Map<string, Response>();
  return async (input: string, init?: RequestInit) => {
    const bypass = init?.cache === 'no-store';
    const hit = bypass ? undefined : held.get(input);
    if (hit) return hit.clone();
    const response = await fetch(input, init);
    if (!bypass && response.headers.get('cache-control')?.includes('max-age')) held.set(input, response.clone());
    return response;
  };
}

describe('版本闸门与浏览器缓存', () => {
  it('升级前看过的报告（缓存一年）升级后再看：读得到正文，不拿旧响应头当成版本不一致，不反复恢复', async () => {
    const { host, fetch } = fakeHost();
    host.respond = () =>
      new Response('# 验证报告', { headers: { 'cache-control': 'private, max-age=31536000, immutable' } });
    const cached = behindHttpCache(fetch);
    const open = (apiVersion: number) => {
      const gate = new VersionGate({ fetch: cached, client: { ...CLIENT, apiVersion } });
      const recovered = vi.fn();
      gate.onRecover(recovered);
      return { gate, recovered, api: createApiClient({ fetch: gate.fetch }) };
    };
    await open(1).api.readFileText('iss_1', 'fil_1', 100);

    host.versions = { ...SAME, apiVersion: 2 };
    const { gate, recovered, api } = open(2);

    await expect(api.readFileText('iss_1', 'fil_1', 100)).resolves.toEqual({ text: '# 验证报告', cut: false });
    await gate.check();
    expect(gate.state.status).toBe('equal');
    expect(recovered).not.toHaveBeenCalled();
  });
});

describe('版本不一致时查询暂停', () => {
  it('浏览器在线且版本没有不一致才算在线：不一致、读不懂时暂停，回到一致继续；浏览器离线照旧', async () => {
    const { host, fetch } = fakeHost();
    const gate = new VersionGate({ fetch, client: CLIENT });
    const browser = new EventTarget();
    const online = vi.fn();
    const stop = onlineWhileVersionsAllow(gate, online, browser);

    await gate.check();
    host.versions = { ...SAME, apiVersion: 2 };
    await gate.check();
    expect(online).toHaveBeenLastCalledWith(false);

    host.versions = SAME;
    await gate.check();
    expect(online).toHaveBeenLastCalledWith(true);

    browser.dispatchEvent(new Event('offline'));
    expect(online).toHaveBeenLastCalledWith(false);
    browser.dispatchEvent(new Event('online'));
    expect(online).toHaveBeenLastCalledWith(true);

    host.query = () => json(200, 'garbage');
    await gate.check();
    expect(online).toHaveBeenLastCalledWith(false);

    stop();
    online.mockClear();
    browser.dispatchEvent(new Event('online'));
    expect(online).not.toHaveBeenCalled();
  });
});

describe('版本错误不写缓存', () => {
  const client = () =>
    new QueryClient({
      queryCache: new QueryCache({ onError: keepDataOnVersionError }),
      defaultOptions: { queries: { retry: false } },
    });

  it('已读到的数据在版本错误后原样留着、标为要重读；别的错误照常记下', async () => {
    const queries = client();
    await queries.fetchQuery({ queryKey: ['issue'], queryFn: () => 'read before' });

    await queries
      .fetchQuery({
        queryKey: ['issue'],
        staleTime: 0,
        queryFn: () => Promise.reject(new VersionMismatchError({ status: 'unreadable' })),
      })
      .catch(() => undefined);

    expect(queries.getQueryState(['issue'])).toMatchObject({
      status: 'success',
      data: 'read before',
      error: null,
      isInvalidated: true,
    });

    await queries
      .fetchQuery({
        queryKey: ['issue'],
        staleTime: 0,
        queryFn: () => Promise.reject(new ApiError(0, 'network_error', '连不上 Server')),
      })
      .catch(() => undefined);
    expect(queries.getQueryState(['issue'])?.status).toBe('error');
  });

  it('第一次读就遇到版本错误：没有可留的，照常是失败', async () => {
    const queries = client();

    await queries
      .fetchQuery({
        queryKey: ['issue'],
        queryFn: () => Promise.reject(new VersionMismatchError({ status: 'unreadable' })),
      })
      .catch(() => undefined);

    expect(queries.getQueryState(['issue'])?.status).toBe('error');
  });
});

describe('接口封装与版本', () => {
  it('fetch 抛出的版本错误和送达未知原样交出，其他异常仍是 network_error', async () => {
    const mismatch = new VersionMismatchError({ status: 'unreadable' });
    const unknown = new OutcomeUnknownError('隧道在响应前断开');
    const errors: unknown[] = [mismatch, unknown, new TypeError('Failed to fetch')];
    const api = createApiClient({ fetch: async () => Promise.reject(errors.shift()) });

    await expect(api.listProjects()).rejects.toBe(mismatch);
    await expect(api.listProjects()).rejects.toBe(unknown);
    await expect(api.listProjects()).rejects.toMatchObject({ code: 'network_error', status: 0 });
  });

  it('文件的地址带版本 query，浏览器直接读取时也受闸门约束', () => {
    const api = createApiClient({ fetch: async () => json(200, {}) });

    expect(api.fileUrl('iss_1', 'fil_2')).toBe(
      `/api/issues/iss_1/files/fil_2?apiVersion=${API_VERSION}&tunnelVersion=${TUNNEL_VERSION}`,
    );
  });

  it('withVersionQuery 接在已有的 query 后面', () => {
    expect(withVersionQuery('/api/stream?sessionId=a', { apiVersion: 3, tunnelVersion: 2 })).toBe(
      '/api/stream?sessionId=a&apiVersion=3&tunnelVersion=2',
    );
  });

  it('读文本文件走同样的响应核对：响应版本不同不读正文', async () => {
    const { host, fetch } = fakeHost();
    const gate = new VersionGate({ fetch, client: CLIENT });
    const api = createApiClient({ fetch: gate.fetch });
    await gate.check();
    host.respond = () => {
      host.versions = { ...SAME, apiVersion: 2 };
      return new Response('secret', { status: 206 });
    };

    await expect(api.readFileText('iss_1', 'fil_2', 100)).rejects.toBeInstanceOf(VersionMismatchError);
  });

  it('查询重试：版本错误不重试，4xx 不重试，网络错误最多再试两次', () => {
    expect(retryQuery(0, new VersionMismatchError({ status: 'unreadable' }))).toBe(false);
    expect(retryQuery(0, new ApiError(404, 'not_found', '对象不存在'))).toBe(false);
    expect(retryQuery(0, new ApiError(0, 'network_error', '连不上 Server'))).toBe(true);
    expect(retryQuery(1, new ApiError(502, 'http_502', 'Bad Gateway'))).toBe(true);
    expect(retryQuery(2, new ApiError(0, 'network_error', '连不上 Server'))).toBe(false);
  });
});

// ---- the push channel ----

const CONNECTING = 0;
const OPEN = 1;
const CLOSED = 2;

class FakeEventSource implements EventSourceLike {
  static opened: FakeEventSource[] = [];
  readonly url: string;
  readyState = CONNECTING;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;

  constructor(url: string) {
    this.url = url;
    FakeEventSource.opened.push(this);
  }

  static latest(): FakeEventSource {
    const latest = FakeEventSource.opened.at(-1);
    if (!latest) throw new Error('no event source was opened');
    return latest;
  }

  send(data: unknown): void {
    this.readyState = OPEN;
    this.onmessage?.({ data: JSON.stringify(data) });
  }

  /** The browser gave up, e.g. the server answered 409 before the stream began. */
  fail(): void {
    this.readyState = CLOSED;
    this.onerror?.();
  }

  close(): void {
    this.readyState = CLOSED;
  }
}

function streamSetup(versions: VersionInfo = SAME) {
  const server = fakeHost(versions);
  const gate = new VersionGate({ fetch: server.fetch, client: CLIENT });
  const onEvent = vi.fn();
  const onReady = vi.fn();
  const stream = new PushStream({
    createEventSource: (url) => new FakeEventSource(url as string) as unknown as EventSourceLike,
    gate,
    // Every test here keeps the sessions the connection opened with.
    changeSessions: () => Promise.reject(new Error('not used here')),
    onEvent,
    onReady,
    onSubscribed: () => undefined,
    retryDelayMs: 1000,
  });
  return { ...server, gate, stream, onEvent, onReady };
}

describe('推送通道与版本', () => {
  beforeEach(() => {
    FakeEventSource.opened = [];
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('打开页面：建流和版本查询同时发出；地址带两个版本和订阅的会话', async () => {
    const { stream, host, gate } = streamSetup();
    stream.subscribe('ses_a');

    stream.start();

    expect(FakeEventSource.opened).toHaveLength(1);
    expect(FakeEventSource.latest().url).toBe('/api/stream?sessionId=ses_a&apiVersion=1&tunnelVersion=1');
    await gate.ready();
    expect(versionQueries(host.asked)).toBe(1);
    expect(FakeEventSource.opened).toHaveLength(1);
    expect(FakeEventSource.latest().readyState).toBe(CONNECTING);
  });

  it('托管页面不抢先：建流前先查版本；地址带两个版本和订阅的会话', async () => {
    const { stream, host, gate } = streamSetup();
    gate.readsAhead = false;
    stream.subscribe('ses_a');

    stream.start();

    expect(FakeEventSource.opened).toHaveLength(0);
    await vi.waitFor(() => expect(FakeEventSource.opened).toHaveLength(1));
    expect(versionQueries(host.asked)).toBe(1);
    expect(FakeEventSource.latest().url).toBe('/api/stream?sessionId=ses_a&apiVersion=1&tunnelVersion=1');
  });

  it('查到版本不一致：抢先建的关掉，之后不再建流', async () => {
    const { stream, gate } = streamSetup({ ...SAME, apiVersion: 2 });

    stream.start();
    await gate.ready();
    await Promise.resolve();

    expect(FakeEventSource.latest().readyState).toBe(CLOSED);
    expect(stream.state).toBe('closed');
    stream.reconnect();
    await Promise.resolve();
    expect(FakeEventSource.opened).toHaveLength(1);
  });

  it('ready 带着一致的版本才补拉', async () => {
    const { stream, onReady } = streamSetup();
    stream.start();
    await vi.waitFor(() => expect(FakeEventSource.opened).toHaveLength(1));

    FakeEventSource.latest().send({ type: 'ready', versions: SAME });

    expect(onReady).toHaveBeenCalledWith([]);
    expect(stream.state).toBe('open');
  });

  it('ready 带着不同的版本：断开、不补拉、闸门不一致，之后也不再重连', async () => {
    vi.useFakeTimers();
    const { stream, gate, onReady } = streamSetup();
    stream.start();
    await gate.ready();
    const source = FakeEventSource.latest();

    source.send({ type: 'ready', versions: { ...SAME, apiVersion: 2 } });

    expect(onReady).not.toHaveBeenCalled();
    expect(source.readyState).toBe(CLOSED);
    expect(gate.state).toMatchObject({ status: 'mismatch', direction: 'web_older' });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(FakeEventSource.opened).toHaveLength(1);
    expect(stream.state).toBe('closed');
  });

  it.each([
    ['ready 没有版本', { type: 'ready' }],
    ['ready 的版本读不懂', { type: 'ready', versions: { apiVersion: 1 } }],
    ['业务事件早于 ready', { type: 'issue.updated', issue: { id: 'iss_1' } }],
  ])('%s：断开、不补拉、不交出事件，并重新查询版本', async (_name, first) => {
    const { stream, onReady, onEvent, host, gate } = streamSetup();
    stream.start();
    await gate.ready();
    const source = FakeEventSource.latest();

    source.send(first);

    expect(onReady).not.toHaveBeenCalled();
    expect(onEvent).not.toHaveBeenCalled();
    expect(source.readyState).toBe(CLOSED);
    await vi.waitFor(() => expect(versionQueries(host.asked)).toBe(2));
  });

  it('浏览器放弃了连接（例如 409）：先重查版本，不一致就停下，原来的重试计时器不再拉起', async () => {
    vi.useFakeTimers();
    const { stream, host, gate } = streamSetup();
    stream.start();
    await gate.ready();
    host.versions = { ...SAME, apiVersion: 2 };

    FakeEventSource.latest().fail();
    await vi.advanceTimersByTimeAsync(60_000);

    expect(gate.state).toMatchObject({ status: 'mismatch' });
    expect(FakeEventSource.opened).toHaveLength(1);
    expect(stream.state).toBe('closed');
  });

  it('浏览器放弃了连接而版本仍一致：照旧过一会儿重连', async () => {
    vi.useFakeTimers();
    const { stream } = streamSetup();
    stream.start();
    await vi.waitFor(() => expect(FakeEventSource.opened).toHaveLength(1));

    FakeEventSource.latest().fail();
    await vi.advanceTimersByTimeAsync(1000);

    expect(FakeEventSource.opened).toHaveLength(2);
  });

  it('闸门重新查到一致后，停下的推送通道接回来', async () => {
    vi.useFakeTimers();
    const { stream, host, gate } = streamSetup({ ...SAME, apiVersion: 2 });
    stream.start();
    await gate.ready();
    expect(FakeEventSource.latest().readyState).toBe(CLOSED);

    host.versions = SAME;
    await gate.check();
    await vi.advanceTimersByTimeAsync(1000);

    expect(FakeEventSource.opened).toHaveLength(2);
    expect(FakeEventSource.latest().readyState).toBe(CONNECTING);
  });

  it('反复的重连和检查（回到前台、网络恢复）只查一次版本', async () => {
    const { stream, gate, host } = streamSetup();
    stream.start();
    await gate.ready();
    const before = versionQueries(host.asked);

    void gate.check();
    stream.reconnect();
    void gate.check();
    stream.reconnect();
    await vi.waitFor(() => expect(FakeEventSource.opened.length).toBeGreaterThan(1));

    expect(versionQueries(host.asked) - before).toBe(1);
  });

  it('停下之后迟到的版本结果不再建流', async () => {
    const { stream, gate } = streamSetup();
    gate.readsAhead = false;
    stream.start();
    stream.stop();
    await gate.ready();
    await Promise.resolve();

    expect(FakeEventSource.opened).toHaveLength(0);
  });
});
