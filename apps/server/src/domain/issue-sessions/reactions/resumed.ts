import type { ResumedEvent } from '@vibench/sessions';
import { changeActivityData, latestActivity } from '../activities.ts';
import { type Reaction, record } from './context.ts';

/**
 * resumed with the usage limit: the device continued by itself when the wait was over (quota.ts continueDue). Its
 * activity as the old module's send wrote it, resumed false; when the process was gone a recovery follows, and
 * continuedByRecovery makes it resumed (审阅组 5 B5). The device's offline wait over: nothing here.
 */
export function resumed(r: Reaction, event: ResumedEvent): void {
  if (event.wait !== 'usage_limit') return;
  record(r, 'usage_limit_continued', { by: 'auto', resumed: false });
}

/**
 * A recovery that brings the session back for the usage limit's continue: the latest of its continues, starts and
 * interruptions is an automatic continue not yet resumed (the interruption came before the continue, the process
 * was gone when it came). It becomes resumed, as the old module's resume wrote it, and is the recovery's record.
 */
export function continuedByRecovery(r: Reaction): boolean {
  const latest = latestActivity(r.tx, r.session.id, ['usage_limit_continued', 'session_started', 'session_interrupted']);
  if (latest?.kind !== 'usage_limit_continued') return false;
  const data = latest.data as { by: 'auto' | 'manual'; resumed: boolean };
  if (data.by !== 'auto' || data.resumed) return false;
  r.webEvents.push(...changeActivityData(r.tx, latest, { ...data, resumed: true }, r.timestamp));
  return true;
}
