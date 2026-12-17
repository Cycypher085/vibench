import { eq } from 'drizzle-orm';
import type { RuntimeOptions } from '../../src/runtime.ts';
import { sessions } from '../../src/db/schema.ts';
import { newId } from '../../src/ids.ts';
import { requireSession } from '../../src/domain/queries.ts';
import { stageReport, applyReport } from '../../src/domain/issue-sessions/reports.ts';
/** Default for tests unrelated to Reporter: normal work turns immediately report unfinished. */
export const immediateReporter: NonNullable<RuntimeOptions['testReporter']> = (real, db, bus, now) => ({
  async begin(id) {
    const subject = requireSession(db, id);
    if (subject.reportStatus !== 'reporting' || subject.reporterSessionId) return;
    const events = db.transaction(tx => {
      const at = now().toISOString();
      const side = tx.insert(sessions).values({ id: newId('ses'), issueId: subject.issueId, deviceId: subject.deviceId, cwd: subject.cwd, prompt: '', planMode: false, name: 'reporter', role: 'side', source: 'report', subjectSessionId: id, status: 'ended', createdAt: at, updatedAt: at }).returning().get();
      tx.update(sessions).set({ reporterSessionId: side.id }).where(eq(sessions.id, id)).run();
      const report = stageReport(tx, side, { ...(['start', 'execute', 'manual'].includes(subject.source) ? { development: 'unfinished' as const } : {}), verification: 'none', conclusion: '回合结束' }, at);
      return applyReport(tx, requireSession(tx, id), report, at).webEvents;
    });
    bus.publish(events);
  },
  cancel: id => real.cancel(id), rerun: id => real.rerun(id), reread: id => real.reread(id),
  sideChanged: id => real.sideChanged(id), onReady: id => real.onReady(id),
  recoverAfterRestart: () => real.recoverAfterRestart(), close: () => real.close(),
});
