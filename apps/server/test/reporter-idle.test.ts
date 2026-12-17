import { describe, expect, it } from '@vibench/test-kit';
import { eq } from 'drizzle-orm';
import { afterIdleTurn } from '../src/domain/issue-sessions/reporter.ts';
import { sessions, issueRuns, sessionItems } from '../src/db/schema.ts';
import { reportFixture, T } from './support/report-fixture.ts';

describe('idle turn reporting gate', () => {
  it('marks a fresh turn reporting once without raising attention', () => {
    const { db } = reportFixture();
    try {
      db.update(sessions).set({ reportStatus: null, reportTurn: null, reporterSessionId: null }).where(eq(sessions.id, 's')).run();
      db.insert(sessionItems).values({ sessionId: 's', kind: 'tool_call', data: { kind: 'tool_call', toolUseId: 'work', name: 'Bash', summary: 'echo ok', state: 'done' }, createdAt: T, updatedAt: T }).run();
      db.insert(sessionItems).values({ sessionId: 's', kind: 'turn_end', data: { kind: 'turn_end', outcome: 'completed', subtype: 'success' }, createdAt: T, updatedAt: T }).run();
      const row = () => db.select().from(sessions).where(eq(sessions.id, 's')).get()!;
      const first = db.transaction(tx => afterIdleTurn(tx, row(), null, undefined, T));
      expect(first.reportDue).toBe(true); expect(row()).toMatchObject({ reportTurn: 1, reportStatus: 'reporting' });
      expect(db.select().from(issueRuns).get()?.attentionReason).toBeNull();
      expect(db.transaction(tx => afterIdleTurn(tx, row(), null, undefined, T)).reportDue).toBe(false);
    } finally { db.$client.close(); }
  });
  it.each(['question', 'plan', 'planning', 'merge'] as const)('keeps existing attention for %s', kind => {
    const { db } = reportFixture();
    try {
      db.update(sessions).set({ reportStatus: null, ...(kind === 'planning' ? { planMode: true } : kind === 'merge' ? { source: 'merge' } : {}) }).where(eq(sessions.id, 's')).run();
      const result = db.transaction(tx => afterIdleTurn(tx, tx.select().from(sessions).where(eq(sessions.id, 's')).get()!, kind === 'question' || kind === 'plan' ? kind : null, undefined, T));
      expect(result.reportDue).toBe(false); expect(db.select().from(issueRuns).get()?.attentionReason).toBe('turn_end');
    } finally { db.$client.close(); }
  });
});
