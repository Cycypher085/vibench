import { request } from 'node:http';
import { type Hello, CLOSE_CODES, DISPATCHER_WS_PATH, PROTOCOL_VERSION } from '@vibench/protocol';
import { describe, expect, it, vi } from '@vibench/test-kit';
import { eq } from 'drizzle-orm';
import { sessionItems } from '../src/db/schema.ts';
import { FakeDispatcher } from './support/fake-dispatcher.ts';
import { loadFixture } from './support/fixtures.ts';
import { SECRET, getIssue, getItems, startSession, startTestServer, waitFor, type TestServer } from './support/harness.ts';
import { sleep } from './support/wait.ts';
import { issueService, runEngine } from './support/engine.ts';
import { stopsSessions, turnEnds } from './support/queue.ts';
import { restartDispatcher } from './support/restart.ts';

const DEVICE_ID = 'dsp_macmini';

/** Sends an HTTP upgrade request for the given protocol and resolves with the status of the answer. */
function upgradeStatus(url: string, protocol: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = request(url, { headers: { Connection: 'Upgrade', Upgrade: protocol } });
    req.on('response', (response) => {
      response.resume();
      resolve(response.statusCode ?? 0);
    });
    req.on('upgrade', (response, socket) => {
      socket.destroy();
      resolve(response.statusCode ?? 0);
    });
    req.on('error', reject);
    req.end();
  });
}

const IDLE_LIMIT_MS = 61_234; // no other timer has this delay

/**
 * The gateway's idle timers run by hand, together with the server's clock: against real waits, a busy machine passes the
 * limit between two pings. Made before the Dispatcher connects.
 */
function idleTimersByHand(server: TestServer) {
  server.clock.freeze();
  const now = () => server.clock.now().getTime();
  const armed = new Map<unknown, { due: number; run: () => void }>();
  const real = { setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout };
  const sets = vi.spyOn(globalThis, 'setTimeout').mockImplementation(((...call: Parameters<typeof setTimeout>) => {
    const [run, ms] = call;
    if (ms !== IDLE_LIMIT_MS) return real.setTimeout(...call);
    const handle = real.setTimeout(() => {}, 0);
    armed.set(handle, { due: now() + ms, run });
    return handle;
  }) as never);
  const clears = vi.spyOn(globalThis, 'clearTimeout').mockImplementation(((handle: never) => {
    armed.delete(handle);
    real.clearTimeout(handle);
  }) as never);
  return {
    /** Lets time pass; how many connections it dropped for their silence. */
    pass(ms: number): number {
      server.clock.advance(ms);
      const due = [...armed].filter(([, timer]) => timer.due <= now());
      for (const [handle, timer] of due) {
        armed.delete(handle);
        timer.run();
      }
      return due.length;
    },
    restore() {
      sets.mockRestore();
      clears.mockRestore();
    },
  };
}

describe('Dispatcher 网关：建立连接', () => {
  it('密钥不对时接受升级，然后立即以 4401 关闭，不读任何消息', async () => {
    const server = await startTestServer();

    const dispatcher = await FakeDispatcher.open({ url: server.wsUrl, secret: 'wrong' });
    dispatcher.sendHello();

    expect((await dispatcher.waitForClose()).code).toBe(CLOSE_CODES.unauthorized);
    expect(dispatcher.welcome).toBeUndefined();
    expect((await server.api.get('/api/devices')).body.devices).toEqual([]);
  });

  it('没带密钥时以 4401 关闭', async () => {
    const server = await startTestServer();

    const dispatcher = await FakeDispatcher.open({ url: server.wsUrl });

    expect((await dispatcher.waitForClose()).code).toBe(CLOSE_CODES.unauthorized);
  });

  it('用户的登录 cookie 不能代替密钥', async () => {
    const server = await startTestServer();
    const cookieValue = server.api.cookie?.split('=')[1];

    const dispatcher = await FakeDispatcher.open({ url: server.wsUrl, secret: cookieValue });

    expect((await dispatcher.waitForClose()).code).toBe(CLOSE_CODES.unauthorized);
  });

  it('不是 WebSocket 的升级请求密钥不对时，返回 HTTP 401', async () => {
    const server = await startTestServer();

    const status = await upgradeStatus(server.url + DISPATCHER_WS_PATH, 'h2c');

    expect(status).toBe(401);
  });

  it('收到 hello 后回 welcome，带协议版本和 Server 时间', async () => {
    const server = await startTestServer();

    const dispatcher = await server.connectDispatcher();

    expect(dispatcher.welcome).toMatchObject({ kind: 'welcome', protocolVersion: PROTOCOL_VERSION });
    expect(Date.parse(dispatcher.welcome?.serverTime ?? '')).not.toBeNaN();
  });

  it('hello 没有在时限内发出时，以 4408 关闭连接', async () => {
    const server = await startTestServer({ helloTimeoutMs: 50 });

    const dispatcher = await FakeDispatcher.open({ url: server.wsUrl, secret: SECRET });

    expect((await dispatcher.waitForClose()).code).toBe(CLOSE_CODES.helloTimeout);
  });

  it('协议版本不一致时，以 4426 关闭连接，不回 welcome', async () => {
    const server = await startTestServer();
    const dispatcher = await FakeDispatcher.open({ url: server.wsUrl, secret: SECRET });

    dispatcher.sendHello({ protocolVersion: PROTOCOL_VERSION + 1 });

    expect((await dispatcher.waitForClose()).code).toBe(CLOSE_CODES.versionMismatch);
    expect(dispatcher.welcome).toBeUndefined();
  });

  it('握手完成前发来其他消息时，以 4400 关闭连接', async () => {
    const server = await startTestServer();
    const dispatcher = await FakeDispatcher.open({ url: server.wsUrl, secret: SECRET });

    dispatcher.send(loadFixture('herdr.state'));

    expect((await dispatcher.waitForClose()).code).toBe(CLOSE_CODES.protocolError);
  });

  // The raw event path was taken out of the protocol (B10): an event is a message the protocol does not know.
  it.each([
    ['握手完成前', false],
    ['握手完成后', true],
  ])('%s发来原始的 session 事件（协议里已没有这种消息），以 4400 关闭连接', async (_label, shaken) => {
    const server = await startTestServer();
    const dispatcher = shaken
      ? await server.connectDispatcher()
      : await FakeDispatcher.open({ url: server.wsUrl, secret: SECRET });

    dispatcher.send(loadFixture('event.session.started'));

    expect((await dispatcher.waitForClose()).code).toBe(CLOSE_CODES.protocolError);
  });

  it('握手完成后再发 hello 时，以 4400 关闭连接', async () => {
    const server = await startTestServer();
    const dispatcher = await server.connectDispatcher();

    dispatcher.sendHello();

    expect((await dispatcher.waitForClose()).code).toBe(CLOSE_CODES.protocolError);
  });

  it.each([
    ['不是 JSON', 'not json'],
    ['不符合协议', JSON.stringify({ kind: 'event', name: 'session.started', seq: 0 })],
  ])('消息%s时，以 4400 关闭连接', async (_label, frame) => {
    const server = await startTestServer();
    const dispatcher = await server.connectDispatcher();

    dispatcher.sendRaw(frame);

    expect((await dispatcher.waitForClose()).code).toBe(CLOSE_CODES.protocolError);
  });

  it('消息里不认识的字段被忽略', async () => {
    const server = await startTestServer();
    const dispatcher = await FakeDispatcher.open({ url: server.wsUrl, secret: SECRET });

    dispatcher.send({ ...loadFixture<Hello>('hello'), addedInFutureVersion: true });

    await dispatcher.waitForWelcome();
    await dispatcher.close();
  });

  it('同一个 Dispatcher 出现新连接时，旧连接以 4409 关闭，新连接可用', async () => {
    const server = await startTestServer();
    const first = await server.connectDispatcher();

    const second = await server.connectDispatcher();

    expect((await first.waitForClose()).code).toBe(CLOSE_CODES.replaced);
    const outcome = await server.runtime.gateway.sendCommand(DEVICE_ID, 'repo.validate', { path: '/a' });
    expect(outcome.ok).toBe(true);
    expect(second.commandsNamed('repo.validate')).toHaveLength(1);
    expect(first.commandsNamed('repo.validate')).toHaveLength(0);
  });

  it('旧连接关闭不会让新连接的设备显示为离线', async () => {
    const server = await startTestServer();
    const first = await server.connectDispatcher();
    await server.connectDispatcher();
    await first.waitForClose();
    await sleep(20);

    expect(server.runtime.gateway.isOnline(DEVICE_ID)).toBe(true);
  });

  it('超过时限没有收到任何数据时，断开连接', async () => {
    const server = await startTestServer({ connectionTimeoutMs: IDLE_LIMIT_MS });
    const idle = idleTimersByHand(server);
    try {
      const dispatcher = await server.connectDispatcher();

      expect(idle.pass(IDLE_LIMIT_MS - 1)).toBe(0);
      expect(server.runtime.gateway.isOnline(DEVICE_ID)).toBe(true);
      expect(idle.pass(1)).toBe(1);
      await dispatcher.waitForClose();

      expect(server.runtime.gateway.isOnline(DEVICE_ID)).toBe(false);
    } finally {
      idle.restore();
    }
  });

  it('按时发 ping 的连接不会被断开', async () => {
    const server = await startTestServer({ connectionTimeoutMs: IDLE_LIMIT_MS });
    const idle = idleTimersByHand(server);
    try {
      const dispatcher = await server.connectDispatcher();

      for (let i = 0; i < 8; i++) {
        await dispatcher.heartbeat();
        expect(idle.pass(IDLE_LIMIT_MS / 2)).toBe(0);
      }

      expect(dispatcher.closed).toBeUndefined();
      expect(server.runtime.gateway.isOnline(DEVICE_ID)).toBe(true);
    } finally {
      idle.restore();
    }
  });

  // A frame the Dispatcher sent before it saw the close still arrives. A timer armed by it would be out of
  // reach of close(), and would hold the process up for the whole time limit.
  it.each([
    ['ping', (dispatcher: FakeDispatcher) => dispatcher.ping()],
    ['消息', (dispatcher: FakeDispatcher) => dispatcher.send(loadFixture('result.repo.status'))],
  ])('连接断开后才到的%s不再起超时计时器', async (_label, late) => {
    const connectionTimeoutMs = 61_234; // no other timer has this delay
    const server = await startTestServer({ connectionTimeoutMs });
    const dispatcher = await server.connectDispatcher();
    const timers = vi.spyOn(globalThis, 'setTimeout');
    try {
      server.runtime.gateway.disconnect(DEVICE_ID, CLOSE_CODES.replaced);
      late(dispatcher);
      await dispatcher.waitForClose();

      expect(timers.mock.calls.filter(([, ms]) => ms === connectionTimeoutMs)).toHaveLength(0);
    } finally {
      timers.mockRestore();
    }
  });

  it('电脑睡醒时连接已超过时限没收到数据：不算在线，命令不发；收到数据后恢复', async () => {
    // The machine slept: the wall clock jumped, the idle timer has not fired yet.
    const server = await startTestServer({ connectionTimeoutMs: 60_000 });
    const dispatcher = await server.connectDispatcher();
    server.clock.advance(60_000);

    expect(server.runtime.gateway.isOnline(DEVICE_ID)).toBe(false);
    const outcome = await server.runtime.gateway.sendCommand(DEVICE_ID, 'repo.validate', { path: '/a' });
    expect(outcome).toMatchObject({ ok: false, error: { code: 'dispatcher_offline' } });
    expect(dispatcher.commandsNamed('repo.validate')).toHaveLength(0);

    await dispatcher.heartbeat();

    expect(server.runtime.gateway.isOnline(DEVICE_ID)).toBe(true);
    expect((await server.runtime.gateway.sendCommand(DEVICE_ID, 'repo.validate', { path: '/a' })).ok).toBe(true);
  });
});

describe('Dispatcher 网关：设备', () => {
  it('握手后设备被记录下来并显示为在线', async () => {
    const server = await startTestServer();

    await server.connectDispatcher({ hello: { claude: { path: '/Users/me/.local/bin/claude', version: '2.1.283' } } });

    const { body } = await server.api.get('/api/devices');
    expect(body.devices).toHaveLength(1);
    expect(body.devices[0]).toMatchObject({
      id: DEVICE_ID,
      name: 'Mac mini',
      os: 'darwin',
      arch: 'arm64',
      online: true,
      claude: { path: '/Users/me/.local/bin/claude', version: '2.1.283' },
    });
  });

  it('hello 里没有 claude 时，设备照样连接，claude 为空', async () => {
    const server = await startTestServer();

    await server.connectDispatcher();

    const { body } = await server.api.get('/api/devices');
    expect(body.devices[0]).toMatchObject({ online: true, claude: null });
  });

  it('断开后设备显示为离线，记录仍在', async () => {
    const server = await startTestServer();
    const dispatcher = await server.connectDispatcher();

    await dispatcher.close();

    const devices = await waitFor(async () => {
      const { body } = await server.api.get('/api/devices');
      return body.devices[0].online ? undefined : body.devices;
    }, 'device offline');
    expect(devices).toHaveLength(1);
    expect(devices[0].lastDisconnectedAt).not.toBeNull();
  });
});

// 协议 29：Issue 的会话要的六条命令，设备从 A5、A6 起执行，网关照常发出（审阅 rl-p6-rev3 B2：A1 的固定回答拆掉）。
describe('Dispatcher 网关：协议 29 的新命令', () => {
  it.each(['answer', 'compact', 'release', 'configure', 'add_request', 'forget'] as const)(
    'sessions.%s 照常发给 Dispatcher',
    async (name) => {
      const server = await startTestServer();
      const dispatcher = await server.connectDispatcher();
      const command = loadFixture<{ name: `sessions.${typeof name}`; payload: never }>(`command.sessions.${name}`);

      void server.runtime.gateway.sendCommand(DEVICE_ID, command.name, command.payload);

      await waitFor(() => dispatcher.commandsNamed(command.name)[0], command.name);
    },
  );

  it('设备不在线时回答 dispatcher_offline：代理稍后重送，不会把 forget 当成做完了', async () => {
    const server = await startTestServer();
    const command = loadFixture<{ payload: never }>('command.sessions.forget');

    const outcome = await server.runtime.gateway.sendCommand(DEVICE_ID, 'sessions.forget', command.payload);

    expect(outcome).toMatchObject({ ok: false, error: { code: 'dispatcher_offline' } });
  });

  it('原有的四条 sessions.* 命令照常发出', async () => {
    const server = await startTestServer();
    const dispatcher = await server.connectDispatcher();
    const command = loadFixture<{ payload: never }>('command.sessions.stop');

    void server.runtime.gateway.sendCommand(DEVICE_ID, 'sessions.stop', command.payload);

    await waitFor(() => dispatcher.commandsNamed('sessions.stop')[0], 'sessions.stop');
  });
});

describe('Dispatcher 网关：事件', () => {





});

describe('Dispatcher 网关：不合协议的事件', () => {






});

describe('Dispatcher 网关：Dispatcher 重启（S13）', () => {
  it('重连后 hello 里没有的运行中会话被标记为已中断', async () => {
    const server = await startTestServer({ autoResume: false });
    const { dispatcher, issue, sessionId } = await startSession(server);
    // On the device the restarted Dispatcher finds the process gone itself (restart-lost-twice).
    const restarted = await restartDispatcher(server, dispatcher);
    await restarted.waitForAck(sessionId, 0);

    const after = await getIssue(server, issue.id);
    expect(after.run.session).toMatchObject({ id: sessionId, status: 'interrupted', busy: false, canResume: true });
  });

  it('只是断线、还没重连时，会话不会被标记为已中断', async () => {
    const server = await startTestServer();
    const { dispatcher, issue } = await startSession(server);

    await dispatcher.close();
    await waitFor(() => !server.runtime.gateway.isOnline(DEVICE_ID), 'offline');

    expect((await getIssue(server, issue.id)).run.session.status).toBe('running');
  });

  it('已经结束的会话不受影响', async () => {
    const server = await startTestServer();
    const { dispatcher, issue, sessionId } = await startSession(server);
    // Stopped by its user: an end nobody asked for would be recovered on the device.
    stopsSessions(dispatcher);
    await turnEnds(dispatcher, sessionId);
    await issueService(server).stopSession(sessionId);
    expect((await getIssue(server, issue.id)).run.session.status).toBe('ended');
    const restarted = await restartDispatcher(server, dispatcher);
    await restarted.waitForAck(sessionId, 0);

    expect((await getIssue(server, issue.id)).run.session.status).toBe('ended');
  });
});

describe('Dispatcher 网关：发送命令', () => {
  it('发出 command，得到 id 相同的 result 的内容', async () => {
    const server = await startTestServer();
    const dispatcher = await server.connectDispatcher();

    const outcome = await server.runtime.gateway.sendCommand(DEVICE_ID, 'repo.validate', {
      path: '/Users/me/Code/demo',
    });

    expect(outcome).toEqual({ ok: true, payload: { dir: '/Users/me/Code/demo', gitRoot: '/Users/me/Code/demo', currentBranch: 'main' } });
    expect(dispatcher.commandsNamed('repo.validate')[0]).toMatchObject({
      kind: 'command',
      name: 'repo.validate',
      payload: { path: '/Users/me/Code/demo' },
    });
  });

  it('同时发出的多条命令各自得到自己的答复', async () => {
    const server = await startTestServer();
    const dispatcher = await server.connectDispatcher();
    dispatcher.on('repo.validate', (command) => ({
      kind: 'result',
      name: 'repo.validate',
      ok: true,
      payload: { dir: command.payload.path, gitRoot: command.payload.path, currentBranch: null },
    }));

    const outcomes = await Promise.all(
      ['/a', '/b', '/c'].map((path) => server.runtime.gateway.sendCommand(DEVICE_ID, 'repo.validate', { path })),
    );

    expect(outcomes.map((outcome) => outcome.ok && outcome.payload.dir)).toEqual(['/a', '/b', '/c']);
    expect(new Set(dispatcher.commandsNamed('repo.validate').map((command) => command.id)).size).toBe(3);
  });

  it('Dispatcher 返回失败时，得到错误码和原始错误文本', async () => {
    const server = await startTestServer();
    const dispatcher = await server.connectDispatcher();
    dispatcher.on('repo.validate', () => ({
      kind: 'result',
      name: 'repo.validate',
      ok: false,
      error: {
        code: 'claude_not_found',
        message: 'failed to start claude',
        detail: 'exec: "claude": executable file not found in $PATH',
      },
    }));

    const outcome = await server.runtime.gateway.sendCommand(DEVICE_ID, 'repo.validate', { path: '/Users/me/Code/demo' });

    expect(outcome).toEqual({
      ok: false,
      error: {
        code: 'claude_not_found',
        message: 'failed to start claude',
        detail: 'exec: "claude": executable file not found in $PATH',
      },
    });
  });

  it('Dispatcher 不在线时立即失败', async () => {
    const server = await startTestServer({ commandTimeoutMs: 60_000 });

    const outcome = await server.runtime.gateway.sendCommand(DEVICE_ID, 'repo.validate', { path: '/a' });

    expect(outcome).toMatchObject({ ok: false, error: { code: 'dispatcher_offline' } });
  });

  it('超过时限没有答复时失败', async () => {
    const server = await startTestServer({ commandTimeoutMs: 50 });
    const dispatcher = await server.connectDispatcher();
    dispatcher.ignore('repo.validate');

    const outcome = await server.runtime.gateway.sendCommand(DEVICE_ID, 'repo.validate', { path: '/a' });

    expect(outcome).toMatchObject({ ok: false, error: { code: 'command_timeout' } });
  });

  it('等待答复期间连接断开时失败，不等到超时', async () => {
    const server = await startTestServer({ commandTimeoutMs: 60_000 });
    const dispatcher = await server.connectDispatcher();
    dispatcher.ignore('repo.validate');

    const pending = server.runtime.gateway.sendCommand(DEVICE_ID, 'repo.validate', { path: '/a' });
    await dispatcher.waitForCommand('repo.validate');
    dispatcher.terminate();

    expect(await pending).toMatchObject({ ok: false, error: { code: 'dispatcher_disconnected' } });
  });

  it('答复的命令名与发出的不一致时失败', async () => {
    const server = await startTestServer();
    const dispatcher = await server.connectDispatcher();
    dispatcher.replyWith('repo.validate', 'result.repo.status');

    const outcome = await server.runtime.gateway.sendCommand(DEVICE_ID, 'repo.validate', { path: '/a' });

    expect(outcome).toMatchObject({ ok: false, error: { code: 'invalid_result' } });
  });

  it('没有对应命令的 result 被忽略，连接保持', async () => {
    const server = await startTestServer();
    const dispatcher = await server.connectDispatcher();

    dispatcher.send(loadFixture('result.repo.status'));
    const outcome = await server.runtime.gateway.sendCommand(DEVICE_ID, 'repo.validate', { path: '/a' });

    expect(outcome.ok).toBe(true);
    expect(dispatcher.closed).toBeUndefined();
  });
});
