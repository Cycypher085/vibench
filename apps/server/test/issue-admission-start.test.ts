import { expect, it } from '@vibench/test-kit';
import { setDeckPlanned, updateDeckIssue } from '../src/domain/deck/issue-writes.ts';
import { issueChanged } from '../src/domain/issues/changes.ts';
import { updateIssueText } from '../src/domain/issues/core.ts';
import { issueView } from '../src/domain/issue-views/issue.ts';
import { runOf, setRunStatus } from '../src/domain/issue-sessions/runs.ts';
import { ownerUserId } from '../src/domain/queries.ts';
import { counts, launched, pauseSelection, waiting, withAttachment } from './support/admission.ts';
import { startedBy } from './support/engine.ts';
import { bench, create, holding, type Bench } from './support/queue.ts';

function toggle(b: Bench, id: string) {
  const before = runOf(b.db, id);
  const { events } = b.db.transaction(tx => setDeckPlanned(tx, id, {
    planned: !before.planned, expectedUpdatedAt: before.updatedAt,
  }, b.server.clock.now()));
  b.server.runtime.bus.publish(events);
  const after = runOf(b.db, id);
  expect(after.revision > before.revision).toBe(true);
  expect(after.startRevision).toBe(before.startRevision);
}

for (const entry of ['pump', 'now'] as const) {
  for (const stage of ['selection', 'claimed'] as const) {
    it(`14 ${entry} ${stage} 同毫秒加标、去标，队列正常启动一次`, async () => {
      const { b, id, before, admit } = await waiting('start', entry);
      const pause = stage === 'selection' ? pauseSelection(b) : {
        resume: b.dispatcher.hold('attachment.stat'),
        reached: b.dispatcher.waitForCommand('attachment.stat', before.stats),
      };
      const result = admit().catch(error => error);
      await pause.reached;
      toggle(b, id);
      toggle(b, id);
      pause.resume();
      const answer = await startedBy(b.server, result);
      if (entry === 'pump') expect(answer).toBe('admitted');
      else expect(answer).toMatchObject({ startError: null });
      expect(issueView(b.db, id).run).toMatchObject({ status: 'running', queue: null, attention: null });
      launched(b, id, before, 'start', entry);
    });
  }
}

for (const change of ['description', 'attachments', 'settings'] as const) {
  it(`14 预检中改 ${change}，旧输入不投递，非暂时错误仍标失败`, async () => {
    const { b, id, before, admit } = await waiting('start', 'pump');
    const pause = pauseSelection(b);
    const result = admit();
    await pause.reached;
    if (change === 'settings') {
      expect((await b.server.api.patchCurrentIssue('/api/issues/' + id, { autoReview: true })).status).toBe(200);
    } else {
      const files = change === 'attachments' ? await withAttachment(b) : undefined;
      b.db.transaction(tx => {
        const now = b.server.clock.now();
        const fields = change === 'description' ? { description: 'changed' } : files!;
        updateDeckIssue(tx, id, { expectedUpdatedAt: runOf(tx, id).updatedAt, ...fields }, ownerUserId(tx), now);
      });
    }
    toggle(b, id);
    pause.resume();
    expect(await result).toBe('failed');
    expect(counts(b)).toEqual(before);
    expect(issueView(b.db, id).run).toMatchObject({
      status: 'error', queue: { failure: { code: 'issue_not_startable' } }, attention: { reason: 'queue_failed' },
    });
  });
}

it('14 建 worktree 期间只切标记，分支改名后沿用自己的新版本，仍拦截过期的保存接启动', async () => {
  const b = await bench();
  b.server.clock.freeze();
  const { id, revision, run } = (await create(b, { workspace: 'worktree' })).body.issue;
  const service = b.server.runtime.issueSessions;
  const user = ownerUserId(b.db);
  toggle(b, id);
  await expect(service.startIssue(id, user, { expectedRevision: revision })).rejects.toMatchObject({
    status: 409, code: 'issue_edit_conflict',
  });
  expect(b.dispatcher.commandsNamed('worktree.create')).toHaveLength(0);
  const release = b.dispatcher.hold('worktree.create');
  const result = service.startIssue(id, user).catch(error => error);
  await b.dispatcher.waitForCommand('worktree.create');
  toggle(b, id);
  release({ kind: 'result', name: 'worktree.create', ok: false, error: { code: 'worktree_branch_exists', message: 'exists' } });
  const answer = await startedBy(b.server, result);
  expect(answer).toMatchObject({ startError: null, issue: { run: { status: 'running', taskBranch: run.taskBranch + '-2' } } });
  expect(counts(b).starts).toBe(1);
});

it('重试等待旧进程停止时输入变了，在 launch 事务内拒绝旧版本', async () => {
  const b = await bench();
  const { id } = await holding(b);
  b.db.transaction(tx => setRunStatus(tx, id, { status: 'error', errorText: 'retry' }, b.server.clock.now().toISOString()));
  const before = counts(b);
  const release = b.dispatcher.hold('session.stop');
  const result = b.server.runtime.issueSessions.startIssue(id, ownerUserId(b.db)).catch(error => error);
  await b.dispatcher.waitForCommand('session.stop');
  b.db.transaction(tx => {
    updateIssueText(tx, id, undefined, 'changed');
    issueChanged(tx, id, b.server.clock.now().toISOString(), 'edited');
  });
  release();
  expect(await startedBy(b.server, result)).toMatchObject({ status: 409, code: 'issue_not_startable' });
  expect(counts(b)).toEqual({ ...before, stops: before.stops + 1 });
});
