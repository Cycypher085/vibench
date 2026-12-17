import { describe, expect, it } from '@vibench/test-kit';
import type { FailReason, RouterReason, RouterState } from '../src/types.ts';
import { fc, runs } from './support/property.ts';
import type { Ending } from './support/scripted-router.ts';
import { type Scripted, scripted } from './support/world.ts';

// kb/plans/coordinator/coordinator-loop.md「测试与验证」, the second property: any run of reports
// (replied, failed, uncertain, waiting, resumed, stray), words and retries. At most one attempt is open
// at any time; the Router never processes with no attempt open; and after each step the Router's state is
// what the table「回报之后控制层做什么」(and the retry's three rows) says it is, from the facts before it.
// No tick runs here: the automatic retries (10a, router-clock.ts) have a property of their own
// (router-clock.property.test.ts), so a failure only stops the Router.

const FAILS: FailReason[] = [
  'turn_error',
  'interrupted',
  'usage_limit',
  'session_lost',
  'session_halted',
  'session_failed',
  'session_stopped',
  'recovery_failed',
  'start_failed',
  'input_failed',
];
const DEVICE = ['device_offline', 'claude_halted'] as const;

type Action =
  | { say: true }
  | { end: Ending }
  | { waiting: (typeof DEVICE)[number]; seq: number }
  | { resumed: number }
  | { retry: true }
  | { unusable: true };

const action = fc.oneof(
  { arbitrary: fc.constant<Action>({ say: true }), weight: 2 },
  {
    arbitrary: fc
      .oneof(
        fc.constant<Ending>({ replied: 'done' }),
        fc
          .record({ failed: fc.constantFrom(...FAILS), sawTurnEnd: fc.boolean() })
          .map(
            (end): Ending =>
              end.failed === 'usage_limit'
                ? {
                    ...end,
                    sawTurnEnd: true,
                    limit: { resetsAt: null, continueAt: null, manual: true, manualReason: 'reset_unknown', rearms: 0 },
                  }
                : end,
          ),
        fc.constant<Ending>({ uncertain: true }),
        fc.constant<Ending>({ stray: 'mine' }),
      )
      .map((end): Action => ({ end })),
    weight: 6,
  },
  { arbitrary: fc.record({ waiting: fc.constantFrom(...DEVICE), seq: fc.integer({ min: 1, max: 3 }) }), weight: 1 },
  { arbitrary: fc.integer({ min: 1, max: 3 }).map((seq): Action => ({ resumed: seq })), weight: 1 },
  { arbitrary: fc.constant<Action>({ retry: true }), weight: 3 },
  { arbitrary: fc.constant<Action>({ unusable: true }), weight: 1 },
);

interface Facts {
  state: RouterState;
  reason: RouterReason | null;
  /** The attempt still open, and whether it is uncertain. */
  open: { batch: number; n: number; uncertain: boolean } | null;
  /** Words to answer that wait, not sent. */
  wakes: boolean;
}

interface OpenRow {
  batch: number;
  n: number;
  outcome: string | null;
  /** null: an attempt whose batch is missing (a left join, so that it is not hidden). */
  batchState: string | null;
}

/**
 * What the property reads after each step, straight from the tables with statements prepared once (a
 * query built anew each time cost most of the run), and not through the package's own reads.
 */
function observer(w: Scripted) {
  const router = w.client.prepare('SELECT router_state AS state, router_reason AS reason FROM crd_coordinators WHERE id = ?');
  const open = w.client.prepare(
    `SELECT a.batch AS batch, a.n AS n, a.outcome AS outcome, b.state AS batchState
     FROM crd_batch_attempts a LEFT JOIN crd_batches b ON b.coordinator_id = a.coordinator_id AND b.n = a.batch
     WHERE a.coordinator_id = ? AND a.ended_at IS NULL`,
  );
  const wakes = w.client.prepare(
    "SELECT 1 FROM crd_entries WHERE coordinator_id = ? AND in_batch IS NULL AND expects = 'reply' LIMIT 1",
  );
  return {
    /** Every attempt still open, with its batch's state. */
    open: (id: string) => open.all(id) as unknown as OpenRow[],
    facts(id: string): Facts {
      const row = router.get(id) as { state: RouterState; reason: string | null };
      const [first] = this.open(id);
      return {
        state: row.state,
        reason: row.reason === null ? null : (JSON.parse(row.reason) as RouterReason),
        open: first ? { batch: first.batch, n: first.n, uncertain: first.outcome === 'uncertain' } : null,
        wakes: wakes.get(id) !== undefined,
      };
    },
  };
}

type Expected = { state: RouterState; code?: string; waitSeq?: number } | 'unchanged';

/** What the table says the Router is after the action, from the facts before it. */
function expected(before: Facts, act: Action, onOpen: boolean): Expected {
  const deviceWait = before.state === 'waiting' && DEVICE.includes(before.reason?.code as (typeof DEVICE)[number]);
  if ('say' in act) return before.state === 'idle' ? { state: 'processing' } : 'unchanged';
  if ('unusable' in act) return 'unchanged';
  if ('retry' in act) {
    if (before.state !== 'stopped' && before.state !== 'waiting') return 'unchanged';
    if (deviceWait && before.open) return 'unchanged';
    return { state: 'processing' };
  }
  if ('resumed' in act)
    return before.state === 'waiting' && before.reason?.waitSeq === act.resumed && before.open
      ? { state: 'processing' }
      : 'unchanged';
  if ('waiting' in act) {
    if (!before.open) return 'unchanged';
    if (before.state === 'processing' || deviceWait) return { state: 'waiting', code: act.waiting, waitSeq: act.seq };
    return 'unchanged';
  }
  const end = act.end;
  if ('stray' in end || !onOpen) return 'unchanged';
  if ('replied' in end) return { state: before.wakes ? 'processing' : 'idle' };
  if ('uncertain' in end) return before.open?.uncertain ? 'unchanged' : { state: 'stopped', code: 'uncertain' };
  return end.failed === 'usage_limit'
    ? { state: 'waiting', code: 'usage_limit' }
    : { state: 'stopped', code: end.failed };
}

describe("the Router's state", () => {
  it('follows the table, step by step, with at most one attempt open and none missing', async () => {
    const w = await scripted();
    const look = observer(w);
    await fc.assert(
      fc.asyncProperty(fc.array(action, { minLength: 1, maxLength: 40 }), async (actions) => {
        // A coordinator of its own each run, on one world (a database each run would cost most of the time).
        const id = w.create();
        for (const act of actions) {
          const before = look.facts(id);
          const sent = w.router.sent.filter((one) => one.coordinatorId === id).at(-1);
          const onOpen = !!sent && !!before.open && sent.batch === before.open.batch && sent.n === before.open.n;
          if ('say' in act) w.say(id, 'words');
          else if ('end' in act) {
            if (!sent) continue;
            w.router.play({ end: act.end }, sent);
          } else if ('waiting' in act) {
            if (!sent) continue;
            w.router.waiting(sent, act.waiting, act.seq);
          } else if ('resumed' in act) {
            if (!sent) continue;
            w.router.resumed(sent, act.resumed);
          } else if ('retry' in act) {
            try {
              w.retry(id);
            } catch {
              // Refused: checked below, nothing may have changed.
            }
          } else if (sent) w.router.unusable.add(sent.sessionId);
          await w.settle();

          const after = look.facts(id);
          const want = expected(before, act, onOpen);
          if (want === 'unchanged') {
            expect({ state: after.state, reason: after.reason }).toEqual({
              state: before.state,
              reason: before.reason,
            });
          } else {
            expect(after.state).toBe(want.state);
            if (want.code !== undefined) expect(after.reason?.code).toBe(want.code);
            if (want.waitSeq !== undefined) expect(after.reason?.waitSeq).toBe(want.waitSeq);
            if (want.state === 'processing' || want.state === 'idle') expect(after.reason).toBeNull();
          }
          const open = look.open(id);
          expect(open.length).toBeLessThanOrEqual(1);
          if (after.state === 'processing') expect(open).toHaveLength(1);
          if (after.state === 'idle') expect(open).toEqual([]);
          if (after.state === 'waiting' && after.reason?.code !== 'usage_limit') expect(open).toHaveLength(1);
          if (open[0]) expect(open[0].batchState).toBe('processing');
        }
      }),
      { numRuns: runs(200) },
    );
  });
});
