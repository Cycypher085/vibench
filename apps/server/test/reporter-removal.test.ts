import { runOf } from '../src/domain/issue-sessions/runs.ts';
import { describe, expect, it } from '@vibench/test-kit';
import { eq } from 'drizzle-orm';
import { sessionReports, sessionReportFiles, sessions, categories } from '../src/db/schema.ts';
import { stageReport, applyReport } from '../src/domain/issue-sessions/reports.ts';
import { removalScope, removeSessions } from '../src/domain/issue-sessions/removal-scope.ts';
import { reportFixture, T } from './support/report-fixture.ts';

describe('Reporter removal references', () => {
  it.each(['staged', 'applied'] as const)('removes subject, Reporter and %s report together', status => {
    const { db, subject, reporter } = reportFixture();
    try {
      db.insert(categories).values({ id: 'backlog', projectId: 'p', name: 'backlog', type: 'backlog', description: '', position: 0, createdAt: T, updatedAt: T }).run();
      db.transaction(tx => {
        const report = stageReport(tx, reporter, { development: 'unfinished', verification: 'none', conclusion: '未完成' }, T);
        if (status === 'applied') applyReport(tx, subject, report, T);
      });
      const scope = removalScope(db, 'i', ['s']);
      expect(scope.ids).toEqual(expect.arrayContaining(['s', 'r']));
      db.transaction(tx => removeSessions(tx, runOf(tx, 'i'), scope, T));
      expect(db.select().from(sessionReports).all()).toHaveLength(0);
      expect(db.select().from(sessionReportFiles).all()).toHaveLength(0);
      expect(db.select().from(sessions).all()).toHaveLength(0);
    } finally { db.$client.close(); }
  });
});
