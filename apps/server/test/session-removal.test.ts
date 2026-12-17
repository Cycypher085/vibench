import { nextPosition } from '../src/domain/issues/timeline.ts';
import { and, eq, getTableName, isTable } from 'drizzle-orm';
import { getTableConfig } from 'drizzle-orm/sqlite-core';
import { describe, expect, it } from '@vibench/test-kit';
import type { WebEvent } from '../src/bus.ts';
import * as schema from '../src/db/schema.ts';
import { issueActivities, issueRunActivities, issueItems, issueItemVersions, issueRuns, sessions } from '../src/db/schema.ts';
import { removalTables, sessionRemovalPolicies } from '../src/domain/removal-references.ts';
import {
  createIssue,
  createProject,
  agentEnvOf,
  getIssue,
  getItems,
  startSession as startOriginal,
  startTestServer,
} from './support/harness.ts';
import { byEngine } from './support/differences.ts';
import { issueService, lateEventDropped, saysStarted, startedBy } from './support/engine.ts';
import { timedOut } from './support/fake-dispatcher.ts';
import { stopsSessions, turnEnds } from './support/queue.ts';
import { emitPlan, planVersionPath } from './support/plans.ts';
import { emitQuestion, livePlanQuestion } from './support/questions.ts';

async function startSession(...args: Parameters<typeof startOriginal>) {
  const result = await startOriginal(...args);
  result.dispatcher.on('session.stop', (command) => {
    result.dispatcher.emit('event.session.ended.stopped', { sessionId: command.payload.sessionId });
    return { kind: 'result', name: 'session.stop', ok: true, payload: {} };
  });
  return result;
}

/** A new session of the issue that started, did its turn and was stopped. */
async function endedSession(s: Awaited<ReturnType<typeof startTestServer>>, dispatcher: RunningDispatcher, issueId: string): Promise<string> {
  const added = await startedBy(s, s.api.post(`/api/issues/${issueId}/sessions`, { goal: '继续', templateId: 'blank',
    name: 'new',
    prompt: '继续',
    agent: 'claude',
    model: 'claude-opus-5-5',
  }));
  const id: string = added.body.issue.run.session.id;
  saysStarted(dispatcher, id);
  await turnEnds(dispatcher, id);
  await issueService(s).stopSession(id);
  return id;
}

type RunningDispatcher = Awaited<ReturnType<typeof startOriginal>>['dispatcher'];

describe('删除会话与清空会话', () => {
  it('删除唯一会话先停止进程，回到 backlog 草稿；只保留草稿活动、附件和 plan，可再次启动', async () => {
    const s = await startTestServer();
    const uploaded = await fetch(`${s.url}/api/attachments?name=keep`, {
      method: 'POST',
      headers: s.api.headers(),
      body: 'keep',
    });
    const { upload } = (await uploaded.json()) as any;
    const { dispatcher, issue, sessionId } = await startSession(s, { planMode: true, attachments: [upload.id] });
    emitPlan(dispatcher, sessionId);
    await dispatcher.waitForAck(sessionId, 2);
    await turnEnds(dispatcher, sessionId);
    const ts = s.clock.now().toISOString();
    const db = s.runtime.db;
    db.insert(issueActivities)
      .values({ position: nextPosition(db), id: 'old-end', issueId: issue.id, kind: 'reopened', data: {}, createdAt: ts, updatedAt: ts })
      .run();
    // A report of the session raised the attention; the report goes with it.
    db.update(issueRuns).set({ attentionReportId: 'rpt_of_session' }).where(eq(issueRuns.issueId, issue.id)).run();
    const old = await getIssue(s, issue.id);
    let presentAtStop = false;
    dispatcher.on('session.stop', () => {
      presentAtStop = !!db.select().from(sessions).where(eq(sessions.id, sessionId)).get();
      dispatcher.emit('event.session.ended.stopped', { sessionId });
      return { kind: 'result', name: 'session.stop', ok: true, payload: {} };
    });
    const events: WebEvent[] = [];
    s.runtime.bus.subscribe((e) => events.push(e));
    const removed = await s.api.delete(`/api/sessions/${sessionId}`);
    expect(removed.status).toBe(200);
    expect(presentAtStop).toBe(true);
    expect(removed.body.issue).toMatchObject({
      endedAt: null,
      run: { status: 'draft', session: null, sessions: [], attention: null, shelf: null },
    });
    expect(removed.body.issue.revision > old.run.session.updatedAt).toBe(true);
    expect(db.select().from(issueRuns).where(eq(issueRuns.issueId, issue.id)).get()?.attentionReportId).toBeNull();
    const deletion = events.findIndex((e) => e.type === 'session.deleted');
    expect(deletion).toBeGreaterThanOrEqual(0);
    expect(events[deletion]).toEqual({ type: 'session.deleted', issueId: issue.id, sessionIds: [sessionId] });
    expect(events.slice(deletion + 1).some((e) => e.type === 'issue.updated')).toBe(true);
    // The plan is the issue's (kb/plans/2026-11-11-plan-as-issue-data.md): it stays, without its session.
    const items = (await s.api.get(`/api/issues/${issue.id}/items`)).body.items;
    expect(items.map((i: any) => i.type)).toEqual(['plan']);
    expect(removed.body.issue.attachments).toMatchObject([{ id: issue.attachments[0].id, name: 'keep' }]);
    expect(items[0].versions).toMatchObject([{ version: 1, state: 'pending', sessionId: null, requestId: null }]);
    const acts = (await s.api.get(`/api/issues/${issue.id}/activities`)).body.activities;
    expect(acts.every((a: any) => ['created', 'edited'].includes(a.kind) && !a.sessionId)).toBe(true);
    const categories = (await s.api.get(`/api/projects/${issue.projectId}/categories`)).body.categories;
    expect(removed.body.issue.board.categoryId).toBe(categories.find((c: any) => c.type === 'backlog').id);
    expect((await startedBy(s, s.api.post(`/api/issues/${issue.id}/start`))).status).toBe(200);
    expect(db.$client.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });

  it('只删主会话；删除执行会话重开 plan 为 pending detached 并重算关注，可再次执行', async () => {
    const s = await startTestServer();
    const { dispatcher, issue, sessionId } = await startSession(s, { planMode: true });
    emitPlan(dispatcher, sessionId);
    await dispatcher.waitForAck(sessionId, 2);
    const path = await planVersionPath(s, issue.id);
    const executed = await startedBy(s, s.api.post(`${path}/execute`, {}));
    expect(executed.status).toBe(200);
    const execution = executed.body.issue.run.session.id;
    saysStarted(dispatcher, execution);
    await dispatcher.waitForAck(execution, 1);
    const before = await getIssue(s, issue.id);
    expect((await s.api.delete(`/api/sessions/${sessionId}`)).body.error.code).toBe('session_not_main');
    expect(await getIssue(s, issue.id)).toEqual(before);
    dispatcher.emit('event.session.message.result', { sessionId: execution });
    await dispatcher.waitForAck(execution, 2);
    const deleted = await s.api.delete(`/api/sessions/${execution}`);
    expect(deleted.status, JSON.stringify(deleted.body)).toBe(200);
    expect(deleted.body.issue.run).toMatchObject({
      status: 'running',
      session: { id: sessionId },
      attention: { reason: 'plan' },
    });
    const stored = s.runtime.db.select().from(issueRuns).where(eq(issueRuns.issueId, issue.id)).get()!;
    expect(stored.attentionPushedSince).toBe(stored.attentionSince);
    expect((await s.api.get(path)).body.version).toMatchObject({ state: 'pending', executionSessionId: null });
    const request = (await getItems(s, sessionId)).find((item: any) => item.kind === 'request' && item.requestId === 'req_plan');
    expect(request).toMatchObject({ state: 'pending', detached: true });
    expect((await startedBy(s, s.api.post(`${path}/execute`, {}))).status).toBe(200);
  });

  it.each([true, false])('新的主会话根据 Agent ID 恢复 running/error（%s）', async (hasId) => {
    const s = await startTestServer();
    let dispatcher, issue, sessionId: string;
    if (hasId) {
      ({ dispatcher, issue, sessionId } = await startSession(s));
      await turnEnds(dispatcher, sessionId);
    } else {
      // A session that never started has no Agent ID.
      dispatcher = await s.connectDispatcher();
      stopsSessions(dispatcher);
      dispatcher.replyWith('session.start', 'result.session.start.error');
      issue = await createIssue(s, (await createProject(s)).id, { start: true });
      sessionId = issue.run.session.id;
      expect((await getIssue(s, issue.id)).run.status).toBe('error');
      dispatcher.on('session.start', (c) => ({ kind: 'result', name: c.name, ok: true, payload: {} }));
    }
    const added = await startedBy(s, s.api.post(`/api/issues/${issue.id}/sessions`, { goal: '继续', templateId: 'blank',
      name: 'next',
      prompt: '继续',
      agent: 'claude',
      model: 'claude-opus-5-5',
    }));
    expect(added.status).toBe(200);
    const nextId = added.body.issue.run.session.id;
    saysStarted(dispatcher, nextId);
    await turnEnds(dispatcher, nextId);
    const removed = await s.api.delete(`/api/sessions/${nextId}`);
    expect(removed.status, JSON.stringify(removed.body)).toBe(200);
    expect(removed.body.issue.run).toMatchObject({ status: hasId ? 'running' : 'error', session: { id: sessionId } });
  });

  it('离线或停止失败不删除，停止期间输入和结束互斥', async () => {
    const s = await startTestServer({}, undefined, { issueSessions: { stopWaitMs: 300 } });
    const { dispatcher, issue, sessionId } = await startSession(s);
    await turnEnds(dispatcher, sessionId);
    const release = dispatcher.hold('session.stop');
    const removing = s.api.delete(`/api/sessions/${sessionId}`);
    await dispatcher.waitForCommand('session.stop');
    expect((await s.api.post(`/api/sessions/${sessionId}/messages`, { text: '继续' })).body.error.code).toBe(
      'issue_lifecycle_busy',
    );
    expect((await s.api.post(`/api/issues/${issue.id}/cancel`)).body.error.code).toBe('issue_lifecycle_busy');
    release(timedOut('session.stop'));
    expect((await removing).status).toBe(byEngine('stop-waits-for-end', { legacy: 504, device: 409 }));
    expect((await getIssue(s, issue.id)).run.sessions).toHaveLength(1);
    await dispatcher.close();
    const offline = await s.api.delete(`/api/sessions/${sessionId}`);
    expect([offline.status, offline.body.error?.code, (await getIssue(s, issue.id)).run.sessions.length]).toEqual(
      byEngine('remove-while-offline', { legacy: [503, 'dispatcher_offline', 1], device: [200, undefined, 0] }),
    );
  });

  it('评论属于 Issue：删掉写评论的会话、清空 Issue 的会话，评论都留着；作者会话和跟着的操作不在了也不改写', async () => {
    const s = await startTestServer();
    const db = s.runtime.db;
    const { dispatcher, project, issue: b, sessionId: bSession } = await startSession(s, { planMode: true });
    emitQuestion(dispatcher, bSession, livePlanQuestion());
    await dispatcher.waitForAck(bSession, 2);
    expect((await s.api.post(`/api/issues/${b.id}/shelve`, { comment: '等 A 定了再说' })).status).toBe(200);
    const a = await startedBy(s, createIssue(s, project.id, { start: true }));
    const aSession: string = a.run.session.id;
    const agent = (sessionId: string, path: string, body?: unknown) =>
      fetch(`${s.url}/agent/v1${path}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Vibench-Session': sessionId, Authorization: `Bearer ${agentEnvOf(s, sessionId).VIBENCH_SESSION_AUTH}` },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    expect((await agent(aSession, `/issues/${b.number}/comments`, { text: '文件名定了' })).status).toBe(200);
    const comments = () =>
      db.select().from(issueActivities).where(and(eq(issueActivities.issueId, b.id), eq(issueActivities.kind, 'comment'))).all();
    const written = comments();
    expect(written.map((row) => (row.data as any).text)).toEqual(['等 A 定了再说', '文件名定了']);
    await turnEnds(dispatcher, aSession);
    await turnEnds(dispatcher, bSession);

    expect((await s.api.delete(`/api/sessions/${aSession}`)).status).toBe(200);
    expect(comments()).toEqual(written);
    const read: any = await (await agent(bSession, '/comments')).json();
    expect(read.comments[1].author).toEqual({ type: 'agent', issueNumber: a.number, sessionName: a.run.session.name, sessionIndex: null });

    const cleared = await s.api.delete(`/api/issues/${b.id}/sessions`);
    expect(cleared.body.issue.run).toMatchObject({ status: 'draft', sessions: [] });
    expect(comments()).toEqual(written);
    const shelvedId = (written[0]!.data as any).action.activityId;
    expect(db.select().from(issueRunActivities).where(eq(issueRunActivities.id, shelvedId)).get()).toBeUndefined();
    const kinds = (await s.api.get(`/api/issues/${b.id}/activities`)).body.activities.map((row: any) => row.kind);
    expect(kinds).toEqual(['created', 'comment', 'comment']);
  });

  it('空 Issue 清空幂等，已结束 Issue 拒绝，side 不接受用户删除', async () => {
    const s = await startTestServer();
    const { dispatcher, issue, sessionId } = await startSession(s);
    const p = await createProject(s, '/tmp/empty');
    const draft = await createIssue(s, p.id);
    expect((await s.api.delete(`/api/issues/${draft.id}/sessions`)).body.issue).toEqual(draft);
    expect((await s.api.delete('/api/sessions/missing')).status).toBe(404);
    const row = s.runtime.db.select().from(sessions).where(eq(sessions.id, sessionId)).get()!;
    s.runtime.db
      .insert(sessions)
      .values({ ...row, id: 'side', role: 'side', source: 'summary', status: 'ended', turnActive: false })
      .run();
    expect((await s.api.delete('/api/sessions/side')).body.error.code).toBe('side_session');
    dispatcher.emit('event.session.message.result', { sessionId });
    await dispatcher.waitForAck(sessionId, 2);
    await s.api.post(`/api/issues/${issue.id}/accept`);
    expect((await s.api.delete(`/api/sessions/${sessionId}`)).body.error.code).toBe('issue_ended');
    expect((await s.api.delete(`/api/issues/${issue.id}/sessions`)).body.error.code).toBe('issue_ended');
  });

  it('清空保留 worktree、分支和共享额度，删除所有 side、批次、文件和启动后活动，再启动复用目录', async () => {
    const s = await startTestServer();
    const { dispatcher, issue, sessionId } = await startSession(s);
    const db = s.runtime.db;
    const ts = s.clock.now().toISOString();
    const row = db.select().from(sessions).where(eq(sessions.id, sessionId)).get()!;
    db.insert(sessions)
      .values({
        ...row,
        id: 'summary-old',
        role: 'side',
        source: 'summary',
        status: 'ended',
        turnActive: false,
        title: `找 ${sessionId} 的总结`,
      })
      .run();
    await turnEnds(dispatcher, sessionId);
    db.insert(sessions)
      .values({
        ...row,
        id: 'summary-older',
        role: 'side',
        source: 'summary',
        status: 'ended',
        turnActive: false,
        title: `找 ${sessionId} 的总结`,
      })
      .run();
    db.update(issueRuns)
      .set({ workspace: 'worktree' })
      .where(eq(issueRuns.issueId, issue.id))
      .run();
    db.insert(schema.issueWorktrees)
      .values({
        issueId: issue.id,
        deviceId: row.deviceId,
        path: '/tmp/kept-worktree',
        branch: issue.run.taskBranch,
        target: 'main',
        baseCommit: 'c'.repeat(40),
        createdAt: ts,
        updatedAt: ts,
      })
      .run();
    const wt = db.select().from(schema.issueWorktrees).get();
    db.insert(schema.agentQuota)
      .values({ deviceId: row.deviceId, agent: 'claude', window: 'five_hour', observedAt: ts, seq: 12, sessionId })
      .run();
    for (const id of ['upload']) {
      db.insert(issueItems)
        .values({ id, issueId: issue.id, type: 'artifact', name: id, createdAt: ts, updatedAt: ts })
        .run();
      db.insert(schema.files)
        .values({
          id: `fil_${id}-v1`,
          issueId: issue.id,
          name: id,
          mime: 'text/plain',
          size: 1,
          sha256: 'a'.repeat(64),
          bytes: Buffer.from('x'),
          createdAt: ts,
        })
        .run();
      db.insert(issueItemVersions)
        .values({
          id: `${id}-v1`,
          issueItemId: id,
          sessionId,
          version: 1,
          content: id,
          fileId: `fil_${id}-v1`,
          annotations: [],
          createdAt: ts,
          updatedAt: ts,
        })
        .run();
    }
    // The files of a Code Review and a verification: reports, an old verification plan, evidence.
    for (const id of ['review-report', 'verification-report', 'plan-file', 'evidence'])
      db.insert(schema.files)
        .values({ id: `fil_${id}`, issueId: issue.id, name: `${id}.md`, mime: 'text/markdown', size: 1, sha256: 'a'.repeat(64), bytes: Buffer.from('x'), createdAt: ts })
        .run();
    for (const kind of ['review', 'verification'] as const) {
      db.insert(schema.submissions)
        .values({ id: kind, issueId: issue.id, sessionId, kind, number: 1, ...(kind === 'verification' ? { verdict: 'pass' as const } : {}), createdAt: ts })
        .run();
      db.insert(schema.submissionFiles).values({ submissionId: kind, fileId: `fil_${kind}-report`, role: 'report', position: 0 }).run();
      db.insert(issueRunActivities)
        .values({
          position: nextPosition(db),
          id: `${kind}-json`,
          issueId: issue.id,
          kind: kind === 'review' ? 'review_submitted' : 'verification_submitted',
          data: { number: 1 } as any,
          createdAt: ts,
          updatedAt: ts,
        })
        .run();
    }
    db.insert(schema.submissionFiles)
      .values([
        { submissionId: 'verification', fileId: 'fil_plan-file', role: 'verification_plan', position: 0 },
        { submissionId: 'verification', fileId: 'fil_evidence', role: 'evidence', position: 0 },
      ])
      .run();
    db.insert(schema.submissions)
      .values({ id: 'upload-batch', issueId: issue.id, sessionId, kind: 'artifacts', number: 1, title: '结果', createdAt: ts })
      .run();
    db.insert(schema.submissionFiles)
      .values({ submissionId: 'upload-batch', fileId: 'fil_upload-v1', role: 'artifact', position: 0 })
      .run();
    db.insert(issueRunActivities)
      .values({ position: nextPosition(db), id: 'upload-json', issueId: issue.id, kind: 'artifacts_submitted', data: { submissionId: 'upload-batch', title: '结果', count: 1 } as any, createdAt: ts, updatedAt: ts })
      .run();
    const deleted = await s.api.delete(`/api/issues/${issue.id}/sessions`);
    expect(deleted.status, JSON.stringify(deleted.body)).toBe(200);
    expect(deleted.body.issue.run).toMatchObject({ status: 'draft', sessions: [] });
    expect(db.select().from(schema.issueWorktrees).get()).toEqual(wt);
    expect(db.select().from(schema.agentQuota).get()).toMatchObject({ sessionId: null, seq: 12 });
    for (const table of [sessions, schema.submissions, schema.submissionFiles, issueItemVersions, schema.files])
      expect(db.select().from(table).all()).toEqual([]);
    expect(db.select().from(issueRunActivities).all().filter((a) => a.id.endsWith('-json'))).toEqual([]);
    expect(dispatcher.commandsNamed('worktree.remove')).toHaveLength(0);
    expect(db.$client.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    const started = await startedBy(s, s.api.post(`/api/issues/${issue.id}/start`));
    expect(started.status).toBe(200);
    expect(started.body.startError).toBeNull();
    expect(dispatcher.commandsNamed('session.start').at(-1)?.payload.cwd).toBe(wt!.path);
    expect(dispatcher.commandsNamed('worktree.create')).toHaveLength(0);
  });

  it('清空预检任何旧会话忙都拒绝；删除规划会话后它交的 plan 版本留着', async () => {
    const s = await startTestServer();
    const { dispatcher, issue, sessionId } = await startSession(s, { planMode: true });
    emitPlan(dispatcher, sessionId);
    await dispatcher.waitForAck(sessionId, 2);
    await turnEnds(dispatcher, sessionId);
    const newerId = await endedSession(s, dispatcher, issue.id);
    // The older session at work again: resumed with the user's words.
    expect((await startedBy(s, s.api.post(`/api/sessions/${sessionId}/resume`, { text: '再问一句' }))).status).toBe(200);
    saysStarted(dispatcher, sessionId);
    const stops = dispatcher.commandsNamed('session.stop').length;
    expect((await s.api.delete(`/api/issues/${issue.id}/sessions`)).body.error.code).toBe('issue_busy');
    expect(dispatcher.commandsNamed('session.stop')).toHaveLength(stops);
    expect((await getIssue(s, issue.id)).run.sessions).toHaveLength(2);
    await turnEnds(dispatcher, sessionId);
    expect((await s.api.delete(`/api/sessions/${newerId}`)).status).toBe(200);
    expect((await s.api.get(`/api/issues/${issue.id}/items`)).body.items[0].type).toBe('plan');
    expect((await s.api.delete(`/api/sessions/${sessionId}`)).status).toBe(200);
    const [plan, ...others] = (await s.api.get(`/api/issues/${issue.id}/items`)).body.items;
    expect(others).toEqual([]);
    expect(plan.versions).toMatchObject([{ version: 1, sessionId: null, requestId: null }]);
    expect((await s.api.get(`/api/issues/${issue.id}/activities`)).status).toBe(200);
  });

  it('删除一条会话只删它交的文件：不留没人指向的文件，别的会话和附件的文件还在', async () => {
    const s = await startTestServer();
    const { dispatcher, issue, sessionId } = await startSession(s);
    const db = s.runtime.db;
    await turnEnds(dispatcher, sessionId);
    const newerId = await endedSession(s, dispatcher, issue.id);
    const ts = new Date().toISOString();
    db.insert(issueItems)
      .values({ id: 'report', issueId: issue.id, type: 'artifact', name: 'report.md', createdAt: ts, updatedAt: ts })
      .run();
    function addFile(id: string, name: string) {
      db.insert(schema.files)
        .values({ id, issueId: issue.id, name, mime: 'text/plain', size: 1, sha256: 'a'.repeat(64), bytes: Buffer.from('x'), createdAt: ts })
        .run();
    }
    addFile('fil_picture-v1', 'picture');
    db.insert(schema.issueAttachments)
      .values({ id: 'picture', issueId: issue.id, name: 'picture.png', fileId: 'fil_picture-v1', createdAt: ts })
      .run();
    for (const [id, version, owner] of [['report-v1', 1, sessionId], ['report-v2', 2, newerId]] as const) {
      addFile(`fil_${id}`, 'report');
      db.insert(issueItemVersions)
        .values({ id, issueItemId: 'report', sessionId: owner, version, content: '', fileId: `fil_${id}`, annotations: [], createdAt: ts, updatedAt: ts })
        .run();
    }
    const kept = () =>
      db
        .select({ id: schema.files.id })
        .from(schema.files)
        .all()
        .map((row) => row.id)
        .sort();
    const unreferenced = () =>
      db.$client
        .prepare('SELECT id FROM files WHERE id NOT IN (SELECT fileId FROM issue_item_versions WHERE fileId IS NOT NULL) AND id NOT IN (SELECT fileId FROM issue_attachments)')
        .all();
    expect((await s.api.delete(`/api/sessions/${newerId}`)).status).toBe(200);
    expect(kept()).toEqual(['fil_picture-v1', 'fil_report-v1']);
    expect(unreferenced()).toEqual([]);
    expect((await s.api.delete(`/api/sessions/${sessionId}`)).status).toBe(200);
    expect(kept()).toEqual(['fil_picture-v1']);
    expect(unreferenced()).toEqual([]);
    expect(db.$client.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });

  it('删除后晚到的事件和已排队空闲检查均被丢弃，凭据失效', async () => {
    const s = await startTestServer();
    const { dispatcher, issue, sessionId } = await startSession(s);
    const event = dispatcher.emit('event.session.message.result', { sessionId });
    await dispatcher.waitForAck(sessionId, event.seq);
    expect((await s.api.delete(`/api/sessions/${sessionId}`)).status).toBe(200);
    const late = dispatcher.emit('event.session.ended.shutdown', { sessionId });
    await lateEventDropped(dispatcher, late);
    s.runtime.reporter.sideChanged('missing');
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect((await getIssue(s, issue.id)).run.sessions).toEqual([]);
    const env = agentEnvOf(s, sessionId);
    const response = await fetch(`${s.url}/agent/v1/issue`, {
      headers: {
        'X-Vibench-Session': sessionId,
        Authorization: `Bearer ${env.VIBENCH_SESSION_AUTH}`,
      },
    });
    expect(response.status).toBe(401);
  });

  it('外部外键阻止删除时整个事务回滚并返回明确错误', async () => {
    const s = await startTestServer();
    const { dispatcher, sessionId } = await startSession(s);
    await turnEnds(dispatcher, sessionId);
    await issueService(s).stopSession(sessionId);
    s.runtime.db.$client.exec('CREATE TABLE future_reference (sessionId TEXT REFERENCES sessions(id))');
    s.runtime.db.$client.prepare('INSERT INTO future_reference VALUES (?)').run(sessionId);
    const result = await s.api.delete(`/api/sessions/${sessionId}`);
    expect(result.status).toBe(500);
    expect(result.body.error.code).toBe('session_removal_failed');
    expect(s.runtime.db.select().from(sessions).where(eq(sessions.id, sessionId)).get()).toBeDefined();
    expect(s.runtime.db.$client.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });

  it('外键盘点覆盖 schema 与迁移库的每一条引用', async () => {
    const s = await startTestServer();
    const actual: string[] = [];
    for (const value of Object.values(schema)) {
      if (!isTable(value)) continue;
      for (const fk of getTableConfig(value).foreignKeys) {
        const ref = fk.reference();
        if (!(removalTables as readonly string[]).includes(getTableName(ref.foreignTable))) continue;
        ref.columns.forEach((col, i) =>
          actual.push(
            `${getTableName(value)}.${col.name}->${getTableName(ref.foreignTable)}.${ref.foreignColumns[i]!.name}`,
          ),
        );
      }
    }
    expect(actual.sort()).toEqual(Object.keys(sessionRemovalPolicies).sort());
    const migrated: string[] = [];
    for (const { name } of s.runtime.db.$client.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()) {
      for (const fk of s.runtime.db.$client.prepare('SELECT * FROM pragma_foreign_key_list(?)').all(name!)) {
        if ((removalTables as readonly string[]).includes(String(fk.table)))
          migrated.push(`${name}.${fk.from}->${fk.table}.${fk.to}`);
      }
    }
    expect(migrated.sort()).toEqual(actual);
  });
});
