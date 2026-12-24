import { workerWaitCheck } from '@vibench/prompts';
import { backgroundInput } from '../composer/clocks.ts';
import type { Ctx } from '../context.ts';
import { appendEntry } from '../control/thread.ts';
import type { Tx } from '../host.ts';
import { recordWorkerInput, setWorkerWait } from '../store.ts';
import type { WorkerWaitCheckContent } from '../types.ts';
import { sendToWorker } from '../workers/sessions.ts';
import { waitCheckOf } from '../workers/stall.ts';
import { tasksOnHand } from './on-hand.ts';
import type { RoundReads } from './round.ts';

// kb/plans/2026-12-22-background-wait-check.md. A Worker whose turn is over while background tasks run (only
// claude reports them) is asked to look at them and say what shows that they get on: by the age of the oldest
// (workers/stall.ts waitCheckOf), not by its own activity, which a turn of any kind renews. The Worker is asked and
// not the Router: it knows how long they normally take and can look. The Thread's record does not wake the Router,
// which reads it with the reply. In a turn, out of sight or waiting for a limit there is no wait to read, and one the
// user talks with is left alone; a check that is still due goes out once that is over. What cannot be sent is not
// counted and tried again the next round.

export function waitClock(ctx: Ctx, tx: Tx, coordinatorId: string, now: string, reads: RoundReads): void {
  for (const { worker, reading } of reads.workers(tx)) {
    const wait = reading?.wait;
    if (!wait || worker.takenOverAt) continue;
    const { name } = worker;
    const count = waitCheckOf(wait, worker, ctx.limits, now);
    if (count === null) continue;
    const text = workerWaitCheck(count, backgroundInput(wait.tasks, now)!);
    const sent = sendToWorker(ctx, tx, coordinatorId, name, text, { origin: 'coordinator_wait_check' });
    if ('refusal' in sent) continue;
    setWorkerWait(tx, coordinatorId, name, { waitCheckedAt: now, waitCount: count });
    const tasks = tasksOnHand(tx, coordinatorId, name);
    const content: WorkerWaitCheckContent = {
      event: 'worker_wait_check',
      worker: name,
      session: reading.session,
      count,
      oldestSince: wait.since,
      tasks,
      backgroundTaskDetails: reading.background.backgroundTaskDetails!,
    };
    const seq = appendEntry(ctx, tx, coordinatorId, {
      at: now,
      kind: 'system.event',
      from: 'system',
      to: null,
      expects: 'info',
      links: [name, ...tasks],
      content: { ...content },
      byBatch: null,
      byAttempt: null,
      sessionId: null,
      turn: null,
      source: null,
    });
    recordWorkerInput(tx, coordinatorId, seq, sent.sessionId, sent.inputId);
  }
}
