import { expect, it } from '@vibench/test-kit';
import { issueChanged, latestRevisionByProject, revisionOf } from '../src/domain/issues/changes.ts';
import { bench, create } from './support/queue.ts';

it('同一毫秒两次通知都带新版本，重发只读，项目活动取最后一版', async () => {
  const b = await bench();
  b.server.clock.freeze();
  const { id, updatedAt } = (await create(b)).body.issue;
  b.db.transaction((tx) => {
    const send = (what: 'touched' | 'refreshed') => {
      const events = issueChanged(tx, id, updatedAt, what);
      expect(events).toHaveLength(1);
      const event = events[0]!;
      if (event.type !== 'issue.updated') throw new Error(event.type);
      expect(event.issue.revision).toBe(revisionOf(tx, id));
      expect(event.issue.updatedAt).toBe(updatedAt);
      return event.issue.revision;
    };
    const first = send('touched');
    const second = send('touched');
    expect(first > updatedAt && second > first).toBe(true);
    expect(send('refreshed')).toBe(second);
    expect(latestRevisionByProject(tx).get(b.project.id)).toBe(second);
  });
});

it('准备 worktree 时只改执行设置也会拒绝过期的启动', async () => {
  const b = await bench();
  b.server.clock.freeze();
  const { id } = (await create(b, { workspace: 'worktree', autoMerge: false })).body.issue;
  const release = b.dispatcher.hold('worktree.create');
  const starting = b.server.api.post('/api/issues/' + id + '/start');
  await b.dispatcher.waitForCommand('worktree.create');
  const edited = await b.server.api.patchCurrentIssue('/api/issues/' + id, { autoMerge: true });
  release();
  expect(edited.status).toBe(200);
  const result = await starting;
  expect(result.status).toBe(409);
  expect(result.body.error.code).toBe('issue_not_startable');
});

it('拖动草稿只改看板位置和版本，执行设置变更也不写 Issue 本身', async () => {
  const b = await bench();
  const { id, revision, updatedAt } = (await create(b)).body.issue;
  const snapshot = () =>
    ['issues', 'issue_activities', 'issue_attachments', 'issue_dependencies'].map((table) =>
      b.db.$client.prepare(`SELECT * FROM ${table}`).all(),
    );
  const before = snapshot();
  const todo = b.db.$client.prepare("SELECT id FROM categories WHERE type = 'todo'").get()!.id;
  const moved = await b.server.api.post('/api/issues/' + id + '/move', { categoryId: todo });
  expect(moved.body.issue.revision > revision).toBe(true);
  expect(moved.body.issue.updatedAt).toBe(updatedAt);
  expect(moved.body.issue.board.categoryId).toBe(todo);
  expect(snapshot()).toEqual(before);
  expect(b.db.$client.prepare('SELECT categoryId FROM kanban_placements WHERE issueId = ?').get(id)).toEqual({
    categoryId: todo,
  });
  const edited = await b.server.api.patchCurrentIssue('/api/issues/' + id, { autoMerge: true });
  expect(edited.body.issue.revision > moved.body.issue.revision).toBe(true);
  expect(edited.body.issue.updatedAt).toBe(updatedAt);
  expect(edited.body.issue.run.autoMerge).toBe(true);
  expect(snapshot()[0]).toEqual(before[0]);
  const renamed = await b.server.api.patchCurrentIssue('/api/issues/' + id, { title: '改了标题' });
  expect(renamed.body.issue.updatedAt > updatedAt).toBe(true);
  expect(renamed.body.issue.revision > edited.body.issue.revision).toBe(true);
});
