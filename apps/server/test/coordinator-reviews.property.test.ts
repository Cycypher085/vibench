import { crdNotices } from '@vibench/coordinator';
import type { CoordinatorSummary } from '@vibench/http';
import { expect, it } from '@vibench/test-kit';
import { asc, eq } from 'drizzle-orm';
import { deckAttention, deckCoordinators, deckStats } from '../src/domain/deck/reads.ts';
import { coordinatorProject } from './support/coordinator.ts';
import { fc } from './support/property.ts';
import { reviewing } from './support/reviews.ts';

// Everywhere the user is told of files to review shows the same ones, the shelved never among them, whatever
// was asked, submitted, said, cancelled and withdrawn before: the page's data, the list of Coordinators, the
// Deck and its counts, and the notices still worth sending. That the state itself is what the Thread says, and
// the clocks and the Router's own reads, are held to in packages/coordinator/test/reviews.property.test.ts.

const FILES = 3;
const file = fc.integer({ min: 1, max: FILES });
const some = fc.uniqueArray(file, { minLength: 1, maxLength: FILES });
const op = fc.oneof(
  { weight: 1, arbitrary: fc.record({ op: fc.constant('submit' as const), n: file }) },
  { weight: 3, arbitrary: fc.record({ op: fc.constant('request' as const), files: some }) },
  { weight: 1, arbitrary: fc.record({ op: fc.constant('withdraw' as const), files: some }) },
  {
    weight: 4,
    arbitrary: fc.record({
      op: fc.constant('say' as const),
      n: file,
      what: fc.constantFrom('lgtm' as const, 'shelved' as const, 'comment' as const),
    }),
  },
  { weight: 2, arbitrary: fc.record({ op: fc.constant('cancel' as const) }) },
);

const reviewed = (attention: CoordinatorSummary['attention']) =>
  attention.flatMap((a) => (a.kind === 'review' ? [{ entry: a.entry, files: a.artifacts.map((f) => f.id) }] : []));

it('the page, the list, the Deck and the notices show the same files waiting (property, fixed seed)', async () => {
  const env = await coordinatorProject();
  const { server, host, user, coordinators } = env;
  const { db } = server.runtime;
  // Nothing settles a notice here: whether each still holds is asked after every step.
  server.runtime.coordinatorNotices.halt();
  const seen = new Set<string>();
  await fc.assert(
    fc.asyncProperty(fc.array(op, { minLength: 4, maxLength: 12 }), async (ops) => {
      const t = await reviewing(env);
      const { id } = t;
      const versions = Array<number>(FILES).fill(1);
      const latest = (n: number) => `A${n}-${versions[n - 1]}`;
      const said: number[] = [];
      for (let n = 1; n <= FILES; n++) await t.submit(`${n}.md`);
      expect(t.call('request_review', { artifacts: ['A1-1', 'A2-1'] }).ok).toBe(true);
      const say = (artifact: string, what: 'lgtm' | 'shelved' | 'comment') =>
        host.say(
          id,
          what === 'comment'
            ? { text: '', refs: [{ to: artifact, text: 'Shorter.' }] }
            : { text: '', review: [{ artifact, verdict: what }] },
          user,
        ).entry.seq;
      // The Deck's count is of every open Coordinator: a failed run must not leave its own to the next.
      try {
        for (const step of ops) {
          server.clock.advance(1000);
          if (step.op === 'submit') {
            await t.submit(`${step.n}.md`);
            versions[step.n - 1]!++;
          } else if (step.op === 'request') t.call('request_review', { artifacts: step.files.map(latest) });
          else if (step.op === 'withdraw')
            t.call('withdraw_review', { artifacts: step.files.map(latest), reason: 'Settled.' });
          else if (step.op === 'cancel') {
            const seq = said.pop();
            if (seq !== undefined) host.cancelMessage(id, seq);
          } else {
            try {
              said.push(say(latest(step.n), step.what));
            } catch (error) {
              expect(error).toMatchObject({ code: 'review_not_open' });
            }
          }

          const now = server.clock.now();
          const detail = host.detail(id, user);
          const waiting = detail.reviews.filter((r) => r.state === 'waiting').map((r) => latest(r.n));
          for (const { state } of detail.reviews) seen.add(state);
          const page = reviewed(detail.summary.attention);
          expect(page.flatMap((r) => r.files).sort()).toEqual(waiting);
          const listed = host.list(user).coordinators.find((c) => c.id === id)!;
          expect(listed.attention).toEqual(detail.summary.attention);
          const deck = deckAttention(db, {}, now).rows.filter((row) => row.coordinatorId === id);
          expect(reviewed(deck)).toEqual(page);
          expect(deck).toHaveLength(page.length);
          const row = deckCoordinators(db, {}, now).rows.find((r) => r.id === id)!;
          expect([row.attentionCount, listed.attentionCount]).toEqual([page.length, page.length]);
          expect(deckStats(db, {}, now).totals.waitingCount).toBe(page.length);
          const alive = db
            .select()
            .from(crdNotices)
            .where(eq(crdNotices.coordinatorId, id))
            .orderBy(asc(crdNotices.id))
            .all()
            .filter((n) => n.event === 'review' && coordinators.notices.check(id, n.id, now) !== 'obsolete');
          expect(alive.map((n) => n.ref)).toEqual(page.map((r) => 'E:' + r.entry));
        }
      } finally {
        coordinators.end(id);
      }
    }),
    // A run opens a Coordinator on the fake device: shrinking takes longer than the test may.
    { numRuns: Number(process.env.VIBENCH_PROPERTY_RUNS) || 5, endOnFailure: true },
  );
  expect([...seen].sort()).toEqual(['comments', 'lgtm', 'shelved', 'waiting', 'withdrawn']);
});
