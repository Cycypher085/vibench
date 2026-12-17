import { afterEach, describe, expect, it } from 'bun:test';
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { HerdrStateMessage } from '@vibench/protocol';
import { HerdrBridge, herdrSocketPath } from '../src/herdr/bridge.ts';
import { normalize } from '../src/herdr/normalize.ts';
import { request, subscribe } from '../src/herdr/socket.ts';
import { loadConfig, toDispatcherUrl } from '../src/config.ts';
import { Dispatcher } from '../src/dispatcher.ts';
import { createLogger } from '../src/log.ts';
import { FakeServer } from './support/fake-server.ts';
import { FakeDriver } from './support/fake-driver.ts';
import { FakeHerdr } from './support/fake-herdr.ts';
import sample from './fixtures/herdr/session-snapshot.json';
import lifecycle from './fixtures/herdr/lifecycle-event.json';

const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => { for (const cleanup of cleanups.splice(0).reverse()) await cleanup(); });
async function until(probe: () => unknown, ms = 2000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (probe()) return; await Bun.sleep(5); }
  throw new Error('condition timed out');
}
function setup(options: { timing?: Record<string, number>; binary?: string } = {}) {
  const fake = new FakeHerdr();
  cleanups.push(() => fake.stop());
  const home = fake.dir;
  const binary = join(home, 'herdr');
  writeFileSync(binary, '#!/bin/sh\nprintenv | sort > "$0.env-capture"\necho "herdr 0.9.5"\n');
  chmodSync(binary, 0o755);
  const bridge = new HerdrBridge({
    home, herdrPath: options.binary ?? binary, socketPath: fake.socketPath,
    env: { ...process.env, HERDR_SESSION: 'unsafe', HERDR_SOCKET_PATH: '/unsafe', HERDR_ENV: '1' },
    timing: { debounceMs: 20, pollMs: 10000, reconnectBaseMs: 20, reconnectMaxMs: 80, requestMs: 1000, ...options.timing },
  });
  const changes: HerdrStateMessage[] = [];
  bridge.onChange = (state) => { changes.push(state); return false; };
  cleanups.push(() => bridge.stop());
  return { fake, bridge, changes, binary, home };
}

describe('herdr snapshot 契约', () => {
  it('搬运实测的 0.9.5 快照，从 layout rect 填 PTY 原尺寸', () => {
    expect(normalize(sample)).toEqual({
      workspaces: [{ id: 'w1', number: 1, label: 'vibench-herdr' }],
      tabs: [{ id: 'w1:t1', workspaceId: 'w1', label: '1' }, { id: 'w1:t2', workspaceId: 'w1', label: 'probe' }],
      agents: [{ paneId: 'w1:p1', workspaceId: 'w1', tabId: 'w1:t1', agent: 'codex', status: 'idle', title: 'vibench-herdr', cwd: '/home/tester/Code/vibench-herdr', stateChangeSeq: 2, completionSeq: 2, size: { cols: 93, rows: 39 } }],
    });
  });
  it('workspace 按 number 排序，未知种类和状态、名字及序号原样搬运', () => {
    const input = structuredClone(sample) as any;
    input.snapshot.workspaces.unshift({ workspace_id: 'w2', number: 2, label: 'two' });
    Object.assign(input.snapshot.agents[0], { agent: 'future', agent_status: 'future_status', name: 'name', completion_seq: 7 });
    const result = normalize(input);
    expect(result.workspaces.map((w) => w.id)).toEqual(['w1', 'w2']);
    expect(result.agents[0]).toMatchObject({ agent: 'future', status: 'future_status', name: 'name', completionSeq: 7 });
    expect(result.agents[0]?.size).toEqual({ cols: 93, rows: 39 });
  });
  it('隐藏 tab 用自己的 rect；没有或无效 rect 时不编造 size', () => {
    const input = structuredClone(sample) as any;
    input.snapshot.agents[0].pane_id = 'w1:p2';
    input.snapshot.layouts[1].panes[0].rect = { width: 64, height: 22 };
    expect(normalize(input).agents[0]?.size).toEqual({ cols: 63, rows: 22 });
    for (const rect of [undefined, { width: 1, height: 22 }, { width: 64, height: 0 }, { width: 1.5, height: 22 }]) {
      input.snapshot.layouts[1].panes[0].rect = rect;
      expect(normalize(input).agents[0]).not.toHaveProperty('size');
    }
    delete input.snapshot.layouts;
    expect(normalize(input).agents[0]).not.toHaveProperty('size');
  });
  it('不接受缺少核心字段的 snapshot，避免把不兼容响应报成空目录', () => {
    expect(() => normalize({ snapshot: {} })).toThrow();
    const input = structuredClone(sample) as any;
    delete input.snapshot.agents[0].pane_id;
    expect(() => normalize(input)).toThrow();
  });
});

describe('herdr socket', () => {
  it('请求返回 result，订阅确认后透传不同事件信封，主动关闭不报断线', async () => {
    const { fake } = setup();
    expect(await request(fake.socketPath, 'ping', {})).toMatchObject({ type: 'pong', protocol: 22 });
    const events: unknown[] = []; const ends: unknown[] = [];
    const subscription = await subscribe(fake.socketPath, [{ type: 'pane.created' }], (e) => events.push(e), (e) => ends.push(e));
    fake.emit(lifecycle);
    fake.emit({ type: 'event', event: { data: { status: 'working' } } });
    await until(() => events.length === 2);
    expect(events[0]).toEqual(lifecycle);
    subscription.close();
    await Bun.sleep(20);
    expect(ends).toEqual([]);
  });
  it('原样保留 RPC 错误码，events_lost 结束订阅', async () => {
    const { fake } = setup();
    fake.snapshotError = { code: 'unknown_method', message: 'not supported' };
    await expect(request(fake.socketPath, 'session.snapshot', {})).rejects.toMatchObject({ code: 'unknown_method' });
    const ends: any[] = [];
    const subscription = await subscribe(fake.socketPath, [], () => {}, (e) => ends.push(e));
    fake.loseEvents();
    await until(() => ends.length);
    expect(ends[0].code).toBe('events_lost');
    subscription.close();
  });
  it('不响应的请求和订阅都有期限，畸形 JSON 明确报错', async () => {
    const { fake } = setup();
    fake.silent = true;
    await expect(request(fake.socketPath, 'ping', {}, 20)).rejects.toMatchObject({ code: 'timeout' });
    await expect(subscribe(fake.socketPath, [], () => {}, () => {}, 20)).rejects.toMatchObject({ code: 'timeout' });
    fake.silent = false; fake.responseChunks = ['{broken}\n'];
    await expect(request(fake.socketPath, 'ping', {})).rejects.toThrow();
  });
});

describe('herdr bridge', () => {
  it('准入完成才 connected，保留两个版本和协议，子进程去掉全部 HERDR_*', async () => {
    const { fake, bridge, binary } = setup();
    expect(bridge.status.state).toBe('unavailable');
    await bridge.start();
    await until(() => bridge.status.state === 'connected');
    expect(bridge.status).toEqual({ state: 'connected', serverVersion: '0.9.5', binaryVersion: '0.9.5', protocol: 22 });
    expect(fake.subscriptions).toHaveLength(2);
    expect(fake.calls.filter((c) => c.method === 'events.subscribe')[0]!.params.subscriptions.every((s: any) => !s.pane_id)).toBe(true);
    expect(readFileSync(binary + '.env-capture', 'utf8')).not.toMatch(/^HERDR_/m);
  });
  it('事件只触发一次去抖快照；相同快照不重发，断 Server 时仍更新 latest', async () => {
    const { fake, bridge, changes } = setup();
    const snapshotCount = () => fake.calls.filter((call) => call.method === 'session.snapshot').length;
    // The first connected snapshot predates the pane subscription. Wait for the reread to see this change.
    fake.beforePaneSubscribe = () => {
      fake.snapshot.snapshot.agents[0].agent_status = 'working';
    };
    bridge.start();
    await until(() => bridge.latest.agents[0]?.status === 'working');
    const initialSnapshots = snapshotCount();
    const initialChanges = changes.length;

    for (let i = 0; i < 8; i++) fake.emit(lifecycle);
    await until(() => snapshotCount() > initialSnapshots);
    fake.snapshot.snapshot.agents[0].agent_status = 'future_status';
    fake.emit(lifecycle);
    await until(() => bridge.latest.agents[0]?.status === 'future_status');
    expect(snapshotCount()).toBe(initialSnapshots + 2);
    expect(changes).toHaveLength(initialChanges + 1);
  });
  it('pane 增减重开状态订阅，订阅拒绝时重取快照并恢复', async () => {
    const { fake, bridge } = setup();
    await bridge.start(); await until(() => bridge.status.state === 'connected');
    const agent = { ...fake.snapshot.snapshot.agents[0], pane_id: 'w1:p2' };
    fake.snapshot.snapshot.agents.push(agent);
    fake.rejectPaneSubscriptions = 1;
    fake.beforePaneSubscribe = () => { fake.snapshot.snapshot.agents = [fake.snapshot.snapshot.agents[0]]; };
    fake.emit(lifecycle);
    await until(() => fake.calls.filter((c) => c.method === 'events.subscribe').length >= 4);
    await until(() => bridge.latest.agents.length === 1 && fake.subscriptions.length === 2);
    expect(bridge.status.state).toBe('connected');
    fake.snapshot.snapshot.agents = [];
    fake.emit(lifecycle);
    // The pane subscription closes on its own socket, after the new snapshot is in: wait for both.
    await until(() => bridge.latest.agents.length === 0 && fake.subscriptions.length === 1);
  });
  it('兜底快照补上没有事件的关闭', async () => {
    const { fake, bridge } = setup({ timing: { pollMs: 35 } });
    await bridge.start(); await until(() => bridge.status.state === 'connected');
    fake.snapshot.snapshot.agents = [];
    await until(() => bridge.latest.agents.length === 0);
  });
  it.each(['events_lost', 'disconnect'])('%s 后清空目录、退避重连并重新准入', async (cause) => {
    const { fake, bridge, changes } = setup();
    await bridge.start(); await until(() => bridge.status.state === 'connected');
    if (cause === 'events_lost') fake.loseEvents(); else fake.disconnect();
    await until(() => changes.some((s) => s.status.reason === 'not_running'));
    const unavailable = changes.find((s) => s.status.reason === 'not_running')!;
    expect(unavailable.agents).toEqual([]);
    if (cause === 'disconnect') fake.start();
    await until(() => bridge.status.state === 'connected');
    expect(bridge.latest.agents).toHaveLength(1);
  });
  it('缺少二进制、socket 不在、方法不支持和 snapshot 错误分别报告原因', async () => {
    const { fake, bridge } = setup({ binary: '/missing/herdr' });
    await bridge.start(); await until(() => bridge.status.reason === 'not_installed');
    bridge.stop();
    const b = setup(); b.fake.disconnect();
    await b.bridge.start(); await until(() => b.bridge.status.reason === 'not_running');
    const c = setup(); c.fake.snapshotError = { code: 'unknown_method', message: 'no snapshot' };
    await c.bridge.start(); await until(() => c.bridge.status.reason === 'unsupported');
    const d = setup(); d.fake.snapshotError = { code: 'internal_error', message: 'snapshot failed' };
    await d.bridge.start(); await until(() => d.bridge.status.reason === 'error');
    expect(d.bridge.status.detail).toContain('snapshot failed');
  });
  it('初次订阅的 pane 已退出时重读快照，空 session 也能接上', async () => {
    const { fake, bridge } = setup();
    fake.rejectPaneSubscriptions = 1;
    fake.beforePaneSubscribe = () => { fake.snapshot.snapshot.agents = []; };
    await bridge.start();
    await until(() => bridge.status.state === 'connected');
    expect(bridge.latest.agents).toEqual([]);
    expect(fake.subscriptions).toHaveLength(1);
  });
  it('按字段准入未知协议号；无法解析 CLI 版本时省略 binaryVersion', async () => {
    const { fake, bridge, binary } = setup();
    fake.ping.protocol = 999;
    writeFileSync(binary, '#!/bin/sh\necho development-build\n');
    await bridge.start(); await until(() => bridge.status.state === 'connected');
    expect(bridge.status.protocol).toBe(999);
    expect(bridge.status).not.toHaveProperty('binaryVersion');
  });
  it('CLI 失败或超时不当成准入成功', async () => {
    const { bridge, binary } = setup();
    writeFileSync(binary, '#!/bin/sh\nexit 1\n');
    await bridge.start(); await until(() => bridge.status.reason === 'error');
    bridge.stop();
    const other = setup({ timing: { requestMs: 50 } });
    writeFileSync(other.binary, '#!/bin/sh\nexec /bin/sleep 10\n');
    await other.bridge.start(); await until(() => other.bridge.status.reason === 'error');
    expect(other.bridge.status.detail).toContain('--version');
  });
  it('默认先找 ~/.local/bin/herdr，不在时回退 PATH；socket 只取显式 home/session', async () => {
    const { fake, home } = setup();
    const bridge = new HerdrBridge({ home, socketPath: fake.socketPath, env: { PATH: home, HERDR_SOCKET_PATH: '/unsafe' } });
    cleanups.push(() => bridge.stop());
    bridge.start(); await until(() => bridge.status.state === 'connected');
    expect(bridge.status.binaryVersion).toBe('0.9.5');
    bridge.stop();
    mkdirSync(join(home, '.local/bin'), { recursive: true });
    const preferred = join(home, '.local/bin/herdr');
    writeFileSync(preferred, '#!/bin/sh\necho herdr 1.2.3\n'); chmodSync(preferred, 0o755);
    const other = new HerdrBridge({ home, socketPath: fake.socketPath, env: { PATH: '/missing' } });
    cleanups.push(() => other.stop());
    other.start(); await until(() => other.status.state === 'connected');
    expect(other.status.binaryVersion).toBe('1.2.3');
    expect(herdrSocketPath(home)).toBe(join(home, '.config/herdr/herdr.sock'));
    expect(herdrSocketPath(home, 'vb-test')).toBe(join(home, '.config/herdr/sessions/vb-test/herdr.sock'));
  });
  it('停止会关闭订阅、取消重连及在途请求，停止后不再上报', async () => {
    const { fake, bridge, changes } = setup({ timing: { pollMs: 30 } });
    await bridge.start(); await until(() => bridge.status.state === 'connected');
    bridge.stop();
    const count = changes.length;
    await until(() => fake.subscriptions.length === 0);
    fake.emit(lifecycle); await Bun.sleep(90);
    expect(changes).toHaveLength(count);
    fake.silent = true;
    const other = setup(); other.fake.silent = true;
    void other.bridge.start(); other.bridge.stop();
    await Bun.sleep(150);
    expect(other.changes).toHaveLength(0);
  });
});

describe('herdr 配置', () => {
  it('默认关闭，显式环境覆盖 TOML，不使用继承 HERDR_*', () => {
    const { home } = setup();
    const env = { VIBENCH_SERVER_URL: 'http://localhost', VIBENCH_DISPATCHER_TOKEN: 't', HERDR_SESSION: 'unsafe' };
    expect(loadConfig({ argv: [], env, home, vibenchHome: join(home, 'vh') }).herdr).toBe(false);
    const file = join(home, 'dispatcher.toml');
    writeFileSync(file, 'herdr = true\nherdr_path = "~/bin/herdr"\nherdr_session = "vb-test"\n');
    const config = loadConfig({ argv: ['--config', file], env, home, vibenchHome: join(home, 'vh') });
    expect(config).toMatchObject({ herdr: true, herdrPath: join(home, 'bin/herdr'), herdrSession: 'vb-test' });
    expect(loadConfig({ argv: ['--config', file], env: { ...env, VIBENCH_HERDR: 'false', VIBENCH_HERDR_PATH: '/opt/herdr', VIBENCH_HERDR_SESSION: 'vb-env' }, home, vibenchHome: join(home, 'vh') })).toMatchObject({ herdr: false, herdrPath: '/opt/herdr', herdrSession: 'vb-env' });
    expect(() => loadConfig({ argv: [], env: { ...env, VIBENCH_HERDR: '1' }, home, vibenchHome: join(home, 'vh') })).toThrow(/herdr/);
    expect(() => loadConfig({ argv: [], env: { ...env, VIBENCH_HERDR_SESSION: '../unsafe' }, home, vibenchHome: join(home, 'vh') })).toThrow(/session/);
  });
});


describe('Dispatcher herdr 接线', () => {
  function connect(enabled = true) {
    const setupResult = setup();
    const { home, bridge, binary } = setupResult;
    const server = FakeServer.start();
    const dispatcher = new Dispatcher({
      serverUrl: toDispatcherUrl(server.url), token: server.token, dispatcherId: 'dsp_herdr', dispatcherName: 'herdr test',
      home, vibenchHome: join(home, 'vh'), claudeProxy: 'none', herdr: enabled, claudePath: binary, worktreeRoot: join(home, 'worktrees'),
      attachmentRoot: join(home, 'attachments'), stateDir: join(home, 'state'),
    }, {
      herdr: bridge, driver: new FakeDriver(), log: createLogger('error'),
      timing: { pingIntervalMs: 100, welcomeTimeoutMs: 2000, livenessTimeoutMs: 5000, reconnectBaseMs: 20, reconnectMaxMs: 40, shutdownAckMs: 100, orphanGraceMs: 100 },
    });
    const running = dispatcher.run();
    running.catch(() => {});
    cleanups.push(async () => { await dispatcher.shutdown(); await running; server.stop(); });
    return { ...setupResult, server, dispatcher };
  }
  it('hello 带 herdr，ready 在 guard 后发 latest；断线期间的最新快照在重连时补发', async () => {
    const { fake, bridge, server } = connect();
    await until(() => server.messages.some((m) => m.kind === 'herdr.state' && m.status.state === 'connected'));
    expect(server.hellos[0]!.herdr).toBeDefined();
    expect(server.messages[1]!.kind).toBe('claude.guard');
    expect(server.messages[2]!.kind).toBe('herdr.state');
    server.silent = true;
    server.disconnect();
    await until(() => server.hellos.length >= 2);
    fake.snapshot.snapshot.agents[0].agent_status = 'blocked';
    fake.emit(lifecycle);
    await until(() => bridge.latest.agents[0]?.status === 'blocked');
    const start = server.messages.length;
    server.silent = false;
    server.disconnect();
    await until(() => server.messages.slice(start).some((m) => m.kind === 'herdr.state' && m.agents[0]?.status === 'blocked'));
    expect(server.violations).toEqual([]);
  });
  it('配置关闭时不启动 herdr、不在 hello 或 ready 报告状态', async () => {
    const { fake, server } = connect(false);
    await until(() => server.hellos.length);
    await Bun.sleep(50);
    expect(server.hellos[0]!).not.toHaveProperty('herdr');
    expect(server.messages.some((m) => m.kind === 'herdr.state')).toBe(false);
    expect(fake.calls).toEqual([]);
  });
});
