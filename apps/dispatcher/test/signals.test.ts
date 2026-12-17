// What main.ts does on SIGTERM / SIGINT (src/signals.ts), with a real Dispatcher whose shutdown fails half-way.
import { afterAll, afterEach, expect, it } from 'bun:test';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DISPATCHER_WS_PATH } from '@vibench/protocol';
import { Dispatcher, type Timing } from '../src/dispatcher.ts';
import { createLogger } from '../src/log.ts';
import { defaultPrivacy } from '../src/privacy.ts';
import { shutdownOnSignal } from '../src/signals.ts';
import { FakeDriver } from './support/fake-driver.ts';
import { FakeServer } from './support/fake-server.ts';

const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'vibench-signals-')));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
const TIMING: Timing = {
  pingIntervalMs: 1000,
  welcomeTimeoutMs: 5000,
  livenessTimeoutMs: 5000,
  reconnectBaseMs: 20,
  reconnectMaxMs: 80,
  shutdownAckMs: 0,
  orphanGraceMs: 150,
};
const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

let stateDirs = 0;
async function setup() {
  const server = FakeServer.start({});
  const driver = new FakeDriver();
  const logs: string[] = [];
  const log = createLogger('info', (line) => logs.push(line));
  const dispatcher = new Dispatcher(
    {
      serverUrl: `ws://127.0.0.1:${server.port}${DISPATCHER_WS_PATH}`,
      token: server.token,
      dispatcherId: 'dsp_test',
      dispatcherName: 'Test Mac',
      home: tmp,
      vibenchHome: join(tmp, 'vibench-home'),
      claudePath: join(tmp, 'no-such-claude'),
      claudeProxy: 'none',
      worktreeRoot: join(tmp, 'worktrees'),
      attachmentRoot: join(tmp, 'attachments'),
      stateDir: join(tmp, 'state', String(++stateDirs)),
    },
    { driver, log, timing: TIMING, privacy: { ...defaultPrivacy(tmp, {}), locations: [] } },
  );
  const running = dispatcher.run();
  let ran = false;
  void running.then(
    () => (ran = true),
    () => {},
  );
  cleanups.push(() => server.stop());
  await server.waitFor(() => server.messages.some((message) => message.kind === 'claude.guard'), 'welcome');
  const exits: number[] = [];
  const stop = shutdownOnSignal(dispatcher, log, (code) => void exits.push(code));
  return { server, driver, logs, exits, stop, ran: () => ran };
}

it('shutdown 的某一步抛错：记一行带错误的 ERROR、以 1 退出，不留未处理的 rejection', async () => {
  const s = await setup();
  expect(
    await s.server.command('sessions.open', (c) => {
      c.payload.options.deviceId = 'dsp_test';
      c.payload.options.cwd = tmp;
    }),
  ).toMatchObject({ ok: true });
  await s.server.waitFor(() => s.driver.sessions.length === 1, 'the start');
  // The device's shutdownAll() is the step that fails: ending the agent throws.
  s.driver.last.stop = () => Promise.reject(new Error('agent stop failed'));
  s.stop('SIGTERM');
  await s.server.waitFor(() => s.exits.length > 0, 'exit', 2000);
  expect(s.exits).toEqual([1]);
  const errors = s.logs.filter((line) => line.includes(' ERROR '));
  expect(errors).toEqual([
    expect.stringMatching(
      / ERROR shutdown failed, exiting \{"error":"agent stop failed","stack":"Error: agent stop failed\\n/,
    ),
  ]);
  // One line: the stack is a JSON field, not a dump.
  expect(errors[0]!.trimEnd()).not.toContain('\n');
});

it('shutdown 成功时不由它退出，交给 run() 结束；第二个信号立即以 130 退出', async () => {
  const s = await setup();
  s.stop('SIGTERM');
  await s.server.waitFor(() => s.ran(), 'run() to return', 2000);
  expect(s.exits).toEqual([]);
  expect(s.logs.some((line) => line.includes('shutting down, stopping claude sessions {"signal":"SIGTERM"}'))).toBe(
    true,
  );
  s.stop('SIGINT');
  expect(s.exits).toEqual([130]);
});
