// 第 6 期 6BC·B5: the user's commands that open, end and delete an Issue's sessions on the device engine
// (kb/plans/2026-12-07-runtime-layering/issue-on-sessions.md「交付和验」B5): HTTP in, the package's commands out. The
// time limits are the service's timers (Limits): a test lets them run out, it never waits them out.
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from '@vibench/test-kit';
import { issueRunActivities, issueQueue, issueRuns, sessionReports, sessions } from '../src/db/schema.ts';
import { setRunStatus } from '../src/domain/issue-sessions/runs.ts';
import { FakeMachine } from './support/fake-machine.ts';
import { type TestServer, createIssue, getIssue, waitFor } from './support/harness.ts';
import { type Bench, asked, bench, commandsOf, factsNow, rowOf, startedIssue, startsOnDevice, syncOf, turnOver } from './support/issue-bench.ts';
import { appliedReport } from './support/applied-report.ts';
import { emitPlan, planVersionPath } from './support/plans.ts';
import { SELECTION, stopsSessions } from './support/queue.ts';

describe('启动', () => {
  it('业务行、会话包的会话和第一条消息一起写下，设备说启动了才回答', async () => {
    const b = await bench();
    const { issueId, sessionId, answered } = await startedIssue(b);

    expect(answered.body.startError).toBeNull();
    expect(answered.body.issue.run.status).toBe('running');
    // The business row keeps no state: the facts are the replica's.
    expect(rowOf(b, sessionId)).toMatchObject({
      status: 'ended',
      issueId,
      prompt: expect.stringContaining('给项目加上登录接口'),
    });
    expect(syncOf(b, sessionId)?.policy).toMatchObject({
      statusItems: true,
      afterHalt: 'resume',
      autoInput: { resume: { origin: 'auto_resume' } },
    });
    expect(commandsOf(b, sessionId).map((c) => c.kind).sort()).toEqual(['open', 'send']);
    expect(factsNow(b, sessionId).status).toBe('running');
    const activity = b.s.runtime.db
      .select()
      .from(issueRunActivities)
      .where(and(eq(issueRunActivities.issueId, issueId), eq(issueRunActivities.kind, 'session_started')))
      .get();
    expect(activity).toMatchObject({ sessionId });
  });

  it('设备上启动失败：回答带 startError，Issue 出错', async () => {
    const b = await bench();
    b.dispatcher.replyWith('session.start', 'result.session.start.error');
    const issue = await createIssue(b.s, b.projectId);

    const answered = await b.s.api.post(`/api/issues/${issue.id}/start`, {});

    expect(answered.status).toBe(200);
    expect(answered.body.startError).toMatchObject({ code: expect.any(String) });
    expect((await getIssue(b.s, issue.id)).run.status).toBe('error');
  });

  it('到时限还没有结果：200，startError 是 null，会话还在启动', async () => {
    const b = await bench();
    const issue = await createIssue(b.s, b.projectId);

    const response = b.s.api.post(`/api/issues/${issue.id}/start`, {});
    const sessionId = await asked(b);
    await waitFor(() => b.limits.waiting > 0, 'the wait for the start');
    b.limits.expire();
    const answered = await response;

    expect(answered.status).toBe(200);
    expect(answered.body.startError).toBeNull();
    expect(factsNow(b, sessionId).status).toBe('starting');
  });
});

describe('重试', () => {
  it('主会话有 Agent 会话、Issue 出错：原来的第一条消息和图片 fresh 送出，额度的等待结束', async () => {
    const b = await bench();
    const { issueId, sessionId } = await startedIssue(b);
    const images = [{ path: '/tmp/a.png', mime: 'image/png' as const }];
    b.s.runtime.db.update(sessions).set({ promptImages: images }).where(eq(sessions.id, sessionId)).run();
    const ended = b.dispatcher.emit('event.session.ended.failed', { sessionId });
    // The replica can say failed before the ended event updates the Issue's start revision.
    await b.dispatcher.waitForAck(sessionId, ended.seq);
    expect(factsNow(b, sessionId).status).toBe('failed');
    b.s.runtime.db.transaction((tx) =>
      setRunStatus(tx, issueId, { status: 'usage_limited', errorText: null }, b.s.clock.now().toISOString()),
    );
    const before = b.dispatcher.commandsNamed('session.start').length;

    const response = b.s.api.post(`/api/issues/${issueId}/start`, {});
    await startsOnDevice(b, before);
    const answered = await response;

    expect(answered.body).toMatchObject({ startError: null, issue: { run: { status: 'running' } } });
    const send = commandsOf(b, sessionId)
      .filter((c) => c.kind === 'send')
      .at(-1)!;
    expect(send.payload).toMatchObject({ fresh: true, images, text: rowOf(b, sessionId)!.prompt });
    expect(b.s.runtime.db.select().from(sessions).where(eq(sessions.issueId, issueId)).all()).toHaveLength(1);
  });

  it('主会话只读（设备换了库）：新开一条，快照、第一条消息和图片照旧，previousSessionId 指旧的', async () => {
    const b = await bench();
    const { issueId, sessionId } = await startedIssue(b);
    const images = [{ path: '/tmp/a.png', mime: 'image/png' as const }];
    b.s.runtime.db
      .update(sessions)
      .set({ promptImages: images, title: '旧标题' })
      .where(eq(sessions.id, sessionId))
      .run();
    await b.dispatcher.close();
    const fresh = await b.s.connectDispatcher({ machine: new FakeMachine(b.dispatcher.machine!.id),
      prepare: (d) => d.replyWith('repo.status', 'result.repo.status'),
    });
    stopsSessions(fresh);
    b.dispatcher = fresh;
    await waitFor(() => factsNow(b, sessionId).readOnly === 'dead', 'the session dead');
    b.s.runtime.db.transaction((tx) =>
      setRunStatus(tx, issueId, { status: 'error', errorText: '丢了' }, b.s.clock.now().toISOString()),
    );

    const response = b.s.api.post(`/api/issues/${issueId}/start`, {});
    const next = await startsOnDevice(b);
    const answered = await response;

    expect(answered.body.startError).toBeNull();
    expect(next).not.toBe(sessionId);
    const old = rowOf(b, sessionId)!;
    expect(rowOf(b, next)).toMatchObject({
      previousSessionId: sessionId,
      prompt: old.prompt,
      promptImages: images,
      title: '旧标题',
      writesCode: old.writesCode,
      source: old.source,
      agent: old.agent,
      model: old.model,
    });
    const send = commandsOf(b, next).find((c) => c.kind === 'send')!;
    expect(send.payload).toMatchObject({ text: old.prompt, images });
  });
});

describe('结束', () => {
  it('先停会话、等它结束再结束 Issue；停的结果在设备上压着时不结束', async () => {
    const b = await bench();
    const { issueId, sessionId } = await startedIssue(b);
    await turnOver(b, sessionId);
    const release = b.dispatcher.hold('session.stop');

    const response = b.s.api.post(`/api/issues/${issueId}/accept`, {});
    await waitFor(() => b.dispatcher.commandsNamed('session.stop').length === 1, 'session.stop');
    await new Promise((done) => setTimeout(done, 20));
    expect((await getIssue(b.s, issueId)).run.status).toBe('running');
    release();
    const answered = await response;

    expect(answered.status).toBe(200);
    expect(answered.body.issue.run.status).toBe('done');
    expect(factsNow(b, sessionId).status).toBe('ended');
    // An ended issue's sessions neither resume nor continue by themselves.
    expect(syncOf(b, sessionId)?.policy).toMatchObject({ autoInput: null, tasks: null });
  });

  it('停到时限还没结束：临时错误，什么都不变', async () => {
    const b = await bench();
    const { issueId, sessionId: first } = await startedIssue(b);
    await turnOver(b, first);
    b.dispatcher.hold('session.stop');

    const response = b.s.api.post(`/api/issues/${issueId}/accept`, {});
    await waitFor(
      () => b.dispatcher.commandsNamed('session.stop').length === 1 && b.limits.waiting > 0,
      'the stop waited for',
    );
    b.limits.expire();
    const answered = await response;

    expect(answered.status).toBe(409);
    expect(answered.body.error.code).toBe('issue_busy');
    expect((await getIssue(b.s, issueId)).run.status).toBe('running');
  });

  it('重新打开：主会话的策略回来', async () => {
    const b = await bench();
    const { issueId, sessionId } = await startedIssue(b);
    await turnOver(b, sessionId);
    expect((await b.s.api.post(`/api/issues/${issueId}/accept`, {})).status).toBe(200);

    const reopened = await b.s.api.post(`/api/issues/${issueId}/reopen`, {});

    expect(reopened.body.issue.run.status).toBe('running');
    expect(syncOf(b, sessionId)?.policy).toMatchObject({ autoInput: { resume: { origin: 'auto_resume' } } });
  });
});

describe('删除', () => {
  it('结束的会话：业务行删掉，代理里只留 sessions.forget，设备做了之后放开它', async () => {
    const b = await bench();
    const { issueId, sessionId } = await startedIssue(b);
    await turnOver(b, sessionId);
    await b.s.runtime.issueSessions.stopSession(sessionId);
    expect(factsNow(b, sessionId).status).toBe('ended');

    const deleted = await b.s.api.delete(`/api/issues/${issueId}/sessions`);

    expect(deleted.status).toBe(200);
    expect(deleted.body.issue.run.status).toBe('draft');
    expect(rowOf(b, sessionId)).toBeUndefined();
    await waitFor(() => b.dispatcher.machine!.detached(sessionId), 'the device let it go');
    await waitFor(() => commandsOf(b, sessionId).length === 0, 'the proxy cleared forget');
    expect(syncOf(b, sessionId)).toBeUndefined();
  });

  it('设备不在线：不等停，业务行照删，forget 等设备回来再去', async () => {
    const b = await bench();
    const { issueId, sessionId } = await startedIssue(b);
    await turnOver(b, sessionId);
    await b.s.runtime.issueSessions.stopSession(sessionId);
    expect(factsNow(b, sessionId).status).toBe('ended');
    const machine = b.dispatcher.machine!;
    await b.dispatcher.close();
    await waitFor(() => !b.s.runtime.gateway.isOnline(machine.id), 'offline');

    const deleted = await b.s.api.delete(`/api/issues/${issueId}/sessions`);

    expect(deleted.status).toBe(200);
    expect(rowOf(b, sessionId)).toBeUndefined();
    expect(commandsOf(b, sessionId).map((c) => c.kind)).toEqual(['forget']);
    await b.s.connectDispatcher({ machine });
    await waitFor(() => machine.detached(sessionId), 'the device let it go once back');
  });
});

describe('排队准入', () => {
  /** Issue A holds the main branch with a session at work; B's start queues behind it. */
  async function queued(b: Bench) {
    const a = await startedIssue(b);
    await turnOver(b, a.sessionId);
    const issue = await createIssue(b.s, b.projectId);
    const answered = await b.s.api.post(`/api/issues/${issue.id}/start`, {});
    expect(answered.body.issue.run.status).toBe('waiting');
    return { a, issueId: issue.id as string };
  }

  const entryOf = (b: Bench, issueId: string) =>
    b.s.runtime.db.select().from(issueQueue).where(eq(issueQueue.issueId, issueId)).get();

  it('事务中途出错：出队和开会话都没发生', async () => {
    const b = await bench();
    const { issueId } = await queued(b);
    const api = b.s.runtime.agentSessions.sessions;
    const send = api.send.bind(api);
    api.send = () => {
      api.send = send;
      throw new Error('broken in the middle');
    };

    const answered = await b.s.api.post(`/api/issues/${issueId}/queue/now`, {});

    expect(answered.status).toBe(500);
    expect(entryOf(b, issueId)).toMatchObject({ failedAt: null });
    expect(b.s.runtime.db.select().from(sessions).where(eq(sessions.issueId, issueId)).all()).toEqual([]);
  });

  it('准入的那次启动在设备上失败：已出队，会话失败、Issue 出错，排队项不回来（同旧模块，审阅组 6 B6）', async () => {
    const b = await bench();
    const { a, issueId } = await queued(b);
    b.dispatcher.replyWith('session.start', 'result.session.start.error');

    const released = await b.s.api.post(`/api/issues/${a.issueId}/main-branch/release`, {});
    expect(released.status).toBe(200);
    await waitFor(async () => (await getIssue(b.s, issueId)).run.status === 'error' || undefined, 'the issue in error');

    const issue = await getIssue(b.s, issueId);
    expect(entryOf(b, issueId)).toBeUndefined();
    expect(issue.run.session).toMatchObject({ status: 'failed' });
    expect(issue.run.attention?.reason).not.toBe('queue_failed');
    expect(issue.run.mainHold).toBeNull();
  });

  it('主设备不在线时准入：留在队里（临时），不报 device_not_ready', async () => {
    const b = await bench();
    const { issueId } = await queued(b);
    const machine = b.dispatcher.machine!;
    await b.dispatcher.close();
    await waitFor(() => !b.s.runtime.gateway.isOnline(machine.id), 'offline');

    expect(await b.s.runtime.issueSessions.admitHead(issueId)).toBe('kept');
    expect(entryOf(b, issueId)).toMatchObject({ failedAt: null });
    expect((await getIssue(b.s, issueId)).run.status).toBe('waiting');
  });

  it('准入过了预检之后取消排队：拒绝；准入照常开出会话', async () => {
    const b = await bench();
    // other lets the main branch go, then a holds it.
    const other = await startedIssue(b);
    await turnOver(b, other.sessionId);
    expect((await b.s.api.post(`/api/issues/${other.issueId}/main-branch/release`, {})).status).toBe(200);
    await startedIssue(b);
    const queuedUp = await b.s.api.post(`/api/issues/${other.issueId}/sessions`, {
      goal: '返工',
      templateId: 'blank',
      prompt: '再做一遍',
      writesCode: true,
      queue: true,
      ...SELECTION,
    });
    expect(queuedUp.body.issue.run.status).toBe('waiting');
    const release = b.dispatcher.hold('session.stop');
    const before = b.dispatcher.commandsNamed('session.start').length;

    const admitting = b.s.api.post(`/api/issues/${other.issueId}/queue/now`, {});
    await waitFor(() => b.dispatcher.commandsNamed('session.stop').length === 1, 'the stop before the new session');
    const cancelled = await b.s.api.delete(`/api/issues/${other.issueId}/queue`);
    release();
    const next = await startsOnDevice(b, before);
    const admitted = await admitting;

    expect(cancelled.status).toBe(409);
    expect(admitted.body.startError).toBeNull();
    expect(rowOf(b, next)).toMatchObject({ previousSessionId: other.sessionId, writesCode: true });
    expect(entryOf(b, other.issueId)).toBeUndefined();
  });
});

describe('执行 plan', () => {
  it('交 plan 的会话已经只读（不能恢复）：照样执行，新会话接在它后面', async () => {
    const b = await bench();
    const { issueId, sessionId } = await startedIssue(b, { planMode: true });
    emitPlan(b.dispatcher, sessionId);
    await waitFor(async () => (await b.s.api.get(`/api/issues/${issueId}/items`)).body.items.some((i: { type: string }) => i.type === 'plan'), 'the plan');
    const path = await planVersionPath(b.s, issueId);
    await b.dispatcher.close();
    const fresh = await b.s.connectDispatcher({
      machine: new FakeMachine(b.dispatcher.machine!.id),
      prepare: (d) => d.replyWith('repo.status', 'result.repo.status'),
    });
    stopsSessions(fresh);
    b.dispatcher = fresh;
    await waitFor(() => factsNow(b, sessionId).readOnly === 'dead', 'the session dead');

    const response = b.s.api.post(`${path}/execute`, {});
    const next = await startsOnDevice(b);
    const answered = await response;

    expect(answered.status).toBe(200);
    expect(answered.body.startError).toBeNull();
    expect(answered.body.version.executionSessionId).toBe(next);
    expect(rowOf(b, next)).toMatchObject({ previousSessionId: sessionId, source: 'execute', writesCode: true });
  });
});

describe('设备回来之后才做的事', () => {
  /** A main session that ended a turn and whose report asked for a verification. */
  async function reported(b: Bench) {
    const { issueId, sessionId } = await startedIssue(b);
    b.s.runtime.db.update(issueRuns).set({ verificationMode: 'auto', autoReview: false }).where(eq(issueRuns.issueId, issueId)).run();
    const ended = b.dispatcher.emit('event.session.message.result', { sessionId });
    await b.dispatcher.waitForAck(sessionId, ended.seq);
    await waitFor(() => !factsNow(b, sessionId).turnActive, 'the turn ended');
    const turn = factsNow(b, sessionId).turnCount;
    b.s.runtime.db.update(sessions).set({ turnCount: turn }).where(eq(sessions.id, sessionId)).run();
    const { report } = appliedReport(b.s, sessionId, { development: 'done', verification: 'none', conclusion: '做完了' });
    b.s.runtime.db.update(sessions).set({ reportStatus: 'reported', reportTurn: turn }).where(eq(sessions.id, sessionId)).run();
    b.s.runtime.db
      .update(sessionReports)
      .set({ status: 'applied', followUp: 'verification', followUpAt: null, turn })
      .where(eq(sessionReports.id, report.id))
      .run();
    return { issueId, sessionId, reportId: report.id as string };
  }

  it('接力的验证：设备不在时不开（也不算结束），设备回来就开', async () => {
    const b = await bench();
    const { issueId, sessionId, reportId } = await reported(b);
    const machine = b.dispatcher.machine!;
    await b.dispatcher.close();
    await waitFor(() => !b.s.runtime.gateway.isOnline(machine.id), 'offline');

    await b.s.runtime.issueSessions.startFollowUp(sessionId, 'verification', reportId);

    const report = () => b.s.runtime.db.select().from(sessionReports).where(eq(sessionReports.id, reportId)).get()!;
    expect(report().followUpAt).toBeNull();
    expect(b.s.runtime.db.select().from(sessions).where(and(eq(sessions.issueId, issueId), eq(sessions.source, 'verification'))).all()).toEqual([]);
    const back = await b.s.connectDispatcher({ machine, prepare: (d) => d.replyWith('repo.status', 'result.repo.status') });
    stopsSessions(back);
    b.dispatcher = back;
    await waitFor(
      () => b.s.runtime.db.select().from(sessions).where(and(eq(sessions.issueId, issueId), eq(sessions.source, 'verification'))).get(),
      'the verification once the device is back',
    );
    expect(report().followUpAt).not.toBeNull();
  });

  it('合并的结算：设备不在时不看 git，设备回来再结算', async () => {
    const b = await bench();
    const { sessionId, reportId } = await reported(b);
    b.s.runtime.db.update(sessionReports).set({ outcome: { merge: 'pending' } }).where(eq(sessionReports.id, reportId)).run();
    const machine = b.dispatcher.machine!;
    await b.dispatcher.close();
    await waitFor(() => !b.s.runtime.gateway.isOnline(machine.id), 'offline');
    const settled: string[] = [];
    const service = b.s.runtime.issueSessions;
    const settle = service.settleMerge.bind(service);
    service.settleMerge = (id, report) => {
      settled.push(report);
      return settle(id, report);
    };

    service.recoverAfterRestart();
    expect(settled).toEqual([]);
    await b.s.connectDispatcher({ machine, prepare: (d) => d.replyWith('repo.status', 'result.repo.status') });

    await waitFor(() => settled.includes(reportId), 'the merge settled once the device is back');
    expect(sessionId).toBeTruthy();
  });
});
