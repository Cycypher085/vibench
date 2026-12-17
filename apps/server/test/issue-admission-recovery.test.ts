import { expect, it } from '@vibench/test-kit';
import { AppError } from '../src/errors.ts';
import { pendingOf } from '../src/domain/issue-sessions/queue.ts';
import { requireIssue } from '../src/domain/issues/core.ts';
import { setDeckState } from '../src/domain/deck/issue-writes.ts';
import { issueView } from '../src/domain/issue-views/issue.ts';
import { counts, launched, outcomes, pauseSelection, requeue, waiting, withAttachment } from './support/admission.ts';
import { history } from './support/issue-state.ts';
import { startedBy } from './support/engine.ts';
import { bench, create } from './support/queue.ts';
import { ownerUserId } from '../src/domain/queries.ts';

it('独立立即开始保留缺失、执行结束和未排队的错误优先级', async () => {
  const b = await bench();
  const { id } = (await create(b)).body.issue;
  const now = (issueId: string) => b.server.runtime.issueSessions.runQueuedNow(issueId);
  await expect(now('missing')).rejects.toMatchObject({ status: 404, code: 'not_found' });
  await expect(now(id)).rejects.toMatchObject({ status: 409, code: 'not_queued' });
  await b.server.api.post('/api/issues/' + id + '/cancel');
  await expect(now(id)).rejects.toMatchObject({ status: 409, code: 'issue_ended' });
});

it('附件在途改描述，拒绝独立启动且不再建 worktree', async () => {
  const b = await bench();
  const { id } = (await create(b, { workspace: 'worktree', ...await withAttachment(b) })).body.issue;
  const release = b.dispatcher.hold('attachment.stat');
  const start = b.server.runtime.issueSessions.startIssue(id, ownerUserId(b.db)).catch(error => error);
  await b.dispatcher.waitForCommand('attachment.stat');
  const edit = await b.server.api.patchCurrentIssue('/api/issues/' + id, { description: 'new' });
  release();
  expect(edit.status).toBe(200);
  expect(await start).toMatchObject({ status: 409, code: 'issue_not_startable' });
  expect(b.dispatcher.commandsNamed('worktree.create')).toHaveLength(0);
  expect(counts(b).starts).toBe(0);
});

it('撤队重排后旧预检的永久失败不污染新条目', async () => {
  const w = await waiting('session', 'pump');
  const { b, id, before, row, service, admit } = w;
  const pause = pauseSelection(b);
  const result = admit();
  await pause.reached;
  await service.cancelQueue(id);
  requeue(w);
  pause.fail(new AppError(409, 'model_unavailable', '旧请求失败'));
  expect(await result).toBe('admitted');
  expect(pendingOf(b.db, id)).toEqual(row);
  expect(outcomes(b, id)).toEqual([{ kind: 'session', outcome: 'cancelled' }]);
  expect(counts(b)).toEqual(before);
});

it('关闭撤队在外层回滚，原请求仍能占用，提交后重复关闭无效果', async () => {
  const { b, id, service, before, admit } = await waiting('start', 'pump');
  const pause = pauseSelection(b);
  const result = admit();
  await pause.reached;
  const close = (rollback: boolean) => b.db.transaction(tx => {
    const { events } = setDeckState(tx, id, {
      state: 'done', expectedUpdatedAt: requireIssue(tx, id).updatedAt,
    }, b.server.clock.now(), service.isAdmitting);
    expect(pendingOf(tx, id)).toBeUndefined();
    if (rollback) throw new Error('rollback');
    return events;
  });
  const snapshot = () => [issueView(b.db, id), history(b.server, id), b.pushes.length, counts(b)];
  const prior = snapshot();
  expect(() => close(true)).toThrow('rollback');
  expect(snapshot()).toEqual(prior);
  pause.resume();
  await startedBy(b.server, result);
  launched(b, id, before, 'start', 'pump');
  expect(service.isAdmitting(b.db, id)).toBe(false);
  expect(close(false).length).toBeGreaterThan(0);
  const closed = snapshot();
  expect(close(false)).toEqual([]);
  expect(snapshot()).toEqual(closed);
});

it('占用后 launch 事务回滚不留下会话、命令、活动或占用，仍可撤队', async () => {
  const { b, id, before, service, row } = await waiting('start', 'now');
  const prior = [issueView(b.db, id), history(b.server, id), b.pushes.length];
  b.db.$client.exec("CREATE TRIGGER fail_launch AFTER DELETE ON issue_queue BEGIN SELECT RAISE(ABORT,'launch rollback'); END");
  await expect(service.runQueuedNow(id)).rejects.toThrow();
  b.db.$client.exec('DROP TRIGGER fail_launch');
  expect(service.isAdmitting(b.db, id)).toBe(false);
  expect(pendingOf(b.db, id)).toEqual(row);
  expect([issueView(b.db, id), history(b.server, id), b.pushes.length]).toEqual(prior);
  expect(counts(b)).toEqual({ ...before, stats: before.stats + 1, writes: before.writes + 1 });
  expect((await service.cancelQueue(id)).run.status).toBe('draft');
});
