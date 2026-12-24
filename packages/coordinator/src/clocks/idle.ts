import { lastHandBacks } from '../workers/direct.ts';
import type { Ctx } from '../context.ts';
import { coordinatorRow } from '../context.ts';
import { appendEntry } from '../control/thread.ts';
import type { Tx } from '../host.ts';
import { lastReviewed } from '../components/reviews.ts';
import { hasWaitingInputs } from '../entries.ts';
import { lastSettled } from '../components/questions.ts';
import { setIdleReminded } from '../store.ts';
import type { WorkerIdleContent } from '../types.ts';
import { lastTaskClosed, tasksByHolder } from './on-hand.ts';
import type { RoundReads } from './round.ts';

// kb/plans/coordinator/clocks-and-recovery.md「时钟」「空闲」(B3). An active Worker idle on its session's
// facts, every turn it ended already in the Thread (replyInFlight false: the Router must see what it handed
// in before deciding to keep or archive it), idle past idleRemindMs: worker_idle, once a spell. The spell
// starts at the latest idle, Question settlement, end of a wait for the user to review its file, reopen or hand-back. With unfinished Tasks it is
// only shown on the Thread. Otherwise allow a full interval after the last Task closed before waking the Router.
// A Worker waiting for its Question or its file, or one the user is talking with in its session (G1a), is waiting_user,
// outside the ordinary idle reminder. A direct conversation has its own threshold and a namespaced spell key.
// Being released (its process stopped) does not move when it went idle, so it is not told again
// for that.

/** What can start an idle spell later than the state did, by Worker, each read once for all of them. */
function spellFacts(tx: Tx, coordinatorId: string) {
  return {
    reopenedAt: coordinatorRow(tx, coordinatorId)?.reopenedAt ?? null,
    tasks: tasksByHolder(tx, coordinatorId),
    closed: lastTaskClosed(tx, coordinatorId),
    settled: lastSettled(tx, coordinatorId),
    reviewed: lastReviewed(tx, coordinatorId),
    handedBack: lastHandBacks(tx, coordinatorId),
  };
}

export function idleClock(ctx: Ctx, tx: Tx, coordinatorId: string, now: string, reads: RoundReads): void {
  const past = (since: string, threshold: number) => Date.parse(now) - Date.parse(since) > threshold;
  const idle = reads.workers(tx).flatMap(({ worker }) => {
    const { state } = worker;
    if (!state || worker.replyInFlight) return [];
    const conversation = state.state === 'waiting_user' && state.waitingFor === 'conversation';
    if (!conversation && state.state !== 'idle') return [];
    const threshold = conversation ? ctx.limits.conversationIdleMs : ctx.limits.idleRemindMs;
    // A spell starts with the state or later: one not past the threshold by the state needs no more reading.
    return past(state.since, threshold) ? [{ worker, idleSince: state.since, conversation, threshold }] : [];
  });
  if (!idle.length) return;
  const facts = spellFacts(tx, coordinatorId);
  for (const { worker, idleSince, conversation, threshold } of idle) {
    const { name } = worker;
    const tasks = facts.tasks.get(name) ?? [];
    const pageOnly = !conversation && tasks.length > 0;
    const starts = conversation
      ? [facts.reopenedAt]
      : [
          pageOnly ? null : facts.closed.get(name),
          facts.settled.get(name),
          facts.reviewed.get(name),
          facts.reopenedAt,
          facts.handedBack.get(name),
        ];
    const since = starts.reduce<string>(
      (latest, at) => (at && Date.parse(at) > Date.parse(latest) ? at : latest),
      idleSince,
    );
    const key = conversation ? 'conversation:' + since : since;
    if (!past(since, threshold) || worker.idleRemindedFor === key) continue;
    if (hasWaitingInputs(tx, coordinatorId, name)) continue;
    setIdleReminded(tx, coordinatorId, name, key);
    const content: WorkerIdleContent = {
      event: conversation ? 'conversation_idle' : 'worker_idle',
      worker: name,
      since,
      tasks,
    };
    appendEntry(ctx, tx, coordinatorId, {
      at: now,
      kind: 'system.event',
      from: 'system',
      to: null,
      expects: pageOnly ? null : 'act',
      links: [name, ...tasks],
      content: { ...content },
      byBatch: null,
      byAttempt: null,
      sessionId: null,
      turn: null,
      source: null,
    });
  }
}
