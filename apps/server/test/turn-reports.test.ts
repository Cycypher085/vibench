import { eq } from 'drizzle-orm';
import { expect, it } from '@vibench/test-kit';
import { sessionItems, sessionReports, sessions, submissions } from '../src/db/schema.ts';
import { sessionView } from '../src/domain/queries.ts';
import { startTestServer } from './support/harness.ts';
import { addSession, reportFixture, T } from './support/report-fixture.ts';

const endpoint = '/api/sessions/s/reports';
const later = '2026-11-08T00:00:00.000Z';

it('会话回报按会话读接口鉴权，旧会话没有回报时返回空列表', async () => {
  const { db } = reportFixture();
  const server = await startTestServer({}, undefined, { openDatabase: () => db });
  expect((await server.anonymous().get(endpoint)).status).toBe(401);
  expect(await server.api.get('/api/sessions/missing/reports')).toMatchObject({
    status: 404,
    body: { error: { code: 'not_found' } },
  });
  expect(await server.api.get(endpoint)).toMatchObject({ status: 200, body: { reports: [] } });
});

it('按结束条目顺序列回报，重报只替换同回合的结果与提交', async () => {
  const { db } = reportFixture();
  const server = await startTestServer({}, undefined, { openDatabase: () => db });
  addSession(db, 'other');
  const insert = (data: (typeof sessionItems.$inferInsert)['data']) =>
    db
      .insert(sessionItems)
      .values({ sessionId: 's', kind: data.kind, data, createdAt: T, updatedAt: T })
      .returning()
      .get().id;
  const interrupted = insert({ kind: 'interrupt' });
  insert({ kind: 'user_message', text: '下一步', delivery: 'delivered' });
  // The interrupt's end can be finalized after the next input while keeping the marker's id.
  db.update(sessionItems)
    .set({
      kind: 'turn_end',
      data: { kind: 'turn_end', outcome: 'interrupted', subtype: 'interrupted' },
      updatedAt: later,
    })
    .where(eq(sessionItems.id, interrupted))
    .run();
  const limit = insert({ kind: 'turn_end', outcome: 'usage_limit', subtype: 'error' });
  const base = {
    issueId: 'i',
    sessionId: 's',
    reporterSessionId: 'r',
    status: 'applied',
    verification: 'none',
    conclusion: '历史结论',
    createdAt: T,
    appliedAt: T,
  } as const;
  db.insert(sessionReports)
    .values([
      { ...base, id: 'second', turn: 3 },
      { ...base, id: 'first', turn: 2 },
      { ...base, id: 'outside', turn: 4 },
      { ...base, id: 'other-report', sessionId: 'other', turn: 1 },
      ...(['staged', 'superseded', 'void'] as const).map((status) => ({
        ...base,
        id: status,
        turn: 1,
        status,
        appliedAt: null,
      })),
    ])
    .run();
  const refs = { issueId: 'i', sessionId: 's', createdAt: T };
  db.insert(submissions)
    .values({ ...refs, id: 'old-file', reportId: 'second', kind: 'artifacts', number: 1 })
    .run();
  const list = async () => {
    const response = await server.api.get(endpoint);
    expect(response.status).toBe(200);
    return response.body.reports;
  };
  const first = {
    id: 'first',
    turnItemId: interrupted,
    conclusion: '历史结论',
    at: T,
    development: null,
    verification: 'none',
    verdict: null,
    confirmItems: [],
    outcome: null,
    followUpAt: null,
    submissions: [],
  };
  expect(await list()).toEqual([
    first,
    {
      ...first,
      id: 'second',
      turnItemId: limit,
      submissions: [{ id: 'old-file', kind: 'artifacts', number: 1 }],
    },
  ]);
  db.insert(sessionReports)
    .values([
      {
        ...base,
        id: 'new-b',
        turn: 3,
        appliedAt: later,
        development: 'done',
        verification: 'done',
        verdict: 'needs_user',
        conclusion: '等真机确认',
        confirmItems: ['真机'],
        outcome: { verdict: 'needs_user' },
        followUpAt: later,
      },
      { ...base, id: 'new-a', turn: 3, appliedAt: later },
    ])
    .run();
  db.insert(submissions)
    .values([
      { ...refs, id: 'new-file', reportId: 'new-b', kind: 'artifacts', number: 2 },
      { ...refs, id: 'check', reportId: 'new-b', kind: 'verification', number: 1 },
    ])
    .run();
  db.update(sessions).set({ reportStatus: null }).where(eq(sessions.id, 's')).run();
  expect(await list()).toEqual([
    first,
    {
      id: 'new-b',
      turnItemId: limit,
      development: 'done',
      verification: 'done',
      verdict: 'needs_user',
      confirmItems: ['真机'],
      conclusion: '等真机确认',
      outcome: { verdict: 'needs_user' },
      followUpAt: later,
      at: later,
      submissions: [
        { id: 'new-file', kind: 'artifacts', number: 2 },
        { id: 'check', kind: 'verification', number: 1 },
      ],
    },
  ]);
});

it('尝试状态定位到 reportTurn，即使没有生效回报；缺失或越界时没有条目 id', () => {
  const { db, subject } = reportFixture();
  try {
    const firstEnd = db
      .select({ id: sessionItems.id })
      .from(sessionItems)
      .where(eq(sessionItems.kind, 'turn_end'))
      .get()!;
    const end = db
      .insert(sessionItems)
      .values({
        sessionId: subject.id,
        kind: 'turn_end',
        data: { kind: 'turn_end', outcome: 'completed', subtype: 'success' },
        createdAt: T,
        updatedAt: T,
      })
      .returning()
      .get();
    const view = (reportTurn: number | null) => {
      const session = db
        .update(sessions)
        .set({ reportTurn, turnCount: 2, reportStatus: 'failed' })
        .where(eq(sessions.id, subject.id))
        .returning()
        .get();
      return sessionView(db, session).report;
    };
    expect(view(2)).toMatchObject({ status: 'failed', turnItemId: end.id, id: null });
    expect(view(1)).toMatchObject({ status: 'failed', turnItemId: firstEnd.id, id: null });
    db.insert(sessionReports)
      .values({
        id: 'old',
        issueId: 'i',
        sessionId: subject.id,
        reporterSessionId: 'r',
        turn: 1,
        status: 'applied',
        verification: 'none',
        conclusion: '先前的回报',
        createdAt: T,
        appliedAt: T,
      })
      .run();
    expect(view(2)).toMatchObject({ turnItemId: end.id, id: 'old' });
    expect(view(null)).toMatchObject({ turnItemId: null, id: 'old' });
    expect(view(3)).toMatchObject({ turnItemId: null, id: 'old' });
  } finally {
    db.$client.close();
  }
});
