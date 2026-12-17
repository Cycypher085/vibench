// 第 6 期 6BC·B7: the Reporter of an Issue's session on the device engine (kb/plans/2026-12-07-runtime-layering/
// issue-on-sessions.md「逻辑变动」6BC「Reporter」, 「交付和验」B7). Its session is opened on the device through the
// sessions package (owner reporter), read only with the command line, and its events come to the Reporter. The four
// scenarios are the Server's side of e2e S19 to S22 (kb/docs/e2e-scenarios.md), driven over HTTP.
import { asCommands, asReplicaSync } from '@vibench/sessions';
import { eq } from 'drizzle-orm';
import { describe, expect, it, onTestFinished } from '@vibench/test-kit';
import type { WebEvent } from '../src/bus.ts';
import { issueRunActivities, sessions } from '../src/db/schema.ts';
import { onDevice } from '../src/domain/issue-sessions/facts.ts';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { userId } from './support/coordinator.ts';
import type { FakeDispatcher } from './support/fake-dispatcher.ts';
import usageLimitHit from './fixtures/usage-limit-hit.json';
import { getItems, removeAfter, startFileTestServer, startSession, waitFor } from './support/harness.ts';
import {
  type Bench,
  type BenchOptions,
  CLI,
  CWD,
  installCli,
  stopsProcesses,
  type Report,
  endTurn,
  issueOf,
  nextSession,
  postReport,
  report,
  reportOf,
  reportRequest,
  reporterStarts,
  reportingBench,
  say,
  startReporter,
  submissionsOf,
  settle,
  waitForReport,
  workTurn,
} from './support/report-over-http.ts';

const DEVICE: BenchOptions = {
  // The device looks at git at each turn's end.
  prepare: (dispatcher) => dispatcher.replyWith('repo.status', 'result.repo.status'),
};

/** A working turn ends and the session settles on the device (its tick): the Reporter begins on settled. */
async function worked(bench: Bench, sessionId: string): Promise<void> {
  await workTurn(bench.dispatcher, sessionId);
  settle(bench);
}

async function workedAndReported(bench: Bench, sessionId: string, given: Report, index = 0) {
  await worked(bench, sessionId);
  return report(bench, sessionId, given, index);
}

const db = (bench: Bench) => bench.server.runtime.db;
const syncOf = (bench: Bench, sessionId: string) =>
  db(bench).select().from(asReplicaSync).where(eq(asReplicaSync.sessionId, sessionId)).get();
const commandsOf = (bench: Bench, sessionId: string) =>
  db(bench).select().from(asCommands).where(eq(asCommands.sessionId, sessionId)).orderBy(asCommands.id).all();
const stoppedOnDevice = (bench: Bench, sessionId: string) =>
  commandsOf(bench, sessionId).some((command) => command.kind === 'stop');

/** A verification's verdict; the main session's report says its development too. */
const verdict = (value: 'pass' | 'fail' | 'needs_user', main = false): Report => ({
  ...(main ? { development: 'done' as const } : {}),
  verification: 'done',
  verdict: value,
  report: '# 验证报告',
  ...(value === 'needs_user' ? { confirmItems: ['真机上点一下'] } : {}),
});

describe('Reporter 的会话开在设备上', () => {
  it('主会话在设备上：Reporter 经会话包开（owner reporter），只读加命令行，固定的运行方式，交回报后停掉', async () => {
    const bench = await reportingBench({}, DEVICE);
    expect(onDevice(db(bench), bench.sessionId)).toBe(true);
    await worked(bench, bench.sessionId);
    const run = await startReporter(bench.dispatcher);

    expect(syncOf(bench, run.id)).toBeDefined();
    expect(commandsOf(bench, run.id)[0]).toMatchObject({ kind: 'open', payload: { options: { owner: 'reporter' } } });
    expect(run.start).toMatchObject({
      permissions: 'read_with_cli',
      cli: CLI,
      cwd: CWD,
      claudeRuntime: { artifact: 'off', claudeAiSkills: false, claudeAiPlugins: false, gitInstructions: false },
      env: { VIBENCH_SESSION: run.id, VIBENCH_SESSION_AUTH: expect.any(String) },
    });
    const side = db(bench).select().from(sessions).where(eq(sessions.id, run.id)).get();
    expect(side).toMatchObject({ role: 'side', source: 'report', name: 'reporter', subjectSessionId: bench.sessionId });
    // A side session: no command of the user's, not in the issue's sessions.
    expect((await bench.server.api.post(`/api/sessions/${run.id}/messages`, { text: '继续' })).body.error.code).toBe(
      'side_session',
    );
    expect((await issueOf(bench)).run.sessions.map((s: any) => s.id)).toEqual([bench.sessionId]);

    const { manifest, parts } = reportRequest(bench.dispatcher, {
      development: 'unfinished',
      sessionTitle: '补上的标题',
    });
    expect((await postReport(bench.server, run, manifest, parts)).body).toMatchObject({ report: { staged: true } });
    await endTurn(bench.dispatcher, run.id);
    await waitForReport(bench.server, bench.sessionId, 'reported');
    await waitFor(() => stoppedOnDevice(bench, run.id), 'the Reporter stopped on the device');
    expect(stoppedOnDevice(bench, bench.sessionId)).toBe(false);
    expect((await issueOf(bench)).run.attention).toMatchObject({ reason: 'turn_end' });
  });

  it('Reporter 的进程没交回报就结束：回报重试一次，第二次也没交记成失败，Issue 等用户', async () => {
    const bench = await reportingBench({}, DEVICE);
    await worked(bench, bench.sessionId);
    const first = await startReporter(bench.dispatcher);
    await endTurn(bench.dispatcher, first.id);
    const second = await startReporter(bench.dispatcher, 1);
    expect(second.id).not.toBe(first.id);
    await endTurn(bench.dispatcher, second.id);
    const failed = await waitForReport(bench.server, bench.sessionId, 'failed');
    expect(failed.error).toContain('Reporter 没有交回报就结束了');
    expect((await issueOf(bench)).run.attention).toMatchObject({ reason: 'turn_end' });
  });

  it('整理中用户追加消息：这个 Reporter 作废、停掉，它迟到的回报不生效（S20 后半）', async () => {
    const bench = await reportingBench({}, DEVICE);
    await worked(bench, bench.sessionId);
    const run = await startReporter(bench.dispatcher);
    expect(
      (await bench.server.api.post(`/api/sessions/${bench.sessionId}/messages`, { text: '再改一处' })).status,
    ).toBe(201);
    await waitFor(() => stoppedOnDevice(bench, run.id), 'the Reporter stopped on the device');
    const { manifest, parts } = reportRequest(bench.dispatcher, { development: 'done' });
    await postReport(bench.server, run, manifest, parts);
    expect(await reportOf(bench.server, bench.sessionId)).toBeNull();
    expect(await submissionsOf(bench)).toEqual([]);
  });
});

describe('回报接力（S20 到 S22 的 Server 一侧）', () => {
  it('S20：开发完成 → 自动验证 → needs_user，验证提交带报告文件', async () => {
    const bench = await reportingBench({ verificationMode: 'auto' } as never, DEVICE);
    await workedAndReported(bench, bench.sessionId, { development: 'done' });
    const verification = await nextSession(bench, 1);
    expect(onDevice(db(bench), verification.sessionId)).toBe(true);
    expect((await issueOf(bench)).run.session).toMatchObject({
      source: 'verification',
      previousSessionId: bench.sessionId,
    });
    await workedAndReported(bench, verification.sessionId, verdict('needs_user'), 1);
    expect((await issueOf(bench)).run).toMatchObject({
      status: 'pending_acceptance',
      attention: { reason: 'verification_needs_user' },
    });
    const submitted = await submissionsOf(bench);
    expect(submitted.map((each) => each.kind)).toEqual(['verification']);
  });

  it('S21：不开自动验证时自带 pass 的结论直接进待验收', async () => {
    const bench = await reportingBench({ verificationMode: 'off' }, DEVICE);
    await workedAndReported(bench, bench.sessionId, verdict('pass', true));
    expect((await issueOf(bench)).run).toMatchObject({
      status: 'pending_acceptance',
      attention: { reason: 'verification_passed' },
    });
    expect((await issueOf(bench)).run.sessions).toHaveLength(1);
  });

  it('S22：default → Code Review → 验证 → pass，每轮各一个 Reporter', async () => {
    const bench = await reportingBench({ autoReview: true, verificationMode: 'auto' } as never, DEVICE);
    await workedAndReported(bench, bench.sessionId, { development: 'done' });
    const review = await nextSession(bench, 1);
    expect((await issueOf(bench)).run.session).toMatchObject({ source: 'review' });
    await workedAndReported(bench, review.sessionId, { reviewReport: '# 审查' }, 1);
    const verification = await nextSession(bench, 2);
    expect((await issueOf(bench)).run.session).toMatchObject({
      source: 'verification',
      previousSessionId: review.sessionId,
    });
    await workedAndReported(bench, verification.sessionId, verdict('pass'), 2);
    expect((await issueOf(bench)).run).toMatchObject({
      status: 'pending_acceptance',
      attention: { reason: 'verification_passed' },
    });
    const reporters = db(bench).select().from(sessions).where(eq(sessions.source, 'report')).all();
    expect(reporters).toHaveLength(3);
    for (const reporter of reporters) expect(syncOf(bench, reporter.id)).toBeDefined();
    expect((await submissionsOf(bench)).map((each) => each.kind).sort()).toEqual(['review', 'verification']);
  });
});

describe('Server 重启和设备回来', () => {
  it('还没建出 Reporter 会话时 Server 重启：设备连上之前不试（不用掉那一次重试），设备就绪后开出 Reporter，回报照常生效（B-3 的 Reporter 一半）', async () => {
    const dbPath = join(removeAfter(mkdtempSync(join(tmpdir(), 'b7-reporter-restart-'))), 'server.sqlite');
    const options = { testReporter: (reporter: any) => reporter };
    const prepare = (dispatcher: FakeDispatcher) => {
      installCli(dispatcher);
      dispatcher.replyWith('repo.status', 'result.repo.status');
      stopsProcesses(dispatcher);
    };
    const server = await startFileTestServer(dbPath, {}, undefined, options);
    const dispatcher = await server.connectDispatcher({ prepare });
    // The look for the command line is not answered before the Server goes away.
    dispatcher.hold('fs.stat');
    await server.api.put('/api/side-agent-settings', { agent: 'claude', model: 'claude-opus-5-5', effort: null });
    const { sessionId } = await startSession(server, { verificationMode: 'off' }, dispatcher);
    await workTurn(dispatcher, sessionId);
    server.clock.advance(11_000);
    dispatcher.tick();
    await dispatcher.waitForCommand('fs.stat');
    dispatcher.terminate();
    await server.close();

    const again = await startFileTestServer(dbPath, {}, undefined, options);
    await new Promise((resolve) => setTimeout(resolve, 20));
    const subject = again.runtime.db.select().from(sessions).where(eq(sessions.id, sessionId)).get()!;
    expect(subject).toMatchObject({ reportStatus: 'reporting', reportError: null, reporterSessionId: null });

    const back = await again.connectDispatcher({ prepare });
    const run = await startReporter(back);
    expect(onDevice(again.runtime.db, run.id)).toBe(true);
    const { manifest, parts } = reportRequest(back, { development: 'unfinished' });
    expect((await postReport(again, run, manifest, parts)).body).toMatchObject({ report: { staged: true } });
    await endTurn(back, run.id);
    await waitForReport(again, sessionId, 'reported');
  });
});

describe('旧路照旧', () => {
});

// The Reporter's events are its own (events.ts: no business reaction, push.ts: no push).
describe('Reporter 的会话是 side 会话：它的事件只归它自己', () => {
  /** A Reporter started on the device for the main session's turn, and every push from then on. */
  async function reporting() {
    const bench = await reportingBench({}, DEVICE);
    await worked(bench, bench.sessionId);
    const run = await startReporter(bench.dispatcher);
    const issue = await issueOf(bench);
    const pushed: WebEvent[] = [];
    bench.server.runtime.bus.subscribe((event) => pushed.push(event));
    return { bench, run, issue, pushed };
  }
  const activitiesOf = (bench: Bench, sessionId: string) =>
    db(bench).select().from(issueRunActivities).where(eq(issueRunActivities.sessionId, sessionId)).all();
  const about = (pushed: WebEvent[], sessionId: string) =>
    pushed.filter((e) => JSON.stringify(e).includes(sessionId)).map((e) => e.type);

  it('照常存成它的条目；不记活动，不动 Issue 的状态和关注，不推送会话和 Issue', async () => {
    const { bench, run, issue, pushed } = await reporting();
    await say(bench.dispatcher, run.id, {
      type: 'assistant',
      parent_tool_use_id: null,
      message: { role: 'assistant', content: [{ type: 'text', text: '在整理' }] },
    });
    await endTurn(bench.dispatcher, run.id);
    await waitFor(async () => (await getItems(bench.server, run.id)).some((item) => item.kind === 'turn_end'), 'its turn end');

    expect((await getItems(bench.server, run.id)).map((item) => item.kind)).toEqual(
      expect.arrayContaining(['session_started', 'assistant_text', 'turn_end']),
    );
    expect(activitiesOf(bench, run.id)).toEqual([]);
    expect((await issueOf(bench)).run).toMatchObject({ status: issue.run.status, attention: issue.run.attention });
    expect(about(pushed, run.id)).toEqual([]);
  });

  it('回合出错、进程异常结束都不让 Issue 出错，也不记错误活动', async () => {
    const { bench, run, issue, pushed } = await reporting();
    await endTurn(bench.dispatcher, run.id, 'event.session.message.result-error');
    const failed = bench.dispatcher.emit('event.session.ended.failed', { sessionId: run.id });
    await bench.dispatcher.waitForAck(run.id, failed.seq);
    await waitFor(async () => (await getItems(bench.server, run.id)).some((item) => item.kind === 'session_ended'), 'its end');

    expect((await issueOf(bench)).run).toMatchObject({ status: issue.run.status, errorText: null });
    expect(activitiesOf(bench, run.id)).toEqual([]);
    expect(about(pushed, run.id)).toEqual([]);
  });

  it('撞到额度上限：不排定自动继续，Issue 不等待额度', async () => {
    const { bench, run, issue } = await reporting();
    const resetsAt = (bench.server.clock.now().getTime() + 300_000) / 1000;
    for (const message of [
      { ...usageLimitHit['85'], rate_limit_info: { ...usageLimitHit['85'].rate_limit_info, resetsAt } },
      usageLimitHit['94'],
      usageLimitHit['95'],
    ]) {
      const event = bench.dispatcher.emitMessage(run.id, message);
      await bench.dispatcher.waitForAck(run.id, event.seq);
    }
    await waitFor(async () => (await getItems(bench.server, run.id)).some((item) => item.kind === 'turn_end'), 'its turn end');

    expect((await issueOf(bench)).run.status).toBe(issue.run.status);
    expect((await issueOf(bench)).run.attention?.reason).not.toBe('usage_limit');
    expect(activitiesOf(bench, run.id)).toEqual([]);
  });

  it('确认通过 Issue：它的 Reporter 和主会话一起在设备上停掉', async () => {
    const { bench, run } = await reporting();
    const accepted = await bench.server.api.post(`/api/issues/${bench.issue.id}/accept`, { interrupt: true });
    expect(accepted.status).toBe(200);
    expect(accepted.body.issue.run.status).toBe('done');
    await waitFor(() => stoppedOnDevice(bench, run.id), 'the Reporter stopped on the device');
  });
});

describe('设备上没有可用的 Claude：不启动整理，也不重试', () => {
  it.each([
    [{ installed: true, authenticated: false }, '没有登录', '登录后'],
    [{ installed: false, authenticated: false }, '没有安装', '安装并登录后'],
  ])('%j：Issue 上写明原因和怎么办', async (state, why, then) => {
    const bench = await reportingBench();
    const { dispatcher, server, sessionId, project } = bench;
    dispatcher.on('agent.inspect', ({ name, payload }) => ({
      kind: 'result',
      name,
      ok: true,
      // What the Dispatcher says in English is for its log, not for the page.
      payload: { agent: payload.agent, ...state, models: [], error: { code: state.installed ? 'agent_not_authenticated' : 'agent_not_found', message: 'Run claude login on the device' } },
    }));
    await server.api.get(`/api/devices/${project.deviceId}/agents?refresh=1`);
    const shown: string[] = [];
    onTestFinished(
      server.runtime.bus.subscribe((event) => {
        if (event.type === 'session.updated' && event.session.report) shown.push(event.session.report.status);
      }, userId(server)),
    );
    await workTurn(dispatcher, sessionId);
    const failed = await waitForReport(server, sessionId, 'failed');
    expect(failed.error).toContain('整理回报只能用 Claude Code');
    expect(failed.error).toContain(why);
    expect(failed.error).toContain(then);
    expect(failed.error).not.toContain('claude login');
    expect(reporterStarts(dispatcher)).toEqual([]);
    // A retry would be reported as one more 整理中.
    expect(shown.filter((status) => status !== 'reported')).toEqual(['reporting', 'failed']);
  });
});
