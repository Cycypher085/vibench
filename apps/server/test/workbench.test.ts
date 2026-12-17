import { eq } from 'drizzle-orm';
import { describe, expect, it } from '@vibench/test-kit';
import { issues, issueRuns, sessionItems, sessions } from '../src/db/schema.ts';
import { createIssue, createProject, startSession, startTestServer, type TestServer } from './support/harness.ts';
import { emitQuestion, livePlanQuestion } from './support/questions.ts';
import { emitPlan } from './support/plans.ts';

async function workbench(s: TestServer) {
  const r = await s.api.get('/api/workbench');
  expect(r.status).toBe(200);
  return r.body;
}

describe('Workbench 聚合查询', () => {
  it('不可读的原生提问使用 previewQuestions；新的非阻塞提问不替换阻塞摘要', async () => {
    const s = await startTestServer();
    const { dispatcher, issue, sessionId } = await startSession(s, { planMode: true });
    emitQuestion(dispatcher, sessionId, { toolUseId: 'bad', input: { questions: [{ question: '预览问题', options: [] }] } });
    await dispatcher.waitForAck(sessionId, 2);
    let card = (await workbench(s)).cards.find((c: any) => c.issue.id === issue.id);
    expect(card.glance.question).toEqual({ first: '预览问题', count: 1 });
    const at = s.clock.now().toISOString();
    s.runtime.db.insert(sessionItems).values({ sessionId, kind: 'request', requestId: 'nonblocking', data: { kind: 'request', toolName: 'AskUserQuestion', requestId: 'nonblocking', state: 'pending', input: {}, request: { kind: 'question', native: false, questions: [{ id: 'q', question: '非阻塞', options: [], labels: [], multiSelect: false, isBlocking: false, allowCustom: true }] } }, createdAt: at, updatedAt: at }).run();
    card = (await workbench(s)).cards.find((c: any) => c.issue.id === issue.id);
    expect(card.glance.question).toEqual({ first: '预览问题', count: 1 });
  });

  it('最新会话取同毫秒写入顺序；旧会话的文字、工具、待审 plan 不污染当前摘要', async () => {
    const s = await startTestServer();
    s.clock.freeze();
    const { dispatcher, issue, sessionId } = await startSession(s, { planMode: true });
    dispatcher.emitMessage(sessionId, { type: 'assistant', message: { content: [{ type: 'text', text: '旧回复' }] } });
    emitPlan(dispatcher, sessionId);
    await dispatcher.waitForAck(sessionId, 3);
    const previous = s.runtime.db.select().from(sessions).where(eq(sessions.id, sessionId)).get()!;
    s.runtime.db.insert(sessions).values({ ...previous, id: 'ses_current', previousSessionId: sessionId, planMode: false }).run();
    const card = (await workbench(s)).cards.find((c: any) => c.issue.id === issue.id);
    expect(card.issue.run.session.id).toBe('ses_current');
    expect(card.glance.lastText).toBeUndefined();
    expect(card.glance.activity).toBeUndefined();
    expect(card.glance.question).toBeUndefined();
    expect(card.glance.plan).toBeUndefined();
  });

  it('需要认证；空库返回空项目和卡片', async () => {
    const s = await startTestServer();
    expect((await s.anonymous().get('/api/workbench')).status).toBe(401);
    expect(await workbench(s)).toEqual({ projects: [], cards: [] });
  });

  it('项目沿项目列表顺序，全部未结束及 14 天内结束卡片，边界包含、旧结束排除', async () => {
    const s = await startTestServer();
    s.clock.freeze();
    await s.connectDispatcher();
    const p1 = await createProject(s, '/Users/me/Code/one');
    s.clock.advance(1000);
    const p2 = await createProject(s, '/Users/me/Code/two');
    const draft = await createIssue(s, p2.id);
    const error = await createIssue(s, p1.id);
    s.runtime.db.update(issueRuns).set({ status: 'error' }).where(eq(issueRuns.issueId, error.id)).run();
    for (const [age, status] of [[14 * 86400000, 'done'], [14 * 86400000 + 1, 'cancelled'], [0, 'cancelled']] as const) {
      const i = await createIssue(s, p1.id);
      const endedAt = new Date(s.clock.now().getTime() - age).toISOString();
      s.runtime.db.update(issueRuns).set({ status, endedAt }).where(eq(issueRuns.issueId, i.id)).run();
      s.runtime.db
        .update(issues)
        .set({ state: status === 'done' ? 'done' : 'dropped', endedAt })
        .where(eq(issues.id, i.id))
        .run();
    }
    const w = await workbench(s);
    expect(w.projects.map((p: any) => p.id)).toEqual([p1.id, p2.id]);
    expect(w.cards).toHaveLength(4);
    expect(w.cards.map((c: any) => c.issue.id)).toContain(draft.id);
    expect(w.cards.map((c: any) => c.issue.id)).toContain(error.id);
    expect(w.cards.find((c: any) => c.issue.id === draft.id).glance).toEqual({ category: { name: 'Backlog', type: 'backlog' }, dependencies: [] });
  });

  it('提问摘要及依赖标题/状态来自当前数据，Issue 与详情输出一致', async () => {
    const s = await startTestServer();
    const { dispatcher, project, issue, sessionId } = await startSession(s, { planMode: true });
    const dep = await createIssue(s, project.id, { title: '依赖' });
    const draft = await createIssue(s, project.id, { dependsOn: [dep.id] });
    emitQuestion(dispatcher, sessionId, livePlanQuestion());
    await dispatcher.waitForAck(sessionId, 2);
    const w = await workbench(s);
    const card = w.cards.find((c: any) => c.issue.id === issue.id);
    expect(card.glance.question).toEqual({ first: livePlanQuestion().input.questions[0]!.question, count: 4 });
    expect(card.issue).toEqual((await s.api.get(`/api/issues/${issue.id}`)).body.issue);
    expect(w.cards.find((c: any) => c.issue.id === draft.id).glance.dependencies).toEqual([{ id: dep.id, number: dep.number, title: '依赖', status: 'draft' }]);
  });

  it('plan 摘要取最新 pending 版本、围栏外标题，已作废版本不显示', async () => {
    const s = await startTestServer();
    const { dispatcher, issue, sessionId } = await startSession(s, { planMode: true });
    emitPlan(dispatcher, sessionId, { input: { plan: '```md\n# 假标题\n```\n# **真实**计划', planFilePath: '/tmp/plan.md' } });
    await dispatcher.waitForAck(sessionId, 2);
    const card = (await workbench(s)).cards.find((c: any) => c.issue.id === issue.id);
    expect(card.glance.plan).toMatchObject({ version: 1, title: '真实计划' });
    // Only a newer version cancels one (kb/plans/2026-11-11-plan-as-issue-data.md).
    emitPlan(dispatcher, sessionId, { requestId: 'req_plan_2', input: { plan: '# 第二版', planFilePath: '/tmp/plan.md' } });
    await dispatcher.waitForAck(sessionId, 3);
    expect((await workbench(s)).cards.find((c: any) => c.issue.id === issue.id).glance.plan).toMatchObject({ version: 2, title: '第二版' });
  });

  it('lastText/activity 只取当前会话最后条目，保留时间和 300 字符摘要', async () => {
    const s = await startTestServer();
    const { dispatcher, issue, sessionId } = await startSession(s);
    dispatcher.emitMessage(sessionId, { type: 'assistant', message: { content: [{ type: 'text', text: 't'.repeat(350) }] } });
    dispatcher.emitMessage(sessionId, { type: 'assistant', message: { content: [{ type: 'tool_use', id: 'tool', name: 'Read', input: { file_path: '/tmp/readme' } }] } });
    await dispatcher.waitForAck(sessionId, 3);
    const card = (await workbench(s)).cards.find((c: any) => c.issue.id === issue.id);
    expect(card.glance.lastText.excerpt).toBe('t'.repeat(300));
    expect(card.glance.activity).toMatchObject({ kind: 'tool_call' });
    expect(card.glance.activity.text).toBeTruthy();
    expect(card.glance.lastText.at).toBeTruthy();
  });
});
