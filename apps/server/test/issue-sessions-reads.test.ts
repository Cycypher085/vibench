import { toActivityView } from '../src/domain/issue-views/activities.ts';
// 第 6 期 6BC·B3: the layer of reads (domain/issue-sessions) on the old tables, which hold the sessions from before
// the switch (B9; its oracle was the old session module's reads, deleted with it: the pages are held against the whole
// timeline now), the plan overlay, and the isolation of items that two sessions number alike.
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from '@vibench/test-kit';
import { issueRunActivities, issueItemVersions, removedPlanRequests, sessions } from '../src/db/schema.ts';
import { recordActivity, subjectActivityEvents } from '../src/domain/issue-sessions/activities.ts';
import { getItem, getRequest, listItems } from '../src/domain/issue-sessions/items.ts';
import { planRequestView, withPlan } from '../src/domain/issue-sessions/plans.ts';
import { insertItem, requireItem, updateItem } from '../src/domain/queries.ts';
import type { ItemData } from '@vibench/sessions';
import type { ItemView } from '../src/domain/views.ts';
import { startSession, startTestServer, waitFor } from './support/harness.ts';
import { emitPlan } from './support/plans.ts';

const now = '2026-12-10T00:00:00.000Z';

async function running(input: Parameters<typeof startSession>[1] = {}) {
  const server = await startTestServer();
  const session = await startSession(server, input);
  const db = server.runtime.db;
  const add = (data: ItemData, ids: { requestId?: string; toolUseId?: string } = {}) =>
    insertItem(db, { sessionId: session.sessionId, data, ...ids }, now);
  return { server, db, add, ...session };
}

/** A session from before the switch beside the running one: a row of its own, its items in session_items. */
async function legacy() {
  const { server, db, sessionId: running } = await running_();
  const row = db.select().from(sessions).where(eq(sessions.id, running)).get()!;
  const sessionId = 'ses_legacy_reads';
  db.insert(sessions).values({ ...row, id: sessionId, status: 'ended', endReason: 'stopped' }).run();
  const add = (data: ItemData) => insertItem(db, { sessionId, data }, now);
  return { server, db, add, sessionId, issueId: row.issueId };
}
const running_ = () => running();

/** A fixed sequence of numbers in [0, 1) (mulberry32). */
function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ITEMS: ItemData[] = [
  { kind: 'user_message', text: 'm', delivery: 'delivered' },
  { kind: 'assistant_text', text: 'a' },
  { kind: 'tool_call', toolUseId: 't', name: 'Bash', summary: 'ls', state: 'done' },
  { kind: 'turn_end', outcome: 'completed', subtype: 'success' },
  { kind: 'session_started', resumed: true, permissionMode: 'default' },
  { kind: 'session_interrupted' },
  { kind: 'session_ended', reason: 'stopped' },
  { kind: 'interrupt' },
  { kind: 'context_cleared' },
];

describe('items.ts reads a timeline page by page', () => {
  it('every page of random timelines, forwards and backwards, is the slice of the whole timeline it names', async () => {
    const { db, add, sessionId } = await legacy();
    const next = random(20261210);
    for (let round = 0; round < 5; round++) {
      for (let i = 0; i < 25; i++) add(ITEMS[Math.floor(next() * ITEMS.length)]!);
      const all = listItems(db, sessionId, { limit: 1000 }).items;
      expect(all).toHaveLength(25 * (round + 1));
      for (const { id } of [{ id: 0 }, ...all.filter(() => next() < 0.3)]) {
        for (const limit of [1, 4, 50]) {
          const older = all.filter((item) => item.id < id);
          const newer = all.filter((item) => item.id > id);
          expect(listItems(db, sessionId, { limit })).toMatchObject({ items: all.slice(-limit), hasMore: all.length > limit });
          expect(listItems(db, sessionId, { before: id, limit })).toMatchObject({ items: older.slice(-limit), hasMore: older.length > limit });
          expect(listItems(db, sessionId, { after: id, limit })).toMatchObject({ items: newer.slice(0, limit), hasMore: newer.length > limit });
        }
      }
    }
  });

  it('one item and one request, with a plan that was revised and one that waits', async () => {
    const { server, db, dispatcher, sessionId } = await running({ planMode: true });
    emitPlan(dispatcher, sessionId, { requestId: 'req_one', toolUseId: 'toolu_one' });
    await dispatcher.waitForAck(sessionId, 2);
    emitPlan(dispatcher, sessionId, { requestId: 'req_two', toolUseId: 'toolu_two' });
    await dispatcher.waitForAck(sessionId, 3);
    await waitFor(() => listItems(db, sessionId, { limit: 100 }).items.filter((item) => item.kind === 'request').length === 2 || undefined, 'both plans');
    const page = listItems(db, sessionId, { limit: 100 });
    for (const item of page.items) expect(getItem(db, sessionId, item.id)).toMatchObject(item);
    for (const requestId of ['req_one', 'req_two']) {
      const item = page.items.find((one) => (one as { requestId?: string }).requestId === requestId)!;
      expect(getRequest(db, sessionId, requestId)).toEqual(item);
    }
  });

  it('refuses what is not there', async () => {
    const { db, add, sessionId } = await legacy();
    const text = add({ kind: 'assistant_text', text: 'a' });
    expect(() => listItems(db, 'ses_none', { limit: 1 })).toThrow('会话');
    expect(() => getItem(db, sessionId, text.id + 1)).toThrow('会话内容');
    expect(() => getRequest(db, sessionId, 'req_none')).toThrow('请求');
  });
});

describe('planRequestView: the version says what became of a plan', () => {
  const request = (state: 'pending' | 'answered' | 'cancelled', native: boolean, detached: boolean) =>
    ({
      id: 1,
      sessionId: 'ses_1',
      seq: 1,
      createdAt: now,
      updatedAt: now,
      issueItemVersionId: 'iiv_old',
      kind: 'request',
      requestId: 'req',
      toolName: 'ExitPlanMode',
      toolUseId: 'toolu',
      input: {},
      state,
      request: { kind: 'plan', native },
      ...(detached ? { detached: true } : {}),
    }) as ItemView;
  const every = (['pending', 'answered', 'cancelled'] as const).flatMap((state) =>
    [true, false].flatMap((native) => [true, false].map((detached) => ({ state, native, detached }))),
  );
  const stateOf = (item: ItemView) => (item.kind === 'request' ? item.state : undefined);

  it('a decided or closed version reads as answered, whatever the item says', () => {
    for (const { state, native, detached } of every) {
      for (const [decision, endedAs] of [
        ['revise', null],
        ['execute', null],
        [null, 'closed'],
      ] as const) {
        const view = planRequestView(request(state, native, detached), { id: 'iiv_1', decision, endedAs }, false);
        expect(view).toEqual({
          ...request(state, native, detached),
          issueItemVersionId: 'iiv_1',
          state: 'answered',
        } as ItemView);
      }
    }
  });

  it('a cancelled version cancels, but not a request its process still waits on', () => {
    for (const { state, native, detached } of every) {
      const view = planRequestView(
        request(state, native, detached),
        { id: 'iiv_1', decision: null, endedAs: 'cancelled' },
        false,
      );
      expect(stateOf(view)).toBe(state === 'pending' && native && !detached ? 'pending' : 'cancelled');
    }
  });

  it('a version that waits leaves the item as it is', () => {
    for (const { state, native, detached } of every) {
      const view = planRequestView(
        request(state, native, detached),
        { id: 'iiv_1', decision: null, endedAs: null },
        false,
      );
      expect(view).toEqual({ ...request(state, native, detached), issueItemVersionId: 'iiv_1' } as ItemView);
    }
  });

  // Deleting a plan keeps an answer given (the old detachRequests did the same, rl-p6-b4).
  it('without a version: cancelled when the user deleted it while it waited, as the item says when it is not made yet', () => {
    for (const { state, native, detached } of every) {
      const item = request(state, native, detached);
      expect(planRequestView(item, undefined, true)).toEqual({
        ...item,
        issueItemVersionId: null,
        state: state === 'pending' ? 'cancelled' : state,
      } as ItemView);
      expect(planRequestView(item, undefined, false)).toEqual({ ...item, issueItemVersionId: null } as ItemView);
    }
  });

  it('leaves what is not a plan alone', () => {
    const text = { id: 1, kind: 'assistant_text', text: 'a' } as ItemView;
    expect(planRequestView(text, undefined, true)).toBe(text);
  });

  it('finds the version by session and request, and a removed one by its record', async () => {
    const { db, dispatcher, sessionId } = await running({ planMode: true });
    emitPlan(dispatcher, sessionId);
    await dispatcher.waitForAck(sessionId, 2);
    const asked = getRequest(db, sessionId, 'req_plan');
    const version = db.select().from(issueItemVersions).where(eq(issueItemVersions.sessionId, sessionId)).get()!;
    expect(asked).toMatchObject({ issueItemVersionId: version.id, state: 'pending' });

    db.update(issueItemVersions).set({ decision: 'execute' }).where(eq(issueItemVersions.id, version.id)).run();
    expect(withPlan(db, asked)).toMatchObject({ issueItemVersionId: version.id, state: 'answered' });

    db.delete(issueItemVersions).where(eq(issueItemVersions.id, version.id)).run();
    expect(withPlan(db, asked)).toMatchObject({ issueItemVersionId: null, state: 'pending' });
    db.insert(removedPlanRequests).values({ sessionId, requestId: 'req_plan', removedAt: now }).run();
    expect(withPlan(db, asked)).toMatchObject({ issueItemVersionId: null, state: 'cancelled' });
  });
});

describe('an activity names an item by its session and its number', () => {
  /** Two sessions of one issue (from before the switch: their items in session_items), and an activity of the second under a number of the first's item. */
  async function sameNumber() {
    const s = await legacy();
    const item = s.add({ kind: 'user_message', text: 'mine', delivery: 'delivered' });
    const row = s.db.select().from(sessions).where(eq(sessions.id, s.sessionId)).get()!;
    s.db
      .insert(sessions)
      .values({ ...row, id: 'ses_other', status: 'ended' })
      .run();
    const record = (sessionId: string) =>
      recordActivity(
        s.db,
        { issueId: s.issueId, kind: 'user_message', sessionId, sessionItemId: item.id, data: {} as never },
        now,
      ).id;
    const mine = record(s.sessionId);
    const other = record('ses_other');
    const read = (id: string) => s.db.select().from(issueRunActivities).where(eq(issueRunActivities.id, id)).get()!;
    return { ...s, item, mine, other, read };
  }

  it('reads only its own session’s item as its subject', async () => {
    const { db, mine, other, read } = await sameNumber();
    expect(toActivityView(db, read(mine))).toMatchObject({ subject: { delivery: 'delivered' } });
    expect(toActivityView(db, read(other))).toMatchObject({ subject: { delivery: 'unknown' } });
  });

  it('an item that changes revises and pushes only its own session’s activities', async () => {
    const { db, sessionId, item, mine, other, read } = await sameNumber();
    const row = requireItem(db, sessionId, item.id);
    const updated = updateItem(
      db,
      row,
      { data: { ...row.data, delivery: 'failed' } as ItemData },
      '2026-12-10T00:00:01.000Z',
    );
    expect(read(mine).updatedAt).toBe('2026-12-10T00:00:01.000Z');
    expect(read(other).updatedAt).toBe(now);
    const pushed = subjectActivityEvents(db, [{ type: 'session.item.updated', sessionId, item: updated }]);
    expect(pushed.map((event) => event.type === 'issue.activity.updated' && event.activity.id)).toEqual([mine]);
  });

  it('removing a session takes only its own activities', async () => {
    const { server, db, sessionId, mine, other } = await sameNumber();
    // The newer one is the main session, which is the only one that can be removed alone.
    db.update(sessions).set({ createdAt: '2020-01-01T00:00:00.000Z' }).where(eq(sessions.id, 'ses_other')).run();
    db.update(sessions).set({ status: 'ended', turnActive: false }).where(eq(sessions.id, sessionId)).run();
    expect((await server.api.delete(`/api/sessions/${sessionId}`)).status).toBe(200);
    const left = db
      .select({ id: issueRunActivities.id })
      .from(issueRunActivities)
      .where(and(eq(issueRunActivities.kind, 'user_message')))
      .all();
    expect(left.map((row) => row.id)).toContain(other);
    expect(left.map((row) => row.id)).not.toContain(mine);
  });
});
