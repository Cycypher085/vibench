import type { ActivityDataByKind, PausedBy } from '@vibench/http';
import type { EndedEvent } from '@vibench/sessions';
import { factsOf } from '../facts.ts';
import { type Reaction, errorTextOf, failed, issueNow, latestItem, raise, record } from './context.ts';
import { noteOnInterruption } from './recovery-failed.ts';

/**
 * ended (ingest.ts and activity-events.ts on session.ended, recovery.ts markInterrupted). failed: the issue's
 * error. Exited by itself (lost, the Dispatcher said exited) with nothing to do: the issue waits with the turn's
 * end. Lost otherwise, released, halted: the interruption's line, a pause by its data; the device brings it back
 * by itself when it was at work, or after Claude's pause (brief 决定 15), so no resume_needed. Stopped by its user:
 * nothing. A lost one the process's own answer told of (session_not_found, 决定 28 D6) stays down: the user resumes it
 * (resume_needed, session_lost; the old module's afterCommandFailure).
 */
export function ended(r: Reaction, event: EndedEvent): void {
  switch (event.reason) {
    case 'failed':
      return failed(r, errorTextOf(event.error, 'Agent 进程异常结束'), latestItem(r, ['session_ended'])?.id);
    case 'lost':
      if (event.error?.nativeReason === 'exited') {
        // Exited while compacting: no turn ended (activity-events.ts !compacting; 审阅组 5 S8).
        if (!event.lastEnd.wasWorking && latestItem(r, ['compaction', 'turn_end'])?.data.kind !== 'compaction')
          raise(r, 'turn_end');
        return;
      }
      return interrupted(r, event.stayDown === true);
    case 'released':
    case 'halted':
      return interrupted(r);
    default:
      return;
  }
}

/** Its line: the interruption's item of this run, none when the run wrote none (a start came after; 审阅组 5 S1). */
function interrupted(r: Reaction, stayDown = false): void {
  const latest = latestItem(r, ['session_interrupted', 'session_started']);
  const item = latest?.data.kind === 'session_interrupted' ? latest : undefined;
  const data = item?.data.kind === 'session_interrupted' && item.data.reason === 'paused' ? pausedData(item.data) : {};
  record(r, 'session_interrupted', data, item?.id);
  if (stayDown && r.current && !r.quiet && issueNow(r).status === 'running' && factsOf(r.tx, r.session).usageLimit?.phase !== 'waiting')
    raise(r, 'resume_needed', noteOnInterruption(r, 'session_lost'), 'session_lost');
}

/** A paused interruption's activity: who released the process, and after how long idle. */
function pausedData(item: { pausedBy?: PausedBy; idleMinutes?: number }): ActivityDataByKind['session_interrupted'] {
  return {
    paused: true,
    ...(item.pausedBy ? { pausedBy: item.pausedBy } : {}),
    ...(item.idleMinutes !== undefined ? { idleMinutes: item.idleMinutes } : {}),
  };
}
