// What only macOS has is off on another system, and says so instead of looking as if it worked
// (kb/plans/2026-12-22-device-pack.md, L5): the privacy grants, herdr, the lower priority of commands.
import { afterAll, afterEach, expect, it } from 'bun:test';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DISPATCHER_WS_PATH } from '@vibench/protocol';
import { inFront, PROCESS_TYPE_VARIABLE } from '../src/agents/priority.ts';
import { agyReleases } from '../src/agents/releases.ts';
import { Dispatcher, type DispatcherDeps } from '../src/dispatcher.ts';
import { defaultPrivacy, protectedLocations } from '../src/privacy.ts';
import { FakeDriver } from './support/fake-driver.ts';
import { FakeServer } from './support/fake-server.ts';

const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'vibench-dsp-platform-')));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

let runs = 0;
/** A dispatcher on `platform`, connected, with herdr switched on in its config; `lines` are its info messages. */
async function connected(platform: NodeJS.Platform) {
  const server = FakeServer.start({});
  const lines: string[] = [];
  const quiet = () => undefined;
  const log = { debug: quiet, info: (message: string) => void lines.push(message), warn: quiet, error: quiet };
  const dir = join(tmp, String(++runs));
  const herdr = { latest: {}, status: undefined, start: () => void lines.push('herdr started'), stop: async () => {}, closeAll: async () => {} };
  const dispatcher = new Dispatcher(
    {
      serverUrl: `ws://127.0.0.1:${server.port}${DISPATCHER_WS_PATH}`,
      token: server.token,
      dispatcherId: 'dsp_test',
      dispatcherName: 'Test device',
      home: dir,
      vibenchHome: join(dir, 'vibench-home'),
      claudePath: join(import.meta.dirname, 'support', 'fake-claude.sh'),
      claudeProxy: 'none',
      worktreeRoot: join(dir, 'worktrees'),
      attachmentRoot: join(dir, 'attachments'),
      stateDir: join(dir, 'state'),
      herdr: true,
    },
    { driver: new FakeDriver(), log, platform, herdr: herdr as unknown as DispatcherDeps['herdr'] },
  );
  const running = dispatcher.run();
  running.catch(() => {});
  cleanups.push(async () => {
    await dispatcher.shutdown();
    await running.catch(() => {});
    server.stop();
  });
  await server.waitFor(() => server.messages.some((message) => message.kind === 'claude.guard'), 'welcome');
  return { server, lines };
}

it('on Linux the permission commands answer capability_unavailable: no probe is started', async () => {
  const { server } = await connected('linux');
  for (const name of ['permission.check', 'permission.request'] as const)
    expect(await server.command(name)).toMatchObject({ ok: false, error: { code: 'capability_unavailable' } });
});

it('on Linux herdr stays off whatever the config says, and the log says so, once each', async () => {
  const { server, lines } = await connected('linux');
  expect(lines).not.toContain('herdr started');
  expect(await server.command('herdr.terminal.open')).toMatchObject({ ok: false, error: { code: 'herdr_disabled' } });
  expect(lines.filter((line) => line.includes('herdr'))).toEqual(['herdr is off: it works on macOS only']);
  expect(lines.filter((line) => line.includes('priority'))).toHaveLength(1);
});

it('on macOS herdr starts and nothing is said about what is missing', async () => {
  const { lines } = await connected('darwin');
  expect(lines).toContain('herdr started');
  expect(lines.filter((line) => line.includes('macOS only'))).toEqual([]);
});

it('no location is protected on Linux: nothing is probed', () => {
  expect(protectedLocations('/home/me', 'linux')).toEqual([]);
  expect(protectedLocations('/Users/me', 'darwin').length).toBeGreaterThan(0);
  expect(defaultPrivacy('/home/me', {}).locations).toEqual(protectedLocations('/home/me'));
});

it('commands give way on macOS only: no other system has taskpolicy', () => {
  const before = process.env[PROCESS_TYPE_VARIABLE];
  process.env[PROCESS_TYPE_VARIABLE] = 'Interactive';
  try {
    expect(inFront('linux')).toBe(false);
    expect(inFront('darwin')).toBe(true);
  } finally {
    if (before === undefined) delete process.env[PROCESS_TYPE_VARIABLE];
    else process.env[PROCESS_TYPE_VARIABLE] = before;
  }
});

it.each([
  ['darwin', 'arm64', 'darwin_arm64'],
  ['darwin', 'x64', 'darwin_amd64'],
  ['linux', 'x64', 'linux_amd64'],
  ['linux', 'arm64', 'linux_arm64'],
])('agy publishes its versions per system: %s %s reads %s', async (platform, arch, name) => {
  const { url } = agyReleases('https://agy.test', { platform, arch });
  expect(await url(async () => ({ stdout: '' }) as never)).toBe(`https://agy.test/manifests/${name}.json`);
});
