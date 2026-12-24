import { asc, eq } from 'drizzle-orm';
import { describe, expect, it } from '@vibench/test-kit';
import { crdNotices } from '../src/schema.ts';
import type { RouterReason, RouterState } from '../src/types.ts';
import { fc, runs } from './support/property.ts';
import type { Ending } from './support/scripted-router.ts';
import { type Scripted, scripted } from './support/world.ts';

// S5 of kb/plans/coordinator/clocks-and-recovery.md「测试与验证」, the third and fourth properties, on the
// scripted Router: any run of the Router's failures and replies, a person's retries, words and jumps of
// time (some very large). Between two of a person's actions a batch is retried by itself at most twice;
// after the package gave up (final) nothing automatic happens; a batch counts its retries from zero; and
// whatever the jump, one tick moves each coordinator at most once.

const MINUTE = 60_000;

type Action =
  | { who: number; say: true }
  | { who: number; end: 'reply' | 'error' | 'lost' | 'start' | 'uncertain' | 'limit' | 'limit_manual' }
  | { who: number; retry: true }
  | { tick: number };

const who = fc.integer({ min: 0, max: 1 });
const action: fc.Arbitrary<Action> = fc.oneof(
  { arbitrary: who.map((w): Action => ({ who: w, say: true })), weight: 2 },
  {
    arbitrary: fc
      .record({
        who,
        end: fc.constantFrom('reply', 'error', 'lost', 'start', 'uncertain', 'limit', 'limit_manual' as const),
      })
      .map((a): Action => a),
    weight: 5,
  },
  { arbitrary: who.map((w): Action => ({ who: w, retry: true })), weight: 2 },
  {
    arbitrary: fc
      .constantFrom(0, 1_000, 30_000, 61_000, 10 * MINUTE, 31 * MINUTE, 6 * 60 * MINUTE, 3 * 24 * 60 * MINUTE)
      .map((ms): Action => ({ tick: ms })),
    weight: 5,
  },
);

interface Seen {
  state: RouterState;
  reason: RouterReason | null;
  attempts: number;
  /** The batch being processed and its stored count. */
  batch: { n: number; autoRetries: number } | null;
}

function ending(w: Scripted, kind: Exclude<Extract<Action, { end: unknown }>['end'], 'reply'>): Ending {
  const plan = (continueAt: string | null, manual: boolean) => ({
    resetsAt: continueAt,
    continueAt,
    manual,
    manualReason: manual ? ('reset_unknown' as const) : null,
    rearms: 0,
  });
  switch (kind) {
    case 'error':
      return { failed: 'turn_error', sawTurnEnd: true };
    case 'lost':
      return { failed: 'session_lost' };
    case 'start':
      return { failed: 'start_failed' };
    case 'uncertain':
      return { uncertain: true };
    case 'limit':
      return {
        failed: 'usage_limit',
        sawTurnEnd: true,
        limit: plan(new Date(w.clock.at + 2 * 60 * MINUTE).toISOString(), false),
      };
    case 'limit_manual':
      return { failed: 'usage_limit', sawTurnEnd: true, limit: plan(null, true) };
  }
}

describe("the Router's clock", () => {
  // Fifteen draws a test: all 150 in one went past its five seconds on a busy machine.
  const firsts = Array.from({ length: 10 }, (_, nth) => nth * 15);
  it.each(firsts)("from draw %i: retries a batch by itself at most twice between two of a person's actions, never after giving up, one move a tick", async (from) => {
    await fc.assert(
      fc.asyncProperty(fc.array(action, { minLength: 1, maxLength: 50 }), async (actions) => {
        // tick visits every open Coordinator, so a draw must start without earlier draws' work.
        const w = await scripted();
        const seen = (id: string): Seen => {
          const row = w.coordinator(id);
          const batch = w.batches(id).find((b) => b.state === 'processing');
          return {
            state: row.routerState,
            reason: row.routerReason,
            attempts: w.attempts(id).length,
            batch: batch ? { n: batch.n, autoRetries: batch.autoRetries } : null,
          };
        };
        const notices = (id: string) =>
          w.db.select().from(crdNotices).where(eq(crdNotices.coordinatorId, id)).orderBy(asc(crdNotices.id)).all();
        try {
          const ids = [w.create(), w.create()];
          /** Automatic retries of the current batch since a person's action (the model's own count). */
          const autos = new Map<string, { batch: number; count: number }>();
          for (const act of actions) {
            const before = ids.map(seen);
            if ('tick' in act) {
              await w.tick(act.tick);
              ids.forEach((id, i) => {
                const was = before[i]!;
                const now = seen(id);
                // At most one move: one new attempt at most, whatever the jump.
                expect(now.attempts - was.attempts).toBeLessThanOrEqual(1);
                // Given up: nothing automatic.
                if (was.state === 'stopped' && was.reason?.final) {
                  expect(now).toEqual(was);
                  return;
                }
                if (now.attempts === was.attempts) return;
                // A new attempt by itself: an automatic retry, unless it continues a usage limit on time.
                const continuing = was.state === 'waiting' && was.reason?.code === 'usage_limit';
                if (continuing) {
                  expect(now.batch!.autoRetries).toBe(was.batch!.autoRetries);
                  return;
                }
                const model = autos.get(id);
                const count = (model && model.batch === now.batch!.n ? model.count : 0) + 1;
                autos.set(id, { batch: now.batch!.n, count });
                expect(count).toBeLessThanOrEqual(2);
                expect(now.batch!.autoRetries).toBe(count);
              });
            } else {
              const id = ids[act.who]!;
              if ('say' in act) w.say(id, 'words');
              else if ('retry' in act) {
                try {
                  w.retry(id);
                  autos.delete(id);
                } catch {
                  // Refused: not stopped or waiting, or waiting for the device.
                }
              } else {
                const sent = w.router.sent.filter((one) => one.coordinatorId === id && !one.played).at(-1);
                if (!sent) continue;
                w.router.play({ end: act.end === 'reply' ? { replied: 'done' } : ending(w, act.end) }, sent);
              }
              await w.settle();
              const now = seen(id);
              // A batch counts from zero: a new one, and after a person's retry.
              if (now.batch && now.batch.n !== before[act.who]!.batch?.n) expect(now.batch.autoRetries).toBe(0);
              if ('retry' in act && now.attempts > before[act.who]!.attempts) {
                expect(now.batch!.autoRetries).toBe(0);
                expect(now.reason).toBeNull();
              }
            }
            for (const id of ids) {
              const row = seen(id);
              // The model's count and the stored one agree; final only with both retries used.
              const model = autos.get(id);
              if (row.batch && model?.batch === row.batch.n) expect(row.batch.autoRetries).toBe(model.count);
              if (row.reason?.final) expect(row.batch?.autoRetries).toBe(2);
              // One notice per thing told: never two on one record.
              const refs = notices(id).map((notice) => `${notice.event}:${notice.ref}:${notice.occurrence}`);
              expect(new Set(refs).size).toBe(refs.length);
            }
          }
        } finally {
          w.coordinators.close();
          w.client.close();
        }
      }),
      // A path of one number starts at that draw of the seed's.
      { numRuns: runs(15), path: String(from) },
    );
  });
});
