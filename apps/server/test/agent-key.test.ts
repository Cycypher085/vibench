import { createHmac } from 'node:crypto';
import { describe, expect, it } from '@vibench/test-kit';
import { loadConfig } from '../src/config.ts';
import { FakeDispatcher } from './support/fake-dispatcher.ts';
import { SECRET, type TestServer, startSession, startTestServer } from './support/harness.ts';

// The installed Server has no shared secret (kb/plans/2026-11-13-release-install/release-package.md, T9): every dispatcher,
// the host's own included, connects with the token it got by pairing. The credentials of the agents' command line
// are derived from a key of the Server's own, VIBENCH_AGENT_KEY. dev, `pnpm stack` and the e2e checks keep
// VIBENCH_DISPATCHER_SECRET, which then does both jobs, as before.

const AGENT_KEY = 'agent-key-of-this-server';
const machine = { name: 'Host Mac', version: '0.16.0', os: 'darwin', arch: 'arm64' };

function credential(key: string, sessionId: string): string {
  return createHmac('sha256', key).update(`vibench-cli:${sessionId}`).digest('base64url');
}

async function agentRequest(server: TestServer, sessionId: string, auth: string): Promise<number> {
  const response = await fetch(`${server.url}/agent/v1/issue`, {
    headers: { 'X-Vibench-Session': sessionId, Authorization: `Bearer ${auth}` },
  });
  return response.status;
}

/** A device paired the way the installed host pairs its own dispatcher. */
async function paired(server: TestServer): Promise<{ deviceId: string; token: string }> {
  const created = await server.api.post('/api/devices/pairings', {});
  expect(created.status).toBe(201);
  const result = await server.anonymous().post('/dispatcher/pair', { code: created.body.code, ...machine });
  expect(result.status).toBe(200);
  return result.body;
}

describe('配置', () => {
  it('只有 VIBENCH_AGENT_KEY（安装版）：没有共享密钥', () => {
    const config = loadConfig({ VIBENCH_AGENT_KEY: AGENT_KEY });
    expect(config.agentKey).toBe(AGENT_KEY);
    expect(config.dispatcherSecret).toBeUndefined();
  });

  it('只有 VIBENCH_DISPATCHER_SECRET（dev、stack、e2e、live worktree）：它同时是共享密钥和 Agent 凭据的密钥，和以前一样', () => {
    const config = loadConfig({ VIBENCH_DISPATCHER_SECRET: SECRET });
    expect(config.agentKey).toBe(SECRET);
    expect(config.dispatcherSecret).toBe(SECRET);
  });

  it('两个都有：各管各的', () => {
    const config = loadConfig({ VIBENCH_AGENT_KEY: AGENT_KEY, VIBENCH_DISPATCHER_SECRET: SECRET });
    expect(config.agentKey).toBe(AGENT_KEY);
    expect(config.dispatcherSecret).toBe(SECRET);
  });

  it('两个都没有（空值也算没有）：启动失败，说明要哪个', () => {
    expect(() => loadConfig({})).toThrow(/VIBENCH_AGENT_KEY/);
    expect(() => loadConfig({ VIBENCH_AGENT_KEY: '', VIBENCH_DISPATCHER_SECRET: '' })).toThrow(
      /VIBENCH_DISPATCHER_SECRET/,
    );
  });
});

describe('没有共享密钥的 Server', () => {
  const installed = () =>
    startTestServer({ dispatcherSecret: undefined, agentKey: AGENT_KEY, publicUrl: 'https://mini.example.test' });

  it.each([
    ['以前的共享密钥', SECRET],
    ['Agent 凭据的密钥', AGENT_KEY],
    ['空的 Bearer', ''],
  ])('拿%s当令牌连接：4401，设备不上线', async (_name, secret) => {
    const server = await installed();
    const dispatcher = await FakeDispatcher.open({ url: server.wsUrl, secret });
    dispatcher.sendHello();
    expect((await dispatcher.waitForClose()).code).toBe(4401);
    expect((await server.api.get('/api/devices')).body.devices).toEqual([]);
  });

  it('配对得到的设备令牌照常上线', async () => {
    const server = await installed();
    const { deviceId, token } = await paired(server);
    await server.connectDispatcher({ secret: token, hello: { dispatcher: { ...machine, id: deviceId } } });
    const devices = (await server.api.get('/api/devices')).body.devices;
    expect(devices).toMatchObject([{ id: deviceId, online: true }]);
  });

  it('Agent 的凭据由 VIBENCH_AGENT_KEY 派生：session.start 带的就是它，/agent/v1 认它，不认别的密钥派生的', async () => {
    const server = await installed();
    const { deviceId, token } = await paired(server);
    const dispatcher = await server.connectDispatcher({
      secret: token,
      hello: { dispatcher: { ...machine, id: deviceId, home: '/Users/me' } },
    });
    const { sessionId } = await startSession(server, {}, dispatcher);
    const start = dispatcher.commandsNamed('session.start').findLast((c) => c.payload.sessionId === sessionId)!;
    expect(start.payload.env?.VIBENCH_SESSION_AUTH).toBe(credential(AGENT_KEY, sessionId));
    expect(await agentRequest(server, sessionId, credential(AGENT_KEY, sessionId))).toBe(200);
    expect(await agentRequest(server, sessionId, credential(SECRET, sessionId))).toBe(401);
  });
});

describe('有共享密钥的 Server（dev、e2e）行为不变', () => {
  it('共享密钥照常连接，Agent 凭据仍由它派生', async () => {
    const server = await startTestServer();
    expect(server.runtime.config.dispatcherSecret).toBe(SECRET);
    const { sessionId, dispatcher } = await startSession(server);
    const start = dispatcher.commandsNamed('session.start').findLast((c) => c.payload.sessionId === sessionId)!;
    expect(start.payload.env?.VIBENCH_SESSION_AUTH).toBe(credential(SECRET, sessionId));
    expect(await agentRequest(server, sessionId, credential(SECRET, sessionId))).toBe(200);
  });

  it('另设了 VIBENCH_AGENT_KEY：共享密钥只管连接，凭据用 Agent 的密钥', async () => {
    const server = await startTestServer({ agentKey: AGENT_KEY });
    const { sessionId, dispatcher } = await startSession(server);
    const start = dispatcher.commandsNamed('session.start').findLast((c) => c.payload.sessionId === sessionId)!;
    expect(start.payload.env?.VIBENCH_SESSION_AUTH).toBe(credential(AGENT_KEY, sessionId));
    expect(await agentRequest(server, sessionId, credential(SECRET, sessionId))).toBe(401);
  });
});
