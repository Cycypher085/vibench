import { describe, expect, it } from '@vibench/test-kit';
import { and, eq } from 'drizzle-orm';
import { SessionsError } from '../src/host.ts';
import { asApplied } from '../src/device/schema.ts';
import { claude, type NativeEvent } from '../src/testing.ts';
import { eventsOf, running as flowRunning, turn } from './support/flow.ts';
import { AUTO, DEVICE, openSession, rig, sendInput, type Rig } from './support/host.ts';
import { answer, askSession, ofKind, reply, request, requestOf } from './support/requests.ts';
import { deviceRows, started, world } from './support/device.ts';

// A manual compaction (issue-on-sessions.md 问题 2「压缩」, step A4a): the device writes its lines, the turn_ended of
// its turn says compact, inputs are refused while it lasts, an ended session is brought back for it, and a process lost
// during it does not come back by itself.

// Compactions and the lines the server wrote before are an Issue's session's (policy.statusItems, status-items.test.ts).
const running = (r: Rig, options: Parameters<typeof flowRunning>[1] = {}) =>
  flowRunning(r, { ...options, policy: { statusItems: true, ...options.policy } });

const message = (body: Record<string, unknown>): NativeEvent => ({
  name: 'session.message',
  payload: { message: body },
});
const compacting = message({ type: 'system', subtype: 'status', status: 'compacting' });
const boundary = (trigger = 'manual') =>
  message({
    type: 'system',
    subtype: 'compact_boundary',
    compact_metadata: { trigger, pre_tokens: 9000, post_tokens: 900 },
  });
const summary = message({ type: 'user', isSynthetic: true, message: { role: 'user', content: 'the summary' } });

function compact(r: Rig, id: string): void {
  r.db.transaction((tx) => r.sessions.compact(tx, id));
}

function lines(r: Rig, id: string) {
  return r.sessions.items(id, { limit: 500 }).items as Record<string, unknown>[];
}
const ofLine = (r: Rig, id: string, kind: string) => lines(r, id).filter((item) => item.kind === kind);

/** A session past one turn, settled, then compacting with its command taken. */
async function compactingSession(options: Parameters<typeof running>[1] = {}): Promise<{ r: Rig; id: string }> {
  const r = await rig();
  const id = await running(r, options);
  await turn(r, id, 'one');
  await r.tick(5_000);
  compact(r, id);
  await r.settle();
  return { r, id };
}

function codeOf(run: () => unknown): string | undefined {
  try {
    run();
  } catch (error) {
    if (error instanceof SessionsError) return error.code;
    throw error;
  }
  return undefined;
}

describe('the compaction turn', () => {
  it('completes: its line done with the summary, turn_ended says compact, compacting is over', async () => {
    const { r, id } = await compactingSession();
    expect(r.runner.of('compact', id)).toHaveLength(1);
    expect(r.sessions.get(id)).toMatchObject({ compacting: { since: expect.any(String) }, inTurn: true });
    r.runner.device(DEVICE).emitAll(id, [compacting, boundary(), summary, claude.result()]);
    await r.settle();
    expect(ofLine(r, id, 'compaction')).toMatchObject([{ state: 'done', trigger: 'manual', hasSummary: true }]);
    const [first, second] = eventsOf(r, 'turn_ended');
    expect(first).toMatchObject({ turn: 1, compact: false });
    expect(second).toMatchObject({ turn: 2, outcome: 'completed', compact: true });
    expect(r.sessions.get(id)?.compacting).toBeNull();
    // The compaction's turn is a stretch of work of its own (spec 开工前要核对 24 (b)): it settles, as Codex's does.
    await r.tick(5_000);
    expect(eventsOf(r, 'settled')).toHaveLength(2);
  });

  it('interrupted: the interrupt goes as in any turn; a compaction that completes after it counts as interrupted', async () => {
    const { r, id } = await compactingSession();
    r.runner.device(DEVICE).emit(id, compacting);
    await r.settle();
    expect(r.db.transaction((tx) => r.sessions.interrupt(tx, id))).toBe('turn');
    await r.settle();
    expect(r.runner.of('interrupt', id)).toHaveLength(1);
    r.runner.device(DEVICE).emit(id, claude.result());
    await r.settle();
    expect(eventsOf(r, 'turn_ended').at(-1)).toMatchObject({ outcome: 'interrupted', compact: true });
    expect(ofLine(r, id, 'compaction')).toMatchObject([{ state: 'failed', error: '压缩被打断' }]);
    expect(r.sessions.get(id)?.compacting).toBeNull();
  });

  it('an error: the turn errs, the compaction failed with its text', async () => {
    const { r, id } = await compactingSession();
    r.runner.device(DEVICE).emitAll(id, [compacting, claude.result({ end: 'error', errorText: 'API Error: 500' })]);
    await r.settle();
    expect(eventsOf(r, 'turn_ended').at(-1)).toMatchObject({ outcome: 'error', compact: true });
    expect(ofLine(r, id, 'compaction')).toMatchObject([{ state: 'failed', error: 'API Error: 500' }]);
    expect(r.sessions.get(id)?.compacting).toBeNull();
  });

  it('the usage limit: the turn hits it, compact still says which turn it was', async () => {
    const { r, id } = await compactingSession();
    r.runner.device(DEVICE).emitAll(id, [compacting, claude.result({ end: 'usage_limit' })]);
    await r.settle();
    expect(eventsOf(r, 'turn_ended').at(-1)).toMatchObject({ outcome: 'usage_limit', compact: true });
    expect(r.sessions.get(id)?.compacting).toBeNull();
  });

  it('no compaction result by the turn end: the line failed, the turn completed', async () => {
    const { r, id } = await compactingSession();
    r.runner.device(DEVICE).emitAll(id, [compacting, claude.result()]);
    await r.settle();
    expect(ofLine(r, id, 'compaction')).toMatchObject([{ state: 'failed', error: '回合已结束，未收到压缩结果' }]);
    expect(eventsOf(r, 'turn_ended').at(-1)).toMatchObject({ outcome: 'completed', compact: true });
  });

  it("the Agent's own compaction in an ordinary turn: its line, and the turn is no compaction's", async () => {
    const r = await rig();
    const id = await running(r);
    sendInput(r, id, 'long');
    await r.settle();
    const input = r.runner.inputId(id, 'long');
    r.runner
      .device(DEVICE)
      .emitAll(id, [
        ...claude.taken(input, 'long'),
        claude.text('on it'),
        compacting,
        boundary('auto'),
        claude.result({ inputs: [input] }),
      ]);
    await r.settle();
    expect(ofLine(r, id, 'compaction')).toMatchObject([{ state: 'done', trigger: 'auto' }]);
    expect(eventsOf(r, 'turn_ended')).toMatchObject([{ compact: false }]);
  });
});

describe('while it compacts', () => {
  it('an input is refused (session_compacting), leaves nothing, and the same input goes once it is over', async () => {
    const { r, id } = await compactingSession();
    const before = lines(r, id).length;
    const inputId = '22222222-2222-4222-8222-000000000001';
    const send = () => r.db.transaction((tx) => r.sessions.send(tx, id, 'later', { inputId }));
    expect(codeOf(send)).toBe('session_compacting');
    expect(lines(r, id)).toHaveLength(before);
    r.runner.device(DEVICE).emitAll(id, [compacting, boundary(), claude.result()]);
    await r.settle();
    expect(send()).toBe(inputId);
    await r.settle();
    expect(r.runner.of('send', id).map((command) => (command.payload as { text: string }).text)).toEqual([
      'one',
      'later',
    ]);
  });

  it('refused on the device: the command is not applied, so it can go again', async () => {
    const w = await world();
    w.connect();
    await w.settle();
    await started(w, 'as_1');
    w.store.db.transaction((tx) => w.device.sessions.compact(tx, 'as_1'));
    const inputId = w.uuid();
    const sent = w.device.command('sessions.send', { sessionId: 'as_1', inputId, text: 'x' });
    expect(sent).toMatchObject({ ok: false, error: { code: 'session_compacting' } });
    const applied = w.store.db
      .select()
      .from(asApplied)
      .where(and(eq(asApplied.sessionId, 'as_1'), eq(asApplied.key, inputId)))
      .all();
    expect(applied).toEqual([]);
    expect(deviceRows(w.store.db, 'as_1').items.filter((item) => item.inputUuid === inputId)).toEqual([]);
  });

  it('an answer that would go as a message is refused the same way', async () => {
    const r = await rig();
    const id = await askSession(r);
    await turn(r, id, 'one');
    r.runner.device(DEVICE).emit(id, request('req-p', 'ExitPlanMode', { plan: '# Plan' }, 'tu_p'));
    await r.settle();
    // The process goes while the plan waits: the plan stays, detached; not at work, the session is paused.
    r.runner.device(DEVICE).emit(id, claude.ended('lost'));
    await r.settle();
    expect(requestOf(r, id, 'req-p')).toMatchObject({ state: 'pending', detached: true });
    compact(r, id);
    await r.settle();
    expect(r.sessions.get(id)?.compacting).not.toBeNull();
    const code = codeOf(() =>
      answer(r, id, 'req-p', reply(null, { message: { text: 'ok', origin: 'plan_feedback', interrupt: false } })),
    );
    expect(code).toBe('session_compacting');
    expect(requestOf(r, id, 'req-p')).not.toHaveProperty('answerDelivery');
  });

  it('a process lost while compacting does not come back by itself', async () => {
    const { r, id } = await compactingSession({ autoInput: AUTO });
    r.runner.device(DEVICE).emit(id, compacting);
    await r.settle();
    r.runner.device(DEVICE).emit(id, claude.ended('lost'));
    await r.tick(60_000);
    expect(eventsOf(r, 'ended')).toMatchObject([{ reason: 'lost', lastEnd: { wasWorking: false } }]);
    expect(r.sessions.get(id)).toMatchObject({ status: 'ended', recovering: false, compacting: null });
    expect(r.runner.of('start', id)).toHaveLength(1);
    expect(ofLine(r, id, 'compaction')).toMatchObject([{ state: 'failed', error: '会话进程已结束' }]);
    // Not at work, the interruption is a pause (暂停连接).
    expect(ofLine(r, id, 'session_interrupted')).toMatchObject([{ reason: 'paused' }]);
  });
});

describe('compacting an ended session', () => {
  async function paused(): Promise<{ r: Rig; id: string }> {
    const r = await rig();
    const id = await running(r);
    await turn(r, id, 'one');
    await r.tick(5_000);
    r.runner.device(DEVICE).emit(id, claude.ended('lost'));
    await r.settle();
    return { r, id };
  }

  it('it comes back for it, its start says compact, and the compaction goes', async () => {
    const { r, id } = await paused();
    compact(r, id);
    await r.settle();
    expect(r.runner.of('start', id)).toHaveLength(2);
    expect(r.runner.of('start', id)[1]!.payload).toMatchObject({ resume: { agentSessionId: 'claude-session' } });
    expect(r.runner.of('send', id)).toHaveLength(1);
    r.runner.device(DEVICE).emit(id, claude.started());
    await r.settle();
    expect(eventsOf(r, 'recovered')).toMatchObject([{ compact: true }]);
    expect(r.runner.of('compact', id)).toHaveLength(1);
    r.runner.device(DEVICE).emitAll(id, [compacting, boundary(), claude.result()]);
    await r.settle();
    expect(eventsOf(r, 'turn_ended').at(-1)).toMatchObject({ compact: true });
    // No words of the package's went with it.
    expect(r.runner.of('send', id)).toHaveLength(1);
  });

  it('one without an Agent session to resume is refused', async () => {
    const r = await rig();
    const id = openSession(r, { observeGit: false });
    await r.settle();
    r.runner.device(DEVICE).emit(id, claude.started({ agentSessionId: 'claude-session' }));
    await r.settle();
    r.runner.device(DEVICE).emit(id, claude.ended('lost'));
    await r.settle();
    // Never a turn nor an input: the harness has kept nothing.
    expect(codeOf(() => compact(r, id))).toBe('session_not_idle');
    expect(r.sessions.get(id)?.compacting).toBeNull();
  });

  it('one that cannot be brought back: compacting is over with the failed recovery', async () => {
    const { r, id } = await paused();
    r.runner.next('start', { ok: false, error: { code: 'resume_failed', message: 'gone' } });
    compact(r, id);
    await r.settle();
    expect(eventsOf(r, 'recovery_failed')).toHaveLength(1);
    expect(r.sessions.get(id)?.compacting).toBeNull();
  });

  it('a session stopped by its user, or at work, is refused', async () => {
    const r = await rig();
    const id = await running(r);
    sendInput(r, id, 'busy');
    await r.settle();
    expect(codeOf(() => compact(r, id))).toBe('session_not_idle');
    r.db.transaction((tx) => r.sessions.stop(tx, id));
    await r.settle();
    r.runner.device(DEVICE).emit(id, claude.ended('stopped'));
    await r.settle();
    expect(codeOf(() => compact(r, id))).toBe('session_not_idle');
  });

  it('the runner refuses the command: compacting is over', async () => {
    const r = await rig();
    const id = await running(r);
    await turn(r, id, 'one');
    await r.tick(5_000);
    r.runner.next('compact', { ok: false, error: { code: 'session_busy', message: 'no' } });
    compact(r, id);
    await r.settle();
    expect(r.sessions.get(id)).toMatchObject({ compacting: null, inTurn: false });
  });
});

describe('the lines the server wrote before (I25)', () => {
  it('an interrupt writes its line; refused, the line says why', async () => {
    const r = await rig();
    const id = await running(r);
    sendInput(r, id, 'work');
    await r.settle();
    r.runner.device(DEVICE).emitAll(id, [...claude.taken(r.runner.inputId(id, 'work'), 'work'), claude.text('on it')]);
    await r.settle();
    r.runner.next('interrupt', { ok: false, error: { code: 'session_not_running', message: 'not running' } });
    r.db.transaction((tx) => r.sessions.interrupt(tx, id));
    await r.settle();
    expect(ofLine(r, id, 'interrupt')).toMatchObject([{ kind: 'interrupt', error: 'not running' }]);
  });

  it('an input after the interrupt, before its end: the interrupt line becomes the turn end in place', async () => {
    const r = await rig();
    const id = await running(r);
    sendInput(r, id, 'work');
    await r.settle();
    const work = r.runner.inputId(id, 'work');
    r.runner.device(DEVICE).emitAll(id, [...claude.taken(work, 'work'), claude.text('on it')]);
    await r.settle();
    r.db.transaction((tx) => r.sessions.interrupt(tx, id));
    const marker = ofLine(r, id, 'interrupt')[0]!;
    sendInput(r, id, 'next');
    await r.settle();
    r.runner.device(DEVICE).emit(id, claude.result({ end: 'interrupted', inputs: [work] }));
    await r.settle();
    expect(ofLine(r, id, 'interrupt')).toEqual([]);
    expect(ofLine(r, id, 'turn_end')).toMatchObject([{ id: marker.id, outcome: 'interrupted' }]);
  });

  it('an interrupt with no input after it keeps its line, and the turn has its own end', async () => {
    const r = await rig();
    const id = await running(r);
    sendInput(r, id, 'work');
    await r.settle();
    const work = r.runner.inputId(id, 'work');
    r.runner.device(DEVICE).emitAll(id, [...claude.taken(work, 'work'), claude.text('on it')]);
    await r.settle();
    r.db.transaction((tx) => r.sessions.interrupt(tx, id));
    await r.settle();
    r.runner.device(DEVICE).emit(id, claude.result({ end: 'interrupted', inputs: [work] }));
    await r.settle();
    expect(ofLine(r, id, 'interrupt')).toHaveLength(1);
    expect(ofLine(r, id, 'turn_end')).toMatchObject([{ outcome: 'interrupted' }]);
  });

  it('gone with the device while at work: an interruption, no pause', async () => {
    const r = await rig();
    const id = await running(r, { autoInput: AUTO });
    sendInput(r, id, 'work');
    await r.settle();
    r.runner.device(DEVICE).emitAll(id, [...claude.taken(r.runner.inputId(id, 'work'), 'work'), claude.text('on it')]);
    await r.settle();
    r.runner.device(DEVICE).emit(id, claude.ended('lost'));
    await r.settle();
    expect(ofLine(r, id, 'session_interrupted')).toEqual([expect.not.objectContaining({ reason: 'paused' })]);
  });

  it('an end the reconciliation finds (no native event): the package writes the interruption, a pause when idle', async () => {
    const r = await rig();
    const id = await running(r);
    await turn(r, id, 'one');
    await r.tick(5_000);
    // The process went with no word of it (the Dispatcher was killed long ago).
    r.runner.device(DEVICE).session(id).alive = false;
    r.restart();
    await r.settle();
    expect(r.sessions.get(id)).toMatchObject({ status: 'ended', endReason: 'lost', error: null });
    expect(ofLine(r, id, 'session_interrupted')).toMatchObject([{ reason: 'paused' }]);
  });
});

describe('the ends the package decides itself (spec 开工前要核对 15)', () => {
  it('stopped before its start went out, or the device does not know it: no error, the reason is the package\'s', async () => {
    const r = await rig({ serverUrl: null });
    const early = openSession(r);
    r.db.transaction((tx) => r.sessions.stop(tx, early));
    await r.settle();
    expect(r.sessions.get(early)).toMatchObject({ status: 'ended', endReason: 'stopped', error: null });
    const r2 = await rig();
    const id = await running(r2);
    r2.runner.next('stop', { ok: false, error: { code: 'session_not_found', message: 'no such session' } });
    r2.db.transaction((tx) => r2.sessions.stop(tx, id));
    await r2.settle();
    expect(r2.sessions.get(id)).toMatchObject({ status: 'ended', endReason: 'stopped', error: null });
  });
});

describe('a turn that completes while background tasks run', () => {
  it('its turn_end says backgroundPending until the session settles', async () => {
    const r = await rig();
    const id = await running(r);
    await turn(r, id, 'one', { background: 1 });
    expect(ofLine(r, id, 'turn_end')).toMatchObject([{ backgroundPending: true }]);
    r.runner.device(DEVICE).emit(id, claude.background(0));
    await r.settle();
    await r.tick(5_000);
    expect(eventsOf(r, 'settled')).toHaveLength(1);
    expect(ofLine(r, id, 'turn_end')[0]).not.toHaveProperty('backgroundPending');
  });
});

describe('the observed model', () => {
  it('is kept on the session as the Agent reports it', async () => {
    const r = await rig();
    const id = await running(r);
    await turn(r, id, 'one');
    expect(r.sessions.get(id)?.observedModel).toBe('claude-opus-5-5');
  });
});

describe('after the review rl-p6-rev2', () => {
  async function paused(): Promise<{ r: Rig; id: string }> {
    const r = await rig();
    const id = await running(r);
    await turn(r, id, 'one');
    await r.tick(5_000);
    r.runner.device(DEVICE).emit(id, claude.ended('lost'));
    await r.settle();
    return { r, id };
  }

  it('B2: an ended session stopped before the start that would compact went out: compacting is over', async () => {
    const { r, id } = await paused();
    r.runner.device(DEVICE).disconnect();
    compact(r, id);
    await r.settle();
    r.db.transaction((tx) => r.sessions.stop(tx, id));
    await r.settle();
    expect(r.sessions.get(id)).toMatchObject({ status: 'ended', recovering: false, compacting: null });
    expect(codeOf(() => sendInput(r, id, 'hello'))).toBeUndefined();
  });

  it('B2: the queue drops a recovery to compact (the session is dead now): compacting is over with it', async () => {
    const { r, id } = await paused();
    r.runner.device(DEVICE).disconnect();
    compact(r, id);
    await r.settle();
    r.client.prepare('UPDATE as_sessions SET dead = 1 WHERE id = ?').run(id);
    r.runner.device(DEVICE).connect(r.sessions);
    await r.tick();
    expect(r.sessions.get(id)).toMatchObject({ recovering: false, compacting: null });
  });

  it('B3: Claude paused before the compaction’s command went: it waits, and goes once Claude may run again', async () => {
    const r = await rig();
    const id = await running(r);
    await turn(r, id, 'one');
    await r.tick(5_000);
    compact(r, id);
    r.runner.device(DEVICE).halted = true;
    await r.settle();
    expect(r.runner.of('compact', id)).toHaveLength(0);
    r.runner.device(DEVICE).halted = false;
    await r.tick();
    expect(r.runner.of('compact', id)).toHaveLength(1);
  });

  it('S1: an interrupt refused while compacting: a compaction that completes after it completed', async () => {
    const { r, id } = await compactingSession();
    r.runner.device(DEVICE).emit(id, compacting);
    await r.settle();
    r.runner.next('interrupt', { ok: false, error: { code: 'agent_error', message: 'refused' } });
    r.db.transaction((tx) => r.sessions.interrupt(tx, id));
    await r.settle();
    r.runner.device(DEVICE).emitAll(id, [boundary(), claude.result()]);
    await r.settle();
    expect(eventsOf(r, 'turn_ended').at(-1)).toMatchObject({ outcome: 'completed', compact: true });
  });

  it('S3: a session past a usage limit’s continue whose turn did not complete is idle: it compacts', async () => {
    const r = await rig();
    const id = await running(r);
    await turn(r, id, 'one');
    await r.tick(5_000);
    r.client
      .prepare('UPDATE as_sessions SET usage = ? WHERE id = ?')
      .run(JSON.stringify({ phase: 'continuing', rearms: 1 }), id);
    expect(codeOf(() => compact(r, id))).toBeUndefined();
  });

  it('S3: a permission whose call went with the process cannot be decided: it does not hold the compaction', async () => {
    const r = await rig();
    const id = await askSession(r);
    await turn(r, id, 'one');
    // Its automatic allow did not get through: it waits, then goes with the process.
    r.runner.next('answer', { ok: false, error: { code: 'agent_error', message: 'no' } });
    r.runner.device(DEVICE).emit(id, request('req-w', 'Write', { file_path: '/tmp/a' }, 'tu_w'));
    await r.settle();
    r.runner.device(DEVICE).emit(id, claude.ended('lost'));
    await r.settle();
    expect(requestOf(r, id, 'req-w')).toMatchObject({ state: 'pending', detached: true });
    expect(codeOf(() => compact(r, id))).toBeUndefined();
  });

  it('S4: the API key’s balance is not called healthy by a compaction’s turn', async () => {
    const r = await rig();
    const balances: boolean[] = [];
    r.host.resolveClaudeApi = () => ({ ok: true, claudeAuth: { mode: 'api_key', apiKey: 'k' }, version: 'v1' });
    r.host.credentialBalance = (change) => balances.push(change.low);
    r.sessions = r.restart();
    const id = await running(r, { provider: 'api', claudeCredentialUserId: 'principal' });
    r.runner.device(DEVICE).emit(id, message({ type: 'system', subtype: 'init', apiKeySource: 'apiKeyHelper' }));
    await r.settle();
    await turn(r, id, 'one');
    expect(balances).toEqual([false]);
    await r.tick(5_000);
    compact(r, id);
    await r.settle();
    r.runner.device(DEVICE).emitAll(id, [compacting, boundary(), claude.result()]);
    await r.settle();
    expect(eventsOf(r, 'turn_ended').at(-1)).toMatchObject({ compact: true });
    expect(balances).toEqual([false]);
  });
});
