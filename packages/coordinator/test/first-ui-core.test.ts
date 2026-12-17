import { expect, it } from '@vibench/test-kit';
import fc from 'fast-check';
import { insertEntry } from '../src/store.ts';
import { claude } from '@vibench/sessions/testing';
import { scripted, seam } from './support/world.ts';

it('preserves a stopped uncertain attempt and its fault until a person retries', async () => {
  const w = await scripted();
  const id = w.create();
  w.say(id, 'first');
  await w.settle();
  w.router.play({ end: { uncertain: true } });
  const fault = w.coordinator(id).routerReason;
  w.coordinators.end(id);
  expect(w.attempts(id)[0]).toMatchObject({ outcome: 'uncertain', endedAt: expect.any(String) });
  await w.tick(120_000);
  w.coordinators.reopen(id);
  await w.settle();
  expect(w.coordinator(id)).toMatchObject({ routerState: 'stopped', routerReason: fault, endedAt: null });
  expect(w.attempts(id)).toHaveLength(1);
  expect(w.retry(id)).toEqual({ via: 'replace' });
});

it('keeps input sent immediately after reopen beyond the late stop receipt', async () => {
  const w = await seam();
  const id = w.create();
  w.say(id, 'first');
  await w.settle();
  await w.started(id);
  await w.turn(id, { reply: 'done' });
  const sid = w.current(id);
  w.runner.hold('stop');
  w.coordinators.end(id);
  await w.settle();
  w.coordinators.reopen(id);
  w.say(id, 'immediate');
  await w.settle();
  w.runner.release('stop');
  w.device.emit(sid, claude.ended('stopped'));
  await w.settle();
  expect(w.handled.at(-1)).toMatchObject({ kind: 'ended', lastEnd: { queued: [w.attempts(id)[1]!.inputId] } });
  expect(w.coordinator(id).routerState).toBe('processing');
  expect(w.attempts(id)[1]).toMatchObject({ endedAt: null });
  await w.started(id);
  expect(w.inputs(id).at(-1)!.text).toContain('immediate');
  await w.turn(id, { reply: 'received' });
  expect(w.coordinator(id).routerState).toBe('idle');
});

it('stops active sessions, retains registrations and retries only the truncated block', async () => {
  const w = await seam();
  const id = w.create();
  w.say(id, 'start');
  await w.settle();
  await w.started(id);
  const router = w.current(id);
  expect(w.call(id, 'open_worker', { name: 'helper', message: 'work' }).ok).toBe(true);
  await w.settle();
  const worker = w.coordinators.worker(id, 'helper')!.sessions[0]!.sessionId;
  await w.started(id, { sessionId: worker });
  expect(w.call(id, 'open_worker', { name: 'idle', message: 'short task' }).ok).toBe(true);
  await w.settle();
  const idle = w.coordinators.worker(id, 'idle')!.sessions[0]!.sessionId;
  await w.started(id, { sessionId: idle });
  await w.turn(id, { sessionId: idle, reply: 'done' });
  expect(w.coordinators.ownerOfSession(worker)).toMatchObject({ who: 'helper', n: 1 });
  expect(w.coordinators.workerMessage(id, 'idle')).toMatchObject({ text: 'short task' });
  const seq = w.say(id, 'queued');
  w.coordinators.end(id);
  await w.settle();
  for (const sid of [router, worker, idle]) expect(w.runner.of('stop', sid)).toHaveLength(1);
  expect(w.coordinator(id)).toMatchObject({
    status: 'ended',
    endedAt: expect.any(String),
    routerReason: { code: 'end' },
  });
  expect(w.attempts(id)[0]).toMatchObject({ endedAt: expect.any(String), reason: 'end', sawTurnEnd: false });
  expect(w.coordinators.worker(id, 'helper')!.sessions[0]).toMatchObject({ sessionId: worker, endedAt: null });
  for (const op of [
    () => w.say(id, 'x'),
    () => w.retry(id),
    () => w.coordinators.end(id),
    () => w.coordinators.rename(id, 'x'),
  ])
    expect(op).toThrowError(expect.objectContaining({ refusal: 'coordinator_ended' }));
  const endedThread = w.thread(id);
  w.device.emitAll(router, claude.turn({ reply: 'late Router' }));
  w.device.emitAll(worker, claude.turn({ reply: 'late Worker' }));
  await w.settle();
  expect(w.thread(id)).toEqual(endedThread);
  w.coordinators.reopen(id);
  expect(() => w.coordinators.reopen(id)).toThrowError(expect.objectContaining({ code: 'coordinator_not_ended' }));
  await w.settle();
  expect(w.attempts(id)).toHaveLength(2);
  expect(w.attempts(id)[1]).toMatchObject({ batch: 1, via: 'replace' });
  expect(w.coordinators.entry(id, seq)).toMatchObject({ inBatch: null });
  expect(
    w
      .thread(id)
      .filter((e) => e.kind === 'system.event' && String(e.content.event).startsWith('coordinator_'))
      .map((e) => e.content.event),
  ).toEqual(['coordinator_ended', 'coordinator_reopened']);
});

it('writes the cause the host ends with on the record, which the Router never gets', async () => {
  const w = await scripted();
  const id = w.create();
  w.coordinators.end(id, 'system_upgrade');
  const record = w.thread(id).at(-1)!;
  expect(record).toMatchObject({ kind: 'system.event', from: 'system', to: null, expects: null });
  expect(record.content).toEqual({ event: 'coordinator_ended', cause: 'system_upgrade' });
  w.coordinators.reopen(id);
  w.say(id, 'go on');
  await w.settle();
  expect(w.router.sent).toHaveLength(1);
  expect(w.coordinators.entry(id, record.seq)).toMatchObject({ inBatch: null });
  w.router.play({ end: { replied: 'done' } });
  await w.settle();
  w.coordinators.end(id);
  expect(w.thread(id).at(-1)!.content).toEqual({ event: 'coordinator_ended' });
});

it.each(['device', 'quota'])('only resumes interrupted attempts after a %s wait', async (kind) => {
  const w = await scripted();
  const id = w.create();
  w.say(id, 'work');
  await w.settle();
  if (kind === 'device') w.router.waiting(w.router.sent[0]!, 'device_offline', 7);
  else w.router.play({ end: { failed: 'usage_limit', sawTurnEnd: true, limit: {
    manual: false, manualReason: null, rearms: 0, resetsAt: '2030-01-01', continueAt: '2030-01-02',
  } } });
  const original = w.coordinator(id).routerReason;
  w.coordinators.end(id);
  expect(w.coordinators.threadState(id).stableSeq).toBe(0);
  await w.tick(1000);
  w.coordinators.reopen(id);
  await w.settle();
  if (kind === 'device') expect(w.attempts(id)[1]).toMatchObject({ batch: 1, via: 'replace' });
  else {
    expect(w.coordinator(id)).toMatchObject({ routerState: 'waiting', routerReason: original });
    expect(w.attempts(id)).toHaveLength(1);
  }
});

it('uses durable placement for watermarks, pending count and exclusive page bounds', async () => {
  const w = await scripted({ batchLimit: 1 });
  const id = w.create();
  const api = w.coordinators;
  expect(api.threadState(id)).toEqual({ lastSeq: null, stableSeq: null, pendingCount: 0 });
  w.say(id, 'one');
  w.say(id, 'two');
  expect(api.threadState(id)).toEqual({ lastSeq: 2, stableSeq: 0, pendingCount: 2 });
  await w.settle();
  expect(api.threadState(id)).toEqual({ lastSeq: 2, stableSeq: 0, pendingCount: 1 });
  w.router.play();
  await w.settle();
  expect(api.threadState(id)).toEqual({ lastSeq: 3, stableSeq: 1, pendingCount: 0 });
  w.router.play();
  expect(api.threadState(id)).toEqual({ lastSeq: 4, stableSeq: 4, pendingCount: 0 });
  expect(api.blocks(id, [2, 1, 2, 999]).map(b => [b.batch.n, b.attempts.length])).toEqual([[1, 1], [2, 1]]);
  expect(api.blockPlacement(id, 1)).toEqual({
    inputs: { count: 1, firstSeq: 1, lastSeq: 1 }, outputs: { count: 1, firstSeq: 3, lastSeq: 3 }, replySeq: 3,
  });
  expect(api.entry(w.create(), 1)).toBeNull();
  for (const cursor of [0, 1, 2, 3, 4, 5]) {
    const page = api.threadPage(id, { after: cursor, limit: 1 });
    expect(page.entries.map((e) => e.seq)).toEqual(cursor < 4 ? [cursor + 1] : []);
    expect(page.hasBefore).toBe(cursor > 0);
    expect(page.hasAfter).toBe(cursor < 3);
    const older = api.threadPage(id, { before: cursor, limit: 1 });
    expect(older.entries.map((e) => e.seq)).toEqual(cursor > 1 ? [Math.min(cursor - 1, 4)] : []);
    expect(older.hasAfter).toBe(cursor <= 4);
    expect(older.hasBefore).toBe(cursor > 2);
  }
});

it('counts info alone and matches ascending page slices across different limits and cursors', async () => {
  const w = await scripted();
  const id = w.create();
  for (let i = 0; i < 15; i++) {
    insertEntry(w.db, id, { kind: 'system.event', from: 'system', to: 'router', expects: 'info', at: w.clock.now().toISOString(),
      links: [], content: {}, byBatch: null, byAttempt: null, source: null, sessionId: null, turn: null });
  }
  await w.tick(60_000);
  expect(w.attempts(id)).toHaveLength(0);
  expect(w.coordinators.threadState(id)).toEqual({ stableSeq: 0, lastSeq: 15, pendingCount: 15 });
  const seqs = w.thread(id).map(e => e.seq);
  fc.assert(fc.property(fc.boolean(), fc.integer({min: 0, max: 20}), fc.integer({min: 1, max: 20}), (after, cursor, limit) => {
    const page = w.coordinators.threadPage(id, after ? { after: cursor, limit } : { before: cursor, limit });
    const expected = after ? seqs.filter(n => n > cursor).slice(0, limit) : seqs.filter(n => n < cursor).slice(-limit);
    expect(page.entries.map(e => e.seq)).toEqual(expected);
    expect(page.hasBefore).toBe(seqs.some(n => n < (expected[0] ?? (after ? Infinity : -Infinity))));
    expect(page.hasAfter).toBe(seqs.some(n => n > (expected.at(-1) ?? (after ? Infinity : -Infinity))));
  }), { seed: 909, numRuns: 50 });
});

it('trims user titles, enforces single-line code-point limits and preserves user precedence', async () => {
  const w = await seam();
  const id = w.create();
  for (const bad of [' ', 'a\nb', '😀'.repeat(81)]) expect(() => w.coordinators.rename(id, bad)).toThrow();
  const title = '😀'.repeat(80);
  w.coordinators.rename(id, ' ' + title + ' ');
  w.say(id, 'start');
  await w.settle();
  await w.started(id);
  w.call(id, 'write_status', { title: 'router', goal: 'g', summary: 's', next: 'n' });
  expect(w.coordinator(id)).toMatchObject({ title, titleSetBy: 'user' });
});
