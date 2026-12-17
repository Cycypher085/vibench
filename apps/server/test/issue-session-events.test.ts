// 第 6 期 6BC·B4a: what an Issue does on the events of its session on the device (domain/issue-sessions/events.ts,
// kb/plans/2026-12-07-runtime-layering/issue-on-sessions.md「事件到业务反应的对应」). The sessions are opened as the
// new path will (test/support/device-issue.ts); the events come from the fake device or are put in the replica's
// outbox as the device would have (inject).
import { asReplicaItems, asReplicaSessions, asReplicaSync, type SessionsEvent } from '@vibench/sessions';
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from '@vibench/test-kit';
import { listActivities } from '../src/domain/issue-views/activities.ts';
import { issueRevisions, issueRuns, issues, kanbanPlacements, sessions } from '../src/db/schema.ts';
import { IssueSessionEvents } from '../src/domain/issue-sessions/events.ts';
import { factsOf } from '../src/domain/issue-sessions/facts.ts';
import { SESSION_GONE_TEXT } from '../src/domain/issue-sessions/reactions/recovery-failed.ts';
import { sessionView } from '../src/domain/queries.ts';
import { consoleLogger } from '../src/logger.ts';
import { changeEvents } from '../src/domain/issue-sessions/push.ts';
import { getItem, listItems } from '../src/domain/issue-sessions/items.ts';
import { settleWithin } from '../src/domain/issue-sessions/wait.ts';
import {
  type DeviceIssue,
  deviceIssue,
  inject,
  openEvents,
  openIssueSession,
  settledEvents,
} from './support/device-issue.ts';
import { type TestServer, waitFor } from './support/harness.ts';

function issueOf(s: TestServer, issueId: string) {
  const row = s.runtime.db.select().from(issues)
    .innerJoin(issueRuns, eq(issueRuns.issueId, issues.id))
    .innerJoin(kanbanPlacements, eq(kanbanPlacements.issueId, issues.id))
    .innerJoin(issueRevisions, eq(issueRevisions.issueId, issues.id))
    .where(eq(issues.id, issueId)).get()!;
  const { issueId: id, ...run } = row.issue_runs;
  return {
    ...row.issues, ...run, id, categoryId: row.kanban_placements.categoryId, updatedAt: row.issue_revisions.revision,
  };
}

const activitiesOf = (s: TestServer, issueId: string, kind?: string) =>
  listActivities(s.runtime.db, issueId).filter(row => !kind || row.kind === kind);

const at = (s: TestServer) => s.clock.now().toISOString();

/** What the issue is, its activities and its sessions' rows: what no event handed over twice may change. */
function business(s: TestServer, issueId: string) {
  return {
    issue: issueOf(s, issueId),
    activities: activitiesOf(s, issueId),
    sessions: s.runtime.db.select().from(sessions).where(eq(sessions.issueId, issueId)).all(),
  };
}

/** The device's session settles: the package's settle time passes and its tick runs. */
async function settle(f: DeviceIssue): Promise<void> {
  // The first tick finds it quiet and sets when it settles; the one after the settle time settles it.
  for (const ms of [0, 60_000]) {
    f.s.clock.advance(ms);
    f.dispatcher.tick(f.s.clock.now());
    await settledEvents(f.s);
  }
}

const NO_END = {
  runSeq: 1,
  at: '',
  wasWorking: false,
  backgroundTasks: 0,
  stopRequested: false,
  failed: [],
  queued: [],
  handed: [],
  inHistory: [],
};

describe('started', () => {
  it('the issue runs again with its error cleared, and a session that writes code takes the main branch back', async () => {
    const { s, issueId, sessionId } = await deviceIssue({ released: true, status: 'error' });
    expect(issueOf(s, issueId)).toMatchObject({ status: 'running', errorText: null, mainReleasedAt: null });
    expect(activitiesOf(s, issueId, 'main_reclaimed')).toHaveLength(1);
    expect(openEvents(s, sessionId)).toEqual([]);
  });

  it('a start to compact leaves a pending_acceptance issue as it is, and the main branch let go (B-7)', async () => {
    const { s, issueId, sessionId } = await deviceIssue();
    const released = at(s);
    s.runtime.db
      .update(issueRuns)
      .set({ status: 'pending_acceptance', mainReleasedAt: released })
      .where(eq(issueRuns.issueId, issueId))
      .run();
    await inject(s, sessionId, 'started', { at: released, runSeq: 2, agentSessionId: 'agent-1', compact: true });
    expect(issueOf(s, issueId)).toMatchObject({ status: 'pending_acceptance', mainReleasedAt: released });
    expect(activitiesOf(s, issueId, 'main_reclaimed')).toHaveLength(0);
    await inject(s, sessionId, 'recovered', { at: released, runSeq: 3, endRunSeq: 2, lostTasks: 0, compact: true });
    expect(issueOf(s, issueId)).toMatchObject({ status: 'pending_acceptance', mainReleasedAt: released });
    expect(activitiesOf(s, issueId, 'session_started')).toHaveLength(0);
  });
});

describe('start_failed', () => {
  it("the issue's error with the device's raw text", async () => {
    const { s, issueId, sessionId } = await deviceIssue();
    await inject(s, sessionId, 'start_failed', {
      at: at(s),
      runSeq: 1,
      error: { code: 'spawn_failed', message: 'could not start', detail: 'claude: not found' },
      failed: [],
    });
    expect(issueOf(s, issueId)).toMatchObject({
      status: 'error',
      errorText: 'claude: not found',
      attentionReason: 'error',
    });
    expect(activitiesOf(s, issueId, 'error').map((a) => a.data)).toEqual([{ text: 'claude: not found' }]);
  });

  it('the process went before it said it started (C-7): a failed start all the same', async () => {
    const { s, issueId, sessionId } = await deviceIssue();
    await inject(s, sessionId, 'start_failed', {
      at: at(s),
      runSeq: 1,
      error: { nativeReason: 'exited', exitCode: 0 },
      failed: [],
    });
    expect(issueOf(s, issueId)).toMatchObject({ status: 'error', attentionReason: 'error' });
    expect(issueOf(s, issueId).errorText).toBe('Agent 进程在启动完成之前退出了');
  });
});

describe('turn_ended and settled', () => {
  it("a turn that failed: the error is the issue's, with the turn's text", async () => {
    const f = await deviceIssue();
    f.dispatcher.emit('event.session.message.result-error', { sessionId: f.sessionId });
    await waitFor(() => issueOf(f.s, f.issueId).status === 'error', 'the issue in error');
    expect(issueOf(f.s, f.issueId)).toMatchObject({
      errorText: 'Not logged in · Please run /login',
      attentionReason: 'error',
    });
    expect(activitiesOf(f.s, f.issueId, 'error')).toHaveLength(1);
  });

  it("a completed turn records the reply; once settled the issue waits with the turn's end", async () => {
    const f = await deviceIssue();
    f.dispatcher.emitMessage(f.sessionId, {
      type: 'assistant',
      parent_tool_use_id: null,
      message: { role: 'assistant', content: [{ type: 'text', text: '做完了' }] },
    });
    f.dispatcher.emit('event.session.message.result', { sessionId: f.sessionId });
    await waitFor(() => activitiesOf(f.s, f.issueId, 'agent_reply').length === 1, 'the reply recorded');
    expect(activitiesOf(f.s, f.issueId, 'agent_reply')[0]!.data).toEqual({ excerpt: '做完了', length: 3 });
    expect(issueOf(f.s, f.issueId).attentionReason).toBeNull();
    await settle(f);
    expect(issueOf(f.s, f.issueId).attentionReason).toBe('turn_end');
  });

  const compactTurn = (outcome: 'completed' | 'interrupted' | 'error' | 'usage_limit') => ({
    at: '',
    turn: 1,
    inputs: [],
    inferred: [],
    unattributed: [],
    outcome,
    error: outcome === 'error' ? '压缩失败' : outcome === 'usage_limit' ? '额度用完了' : null,
    reply: '',
    hasReply: false,
    contextUsage: null,
    backgroundTasks: 0,
    git: null,
    compact: true,
  });

  for (const outcome of ['completed', 'interrupted'] as const)
    it(`a compaction's ${outcome} turn records nothing, raises nothing, and its settled begins no report`, async () => {
      const f = await deviceIssue();
      const before = activitiesOf(f.s, f.issueId).length;
      await inject(f.s, f.sessionId, 'turn_ended', compactTurn(outcome));
      expect(activitiesOf(f.s, f.issueId)).toHaveLength(before);
      expect(issueOf(f.s, f.issueId).attentionReason).toBeNull();
      await inject(f.s, f.sessionId, 'settled', { at: at(f.s), busySeq: 1, busySince: at(f.s), cause: 'turn_end' });
      expect(issueOf(f.s, f.issueId).attentionReason).toBeNull();
      expect(f.s.runtime.db.select().from(sessions).where(eq(sessions.id, f.sessionId)).get()!.reportStatus).toBeNull();
    });

  it("a compaction's turn that failed or ran out of usage is a turn like any", async () => {
    const f = await deviceIssue();
    await inject(f.s, f.sessionId, 'turn_ended', compactTurn('error'));
    expect(issueOf(f.s, f.issueId)).toMatchObject({ status: 'error', errorText: '压缩失败', attentionReason: 'error' });
    const g = await deviceIssue({}, f);
    await inject(g.s, g.sessionId, 'turn_ended', compactTurn('usage_limit'));
    expect(issueOf(g.s, g.issueId)).toMatchObject({
      status: 'usage_limited',
      errorText: '额度用完了',
      attentionReason: 'usage_limit',
    });
  });

  it('an interrupted turn: the issue waits with it, unless an input came after it', async () => {
    const f = await deviceIssue();
    const turn = { ...compactTurn('interrupted'), compact: false };
    await inject(f.s, f.sessionId, 'turn_ended', turn);
    expect(issueOf(f.s, f.issueId).attentionReason).toBe('interrupted');
    const g = await deviceIssue({}, f);
    g.s.runtime.db.transaction((tx) => g.s.runtime.agentSessions.sessions.send(tx, g.sessionId, '接着做'));
    await inject(g.s, g.sessionId, 'turn_ended', turn);
    expect(issueOf(g.s, g.issueId).attentionReason).toBeNull();
  });
});

describe('input_delivered', () => {
  it("an input that reached the agent ends the issue's error and the attention it answers", async () => {
    const f = await deviceIssue();
    await inject(f.s, f.sessionId, 'start_failed', { at: at(f.s), runSeq: 1, error: { message: '坏了' }, failed: [] });
    expect(issueOf(f.s, f.issueId)).toMatchObject({ status: 'error', attentionReason: 'error' });
    f.s.runtime.db.transaction((tx) => f.s.runtime.agentSessions.sessions.send(tx, f.sessionId, '再试一次'));
    await waitFor(() => issueOf(f.s, f.issueId).status === 'running', 'the issue running again');
    expect(issueOf(f.s, f.issueId)).toMatchObject({ errorText: null, attentionReason: null });
  });
});

describe('ended', () => {
  it("failed: the issue's error", async () => {
    const f = await deviceIssue();
    await inject(f.s, f.sessionId, 'ended', {
      at: at(f.s),
      runSeq: 1,
      reason: 'failed',
      error: { nativeReason: 'failed', message: 'boom', detail: 'claude crashed' },
      lastEnd: NO_END,
    });
    expect(issueOf(f.s, f.issueId)).toMatchObject({
      status: 'error',
      errorText: 'claude crashed',
      attentionReason: 'error',
    });
  });

  it("exited by itself with nothing to do: the issue waits with the turn's end; at work it does not (the device recovers it)", async () => {
    const f = await deviceIssue();
    const exited = { at: at(f.s), runSeq: 1, reason: 'lost' as const, error: { nativeReason: 'exited' } };
    await inject(f.s, f.sessionId, 'ended', { ...exited, lastEnd: { ...NO_END, wasWorking: true } });
    expect(issueOf(f.s, f.issueId).attentionReason).toBeNull();
    await inject(f.s, f.sessionId, 'ended', { ...exited, lastEnd: NO_END });
    expect(issueOf(f.s, f.issueId).attentionReason).toBe('turn_end');
  });

  it("halted by Claude's pause: the interruption's line, no resume_needed (it comes back by itself)", async () => {
    const f = await deviceIssue();
    await inject(f.s, f.sessionId, 'ended', {
      at: at(f.s),
      runSeq: 1,
      reason: 'halted',
      error: { nativeReason: 'halted' },
      lastEnd: NO_END,
    });
    expect(activitiesOf(f.s, f.issueId, 'session_interrupted')).toHaveLength(1);
    expect(issueOf(f.s, f.issueId)).toMatchObject({ status: 'running', attentionReason: null });
  });
});

describe('recovered', () => {
  // Only a recovery with its own words is the server's resume (cf81f49f): one the user's input brought back is theirs,
  // whose command wrote its record.
  it('the line that it came back by itself; resume_needed is over', async () => {
    const f = await deviceIssue();
    f.s.runtime.db.update(issueRuns).set({ attentionReason: 'resume_needed' }).where(eq(issueRuns.issueId, f.issueId)).run();
    await inject(f.s, f.sessionId, 'recovered', { at: at(f.s), runSeq: 2, endRunSeq: 1, lostTasks: 0, continued: true });
    expect(activitiesOf(f.s, f.issueId, 'session_started').map((a) => a.data)).toEqual([
      { name: '开发', trigger: 'auto_resume', agent: 'claude', model: null, effort: null, continued: true },
    ]);
    expect(issueOf(f.s, f.issueId).attentionReason).toBeNull();
  });

  it("brought back by the user's input: no line of its own; resume_needed is over", async () => {
    const f = await deviceIssue();
    f.s.runtime.db.update(issueRuns).set({ attentionReason: 'resume_needed' }).where(eq(issueRuns.issueId, f.issueId)).run();
    await inject(f.s, f.sessionId, 'recovered', { at: at(f.s), runSeq: 2, endRunSeq: 1, lostTasks: 0 });
    expect(activitiesOf(f.s, f.issueId, 'session_started')).toEqual([]);
    expect(issueOf(f.s, f.issueId).attentionReason).toBeNull();
  });
});

describe('recovery_failed', () => {
  async function interrupted(f: DeviceIssue) {
    await inject(f.s, f.sessionId, 'ended', {
      at: at(f.s),
      runSeq: 1,
      reason: 'lost',
      error: { nativeReason: 'lost' },
      lastEnd: NO_END,
    });
  }

  it("retryable: resume_needed with the reason, and the interruption's line says it", async () => {
    const f = await deviceIssue();
    await interrupted(f);
    await inject(f.s, f.sessionId, 'recovery_failed', {
      at: at(f.s),
      endRunSeq: 1,
      reason: 'resumed_recently',
      retryable: true,
      error: null,
      inputs: [],
    });
    expect(issueOf(f.s, f.issueId)).toMatchObject({
      status: 'running',
      attentionReason: 'resume_needed',
      attentionNote: 'recently_resumed',
    });
    expect(activitiesOf(f.s, f.issueId, 'session_interrupted').map((a) => a.data)).toEqual([
      { notResumed: 'recently_resumed' },
    ]);
  });

  it("not retryable, the start failed for good (path_not_found, C-1): the issue's error with the device's text; not read only", async () => {
    const f = await deviceIssue();
    await interrupted(f);
    await inject(f.s, f.sessionId, 'recovery_failed', {
      at: at(f.s),
      endRunSeq: 1,
      reason: 'start_failed',
      retryable: false,
      error: { code: 'path_not_found', message: 'cwd is gone' },
      inputs: [],
    });
    expect(issueOf(f.s, f.issueId)).toMatchObject({
      status: 'error',
      errorText: 'cwd is gone',
      attentionReason: 'error',
    });
    const row = f.s.runtime.db.select().from(sessions).where(eq(sessions.id, f.sessionId)).get()!;
    expect(factsOf(f.s.runtime.db, row).readOnly).toBeNull();
  });

  it("not retryable, the device has the session no more: the issue's error says so, the session is read only", async () => {
    const f = await deviceIssue();
    await interrupted(f);
    f.s.runtime.db.update(asReplicaSync).set({ dead: true }).where(eq(asReplicaSync.sessionId, f.sessionId)).run();
    await inject(f.s, f.sessionId, 'recovery_failed', {
      at: at(f.s),
      endRunSeq: 1,
      reason: 'start_failed',
      retryable: false,
      error: { code: 'session_lost', message: 'device lost it' },
      inputs: [],
    });
    expect(issueOf(f.s, f.issueId)).toMatchObject({
      status: 'error',
      errorText: SESSION_GONE_TEXT,
      attentionReason: 'error',
    });
    const row = f.s.runtime.db.select().from(sessions).where(eq(sessions.id, f.sessionId)).get()!;
    expect(factsOf(f.s.runtime.db, row).readOnly).toBe('dead');
  });

  it('an issue no longer running: keeps its status and clears stale question attention on permanent loss', async () => {
    const f = await deviceIssue();
    await interrupted(f);
    f.s.runtime.db
      .update(issueRuns)
      .set({ status: 'pending_acceptance', attentionReason: 'question', attentionSince: at(f.s) })
      .where(eq(issueRuns.issueId, f.issueId))
      .run();
    f.s.runtime.db.update(asReplicaSync).set({ dead: true }).where(eq(asReplicaSync.sessionId, f.sessionId)).run();
    for (const retryable of [true, false])
      await inject(f.s, f.sessionId, 'recovery_failed', {
        at: at(f.s),
        endRunSeq: 1,
        reason: 'start_failed',
        retryable,
        error: { code: 'path_not_found', message: 'cwd is gone' },
        inputs: [],
      });
    expect(issueOf(f.s, f.issueId)).toMatchObject({ status: 'pending_acceptance', attentionReason: null });
    expect(activitiesOf(f.s, f.issueId, 'error')).toHaveLength(1);
    expect(activitiesOf(f.s, f.issueId, 'session_interrupted').map((a) => a.data)).toEqual([
      { notResumed: 'path_not_found' },
    ]);
  });
});

describe('the events of an issue that ended, of an older session, of none', () => {
  it('an event later than the end of the issue adds history only', async () => {
    const f = await deviceIssue();
    f.s.runtime.db.update(issueRuns).set({ status: 'done' }).where(eq(issueRuns.issueId, f.issueId)).run();
    await inject(f.s, f.sessionId, 'start_failed', { at: at(f.s), runSeq: 1, error: { message: '坏了' }, failed: [] });
    expect(issueOf(f.s, f.issueId)).toMatchObject({ status: 'done', attentionReason: null, errorText: null });
    expect(activitiesOf(f.s, f.issueId, 'error')).toHaveLength(1);
  });

  it('an event of a session the server has no row of is consumed and does nothing', async () => {
    const f = await deviceIssue();
    f.s.runtime.db.transaction((tx) => {
      tx.update(sessions).set({ id: 'ses_gone' }).where(eq(sessions.id, f.sessionId)).run();
    });
    const before = activitiesOf(f.s, f.issueId).length;
    await inject(f.s, f.sessionId, 'start_failed', { at: at(f.s), runSeq: 1, error: { message: '坏了' }, failed: [] });
    expect(openEvents(f.s, f.sessionId)).toEqual([]);
    expect(activitiesOf(f.s, f.issueId)).toHaveLength(before);
  });
});

describe('the delivery of the events', () => {
  /** The server's own handler, replaced by one whose reactions throw for one issue while broken() says so. */
  function failingFor(s: TestServer, issueId: string, broken: () => boolean, now: () => Date) {
    const events = new IssueSessionEvents(
      s.runtime.db,
      s.runtime.agentSessions.sessions,
      {
        publish: () => {},
        ending: (id) => {
          if (id === issueId && broken()) throw new Error('broken');
          return false;
        },
      },
      now,
      { ...consoleLogger, error: () => {} },
    );
    events.start();
    return events;
  }

  it('a reaction that throws leaves its event; the other sessions go on; it is tried again after a pause', async () => {
    const f = await deviceIssue();
    const g = await deviceIssue({}, f);
    let broken = true;
    let now = Date.parse('2026-12-10T00:00:00.000Z');
    failingFor(
      f.s,
      f.issueId,
      () => broken,
      () => new Date(now),
    );
    const failure = { at: at(f.s), runSeq: 1, error: { message: '坏了' }, failed: [] };
    await inject(f.s, f.sessionId, 'start_failed', failure);
    await inject(g.s, g.sessionId, 'start_failed', failure);
    expect(openEvents(f.s, f.sessionId)).toEqual(['start_failed']);
    expect(issueOf(f.s, f.issueId).status).toBe('running');
    expect(openEvents(g.s, g.sessionId)).toEqual([]);
    expect(issueOf(g.s, g.issueId).status).toBe('error');
    broken = false;
    await settledEvents(f.s);
    expect(openEvents(f.s, f.sessionId)).toEqual(['start_failed']);
    now += 1_000;
    await settledEvents(f.s);
    expect(openEvents(f.s, f.sessionId)).toEqual([]);
    expect(issueOf(f.s, f.issueId).status).toBe('error');
  });

  it('every event handed over a second time changes nothing (第 2 张表)', async () => {
    const f = await deviceIssue({ released: true });
    const events = new IssueSessionEvents(
      f.s.runtime.db,
      f.s.runtime.agentSessions.sessions,
      { publish: () => {} },
      f.s.clock.now,
      consoleLogger,
    );
    const all: [SessionsEvent['kind'], Record<string, unknown>][] = [
      ['started', { at: at(f.s), runSeq: 1, agentSessionId: 'a' }],
      ['turn_ended', { ...TURN, outcome: 'error', error: 'x' }],
      ['turn_ended', { ...TURN, outcome: 'usage_limit', error: 'y' }],
      ['turn_ended', { ...TURN, outcome: 'interrupted' }],
      ['settled', { at: at(f.s), busySeq: 1, busySince: at(f.s), cause: 'turn_end' }],
      ['ended', { at: at(f.s), runSeq: 1, reason: 'released', error: null, lastEnd: NO_END }],
      ['recovered', { at: at(f.s), runSeq: 2, endRunSeq: 1, lostTasks: 0 }],
      [
        'recovery_failed',
        { at: at(f.s), endRunSeq: 1, reason: 'auto_resume_off', retryable: true, error: null, inputs: [] },
      ],
      ['start_failed', { at: at(f.s), runSeq: 1, error: { message: 'z' }, failed: [] }],
      ['input_delivered', { at: at(f.s), input: 'none' }],
      ['request_closed', { at: at(f.s), request: 'r', state: 'answered', reason: 'answered', input: null }],
    ];
    for (const [kind, payload] of all) {
      const id = await inject(f.s, f.sessionId, kind as never, payload as never);
      const before = business(f.s, f.issueId);
      events.handle({ ...payload, id, sessionId: f.sessionId, owner: 'issue', kind } as SessionsEvent);
      expect(business(f.s, f.issueId)).toEqual(before);
    }
  });
});

const TURN = {
  at: '',
  turn: 1,
  inputs: [],
  inferred: [],
  unattributed: [],
  outcome: 'completed',
  error: null,
  reply: '',
  hasReply: false,
  contextUsage: null,
  backgroundTasks: 0,
  git: null,
  compact: false,
};

describe("the session's own row says nothing of what it does", () => {
  it('scrambled state columns on sessions change neither its view nor what its events do', async () => {
    const f = await deviceIssue();
    const g = await deviceIssue({}, f);
    const db = f.s.runtime.db;
    const row = (id: string) => db.select().from(sessions).where(eq(sessions.id, id)).get()!;
    const before = sessionView(db, row(f.sessionId));
    db.update(sessions)
      .set({
        status: 'failed',
        turnActive: true,
        backgroundTasks: 7,
        interruptPending: true,
        autoResume: 'continue',
        lastSeq: 999,
        turnCount: 42,
        endReason: 'halted',
        errorMessage: 'nonsense',
        agentSessionId: 'nonsense',
        compaction: { since: at(f.s), reply: null },
      })
      .where(eq(sessions.id, f.sessionId))
      .run();
    const after = sessionView(db, row(f.sessionId));
    expect({ ...after, updatedAt: '' }).toEqual({ ...before, updatedAt: '' });
    for (const d of [f, g])
      await inject(d.s, d.sessionId, 'turn_ended', { ...TURN, outcome: 'error', error: '同一个错' });
    const strip = (id: string) => ({
      ...issueOf(f.s, id),
      id: '',
      number: 0,
      createdAt: '',
      updatedAt: '',
      attentionSince: '',
      attentionActivityId: '',
      attentionPushedSince: '',
      taskBranch: '',
    });
    expect(strip(f.issueId)).toMatchObject({ status: 'error', errorText: '同一个错', attentionReason: 'error' });
    expect({ ...strip(f.issueId), projectId: '' }).toEqual({ ...strip(g.issueId), projectId: '' });
  });
});

describe('facts of a session on the device', () => {
  it('a session the device has not pushed yet is starting', async () => {
    const f = await deviceIssue();
    const id = openIssueSession(f.s, f.issueId);
    const db = f.s.runtime.db;
    db.delete(asReplicaSessions).where(eq(asReplicaSessions.id, id)).run();
    const row = db.select().from(sessions).where(eq(sessions.id, id)).get()!;
    expect(factsOf(db, row)).toMatchObject({ status: 'starting', readOnly: null, agentSessionId: null });
  });

  it('the end reasons read as the old statuses', async () => {
    const f = await deviceIssue();
    const db = f.s.runtime.db;
    const cases: [string, string | undefined, string, string][] = [
      ['failed', 'failed', 'failed', 'failed'],
      ['stopped', 'stopped', 'ended', 'stopped'],
      ['lost', 'exited', 'ended', 'exited'],
      ['lost', 'shutdown', 'interrupted', 'shutdown'],
      ['lost', undefined, 'interrupted', 'lost'],
      ['halted', 'halted', 'interrupted', 'halted'],
      ['released', 'stopped', 'interrupted', 'stopped'],
    ];
    const row = db.select().from(sessions).where(eq(sessions.id, f.sessionId)).get()!;
    for (const [endReason, nativeReason, status, oldReason] of cases) {
      db.update(asReplicaSessions)
        .set({ status: 'ended', endReason: endReason as never, error: nativeReason ? { nativeReason } : null })
        .where(eq(asReplicaSessions.id, f.sessionId))
        .run();
      expect([endReason, nativeReason, factsOf(db, row).status, factsOf(db, row).endReason]).toEqual([
        endReason,
        nativeReason,
        status,
        oldReason,
      ]);
    }
  });

  it('updatedAt is the later of the business row and the replica row (决定 19)', async () => {
    const f = await deviceIssue();
    const db = f.s.runtime.db;
    db.update(asReplicaSessions)
      .set({ updatedAt: '2099-01-01T00:00:00.000Z' })
      .where(eq(asReplicaSessions.id, f.sessionId))
      .run();
    const row = db.select().from(sessions).where(eq(sessions.id, f.sessionId)).get()!;
    expect(factsOf(db, row).updatedAt).toBe('2099-01-01T00:00:00.000Z');
    db.update(asReplicaSessions)
      .set({ updatedAt: '2000-01-01T00:00:00.000Z' })
      .where(eq(asReplicaSessions.id, f.sessionId))
      .run();
    expect(factsOf(db, row).updatedAt).toBe(row.updatedAt);
  });
});


describe('questions', () => {
  it('a question that blocks: its activity, and the issue waits with it; withdrawn, the attention goes', async () => {
    const f = await deviceIssue();
    f.dispatcher.emit('event.session.request.question', { sessionId: f.sessionId });
    await waitFor(() => issueOf(f.s, f.issueId).attentionReason === 'question', 'the issue waiting with the question');
    expect(activitiesOf(f.s, f.issueId, 'question').map((a) => a.data)).toEqual([{ requestId: 'req_01', count: 1 }]);
    f.dispatcher.emit('event.session.request_cancelled', { sessionId: f.sessionId });
    await waitFor(() => issueOf(f.s, f.issueId).attentionReason === null, 'the attention gone with the question');
  });
});

describe('the timeline of a session on the device', () => {
  it("reads from the replica, a message's delivery and origin as session_items has them", async () => {
    const f = await deviceIssue();
    f.s.runtime.db.transaction((tx) => f.s.runtime.agentSessions.sessions.send(tx, f.sessionId, '答案', { origin: 'question_answer' }));
    await waitFor(
      () =>
        f.s.runtime.db
          .select()
          .from(asReplicaItems)
          .where(eq(asReplicaItems.sessionId, f.sessionId))
          .all()
          .some((item) => item.delivery === 'delivered'),
      'the message delivered on the replica',
    );
    const page = listItems(f.s.runtime.db, f.sessionId, { limit: 10 });
    const message = page.items.find((item) => item.kind === 'user_message')!;
    expect(message).toMatchObject({ text: '答案', delivery: 'delivered', origin: 'question_answer', issueItemVersionId: null });
    expect(getItem(f.s.runtime.db, f.sessionId, message.id)).toMatchObject({ text: '答案', delivery: 'delivered' });
    // The column says, not data's own: a message on its way is pending.
    f.s.runtime.db.update(asReplicaItems).set({ delivery: 'sending' }).where(eq(asReplicaItems.id, message.id)).run();
    expect(getItem(f.s.runtime.db, f.sessionId, message.id)).toMatchObject({ delivery: 'pending' });
  });

  it('a change of the package is pushed as the item and the session', async () => {
    const f = await deviceIssue();
    const items = f.s.runtime.db.select().from(asReplicaItems).where(eq(asReplicaItems.sessionId, f.sessionId)).all();
    const events = changeEvents(f.s.runtime.db, {
      sessionId: f.sessionId,
      owner: 'issue',
      created: [items[0]!.id],
      updated: [],
      session: true,
    });
    expect(events.map((event) => event.type)).toEqual(['session.item.created', 'session.updated']);
    expect(changeEvents(f.s.runtime.db, { sessionId: 'ses_none', owner: 'issue', created: [], updated: [], session: true })).toEqual([]);
  });
});

describe('settleWithin', () => {
  function fakeTimers() {
    let now = 0;
    const due: { at: number; fn: () => void; id: number }[] = [];
    let next = 0;
    return {
      timers: {
        setTimeout: (fn: () => void, ms: number) => {
          const id = ++next;
          due.push({ at: now + ms, fn, id });
          return id;
        },
        clearTimeout: (id: unknown) => {
          const index = due.findIndex((timer) => timer.id === id);
          if (index >= 0) due.splice(index, 1);
        },
      },
      advance(ms: number) {
        now += ms;
        for (;;) {
          due.sort((a, b) => a.at - b.at);
          const first = due[0];
          if (!first || first.at > now) return;
          due.shift();
          first.fn();
        }
      },
      pending: () => due.length,
    };
  }

  function changes() {
    const listeners = new Set<(change: { sessionId: string }) => void>();
    return {
      api: { onChange: (fn: (change: never) => void) => (listeners.add(fn as never), () => listeners.delete(fn as never)) },
      change: (sessionId: string) => listeners.forEach((fn) => fn({ sessionId })),
      count: () => listeners.size,
    };
  }

  it('事件提交后没有新的副本变化，假时钟不走也能读到启动失败', async () => {
    const { s, issueId, sessionId } = await deviceIssue();
    const clock = fakeTimers();
    const result = settleWithin(
      s.runtime.agentSessions.sessions,
      sessionId,
      () => issueOf(s, issueId).errorText ?? undefined,
      { timeoutMs: 1000, timers: clock.timers },
    );
    await inject(s, sessionId, 'start_failed', {
      at: at(s),
      runSeq: 1,
      error: { code: 'spawn_failed', message: 'could not start', detail: 'claude: not found' },
      failed: [],
    });
    expect(clock.pending()).toBe(0);
    expect(await result).toBe('claude: not found');
  });

  it('the result at once, after a change of the session, after a poll, or none at the time limit', async () => {
    const clock = fakeTimers();
    const sessions = changes();
    expect(await settleWithin(sessions.api as never, 's', () => 'now', { timeoutMs: 1000, timers: clock.timers })).toBe('now');
    expect(clock.pending()).toBe(0);

    let result: string | undefined;
    const changed = settleWithin(sessions.api as never, 's', () => result, { timeoutMs: 1000, timers: clock.timers });
    result = 'changed';
    sessions.change('other');
    sessions.change('s');
    expect(await changed).toBe('changed');
    expect(sessions.count()).toBe(0);

    let polled: string | undefined;
    const poll = settleWithin(sessions.api as never, 's', () => polled, { timeoutMs: 1000, pollMs: 100, timers: clock.timers });
    clock.advance(100);
    clock.advance(100);
    polled = 'polled';
    clock.advance(100);
    expect(await poll).toBe('polled');

    const late = settleWithin(sessions.api as never, 's', () => undefined, { timeoutMs: 1000, pollMs: 100, timers: clock.timers });
    clock.advance(999);
    clock.advance(1);
    expect(await late).toBeUndefined();
    expect(clock.pending()).toBe(0);
    expect(sessions.count()).toBe(0);
  });
});
