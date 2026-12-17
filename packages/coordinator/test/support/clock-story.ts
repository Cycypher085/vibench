import { and, asc, eq, inArray } from 'drizzle-orm';
import { expect } from '@vibench/test-kit';
import { claude } from '@vibench/sessions/testing';
import { crdNotices, type EntryRow } from '../../src/schema.ts';
import type { ScriptedRouter } from './scripted-router.ts';
import type { Seam } from './world.ts';

// One story with all five clocks at once (kb/plans/coordinator/clocks-and-recovery.md「实施步骤」B5), for the
// tests that look at them together: a long stop, ticks at different paces, any jumps of time. Two
// coordinators, because nothing is quiet where a Worker works or a Question is open:
//
// - busy: a Task T1; Worker slow on it, in its first turn, silent since it said one thing (it stalls);
//   Worker done, its one turn over (it idles); a group of two Questions open; two reminders set.
// - still: two Tasks not done and no Worker (it goes quiet).
//
// The Router (scripted) answers everything with nothing. The records are counted by what they are about.

export const MIN = 60_000;

export type ClockKind = 'reminder_due' | 'worker_stalled' | 'worker_idle' | 'quiet' | 'question';

export interface ClockRecord {
  kind: ClockKind;
  coordinatorId: string;
  /** What it is about: a Worker, a Question group, a coordinator (its quiet, its reminders due). */
  about: string;
  at: string;
  /** A stall's spell (line and since); the reminders' IDs; a notice's occurrence. */
  detail: string;
}

const question = (n: number) => ({
  question: `Question ${n}?`,
  impact: 'The work waits.',
  options: [{ name: 'a' }, { name: 'b' }],
  recommend: 'a',
});

export interface Story {
  busy: string;
  still: string;
  slow: { sessionId: string; input: string };
  done: { sessionId: string; input: string };
  /** The Router reads everything it was sent and does nothing. */
  answer(): Promise<void>;
  /** Every record the five clocks made for the two, in order. */
  records(): ClockRecord[];
}

/** The story at the world's clock now; reminders after the given minutes. */
export async function clockStory(w: Seam, router: ScriptedRouter, reminders: [number, number]): Promise<Story> {
  const answer = async () => {
    const unplayed = router.unplayed();
    if (!unplayed.length) return;
    for (const sent of unplayed) router.play({}, sent);
    await w.settle();
  };
  const call = (id: string, tool: string, args: unknown = {}) => expect(w.call(id, tool, args).ok).toBe(true);
  const busy = w.create();
  w.say(busy, 'Start');
  await w.settle();
  call(busy, 'create_task', { title: 'Build', content: 'Build it.' });
  call(busy, 'open_worker', { name: 'slow', message: 'Build it.', task: 'T1' });
  call(busy, 'open_worker', { name: 'done', message: 'Look once.' });
  call(busy, 'ask_user', { questions: [question(1), question(2)] });
  call(busy, 'set_reminder', { after_minutes: reminders[0], text: 'Check CI' });
  call(busy, 'set_reminder', { after_minutes: reminders[1], text: 'Check the deploy' });
  await answer();
  const session = async (name: string) => {
    const sessionId = w.coordinators.worker(busy, name)!.sessions[0]!.sessionId;
    await w.started(busy, { sessionId });
    return { sessionId, input: w.inputs(busy, sessionId)[0]!.inputId };
  };
  const slow = await session('slow');
  w.device.emitAll(slow.sessionId, [...claude.taken(slow.input), claude.text('Looking.')]);
  const done = await session('done');
  w.device.emitAll(done.sessionId, claude.turn({ inputs: [done.input], reply: 'Done.' }));
  await w.settle();
  await answer();
  const still = w.create();
  w.say(still, 'Start');
  await w.settle();
  for (const title of ['One', 'Two']) call(still, 'create_task', { title, content: title });
  await answer();
  const records = (): ClockRecord[] => {
    const entries = [busy, still].flatMap((id) => w.thread(id).map((entry) => entryRecord(id, entry)));
    const notices = w.db
      .select()
      .from(crdNotices)
      .where(and(inArray(crdNotices.coordinatorId, [busy, still]), eq(crdNotices.event, 'question')))
      .orderBy(asc(crdNotices.id))
      .all()
      // The first of a group is the one made when it was asked, not the clock's.
      .filter((notice) => notice.occurrence > 1)
      .map(
        (notice): ClockRecord => ({
          kind: 'question',
          coordinatorId: notice.coordinatorId,
          about: notice.ref,
          at: notice.createdAt,
          detail: String(notice.occurrence),
        }),
      );
    return [...entries.filter((r): r is ClockRecord => r !== null), ...notices].sort(
      (a, b) => Date.parse(a.at) - Date.parse(b.at),
    );
  };
  return { busy, still, slow, done, answer, records };
}

function entryRecord(coordinatorId: string, entry: EntryRow): ClockRecord | null {
  const c = entry.content as Record<string, unknown>;
  const at = entry.at;
  switch (c.event) {
    case 'reminder_due':
      return {
        kind: 'reminder_due',
        coordinatorId,
        about: coordinatorId,
        at,
        detail: (c.reminders as { id: string }[]).map((r) => r.id).join(','),
      };
    case 'worker_stalled':
      return { kind: 'worker_stalled', coordinatorId, about: String(c.worker), at, detail: `${c.line}:${c.since}` };
    case 'worker_idle':
      return { kind: 'worker_idle', coordinatorId, about: String(c.worker), at, detail: String(c.since) };
    case 'quiet':
      return { kind: 'quiet', coordinatorId, about: coordinatorId, at, detail: String(c.count) };
    default:
      return null;
  }
}

/** How many records of each kind, and of each kind about each thing. */
export function tally(records: ClockRecord[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const r of records)
    for (const key of [r.kind, `${r.kind} ${r.about}`]) counts[key] = (counts[key] ?? 0) + 1;
  return counts;
}
