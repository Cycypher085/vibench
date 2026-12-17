import { and, asc, eq, sql } from 'drizzle-orm';
import type { Tx } from '../../db/client.ts';
import { sessions, type VerificationVerdict, type SessionSource } from '../../db/schema.ts';
import { itemRowOf, itemTable } from './items.ts';
import type { SessionRow } from '../views.ts';

export interface DecisionReport {
  development?: 'done' | 'unfinished' | 'none' | null;
  verification: 'done' | 'none';
  verdict?: VerificationVerdict | null;
  reviewReport?: boolean;
  plan?: boolean;
}
export interface DecisionContext {
  source: SessionSource;
  planning?: boolean;
  verificationMode: 'auto' | 'off';
  autoReview: boolean;
  round: { review: boolean; verification: boolean };
}
export type ReportDecision =
  | { verdict: VerificationVerdict }
  | { attention: 'plan' | 'turn_end' | 'development_done' | 'review_missing' | 'verification_missing' }
  | { followUp: 'review' | 'verification' };

/**
 * Who submits a plan through its Reporter (kb/plans/2026-11-11-plan-as-issue-data.md): an initial
 * session or one the user added, without plan mode, where a plan mode session submits its own.
 * Never an execution, Code Review, verification or merge session.
 */
export function canSubmitPlan(session: Pick<SessionRow, 'role' | 'source' | 'planMode'>): boolean {
  return session.role === 'coding' && (session.source === 'start' || session.source === 'manual') && !session.planMode;
}

/** Only facts and Issue settings decide the next step; no Agent services or writes. */
export function decide(report: DecisionReport, context: DecisionContext): ReportDecision {
  if (context.source === 'review' && !report.reviewReport) return { attention: 'review_missing' };
  if (report.verification === 'done') {
    if (!report.verdict) throw new Error('A completed verification requires a verdict');
    return { verdict: report.verdict };
  }
  // A plan waits for the user's review, whichever session submitted it: no follow-up starts.
  if (report.plan) return { attention: 'plan' };
  if (context.planning) return { attention: 'turn_end' };
  if (context.source === 'verification') return { attention: 'verification_missing' };
  if (context.source !== 'review') {
    if (report.development !== 'done') return { attention: 'turn_end' };
    if (context.autoReview && !context.round.review) return { followUp: 'review' };
  }
  if (context.verificationMode === 'auto' && !context.round.verification) return { followUp: 'verification' };
  return { attention: 'development_done' };
}

/** Same ordering as the main-session query, including rowid ties. Later sessions never count. */
export function roundOf(tx: Tx, session: Pick<SessionRow, 'id' | 'issueId'>): DecisionContext['round'] {
  const sequence = tx.select().from(sessions).where(and(eq(sessions.issueId, session.issueId), eq(sessions.role, 'coding')))
    .orderBy(asc(sessions.createdAt), asc(sql`${sessions}.rowid`)).all();
  const round = { review: false, verification: false };
  const end = sequence.findIndex(row => row.id === session.id);
  if (end < 0) return round;
  for (const row of sequence.slice(0, end + 1).reverse()) {
    if (['start', 'execute', 'manual'].includes(row.source)) break;
    if (row.source !== 'review' && row.source !== 'verification') continue;
    const items = itemTable(tx, row.id);
    const first = itemRowOf(items, tx.select().from(items).where(and(eq(items.sessionId, row.id), eq(items.kind, 'user_message')))
      .orderBy(asc(items.id)).get());
    if (first && 'origin' in first.data && first.data.origin === row.source) round[row.source] = true;
  }
  return round;
}
