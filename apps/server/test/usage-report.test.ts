import { DatabaseSync } from 'node:sqlite';
import { expect, it } from '@vibench/test-kit';
import { usageReport } from '../src/cli/usage-report.ts';

it('按本地日跨年汇总，区分窗口外用过和从未用过的入口，不写数据库', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE usage_daily(day TEXT, entry TEXT, source TEXT, count INTEGER);
    INSERT INTO usage_daily VALUES
      ('2026-12-29','page /','client',9),
      ('2026-12-30','page /v1','local',7),
      ('2026-12-31','page /','local',3),
      ('2027-01-01','page /','hosted',4);
    PRAGMA query_only=ON;
  `);
  const report = usageReport(db, 2, new Date(2027, 0, 1, 0, 1));
  expect(report).toContain('page /\t7\t2027-01-01\t3\t4\t0\t0\t0');
  expect(report).toContain('page /v1\t0\t2026-12-30');
  expect(report).toContain('page /v1/workbench\t0\t从未');
  expect(report).toContain('POST /agent/v1/comments\t0\t从未');
  expect(report).toContain('POST /api/projects/:projectId/issues\t0\t从未');
  expect(report).not.toContain('POST /api/usage/pages');
  expect(report).not.toContain('GET /');
  db.close();
});
