import { listActivities } from '../src/domain/issue-views/activities.ts';
// 第 6 期 6BC·B4b: the plans of an Issue's session on the device (kb/plans/2026-12-07-runtime-layering/
// issue-on-sessions.md「request（plan）」, I10): the request event brings the version and cancels the older ones, the
// version is read on the request (planRequestView), deleting marks the request removed, the Reporter's plan goes in
// with addRequest. A decision on a version is what B6's commands will write with the answer; here it is written on
// the version as they will.
import { createHash } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from '@vibench/test-kit';
import { issueRunActivities, issueItemVersions, removedPlanRequests, sessionItems, sessions } from '../src/db/schema.ts';
import { newId } from '../src/ids.ts';
import { updateVersion } from '../src/domain/issue-sessions/issue-items.ts';
import { factsOf } from '../src/domain/issue-sessions/facts.ts';
import { getRequest } from '../src/domain/issue-sessions/items.ts';
import { removePlan, removePlanVersion } from '../src/domain/issue-sessions/plan-removal.ts';
import { requireSession, sessionView } from '../src/domain/queries.ts';
import { applyReport, stageReport } from '../src/domain/issue-sessions/reports.ts';
import type { ItemView } from '../src/domain/views.ts';
import { type DeviceIssue, deviceIssue, settledEvents } from './support/device-issue.ts';
import { startSession, startTestServer, waitFor } from './support/harness.ts';
import { PLAN_REQUEST_ID, emitPlan, exitPlanMode, getIssueItems, versionPath } from './support/plans.ts';

const at = '2026-12-10T00:00:00.000Z';

/** What the web reads of a plan's request: its state, whether it shows a version, and what kind of plan it is. */
function shape(view: ItemView) {
  const v = view as ItemView & { state?: string; detached?: boolean; request?: { kind: string; native?: boolean } };
  return {
    kind: v.kind,
    state: v.state,
    version: v.issueItemVersionId !== null,
    request: v.request?.kind,
    native: v.request?.native,
    detached: !!v.detached,
  };
}

const versions = (f: { s: { runtime: { db: DeviceIssue['s']['runtime']['db'] } } }, sessionId: string) =>
  f.s.runtime.db.select().from(issueItemVersions).where(eq(issueItemVersions.sessionId, sessionId)).all();

/** The device's session asks with a plan (ExitPlanMode); waits until its version is made. */
async function devicePlan(f: DeviceIssue, requestId = PLAN_REQUEST_ID, toolUseId?: string): Promise<void> {
  const before = versions(f, f.sessionId).length;
  emitPlan(f.dispatcher, f.sessionId, { requestId, ...(toolUseId ? { toolUseId } : {}) });
  await waitFor(() => versions(f, f.sessionId).length > before, `the version of ${requestId}`);
  await settledEvents(f.s);
}

function decide(f: DeviceIssue, requestId: string, decision: 'revise' | 'execute'): void {
  const version = versions(f, f.sessionId).find((v) => v.requestId === requestId)!;
  f.s.runtime.db.transaction((tx) => updateVersion(tx, version.id, { decision, decidedAt: at }, at));
}

/** claude got an answer nobody gave here: its ExitPlanMode call, then the call's result. */
function unseenAnswer(dispatcher: DeviceIssue['dispatcher'], sessionId: string, toolUseId = exitPlanMode().toolUseId) {
  dispatcher.emitMessage(sessionId, {
    type: 'assistant',
    parent_tool_use_id: null,
    message: {
      role: 'assistant',
      content: [{ type: 'tool_use', id: toolUseId, name: 'ExitPlanMode', input: exitPlanMode().input }],
    },
  });
  dispatcher.emitMessage(sessionId, {
    type: 'user',
    parent_tool_use_id: null,
    message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: toolUseId, content: 'approved' }] },
  });
}

describe('a plan on the device', () => {
  it('brings its version and plan_version activity, the issue waits with it; the item reads with its version', async () => {
    const f = await deviceIssue({ planMode: true });
    await devicePlan(f);
    const [version] = versions(f, f.sessionId);
    const activity = f.s.runtime.db
      .select()
      .from(issueRunActivities)
      .where(and(eq(issueRunActivities.issueId, f.issueId), eq(issueRunActivities.kind, 'plan_version')))
      .get()!;
    expect(activity.data).toMatchObject({ versionId: version!.id, version: 1 });
    expect(activity.sessionItemId).not.toBeNull();
    expect(getRequest(f.s.runtime.db, f.sessionId, PLAN_REQUEST_ID)).toMatchObject({
      state: 'pending',
      issueItemVersionId: version!.id,
    });
    await waitFor(() => f.s.runtime.db.select().from(issueRunActivities).all().length > 0 && true, 'activities');
    const issue = (await f.s.api.get(`/api/issues/${f.issueId}`)).body.issue;
    expect(issue.run.attention?.reason ?? issue.attentionReason).toBe('plan');
  });

  it('a version not made yet reads as the item is (pending); one the user deleted reads cancelled', async () => {
    const f = await deviceIssue({ planMode: true });
    // A plan nobody can read (no text) brings no version: what the moment before the version reads like.
    f.dispatcher.emit('event.session.request.exit-plan', {
      sessionId: f.sessionId,
      payload: { requestId: 'req_unread', name: 'ExitPlanMode', toolUseId: 'toolu_unread', input: {} },
    } as never);
    await waitFor(() => {
      try {
        return getRequest(f.s.runtime.db, f.sessionId, 'req_unread');
      } catch {
        return undefined;
      }
    }, 'the request on the timeline');
    expect(getRequest(f.s.runtime.db, f.sessionId, 'req_unread')).toMatchObject({
      state: 'pending',
      issueItemVersionId: null,
    });
    f.s.runtime.db
      .insert(removedPlanRequests)
      .values({ sessionId: f.sessionId, requestId: 'req_unread', removedAt: at })
      .run();
    expect(getRequest(f.s.runtime.db, f.sessionId, 'req_unread')).toMatchObject({
      state: 'cancelled',
      issueItemVersionId: null,
    });
  });

  it('a newer plan cancels the older version; the request a live process waits on still reads pending', async () => {
    const f = await deviceIssue({ planMode: true });
    await devicePlan(f);
    await devicePlan(f, 'req_two', 'toolu_two');
    expect(versions(f, f.sessionId).map((v) => [v.requestId, v.endedAs])).toEqual([
      [PLAN_REQUEST_ID, 'cancelled'],
      ['req_two', null],
    ]);
    expect(getRequest(f.s.runtime.db, f.sessionId, PLAN_REQUEST_ID)).toMatchObject({ state: 'pending' });
  });

  it('an answer the process saw that nobody gave here closes the version', async () => {
    const f = await deviceIssue({ planMode: true });
    await devicePlan(f);
    unseenAnswer(f.dispatcher, f.sessionId);
    await waitFor(() => versions(f, f.sessionId)[0]!.endedAs === 'closed', 'the version closed');
    expect(getRequest(f.s.runtime.db, f.sessionId, PLAN_REQUEST_ID)).toMatchObject({ state: 'answered' });
  });
});

describe('the request of a plan reads as it did on the old path', () => {
  type Destination = 'review' | 'revise' | 'execute' | 'superseded' | 'answered unseen' | 'delete version' | 'delete plan';
  const destinations: Destination[] = [
    'review',
    'revise',
    'execute',
    'superseded',
    'answered unseen',
    'delete version',
    'delete plan',
  ];
  const deleting = (destination: Destination) => destination === 'delete version' || destination === 'delete plan';

  /** The session stopped with a second plan on: the first version is deleted, or the whole plan. */
  async function remove(s: DeviceIssue['s'], issueId: string, destination: Destination): Promise<void> {
    const itemId = (await getIssueItems(s, issueId))[0].id;
    const path = destination === 'delete version' ? versionPath(issueId, itemId, 1) : `/api/issues/${issueId}/items/${itemId}`;
    expect((await s.api.delete(path)).status).toBe(200);
  }

  /** What the old path read for each (recorded with it before B9 deleted it). */
  const OLD: Record<Destination, { state: string; version: boolean; detached: boolean }> = {
    review: { state: 'pending', version: true, detached: false },
    revise: { state: 'answered', version: true, detached: false },
    execute: { state: 'answered', version: true, detached: false },
    superseded: { state: 'pending', version: true, detached: false },
    'answered unseen': { state: 'answered', version: true, detached: false },
    'delete version': { state: 'cancelled', version: false, detached: true },
    'delete plan': { state: 'cancelled', version: false, detached: true },
  };

  async function newPath(destination: Destination) {
    const f = await deviceIssue({ planMode: true });
    await devicePlan(f);
    if (destination === 'revise' || destination === 'execute') decide(f, PLAN_REQUEST_ID, destination);
    if (destination === 'superseded') await devicePlan(f, 'req_two', 'toolu_two');
    if (destination === 'answered unseen') {
      unseenAnswer(f.dispatcher, f.sessionId);
      await waitFor(() => versions(f, f.sessionId)[0]!.endedAs === 'closed', 'the version closed');
    }
    if (deleting(destination)) {
      await devicePlan(f, 'req_two', 'toolu_two');
      f.dispatcher.emit('event.session.ended.stopped', { sessionId: f.sessionId });
      // Not asked for by the device: its process is gone (lost), the plans it held wait on, detached.
      await waitFor(() => factsOf(f.s.runtime.db, requireSession(f.s.runtime.db, f.sessionId)).status !== 'running', 'the process gone');
      await settledEvents(f.s);
      await remove(f.s, f.issueId, destination);
    }
    return shape(getRequest(f.s.runtime.db, f.sessionId, PLAN_REQUEST_ID));
  }

  for (const destination of destinations)
    it(destination, async () => {
      expect(await newPath(destination)).toEqual({ kind: 'request', request: 'plan', native: true, ...OLD[destination] });
    });
});

describe("the Reporter's plan", () => {
  const PLAN_PATH = '/Users/me/Code/demo/tmp/plan.md';

  /** Applies a report with a plan for the device's session, as the Reporter does: its side session, then the report. */
  function reportPlan(f: DeviceIssue, text: string): void {
    const db = f.s.runtime.db;
    db.transaction((tx) => {
      const subject = requireSession(tx, f.sessionId);
      const side = tx
        .insert(sessions)
        .values({
          id: newId('ses'),
          issueId: subject.issueId,
          deviceId: subject.deviceId,
          cwd: subject.cwd,
          prompt: '',
          planMode: false,
          name: 'reporter',
          role: 'side',
          source: 'report',
          subjectSessionId: subject.id,
          status: 'ended',
          createdAt: at,
          updatedAt: at,
        })
        .returning()
        .get();
      tx.update(sessions)
        .set({ reporterSessionId: side.id, reportStatus: 'reporting', reportTurn: 0 })
        .where(eq(sessions.id, subject.id))
        .run();
      const bytes = Buffer.from(text);
      const input = {
        development: 'none',
        verification: 'none',
        conclusion: 'plan 写好了，请审阅',
        plan: {
          path: PLAN_PATH,
          name: 'plan.md',
          bytes,
          size: bytes.length,
          sha256: createHash('sha256').update(bytes).digest('hex'),
          modifiedAt: null,
        },
      };
      const staged = stageReport(tx, side, input as never, at);
      applyReport(tx, requireSession(tx, subject.id), staged, at, f.s.runtime.agentSessions.sessions);
    });
  }

  const planActivity = (f: DeviceIssue) =>
    f.s.runtime.db
      .select()
      .from(issueRunActivities)
      .where(and(eq(issueRunActivities.issueId, f.issueId), eq(issueRunActivities.kind, 'plan_version')))
      .get();

  it('its activity first, readable with the device away; the item number once the request event came', async () => {
    const f = await deviceIssue();
    await f.dispatcher.close();
    reportPlan(f, '# 计划\n\n第一步');
    const activity = planActivity(f)!;
    expect(activity).toMatchObject({ sessionId: f.sessionId, sessionItemId: null });
    expect(listActivities(f.s.runtime.db, f.issueId).some((a) => a.kind === 'plan_version')).toBe(true);
    const [version] = versions(f, f.sessionId);
    expect(version).toMatchObject({ requestId: expect.stringMatching(/^plan_report_/), content: '# 计划\n\n第一步' });
    await f.s.connectDispatcher({ prepare: (d) => d.replyWith('repo.status', 'result.repo.status') });
    await waitFor(() => planActivity(f)?.sessionItemId != null, 'the item number on the activity');
    const view = getRequest(f.s.runtime.db, f.sessionId, version!.requestId!);
    expect(view).toMatchObject({ id: planActivity(f)!.sessionItemId, state: 'pending', issueItemVersionId: version!.id });
    expect(f.s.runtime.db.select().from(issueRunActivities).where(eq(issueRunActivities.kind, 'plan_version')).all()).toHaveLength(1);
  });

  it('deleted while it waits: it reads cancelled, and the session waits for it no more', async () => {
    const f = await deviceIssue();
    reportPlan(f, '# 一');
    await waitFor(() => planActivity(f)?.sessionItemId != null, 'the first plan on the timeline');
    const [one] = versions(f, f.sessionId);
    f.s.runtime.db.transaction((tx) => removePlan(tx, f.issueId, one!.issueItemId, at));
    expect(getRequest(f.s.runtime.db, f.sessionId, one!.requestId!)).toMatchObject({ state: 'cancelled', issueItemVersionId: null });
    // The device's timeline still has it pending: the session waits for it no more all the same.
    expect(sessionView(f.s.runtime.db, requireSession(f.s.runtime.db, f.sessionId)).waitingForUser).toBeNull();
  });
});

describe('deleting a plan on the device', () => {
  it('a version deleted: its request reads cancelled when it still waited, answered when it was answered', async () => {
    const f = await deviceIssue({ planMode: true });
    await devicePlan(f);
    unseenAnswer(f.dispatcher, f.sessionId);
    await waitFor(() => versions(f, f.sessionId)[0]!.endedAs === 'closed', 'the first answered');
    await devicePlan(f, 'req_two', 'toolu_two');
    const [one] = versions(f, f.sessionId);
    f.s.runtime.db.transaction((tx) =>
      removePlanVersion(tx, { issueId: f.issueId, itemId: one!.issueItemId, version: 1 } as never, at),
    );
    expect(getRequest(f.s.runtime.db, f.sessionId, PLAN_REQUEST_ID)).toMatchObject({
      state: 'answered',
      issueItemVersionId: null,
    });
    expect(
      f.s.runtime.db.select().from(removedPlanRequests).where(eq(removedPlanRequests.sessionId, f.sessionId)).all(),
    ).toEqual([{ sessionId: f.sessionId, requestId: PLAN_REQUEST_ID, removedAt: at }]);
  });
});

describe('a session deleted after its plan was', () => {
  it('takes its removal marks with it', async () => {
    const s = await startTestServer();
    const { dispatcher, sessionId, issue } = await startSession(s, { planMode: true });
    emitPlan(dispatcher, sessionId);
    await dispatcher.waitForAck(sessionId, 2);
    dispatcher.emit('event.session.ended.stopped', { sessionId });
    await dispatcher.waitForAck(sessionId, 3);
    const itemId = (await getIssueItems(s, issue.id))[0].id;
    expect((await s.api.delete(`/api/issues/${issue.id}/items/${itemId}`)).status).toBe(200);
    const marks = () =>
      s.runtime.db.select().from(removedPlanRequests).where(eq(removedPlanRequests.sessionId, sessionId)).all();
    expect(marks()).toHaveLength(1);
    expect((await s.api.delete(`/api/issues/${issue.id}/sessions`)).status).toBe(200);
    expect(marks()).toEqual([]);
  });
});
