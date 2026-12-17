// session.stop_task (protocol v16) in the drivers. What claude does after a stop is measured against the
// real claude in sdk-driver.real.test.ts (D5, D6 in kb/docs/claude-code-behavior.md).
import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ClaudeGuard } from '../src/agents/claude/guard.ts';
import { SdkDriver } from '../src/agents/claude/sdk-driver.ts';
import { CodexDriver } from '../src/agents/codex/driver.ts';
import { createLogger } from '../src/log.ts';
import { FakeCodex } from './support/fake-codex.ts';
import { FakeSdk } from './support/fake-sdk.ts';

const homes: string[] = [];
afterAll(() => { for (const home of homes) rmSync(home, { recursive: true, force: true }); });
const options = { permissions: 'full' as const, cwd: tmpdir(), planMode: false };

function claude(guard = new ClaudeGuard(mkdtempSync(join(tmpdir(), 'vibench-stop-task-')))) {
  homes.push(guard.path.slice(0, -'/.halt.claude'.length));
  const sdk = new FakeSdk();
  return { sdk, guard, driver: new SdkDriver(() => process.execPath, createLogger('error'), 'test', sdk.factory, guard) };
}

test('Claude: stopTask hands the task id to the SDK and keeps the session', async () => {
  const { sdk, driver } = claude();
  const session = await driver.create(options, () => {});
  await session.stopTask('bdemo0001');
  expect(sdk.stoppedTasks).toEqual(['bdemo0001']);
  await session.send('继续');
  expect(sdk.inputs.map((input) => input.message.content)).toEqual(['继续']);
  await session.stop();
});

test('Claude: a stopped session answers session_not_found and asks the SDK nothing', async () => {
  const { sdk, driver } = claude();
  const session = await driver.create(options, () => {});
  await session.stop();
  await expect(session.stopTask('bdemo0001')).rejects.toMatchObject({ code: 'session_not_found' });
  expect(sdk.stoppedTasks).toEqual([]);
});

test('Claude: stopTask still works while Claude is halted, input does not', async () => {
  const { sdk, guard, driver } = claude();
  const session = await driver.create(options, () => {});
  writeFileSync(guard.path, 'pause');
  await expect(session.send('must not reach SDK')).rejects.toMatchObject({ code: 'claude_halted' });
  await session.stopTask('bdemo0001');
  expect(sdk.stoppedTasks).toEqual(['bdemo0001']);
  expect(sdk.inputs).toEqual([]);
  rmSync(guard.path);
  await session.stop();
  guard.close();
});

test('Codex: stopTask is capability_unavailable and leaves the session as it was', async () => {
  const rpc = new FakeCodex();
  const session = await new CodexDriver(() => '/codex', rpc.factory).create(options, () => {});
  const calls = rpc.calls.length;
  await expect(session.stopTask('bdemo0001')).rejects.toMatchObject({ code: 'capability_unavailable' });
  expect(rpc.calls.length).toBe(calls);
  await session.stop();
});
