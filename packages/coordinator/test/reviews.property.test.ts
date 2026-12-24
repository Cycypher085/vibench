import { describe, expect, it } from '@vibench/test-kit';
import type { EntryRow, SayOptions } from '../src/index.ts';
import { fc, runs } from './support/property.ts';
import { reviewWorld, type ReviewWorld } from './support/reviews.ts';

// What crd_reviews says is what the Thread says, read from the start by the rules of artifact-review.md
// 「数据变动」, whatever was asked, submitted, said, cancelled and withdrawn before; a file waits for the
// user once at most; and whoever counts what waits sees the same files, the shelved ones never among them: a
// Worker's state, the notices, the Status, and the quiet and reminder clocks. The Deck, the list and the pushes
// are held to it in apps/server/test/coordinator-reviews.property.test.ts.

const FILES = 3;
const REMIND = 10 * 60_000;
const QUIET = 20 * 60_000;
const file = fc.integer({ min: 1, max: FILES });
const some = fc.uniqueArray(file, { minLength: 1, maxLength: FILES });

type Op =
  | { op: 'submit'; n: number }
  | { op: 'request'; files: number[] }
  | { op: 'withdraw'; files: number[] }
  | { op: 'say'; verdicts: { n: number; verdict: 'lgtm' | 'shelved' }[]; comments: number[]; old: boolean }
  | { op: 'cancel'; back: number }
  | { op: 'batch'; busy: boolean };

const op: fc.Arbitrary<Op> = fc.oneof(
  { weight: 2, arbitrary: fc.record({ op: fc.constant('submit' as const), n: file }) },
  { weight: 4, arbitrary: fc.record({ op: fc.constant('request' as const), files: some }) },
  { weight: 2, arbitrary: fc.record({ op: fc.constant('withdraw' as const), files: some }) },
  {
    weight: 6,
    arbitrary: fc.record({
      op: fc.constant('say' as const),
      verdicts: fc.uniqueArray(fc.record({ n: file, verdict: fc.constantFrom('lgtm' as const, 'shelved' as const) }), {
        maxLength: 2,
        selector: (v) => v.n,
      }),
      comments: fc.array(file, { maxLength: 2 }),
      old: fc.boolean(),
    }),
  },
  { weight: 4, arbitrary: fc.record({ op: fc.constant('cancel' as const), back: fc.nat({ max: 1 }) }) },
  { weight: 1, arbitrary: fc.record({ op: fc.constant('batch' as const), busy: fc.boolean() }) },
);

interface Read {
  state: string;
  version: number;
  entry: number;
  request: number | null;
}

const parse = (id: string) => /^A(\d+)-(\d+)$/.exec(id)!.slice(1).map(Number) as [number, number];

/** The Thread read from the start: each entry that is about a file says the whole of its state. */
function fromTheThread(thread: EntryRow[]): Map<number, Read> {
  const files = new Map<number, Read>();
  for (const entry of thread) {
    if (entry.rejected || entry.held === 'dropped') continue;
    const { content, seq } = entry;
    const args = content.args as { artifacts: string[] };
    if (content.tool === 'request_review')
      for (const [n, version] of args.artifacts.map(parse))
        files.set(n, { state: 'waiting', version, entry: seq, request: seq });
    if (content.tool === 'withdraw_review')
      for (const [n, version] of args.artifacts.map(parse))
        files.set(n, { state: 'withdrawn', version, entry: seq, request: files.get(n)!.request });
    if (entry.kind !== 'user.message') continue;
    const said = content as SayOptions;
    const judged = new Set<number>();
    for (const { artifact, verdict } of said.review ?? []) {
      const [n, version] = parse(artifact);
      judged.add(n);
      files.set(n, { state: verdict, version, entry: seq, request: files.get(n)!.request });
    }
    for (const ref of said.refs ?? []) {
      const [n, version] = parse(ref.to);
      const before = files.get(n);
      if (judged.has(n) || (before && before.entry === seq && before.version >= version)) continue;
      const request = !before || before.state === 'withdrawn' ? null : before.request;
      files.set(n, { state: 'comments', version, entry: seq, request });
    }
  }
  return files;
}

/** Does it, or is refused: either way the two must agree afterwards. */
async function run(t: ReviewWorld, step: Op, versions: number[], said: number[]) {
  const latest = (n: number) => `A${n}-${versions[n - 1]}`;
  if (step.op === 'submit') {
    await t.submit(`${step.n}.md`);
    versions[step.n - 1]!++;
  } else if (step.op === 'request') t.request(step.files.map(latest));
  else if (step.op === 'withdraw') t.withdraw(step.files.map(latest));
  else if (step.op === 'batch') {
    await t.answer();
    // Words can be cancelled while the Router is busy with others.
    if (step.busy) t.say({}, 'Go on.');
  } else if (step.op === 'cancel') {
    const seq = said.at(-1 - step.back);
    if (seq !== undefined) quietly(() => t.w.coordinators.cancelMessage(t.id, seq));
  } else {
    const version = (n: number) => (step.old ? `A${n}-1` : latest(n));
    const seq = quietly(() =>
      t.say({
        review: step.verdicts.map(({ n, verdict }) => ({ artifact: version(n), verdict })),
        refs: step.comments.map((n, i) => ({ to: i % 2 ? latest(n) : version(n), text: 'c' + i })),
      }),
    );
    if (seq !== undefined) said.push(seq);
  }
}

function quietly<T>(what: () => T): T | undefined {
  try {
    return what();
  } catch {
    return undefined;
  }
}

describe('files the user is asked to review (property, fixed seed)', () => {
  it('the table is the Thread read from the start, and everyone counting what waits sees the same files', async () => {
    const seen = new Set<string>();
    await fc.assert(
      fc.asyncProperty(fc.array(op, { minLength: 4, maxLength: 18 }), async (ops) => {
        const t = await reviewWorld({ task: true, quietMs: QUIET, questionRemindMs: REMIND });
        const { w, id } = t;
        const versions = Array<number>(FILES).fill(1);
        const said: number[] = [];
        for (let n = 1; n <= FILES; n++) await t.submit(`${n}.md`);
        t.request([1, 2, 3].map((n) => `A${n}-1`));
        t.say({}, 'Go on.');
        for (const step of ops) {
          const before = JSON.stringify(w.coordinators.reviews(id));
          await run(t, step, versions, said);
          const rows = w.coordinators.reviews(id);
          if (step.op === 'cancel' && JSON.stringify(rows) !== before) seen.add('taken back');
          const table = rows.map((r) => [
            r.n,
            { state: r.state, version: r.version, entry: r.entry, request: r.request?.entry ?? null },
          ]);
          const read = fromTheThread(t.thread());
          expect(table).toEqual([...read].sort(([a], [b]) => a - b));
          for (const row of rows) seen.add(row.state);

          const open = rows.filter((r) => r.state === 'waiting');
          const requests = w.coordinators.reviewRequests(id);
          const files = requests.flatMap((r) => r.artifacts.map((a) => a.n));
          expect([...files].sort()).toEqual(open.map((r) => r.n));
          expect(t.worker().state).toMatchObject(open.length ? { waitingFor: 'review' } : { state: 'idle' });
          for (const notice of t.notices().filter((x) => x.event === 'review')) {
            const waits = requests.some((r) => 'E:' + r.entry === notice.ref);
            expect(w.coordinators.notices.check(id, notice.id, w.clock.now()) !== 'obsolete').toBe(waits);
          }
          const status = w.call(id, 'read_status');
          const text = status.ok ? status.text : '';
          for (const { n, state } of rows)
            expect(new RegExp(`^A${n}-\\d+ .*(waiting for|shelved by) the user`, 'm').test(text)).toBe(
              state === 'waiting' || state === 'shelved',
            );
        }
        // Everything said and answered, reminders of the program's own too, then nothing happens.
        while (t.router.unplayed().length) await t.answer();
        const waiting = w.coordinators.reviews(id).filter((r) => r.state === 'waiting');
        const shelved = w.coordinators.reviews(id).filter((r) => r.state === 'shelved');
        await w.tick(REMIND);
        const reminders = t.notices().filter((x) => x.event === 'question_reminder');
        expect(reminders.map((x) => x.payload)).toMatchObject(waiting.length ? [{ files: waiting.length }] : []);
        await w.tick(QUIET);
        const quiet = t.records('quiet').map((e) => ((e.content.shelved ?? []) as { id: string }[]).map((a) => a.id));
        expect(quiet).toEqual(waiting.length ? [] : [shelved.map((r) => `A${r.n}-${r.version}`)]);
        w.coordinators.end(id);
      }),
      { numRuns: runs(12) },
    );
    expect([...seen].sort()).toEqual(['comments', 'lgtm', 'shelved', 'taken back', 'waiting', 'withdrawn']);
  });
});
