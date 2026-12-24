// agent.inspect of Claude (agents/claude/inspect.ts): it answers as soon as claude has said its account and
// models, while the process it asked is still on its way out. That process stays this driver's: a halt and a
// stopping dispatcher end it. The processes here are stand-ins in groups of their own.
import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Query, query } from '@anthropic-ai/claude-agent-sdk';
import { ClaudeGuard } from '../src/agents/claude/guard.ts';
import { SdkDriver } from '../src/agents/claude/sdk-driver.ts';
import { createLogger } from '../src/log.ts';
import { processRecorder, readAgentProcesses } from '../src/orphans.ts';

/** Answers `--version` with 9.9.9; checked in, so that macOS scans it once. */
const CLAUDE = join(import.meta.dirname, 'support', 'fake-claude.sh');
/** The same, and leaves a child in its group that stays until the test lets it go. */
const LEAVES_A_CHILD = join(import.meta.dirname, 'support', 'fake-claude-child.sh');
const FULL = ['claude-opus-5-6', 'claude-sonnet-5-6', 'claude-haiku-5-5'];
const SHORT = ['claude-opus-5-6'];
const ACCOUNT = { apiProvider: 'firstParty', email: 'user@fixture.test', subscriptionType: 'max' };

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
});

const alive = (pid: number) => Bun.spawnSync(['/bin/kill', '-0', '--', `-${pid}`], { stderr: 'ignore' }).exitCode === 0;

interface Asked {
  options: NonNullable<Parameters<typeof query>[0]['options']>;
  pid: number;
  exited: Promise<void>;
  closed: boolean;
}

/**
 * A driver whose queries each start a stand-in process. `stays` (default) does not react to the end of its input,
 * `leaves` exits on it, as claude does. models: what each query answers, the last one again for every one after.
 */
function setup({
  process: kind = 'stays' as 'stays' | 'leaves',
  models = [FULL],
  account = ACCOUNT as object,
  claude = () => CLAUDE,
  initialized = () => Promise.resolve(),
} = {}) {
  const home = mkdtempSync(join(tmpdir(), 'vibench-claude-inspect-'));
  const stateDir = join(home, 'state');
  const guard = new ClaudeGuard(home);
  const lines: string[] = [];
  const log = createLogger('warn', (line) => lines.push(line));
  const asked: Asked[] = [];
  const factory = (({ options }) => {
    const child = options!.spawnClaudeCodeProcess!({
      command: kind === 'stays' ? '/bin/sleep' : '/bin/cat',
      args: kind === 'stays' ? ['300'] : [],
      cwd: home,
      env: options!.env!,
      signal: new AbortController().signal,
    }) as ReturnType<NonNullable<Asked['options']['spawnClaudeCodeProcess']>> & { pid: number };
    const entry: Asked = {
      options: options!,
      pid: child.pid,
      exited: new Promise((resolve) => child.once('exit', () => resolve())),
      closed: false,
    };
    const answer = models[Math.min(asked.length, models.length - 1)]!;
    asked.push(entry);
    cleanups.push(() => void Bun.spawnSync(['/bin/kill', '-KILL', '--', `-${child.pid}`], { stderr: 'ignore' }));
    return {
      initializationResult: initialized,
      accountInfo: async () => account,
      supportedModels: async () => answer.map((id) => ({ value: id, displayName: id })),
      close: () => {
        entry.closed = true;
        child.stdin.end();
      },
    } as unknown as Query;
  }) as typeof query;
  const driver = new SdkDriver(
    claude,
    log,
    'test',
    factory,
    guard,
    'none',
    processRecorder(stateDir, log),
    undefined,
    home,
  );
  cleanups.push(() => {
    guard.close();
    rmSync(home, { recursive: true, force: true });
  });
  return {
    home,
    guard,
    driver,
    asked,
    lines,
    ids: async () => (await driver.inspect(AbortSignal.timeout(10_000))).models.map((model) => model.id),
    recorded: () => readAgentProcesses(stateDir).groups.map((group) => group.record.pid),
    halt: () => writeFileSync(join(home, '.halt.claude'), 'pause'),
  };
}

describe('the answer does not wait for the process', () => {
  test('it comes while the process still runs; the process was told to go and stays recorded', async () => {
    const { driver, asked, recorded } = setup();
    const inspection = await driver.inspect(AbortSignal.timeout(10_000));
    expect(inspection).toMatchObject({ authenticated: true, version: '9.9.9' });
    expect(inspection.models.map((model) => model.id)).toEqual(FULL);
    expect(asked[0]!.closed).toBe(true);
    expect(alive(asked[0]!.pid)).toBe(true);
    expect(recorded()).toEqual([asked[0]!.pid]);
  });

  test('a halt after the answer ends it, and nothing is left recorded', async () => {
    const { driver, asked, guard, halt, recorded } = setup();
    await driver.inspect(AbortSignal.timeout(10_000));
    halt();
    await guard.refresh();
    expect(guard.snapshot.state).toBe('halted');
    expect(alive(asked[0]!.pid)).toBe(false);
    expect(recorded()).toEqual([]);
    await driver.close();
  });

  test('closing the driver after the answer ends it, and nothing is left recorded or held by the guard', async () => {
    const { driver, asked, guard, recorded, lines } = setup();
    await driver.inspect(AbortSignal.timeout(10_000));
    await driver.close();
    expect(alive(asked[0]!.pid)).toBe(false);
    expect(recorded()).toEqual([]);
    expect(guard['resources'].size).toBe(0);
    expect(lines).toEqual([]);
  });

  test('closing the driver ends what `claude --version` left behind as well', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'vibench-claude-child-'));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    const claude = join(dir, 'claude');
    symlinkSync(LEAVES_A_CHILD, claude);
    const { driver, guard } = setup({ claude: () => claude });
    await driver.inspect(AbortSignal.timeout(10_000));
    expect(guard['resources'].size).toBe(2);
    const closed = driver.close();
    writeFileSync(join(dir, 'leave'), '');
    await closed;
    expect(guard['resources'].size).toBe(0);
  });

  test('a process that leaves on its own is not killed, and closing the driver has nothing to wait for', async () => {
    const { driver, asked, lines } = setup({ process: 'leaves' });
    await driver.inspect(AbortSignal.timeout(10_000));
    await asked[0]!.exited;
    await driver.close();
    expect(alive(asked[0]!.pid)).toBe(false);
    expect(lines).toEqual([]);
  });

  test('the API key file is gone when the answer is there, whatever the process still does', async () => {
    const { driver, asked, home } = setup({ account: { apiKeySource: 'apiKeyHelper' } });
    const claudeAuth = { mode: 'api_key' as const, apiKey: 'synthetic-inspect-key' };
    const { authenticated } = await driver.inspect(AbortSignal.timeout(10_000), { claudeAuth });
    expect(authenticated).toBe(true);
    expect(alive(asked[0]!.pid)).toBe(true);
    expect(readdirSync(join(home, 'claude-auth'))).toEqual([]);
  });
});

test('the version and the query start together, and the query loads none of the user’s MCP servers', async () => {
  const { driver, asked } = setup();
  const inspected = driver.inspect(AbortSignal.timeout(10_000));
  // Nothing was awaited yet: no `--version` can have answered.
  expect(asked).toHaveLength(1);
  expect(asked[0]!.options).toMatchObject({ strictMcpConfig: true, settingSources: ['user'], persistSession: false });
  await inspected;
});

describe('an inspection that fails still waits for its processes', () => {
  test('cancelled: rejected once the process is gone', async () => {
    const never = new Promise<void>(() => {});
    const { driver, asked, recorded } = setup({ initialized: () => never });
    const controller = new AbortController();
    const inspected = driver.inspect(controller.signal).catch((error: unknown) => error);
    controller.abort();
    expect(await inspected).toMatchObject({ code: 'agent_timeout' });
    expect(alive(asked[0]!.pid)).toBe(false);
    expect(recorded()).toEqual([]);
  });

  test('claude refused: rejected with its error once the process is gone', async () => {
    const { driver, asked } = setup({
      process: 'leaves',
      initialized: () => Promise.reject(new Error('native open failed')),
    });
    await expect(driver.inspect(AbortSignal.timeout(10_000))).rejects.toThrow('native open failed');
    expect(alive(asked[0]!.pid)).toBe(false);
  });
});

// claude answers with the few models built into it when its model catalog is not cached yet and does not come
// within 1.5 s (kb/docs/claude-code-behavior.md A19); a Coordinator would take the missing ones for withdrawn.
describe('a list that lost a model is asked for again', () => {
  test('the second answer counts: the full one again, after the first process has left', async () => {
    const { ids, asked } = setup({ process: 'leaves', models: [FULL, SHORT, FULL] });
    expect(await ids()).toEqual(FULL);
    expect(await ids()).toEqual(FULL);
    expect(asked).toHaveLength(3);
    // It may have been fetching the catalog the second one then finds.
    expect(alive(asked[1]!.pid)).toBe(false);
  });

  test('a model that is really gone is asked for again once, not every time', async () => {
    const { ids, asked } = setup({ process: 'leaves', models: [FULL, SHORT] });
    expect(await ids()).toEqual(FULL);
    expect(await ids()).toEqual(SHORT);
    expect(await ids()).toEqual(SHORT);
    expect(asked).toHaveLength(4);
  });

  test('a longer list, another account and another claude are not compared', async () => {
    const longer = setup({ process: 'leaves', models: [SHORT, FULL] });
    await longer.ids();
    await longer.ids();
    expect(longer.asked).toHaveLength(2);

    const account: Record<string, string> = { ...ACCOUNT };
    const other = setup({ process: 'leaves', models: [FULL, SHORT], account });
    await other.ids();
    account.email = 'another@fixture.test';
    expect(await other.ids()).toEqual(SHORT);
    expect(other.asked).toHaveLength(2);

    let path = CLAUDE;
    const updated = setup({ process: 'leaves', models: [FULL, SHORT], claude: () => path });
    await updated.ids();
    path = process.execPath;
    expect(await updated.ids()).toEqual(SHORT);
    expect(updated.asked).toHaveLength(2);
  });

  test('cancelled while the first process leaves: agent_timeout, and the process is ended', async () => {
    const { driver, asked, ids } = setup({ models: [FULL, SHORT] });
    await ids();
    const controller = new AbortController();
    const inspected = driver.inspect(controller.signal).catch((error: unknown) => error);
    // The stand-in never leaves by itself, so the inspection now waits for it.
    while (!asked[1]?.closed) await new Promise<void>((resolve) => setImmediate(resolve));
    controller.abort();
    expect(await inspected).toMatchObject({ code: 'agent_timeout' });
    expect(asked).toHaveLength(2);
    expect(alive(asked[1]!.pid)).toBe(false);
  });
});
