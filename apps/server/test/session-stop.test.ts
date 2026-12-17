import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { eq } from 'drizzle-orm';
import { expect, test } from '@vibench/test-kit';
import { sessions } from '../src/db/schema.ts';
import { callManagement } from '../src/relay/rpc.ts';
import { timedOut } from './support/fake-dispatcher.ts';
import { type TestServer, startSession, startTestServer, getIssue, removeAfter } from './support/harness.ts';
import { withFacts } from '../src/domain/issue-sessions/facts.ts';
import { byEngine } from './support/differences.ts';
import { turnEnds } from './support/queue.ts';
const exec = promisify(execFile);
/** The session as the engine keeps it (the old module's row, the device's replica). */
const factsOf = (s: TestServer, sessionId: string) =>
  withFacts(s.runtime.db, s.runtime.db.select().from(sessions).where(eq(sessions.id, sessionId)).get()!);
async function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'stop-'));
  removeAfter(dir);
  // Not the whole wait for the end the device engine gives a stop (spec 时限表).
  const s = await startTestServer({ dbPath: join(dir, 'db.sqlite'), relayStateDir: join(dir, 'relay') }, undefined, { issueSessions: { stopWaitMs: 300 } });
  const running = await startSession(s);
  // Idle: its turn over.
  await turnEnds(running.dispatcher, running.sessionId);
  const run = (args: string[] = []) => exec(process.execPath, [resolve('src/cli/session-stop.ts'), running.sessionId, '--db', join(dir, 'db.sqlite'), ...args]);
  return { s, ...running, run, dir };
}
test('owner socket 停单条空闲会话，保留 Issue 和历史；重复停止幂等', async () => {
  const { s, dispatcher, issue, sessionId, run } = await setup();
  dispatcher.on('session.stop', () => {
    dispatcher.emit('event.session.ended.stopped', { sessionId });
    return { kind: 'result', name: 'session.stop', ok: true, payload: {} };
  });
  expect((await run()).stdout).toContain(sessionId);
  expect((await getIssue(s, issue.id)).run.status).toBe('running');
  expect(factsOf(s, sessionId)).toMatchObject({ status: 'ended', endReason: 'stopped', autoResume: null });
  await run();
  expect(dispatcher.commandsNamed('session.stop')).toHaveLength(1);
});
test.each(['turnActive', 'backgroundTasks'] as const)('拒绝忙碌：%s，什么都不停', async field => {
  const { s, dispatcher, sessionId, run } = await setup();
  // At work: a message in a turn, or a background task left after its turn.
  if (field === 'turnActive') expect((await s.api.post(`/api/sessions/${sessionId}/messages`, { text: '接着做' })).status).toBe(201);
  else {
    const tasks = dispatcher.emit('event.session.message.background-tasks', { sessionId });
    await dispatcher.waitForAck(sessionId, tasks.seq);
    await turnEnds(dispatcher, sessionId);
  }
  expect(factsOf(s, sessionId)).toMatchObject(field === 'turnActive' ? { turnActive: true } : { backgroundTasks: 1 });
  await expect(run()).rejects.toMatchObject({ stderr: expect.stringContaining('issue_busy') });
  expect(dispatcher.commandsNamed('session.stop')).toHaveLength(0);
});
test.each(['offline', 'timeout', 'failed', 'missing', 'no-event'] as const)('停止结果：%s', async mode => {
  const { s, dispatcher, sessionId, run } = await setup();
  if (mode === 'offline') await dispatcher.close();
  if (mode === 'timeout') dispatcher.timeOut('session.stop');
  if (mode === 'no-event') dispatcher.on('session.stop', () => ({ kind: 'result', name: 'session.stop', ok: true, payload: {} }));
  if (mode === 'failed' || mode === 'missing') dispatcher.on('session.stop', () => ({ kind: 'result', name: 'session.stop', ok: false, error: { code: mode === 'missing' ? 'session_not_found' : 'internal_error', message: 'test' } }));
  if (mode === 'missing') {
    await run();
    expect(factsOf(s, sessionId).status).toBe('ended');
  } else {
    // On the device engine a stop that does not end is waited for, then a temporary error (stop-waits-for-end).
    const notEnded = { offline: 'dispatcher_offline', timeout: 'command_timeout', failed: 'internal_error', 'no-event': 'session_not_stopped' }[mode];
    const code = mode === 'offline' ? notEnded : byEngine('stop-waits-for-end', { legacy: notEnded, device: 'issue_busy' });
    await expect(run()).rejects.toMatchObject({ stderr: expect.stringContaining(code) });
    expect(factsOf(s, sessionId).status).not.toBe('ended');
  }
});
test('找不到 Server 拒绝，非法选项不发送', async () => {
  const { s, dispatcher, run } = await setup();
  await expect(run(['--interrupt'])).rejects.toThrow();
  expect(dispatcher.commandsNamed('session.stop')).toHaveLength(0);
  await s.close();
  await expect(run()).rejects.toThrow();
});

test('owner 拒绝错库，不发送停止', async () => {
  const { dispatcher, sessionId, dir } = await setup();
  await expect(callManagement(join(dir, 'relay'), { command: 'stop_session', sessionId, dbPath: resolve('package.json') })).rejects.toThrow('database_mismatch');
  expect(dispatcher.commandsNamed('session.stop')).toHaveLength(0);
});
test('停止期间生命周期互斥阻止输入，失败后释放锁', async () => {
  const { s, dispatcher, sessionId, run } = await setup();
  const release = dispatcher.hold('session.stop');
  const stopping = run();
  const failed = byEngine('stop-waits-for-end', { legacy: 'command_timeout', device: 'issue_busy' });
  const rejected = expect(stopping).rejects.toMatchObject({ stderr: expect.stringContaining(failed) });
  await dispatcher.waitForCommand('session.stop');
  expect((await s.api.post(`/api/sessions/${sessionId}/messages`, { text: '继续' })).body.error.code).toBe('issue_lifecycle_busy');
  release(timedOut('session.stop'));
  await rejected;
  dispatcher.on('session.stop', () => {
    dispatcher.emit('event.session.ended.stopped', { sessionId });
    return { kind: 'result', name: 'session.stop', ok: true, payload: {} };
  });
  await run();
});
