import { effectivePreference } from '../src/preference/effective.ts';
import { asc, eq } from 'drizzle-orm';
import { describe, expect, it } from '@vibench/test-kit';
import { crdDecisions, crdNotices } from '../src/schema.ts';
import { type Scripted, type Seam, scripted, seam, threadShape } from './support/world.ts';

// kb/plans/coordinator/coordinator-loop.md「测试与验证」: the same story on both environments must leave
// the same Thread, Status and Decisions. That is the proof that K18's two runs of the Router can be
// swapped: the control layer cannot tell the harness from the scripted Router.

const STATUS = { goal: 'a shop', summary: 'nothing yet', next: 'the cart', title: 'Shop' };
const DECISION = { chose: 'Stripe', why: 'they use it', links: ['E:1'] };

function outcome(w: Seam | Scripted, id: string) {
  const coordinator = w.coordinator(id);
  return {
    thread: threadShape(w.thread(id)),
    status: {
      title: coordinator.title,
      titleSetBy: coordinator.titleSetBy,
      goal: coordinator.goal,
      summary: coordinator.summary,
      next: coordinator.next,
    },
    router: { state: coordinator.routerState, reason: coordinator.routerReason },
    decisions: w.db
      .select()
      .from(crdDecisions)
      .where(eq(crdDecisions.coordinatorId, id))
      .orderBy(asc(crdDecisions.n))
      .all()
      .map(({ chose, why, by, links, createdEntry }) => ({ chose, why, by, links, createdEntry })),
    attempts: w.attempts(id).map(({ batch, n, via, outcome, sawTurnEnd, routerSession }) => ({
      batch,
      n,
      via,
      outcome,
      sawTurnEnd,
      routerSession,
    })),
    batches: w.batches(id).map(({ n, state, autoRetries }) => ({ n, state, autoRetries })),
    routerSessions: w.routerSessions(id).map(({ n, endedAt }) => ({ n, ended: endedAt !== null })),
    notices: w.db
      .select()
      .from(crdNotices)
      .where(eq(crdNotices.coordinatorId, id))
      .orderBy(asc(crdNotices.id))
      .all()
      .map(({ event, ref, occurrence, payload }) => ({ event, ref, occurrence, payload })),
  };
}

describe('one story, both runs of the Router', () => {
  it('uses the same per-session threshold on both runs without changing another Coordinator', async () => {
    const harness = await seam({ contextLimit: 130000 });
    const script = await scripted({ contextLimit: 130000 });
    for (const w of [harness, script]) {
      for (const custom of [true, false]) {
        const preference = effectivePreference([], {
          catalog: { claude: { sonnet: [] }, codex: false },
          builtin: 'coordinator: {models: [sonnet], context_limit: ' + (custom ? 160000 : 150000) + '}',
          appliedAt: 'today',
        });
        const id = w.create({ preference });
        expect(w.coordinators.routerContextLimit(w.coordinator(id), null).tokens).toBe(custom ? 160000 : 150000);
        w.say(id, 'hello');
        await w.settle();
        const sessionId = w.routerSessions(id)[0]!.sessionId;
        if (w === harness) {
          await harness.started(id);
          await harness.turn(id, { reply: 'ok' });
          const usage = { usedTokens: 140_000, windowTokens: 1_000_000, at: new Date(w.clock.at).toISOString() };
          harness.client
            .prepare('UPDATE as_sessions SET context_usage = ? WHERE id = ?')
            .run(JSON.stringify(usage), sessionId);
        } else {
          script.router.play({ end: { replied: 'ok' } }, script.router.sent.at(-1)!);
          script.router.usedTokens.set(sessionId, 140_000);
        }
        await w.settle();
        await w.tick(4_000);
        if (custom)
          w.coordinators.setRouterSwitchThreshold(id, {
            sessionId,
            expectedOverrideTokens: null,
            windowTokens: 1_000_000,
            tokens: 120_000,
          });
        w.say(id, 'next');
        await w.settle();
        expect(w.attempts(id)[1]!.via).toBe(custom ? 'replace' : 'deliver');
      }
    }
  });

  it('say, two calls, a reply: the same Thread, Status and Decisions', async () => {
    const harness = await seam();
    const a = harness.create();
    harness.say(a, 'hello');
    await harness.settle();
    await harness.started(a);
    expect(harness.call(a, 'write_status', STATUS)).toMatchObject({ ok: true });
    expect(harness.call(a, 'record_decision', DECISION)).toMatchObject({ ok: true });
    await harness.turn(a, { reply: 'set up' });

    const script = await scripted();
    const b = script.create();
    script.say(b, 'hello');
    await script.settle();
    script.router.play({
      calls: [
        { tool: 'write_status', args: STATUS },
        { tool: 'record_decision', args: DECISION },
      ],
      end: { replied: 'set up' },
    });
    await script.settle();

    expect(outcome(script, b)).toEqual(outcome(harness, a));
    expect(outcome(harness, a).thread).toHaveLength(4);
    expect(outcome(harness, a).router.state).toBe('idle');
  });

  it('a batch failing three times (10a): the same session, a new one, given up with one notice, on both', async () => {
    const harness = await seam();
    const a = harness.create();
    harness.say(a, 'hello');
    await harness.settle();
    await harness.started(a);
    await harness.turn(a, { end: 'error', errorText: 'API Error: 500' });
    await harness.tick(1_000);
    await harness.turn(a, { end: 'error', errorText: 'API Error: 500' });
    await harness.tick(1_000);
    await harness.started(a);
    await harness.turn(a, { end: 'error', errorText: 'API Error: 500' });
    await harness.tick(1_000);

    const script = await scripted();
    const b = script.create();
    script.say(b, 'hello');
    await script.settle();
    for (let i = 0; i < 3; i++) {
      script.router.play({ end: { failed: 'turn_error', sawTurnEnd: true, error: 'API Error: 500' } });
      await script.settle();
      await script.tick(1_000);
    }

    expect(outcome(script, b)).toEqual(outcome(harness, a));
    expect(outcome(harness, a).router).toMatchObject({ state: 'stopped', reason: { code: 'turn_error', final: true } });
    expect(outcome(harness, a).attempts.map((attempt) => attempt.via)).toEqual(['deliver', 'deliver', 'replace']);
    expect(outcome(harness, a).notices).toHaveLength(1);
  });

  it('a turn over its time (10a): stopped and retried in a new session at once, on both', async () => {
    const harness = await seam();
    const a = harness.create();
    harness.say(a, 'hello');
    await harness.settle();
    await harness.started(a);
    await harness.tick(31 * 60_000);

    const script = await scripted();
    const b = script.create();
    script.say(b, 'hello');
    await script.settle();
    await script.tick(31 * 60_000);

    expect(outcome(script, b)).toEqual(outcome(harness, a));
    expect(outcome(harness, a).attempts).toMatchObject([{ outcome: 'failed' }, { via: 'replace', outcome: null }]);
  });
});
