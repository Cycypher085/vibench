import { expect, it } from '@vibench/test-kit';
import { ISSUE_STATUSES, type CategoryType, type IssueStatus } from '../src/db/schema.ts';
import { typesAllowedFor } from '../src/domain/kanban/follow.ts';
import { firstCategoryOfType, placementOf } from '../src/domain/kanban/categories.ts';
import { setRunStatus } from '../src/domain/issue-sessions/runs.ts';
import { clearAttention, raiseAttention } from '../src/domain/issue-sessions/attention.ts';
import { bench, create, holding, planned } from './support/queue.ts';

// Frozen copy of the single-status rule before A1b.
function legacy(status: IssueStatus, toMerge = false): readonly CategoryType[] {
  if (status === 'pending_merge' || (toMerge && !['draft', 'done', 'cancelled'].includes(status))) return ['to_merge'];
  switch (status) {
    case 'draft': return ['backlog', 'todo'];
    case 'pending_acceptance': return ['in_review'];
    case 'done': case 'cancelled': return ['done'];
    default: return ['in_progress'];
  }
}

it('逐一核对 60 种组合，状态相符时与拆分前的规则相同', () => {
  for (const status of ISSUE_STATUSES) {
    const aligned = status === 'done' ? 'done' : status === 'cancelled' ? 'dropped' : 'open';
    for (const state of ['open', 'done', 'dropped'] as const) {
      for (const marked of [false, true]) {
        const active = !['draft', 'done', 'cancelled'].includes(status);
        const expected = state === aligned || active ? legacy(status, marked)
          : state === 'open' ? ['backlog', 'todo'] : ['done'];
        expect({ status, state, marked, types: typesAllowedFor(state, status, marked) })
          .toEqual({ status, state, marked, types: expected });
      }
    }
  }
});

it('状态写入的事务内先挪好列，再把该列放进推送', async () => {
  const b = await bench();
  const { id } = (await create(b)).body.issue;
  b.db.transaction((tx) => {
    const target = firstCategoryOfType(tx, b.project.id, 'in_review').id;
    const events = setRunStatus(tx, id, { status: 'pending_acceptance', errorText: null }, b.server.clock.now().toISOString());
    expect(placementOf(tx, id).categoryId).toBe(target);
    expect(events).toMatchObject([{ type: 'issue.updated', issue: { id, board: { categoryId: target } } }]);
  });
});

it('移动草稿、关注升降和审阅 plan 后入队都让项目最近活动时间前进', async () => {
  const b = await bench();
  const { id } = (await create(b)).body.issue;
  const latest = async () => (await b.server.api.get('/api/projects')).body.projects[0].lastActivityAt;
  async function advances(action: (timestamp: string) => Promise<unknown> | void) {
    const before = await latest();
    b.server.clock.advance(1000);
    await action(b.server.clock.now().toISOString());
    expect((await latest()) > before).toBe(true);
  }
  await advances(async () => {
    const categoryId = firstCategoryOfType(b.db, b.project.id, 'todo').id;
    expect((await b.server.api.post('/api/issues/' + id + '/move', { categoryId })).status).toBe(200);
  });
  const holder = await holding(b);
  await advances((time) => {
    b.db.transaction((tx) => raiseAttention(tx, holder.id, 'interrupted', {}, time));
  });
  await advances((time) => {
    b.db.transaction((tx) => clearAttention(tx, holder.id, { by: 'agent' }, time));
  });
  const { path } = await planned(b);
  await advances(async () => {
    const queued = await b.server.api.post(path + '/execute', { queue: true });
    expect(queued.body.issue.run.status).toBe('waiting');
  });
});
