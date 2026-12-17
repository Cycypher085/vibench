import { expect, it } from '@vibench/test-kit';
import { eq } from 'drizzle-orm';
import { issueRuns, issues } from '../src/db/schema.ts';
import { runOf } from '../src/domain/issue-sessions/runs.ts';
import { issueChanged } from '../src/domain/issues/changes.ts';
import { bench, create } from './support/queue.ts';

it('启动版本只跳过连续标记和刷新，含无执行行及旧版本为 NULL 的首次更新', async () => {
  const b = await bench();
  b.server.clock.freeze();
  const { id, revision } = (await create(b)).body.issue;
  b.db.delete(issueRuns).run();
  let seed = 20261213;
  let publicVersion = revision;
  let start = revision;
  let updated = revision;
  const changes = ['planned', 'planned', 'refreshed', 'touched', 'edited'] as const;
  b.db.transaction((tx) => {
    for (let i = 0; i < 70; ++i) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const change = changes[i < changes.length ? i : seed % changes.length]!;
      if (change === 'planned')
        tx.update(issues)
          .set({ planned: !runOf(tx, id).planned })
          .where(eq(issues.id, id))
          .run();
      const [event] = issueChanged(tx, id, revision, change);
      if (change !== 'refreshed') publicVersion = new Date(Date.parse(publicVersion) + 1).toISOString();
      if (change === 'touched' || change === 'edited') start = publicVersion;
      if (change === 'planned' || change === 'edited') updated = publicVersion;
      expect(runOf(tx, id)).toMatchObject({ revision: publicVersion, startRevision: start, updatedAt: updated });
      expect(event).toMatchObject({ type: 'issue.updated', issue: { revision: publicVersion, updatedAt: updated } });
      if (event?.type === 'issue.updated') expect(event.issue).not.toHaveProperty('startRevision');
    }
    expect(tx.select().from(issueRuns).all()).toEqual([]);
  });
});
