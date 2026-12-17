import { expect, test } from 'bun:test';
import { SdkDriver } from '../src/agents/claude/sdk-driver.ts';
import { CodexDriver } from '../src/agents/codex/driver.ts';
import type { DriverEvent, OpenOptions } from '../src/agents/interface.ts';
import { createLogger } from '../src/log.ts';
import { FakeSdk } from './support/fake-sdk.ts';
import { FakeCodex } from './support/fake-codex.ts';

const REPORTER_QUERIES = [
  ...['status', 'log', 'diff', 'show', 'rev-parse', 'ls-files'].flatMap(command => [command, `${command} *`]),
  'branch', 'branch --show-current', 'branch --list', 'branch -a', 'branch -r', 'branch -v', 'branch -vv', 'branch -avv',
];

const open: OpenOptions = {
  permissions: 'read_with_cli', cwd: '/tmp', planMode: false,
  cli: '/Users/me/.vibench/bin/vibench',
  env: { VIBENCH_SESSION: 'reporter-session', VIBENCH_SESSION_AUTH: 'reporter-credential' },
  claudeRuntime: { artifact: 'off', claudeAiSkills: false, claudeAiPlugins: false, gitInstructions: false, manualOnlySkills: [] },
};

test.each([false, true])('Reporter isolates settings and limits tools on create/resume (%s)', async (resume) => {
  const sdk = new FakeSdk();
  const driver = new SdkDriver(() => process.execPath, createLogger('error'), 'test', sdk.factory);
  const session = resume
    ? await driver.resume({ agent: 'claude', agentSessionId: 'saved' }, open, () => {})
    : await driver.create(open, () => {});
  await session.stop();
  expect(sdk.options).toMatchObject({
    settingSources: [], permissionMode: 'dontAsk', strictMcpConfig: true,
    tools: ['Read', 'Grep', 'Glob', 'Bash'],
    settings: { syncClaudeAiSkills: false, syncClaudeAiPlugins: false, includeGitInstructions: false },
    env: open.env,
  });
  expect(sdk.options?.allowedTools).toEqual([
    'Read', 'Grep', 'Glob', `Bash(${open.cli})`, `Bash(${open.cli} *)`,
    ...REPORTER_QUERIES.map(command => `Bash(git ${command})`),
  ]);
  expect(sdk.options?.disallowedTools).toEqual(['Bash(git *--output*)', 'Bash(git *--ext-diff*)', 'Bash(git *--textconv*)']);
  expect(sdk.options?.allowDangerouslySkipPermissions).toBeUndefined();
});

test.each([false, true])('Codex rejects Reporter before spawning on create/resume (%s)', async (resume) => {
  const rpc = new FakeCodex();
  const driver = new CodexDriver(() => '/codex', rpc.factory);
  const events: DriverEvent[] = [];
  const result = resume
    ? driver.resume({ agent: 'codex', agentSessionId: 'saved' }, open, event => events.push(event))
    : driver.create(open, event => events.push(event));
  await expect(result).rejects.toMatchObject({ code: 'capability_unavailable' });
  expect(rpc.calls).toEqual([]);
  expect(events).toEqual([]);
});


test.each([undefined, 'relative/vibench'])('Reporter refuses a missing or relative CLI before SDK startup (%s)', async cli => {
  const sdk = new FakeSdk();
  const driver = new SdkDriver(() => process.execPath, createLogger('error'), 'test', sdk.factory);
  await expect(driver.create({ ...open, cli }, () => {})).rejects.toMatchObject({ code: 'invalid_command' });
  expect(sdk.options).toBeUndefined();
});
