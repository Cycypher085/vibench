import { lastHandBack } from '../workers/direct.ts';
import { and, eq, max, ne } from 'drizzle-orm';
import type { Ctx } from '../context.ts';
import { coordinatorRow } from '../context.ts';
import { appendEntry } from '../control/thread.ts';
import type { Tx } from '../host.ts';
import { hasWaitingInputs } from '../entries.ts';
import { readWorkers } from '../reads.ts';
import { crdQuestions } from '../schema.ts';
import { setIdleReminded } from '../store.ts';
import type { WorkerIdleContent } from '../types.ts';
import { lastTaskClosedAt, tasksOnHand } from './on-hand.ts';

// kb/plans/coordinator/clocks-and-recovery.md「时钟」「空闲」(B3). An active Worker idle on its session's
// facts, every turn it ended already in the Thread (replyInFlight false: the Router must see what it handed
// in before deciding to keep or archive it), idle past idleRemindMs: worker_idle, once a spell. The spell
// starts at the latest idle, Question settlement, reopen or hand-back. With unfinished Tasks it is
// only shown on the Thread. Otherwise allow a full interval after the last Task closed before waking the Router.
// A Worker waiting for its Question, or one the user is talking with in its session (G1a), is waiting_user,
// outside the ordinary idle reminder. A direct conversation has its own threshold and a namespaced spell key.
// Being released (its process stopped) does not move when it went idle, so it is not told again
// for that.

/** When the Worker's current idle spell started. */
function spellStart(
  tx: Tx,
  coordinatorId: string,
  name: string,
  idleSince: string,
  reopenedAt: string | null,
  closedAt: string | null,
): string {
  const settled = tx
    .select({ at: max(crdQuestions.statusSince) })
    .from(crdQuestions)
    .where(
      and(
        eq(crdQuestions.coordinatorId, coordinatorId),
        eq(crdQuestions.forWorker, name),
        ne(crdQuestions.status, 'open'),
      ),
    )
    .get()?.at;
  return [closedAt, settled ?? null, reopenedAt, lastHandBack(tx, coordinatorId, name)].reduce<string>(
    (latest, at) => (at !== null && Date.parse(at) > Date.parse(latest) ? at : latest),
    idleSince,
  );
}

export function idleClock(ctx: Ctx, tx: Tx, coordinatorId: string, now: string): void {
  const reopenedAt = coordinatorRow(tx, coordinatorId)?.reopenedAt ?? null;
  for (const worker of readWorkers(ctx, tx, coordinatorId, false, now)) {
    const state = worker.state;
    if (!state || worker.replyInFlight) continue;
    const conversation = state.state === 'waiting_user' && state.waitingFor === 'conversation';
    if (!conversation && state.state !== 'idle') continue;
    if (hasWaitingInputs(tx, coordinatorId, worker.name)) continue;
    const tasks = tasksOnHand(tx, coordinatorId, worker.name);
    const pageOnly = !conversation && tasks.length > 0;
    const since = conversation
      ? reopenedAt && reopenedAt > state.since
        ? reopenedAt
        : state.since
      : spellStart(
          tx,
          coordinatorId,
          worker.name,
          state.since,
          reopenedAt,
          pageOnly ? null : lastTaskClosedAt(tx, coordinatorId, worker.name),
        );
    const key = conversation ? 'conversation:' + since : since;
    const threshold = conversation ? ctx.limits.conversationIdleMs : ctx.limits.idleRemindMs;
    if (Date.parse(now) - Date.parse(since) <= threshold || worker.idleRemindedFor === key) continue;
    setIdleReminded(tx, coordinatorId, worker.name, key);
    const content: WorkerIdleContent = {
      event: conversation ? 'conversation_idle' : 'worker_idle',
      worker: worker.name,
      since,
      tasks,
    };
    appendEntry(ctx, tx, coordinatorId, {
      at: now,
      kind: 'system.event',
      from: 'system',
      to: null,
      expects: pageOnly ? null : 'act',
      links: [worker.name, ...tasks],
      content: { ...content },
      byBatch: null,
      byAttempt: null,
      sessionId: null,
      turn: null,
      source: null,
    });
  }
}
