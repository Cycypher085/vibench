import { afterEach, describe, expect, it } from 'bun:test';
import { execFile, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { HerdrTerminalClosedMessage, HerdrTerminalFrameMessage } from '@vibench/protocol';
import { HerdrTerminal } from '../src/herdr/terminal.ts';
import { HerdrBridge, type HerdrBridgeOptions } from '../src/herdr/bridge.ts';
import { capturePaneSize } from '../src/herdr/pane-size.ts';
import { DEFAULT_TIMING } from '../src/connection.ts';
import { Dispatcher } from '../src/dispatcher.ts';
import { loadConfig, toDispatcherUrl } from '../src/config.ts';
import { createLogger } from '../src/log.ts';
import { FakeServer } from './support/fake-server.ts';
import { FakeDriver } from './support/fake-driver.ts';
import { defaultPrivacy } from '../src/privacy.ts';
const cleanup: (() => unknown | Promise<unknown>)[] = [];
// Aborted when a test ends: a wait left behind by a timed-out test stops there instead of running on into the next test.
let ended = new AbortController();
afterEach(async () => { ended.abort(); ended = new AbortController(); for (const fn of cleanup.splice(0).reverse()) await fn(); });
/**
 * Waits for something a child process does. No deadline of its own: how soon a process gets there
 * depends on the machine's load (KI-107), so the runner's per-test timeout is the only one.
 */
async function until(test: () => unknown): Promise<void> {
  const { signal } = ended;
  while (!test()) {
    if (signal.aborted) return new Promise<never>(() => {});
    await Bun.sleep(5);
  }
}
const alive = (pid: number) => pid > 0 && Bun.spawnSync(['/bin/kill', '-0', String(pid)]).exitCode === 0;
// The checked-in script itself, not a copy per test: macOS scans every new executable on its first run,
// serialized across the machine, and under load that alone outlasted the open limit (KI-107).
const FAKE_HERDR = join(import.meta.dirname, 'support/fake-herdr-cli.ts');
// A limit decides only the tests that are about it. The others get one longer than the runner's per-test
// timeout, so a control that starts or answers late makes the test slower, never failed (KI-107).
const OUT_OF_REACH_MS = 60_000;
const TIMING = { openMs: OUT_OF_REACH_MS, releaseMs: OUT_OF_REACH_MS, termMs: OUT_OF_REACH_MS, killMs: OUT_OF_REACH_MS };
function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'vb-control-'));
  cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
  const options = { herdrPath: FAKE_HERDR, herdrSession: 'isolated', stateDir: dir,
    env: { ...process.env, FAKE_HERDR_DIR: dir, HERDR_ENV: '1', HERDR_SOCKET_PATH: '/unsafe', VIBENCH_DISPATCHER_TOKEN: 'secret' },
    terminalTiming: TIMING };
  const frames: HerdrTerminalFrameMessage[] = []; const closed: HerdrTerminalClosedMessage[] = [];
  function terminal(paneId = 'pane', streamId = 'stream', takeover = false, timing: Partial<typeof TIMING> = {}) {
    const terminal = new HerdrTerminal({ ...options, terminalTiming: { ...TIMING, ...timing }, payload: { paneId, streamId, takeover, cols: 62, rows: 20 }, onFrame: (frame) => frames.push(frame), onClosed: (message) => closed.push(message) });
    cleanup.push(() => terminal.close()); return terminal;
  }
  const records = (pid: number) => readFileSync(join(dir, `${pid}.jsonl`), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
  return { dir, options, frames, closed, terminal, records };
}
describe('herdr control 子进程', () => {
  it('等第一帧成功，透传帧，显式尺寸和命名 session，清除环境', async () => {
    const s = setup(); const terminal = s.terminal(); await terminal.open();
    expect(s.frames).toEqual([{ kind: 'herdr.terminal.frame', streamId: 'stream', seq: 0, full: true, width: 62, height: 20, encoding: 'ansi', bytes: '5Lit5paH' }]);
    expect(s.records(terminal.pid)[0]).toMatchObject({ args: ['--session', 'isolated', 'terminal', 'session', 'control', 'pane', '--cols', '62', '--rows', '20'], envKeys: [] });
    await terminal.close();
    expect(s.closed).toEqual([{ kind: 'herdr.terminal.closed', streamId: 'stream', reason: 'detached' }]);
    expect(readdirSync(join(s.dir, 'herdr-controls'))).toEqual([]);
  });
  it('文本、独立 CR、SGR 滚轮、原生滚动、鼠标和尺寸各占一行，保持次序', async () => {
    const s = setup();
    const terminal = s.terminal();
    await terminal.open();
    const inputs = [
      { type: 'input', text: '\x1b[200~  中文\n第二行  \x1b[201~' },
      { type: 'input', text: '\r' },
      { type: 'input', text: '\x1b[<64;2;2M' },
      { type: 'scroll', direction: 'up', lines: 1, column: 0, row: 3 },
      { type: 'scroll', direction: 'down', lines: 1, column: 2, row: 0 },
      { type: 'mouse', action: 'down', button: 'left', column: 0, row: 3, modifiers: 4 },
      { type: 'resize', cols: 62, rows: 20 },
    ] satisfies Parameters<HerdrTerminal['write']>[0];
    await terminal.write(inputs);
    await until(() => s.frames.length === 2);
    expect(s.records(terminal.pid).slice(1)).toEqual(
      inputs.map((input) => ({ ...input, type: `terminal.${input.type}` })),
    );
    expect(s.frames[1]).toMatchObject({ full: true, seq: 1 });
  });
  it('busy 映射错误码，takeover 保留旧流原始 reason', async () => {
    const s = setup(); const first = s.terminal(); await first.open();
    await expect(s.terminal('pane', 'busy').open()).rejects.toMatchObject({ code: 'herdr_terminal_busy', message: expect.stringContaining('already has an attached client') });
    await s.terminal('pane', 'replacement', true).open();
    await until(() => s.closed.some((message) => message.streamId === 'stream'));
    expect(s.closed.find((message) => message.streamId === 'stream')?.reason).toBe('terminal attach taken over');
    await expect(first.write([{ type: 'input', text: 'x' }])).rejects.toMatchObject({ code: 'herdr_terminal_failed' });
  });
  it('意外退出补一次 exited', async () => {
    const s = setup(); const terminal = s.terminal(); await terminal.open(); await terminal.write([{ type: 'input', text: 'exit' }]);
    await until(() => s.closed.length); await terminal.close();
    expect(s.closed).toEqual([{ kind: 'herdr.terminal.closed', streamId: 'stream', reason: 'exited' }]);
  });
  for (const pane of ['crash', 'silent', 'invalid']) it(`首帧前 ${pane} 失败并结束进程`, async () => {
    // silent is about the open limit; when it expires before the control is even spawned, pid stays 0.
    const s = setup(); const terminal = s.terminal(pane, 'stream', false, pane === 'silent' ? { openMs: 250 } : {});
    await expect(terminal.open()).rejects.toMatchObject({ code: 'herdr_terminal_failed' }); await terminal.close();
    expect(alive(terminal.pid)).toBe(false); expect(s.closed).toHaveLength(1);
  });
  it('第一帧尚未到达时 close 取消 open，没有残留进程', async () => {
    const s = setup(); const terminal = s.terminal('silent');
    const opening = terminal.open().then(() => 'unexpected', (error) => error.code);
    // The control is running and has sent nothing; its open limit is out of reach, so only close ends this open.
    await until(() => existsSync(join(s.dir, 'silent.owner')));
    await terminal.close();
    expect(await opening).toBe('herdr_terminal_failed');
    expect(alive(terminal.pid)).toBe(false);
    expect(s.closed).toEqual([{ kind: 'herdr.terminal.closed', streamId: 'stream', reason: 'detached' }]);
  });
  it('找不到 CLI 明确报错', async () => {
    const s = setup(); const terminal = new HerdrTerminal({ ...s.options, herdrPath: '/missing/herdr', payload: { streamId: 'missing', paneId: 'pane', takeover: false }, onFrame() {}, onClosed() {} });
    await expect(terminal.open()).rejects.toMatchObject({ code: 'herdr_terminal_failed' }); await terminal.close();
  });
  it('close 次序是 release、EOF、TERM、KILL，结束进程组且幂等', async () => {
    // About the release and TERM limits: stubborn outlasts both.
    const s = setup(); const terminal = s.terminal('stubborn', 'stream', false, { releaseMs: 40, termMs: 40 }); await terminal.open();
    await until(() => s.records(terminal.pid).some((row) => row.event === 'child'));
    const child = s.records(terminal.pid).find((row) => row.event === 'child').pid;
    await until(() => existsSync(join(s.dir, `${child}.jsonl`))); // Child has installed its TERM handler.
    await Promise.all([terminal.close(), terminal.close()]);
    expect(s.records(terminal.pid).filter((row) => row.type || ['stdin.end', 'TERM'].includes(row.event))).toEqual([{ type: 'terminal.release' }, { event: 'stdin.end' }, { event: 'TERM' }]);
    await until(() => !alive(child));
  });
});
async function dispatcherSetup(enabled = true, bridgeOptions: Partial<HerdrBridgeOptions> = {}, logs?: string[]) {
  const s = setup(); const server = FakeServer.start(); cleanup.push(() => server.stop());
  const bridge = new HerdrBridge({ ...s.options, ...bridgeOptions }); cleanup.push(() => bridge.stop());
  const config = { ...loadConfig({ argv: [], env: { VIBENCH_SERVER_URL: server.url, VIBENCH_DISPATCHER_TOKEN: server.token, VIBENCH_STATE_DIR: s.dir }, home: s.dir, vibenchHome: join(s.dir, 'vh') }), herdr: enabled };
  const driver = new FakeDriver();
  const dispatcher = new Dispatcher({ ...config, serverUrl: toDispatcherUrl(config.serverUrl) }, { driver, herdr: bridge,
    // The fake server takes nothing of the device's rows: shutdown must not wait for it to.
    timing: { ...DEFAULT_TIMING, shutdownAckMs: 0 }, log: logs ? createLogger('info', (line) => logs.push(line)) : createLogger('error'),
    // Never the real ~/.claude (see dispatcher.test.ts).
    privacy: { ...defaultPrivacy(s.dir, {}), locations: [] } });
  const running = dispatcher.run(); cleanup.push(async () => { await dispatcher.shutdown(); await running; });
  await server.waitFor(() => server.hellos[0]);
  const command = (name: string) => server.command(`herdr.terminal.${name}`, (command) => Object.assign(command.payload, { streamId: 'stream', paneId: 'pane', cols: 62, rows: 20, inputs: [{ type: 'input', text: 'hi' }] }));
  return { ...s, bridge, dispatcher, server, command, driver, config };
}
describe('Dispatcher 终端命令', () => {
  it('未开启时三条命令返回 herdr_disabled', async () => {
    const s = await dispatcherSetup(false);
    for (const name of ['open', 'write', 'close']) expect(await s.command(name)).toMatchObject({ ok: false, error: { code: 'herdr_disabled' } });
  });
  it('成功返回空对象，设备消息不进 outbox', async () => {
    const s = await dispatcherSetup();
    for (const name of ['open', 'write', 'close']) expect(await s.command(name)).toMatchObject({ ok: true, payload: {} });
    await until(() => s.server.messages.some((message) => message.kind === 'herdr.terminal.closed'));
    expect(s.server.messages.filter((message) => message.kind.startsWith('herdr.terminal.')).map((message) => message.kind)).toEqual(['herdr.terminal.frame', 'herdr.terminal.closed']);
    expect(s.server.violations).toEqual([]);
    expect(existsSync(join(s.dir, 'sessions')) && readdirSync(join(s.dir, 'sessions')).length > 0).toBe(false);
  });
  it('断线结束所有 control，重连不重放帧', async () => {
    const s = await dispatcherSetup(); expect(await s.command('open')).toMatchObject({ ok: true }); const pid = Number(readFileSync(join(s.dir, 'pane.owner'), 'utf8'));
    s.server.disconnect(); await until(() => !alive(pid));
    await s.server.waitFor(() => s.server.hellos.length === 2, 'reconnect', 5000);
    expect(s.server.messages.filter((message) => message.kind === 'herdr.terminal.frame')).toHaveLength(1);
    expect(await s.command('write')).toMatchObject({ ok: false, error: { code: 'herdr_terminal_failed' } });
  });
  /**
   * KI-127. The native-size capture works; the restore's `herdr pane process-info` is a real child process that
   * fails like the one the shutdown's SIGTERM killed: `execFile` on a process that ends by a signal.
   */
  function failingRestore() {
    const restoring: ChildProcess[] = []; const failed: string[] = [];
    cleanup.push(() => { for (const child of restoring) child.kill('SIGKILL'); });
    const infos = new Map<string, number>();
    const run = (file: string, args: string[]) => {
      const pane = args.at(-1)!;
      if (file === FAKE_HERDR) infos.set(pane, (infos.get(pane) ?? 0) + 1);
      if (file === FAKE_HERDR && infos.get(pane)! > 1)
        return new Promise<string>((resolve, reject) => {
          restoring.push(execFile('/bin/sleep', ['60'], (error, stdout) => { if (error) { failed.push(pane); reject(error); } else resolve(stdout); }));
        });
      if (file === FAKE_HERDR) return Promise.resolve(JSON.stringify({ result: { process_info: { shell_pid: 42 } } }));
      if (file === '/bin/ps') return Promise.resolve('ttys099\n');
      if (args.at(-1) === 'size') return Promise.resolve('44 123');
      return Promise.resolve('');
    };
    const captureSize: typeof capturePaneSize = (path, session, pane, env) => capturePaneSize(path, session, pane, env, run);
    return { restoring, failed, captureSize };
  }
  it('停机时 herdr 命令被同一个 SIGTERM 杀掉，shutdown 照常结束会话，只记一行 info（KI-127）', async () => {
    const r = failingRestore(); const logs: string[] = [];
    const s = await dispatcherSetup(true, { captureSize: r.captureSize }, logs);
    expect(await s.command('open')).toMatchObject({ ok: true });
    expect(
      await s.server.command('sessions.open', (c) => {
        c.payload.options.deviceId = s.config.dispatcherId;
        c.payload.options.cwd = s.dir;
      }),
    ).toMatchObject({ ok: true });
    await until(() => s.driver.sessions.length === 1);
    const stopping = s.dispatcher.shutdown();
    await until(() => r.restoring.length);
    r.restoring[0]!.kill('SIGTERM');
    await stopping;
    expect(s.driver.last.stopped).toBe(true);
    expect(logs.filter((line) => line.includes('herdr'))).toEqual([expect.stringMatching(/ INFO herdr controls did not close cleanly while stopping .*could not restore the pane size: Command failed/)]);
  });
  it('close 命令的 restore 失败只回一条 herdr_terminal_failed，之后的 shutdown 不再被它拖垮', async () => {
    const r = failingRestore(); const logs: string[] = [];
    const s = await dispatcherSetup(true, { captureSize: r.captureSize }, logs);
    expect(await s.command('open')).toMatchObject({ ok: true });
    const closing = s.command('close');
    await until(() => r.restoring.length);
    r.restoring[0]!.kill('SIGTERM');
    expect(await closing).toMatchObject({ ok: false, error: { code: 'herdr_terminal_failed', message: expect.stringContaining('could not restore the pane size') } });
    expect(logs.filter((line) => line.includes('herdr'))).toEqual([expect.stringMatching(/ WARN command failed .*herdr\.terminal\.close/)]);
    // Before KI-127 the failed stream stayed in the bridge and failed every later closeAll and stop.
    await s.dispatcher.shutdown();
    expect(logs.filter((line) => line.includes('herdr'))).toHaveLength(1);
  });
  it('一个 control 收尾失败时，停桥仍等其余 control 结束', async () => {
    const r = failingRestore(); const logs: string[] = [];
    const s = await dispatcherSetup(true, { captureSize: r.captureSize }, logs);
    for (const paneId of ['pane', 'other'])
      expect(await s.server.command('herdr.terminal.open', (c) => Object.assign(c.payload, { streamId: paneId, paneId, cols: 62, rows: 20 }))).toMatchObject({ ok: true });
    let finished = false;
    const stopping = s.dispatcher.shutdown().then(() => { finished = true; });
    await until(() => r.restoring.length === 2);
    r.restoring[0]!.kill('SIGTERM');
    await until(() => r.failed.length === 1); await Bun.sleep(0);
    expect(finished).toBe(false);
    r.restoring[1]!.kill('SIGTERM');
    await stopping;
    expect(logs.filter((line) => line.includes('herdr'))).toEqual([expect.stringMatching(/ INFO herdr controls did not close cleanly while stopping .*; /)]);
  });
  it('shutdown 等 control 退出', async () => {
    const s = await dispatcherSetup(); expect(await s.command('open')).toMatchObject({ ok: true }); const pid = Number(readFileSync(join(s.dir, 'pane.owner'), 'utf8'));
    await s.dispatcher.shutdown(); expect(alive(pid)).toBe(false);
  });
});
