import type { RecoveredEvent } from '@vibench/sessions';
import { clearAttention } from '../attention.ts';
import { type Reaction, issueNow, record } from './context.ts';
import { continuedByRecovery } from './resumed.ts';
import { started } from './started.ts';

/**
 * recovered: the device brought the session back after its process was lost or halted (prepareResume of the
 * server's own resume). As a start, with the line that it came back by itself; resume_needed is over. One brought
 * back to compact is a start to compact: nothing.
 */
export function recovered(r: Reaction, event: RecoveredEvent): void {
  if (event.compact) return;
  started(r, event);
  const { name, agent, model, effort } = r.session;
  // Back for the usage limit's continue: that continue is its record (审阅组 5 B5).
  // Only a recovery with its own words is the server's resume: one with the user's input is theirs, whose command wrote
  // its record (resume, an answer) when it was given.
  const byUsageLimit = continuedByRecovery(r);
  if (event.continued && !byUsageLimit)
    record(r, 'session_started', {
      name,
      trigger: 'auto_resume',
      agent,
      model,
      effort,
      // With its own words to go on, as the old module's resume with origin auto_resume.
      continued: true as const,
    });
  if (r.current && !r.quiet && issueNow(r).attentionReason === 'resume_needed')
    r.webEvents.push(...clearAttention(r.tx, r.session.issueId, { by: 'agent' }, r.timestamp));
}
