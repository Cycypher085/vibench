import { expect, it } from '@vibench/test-kit';
import { requireIssue } from '../src/domain/issues/core.ts';
import { listWorkbench } from '../src/domain/issue-views/workbench.ts';
import { firstCategoryOfType } from '../src/domain/kanban/categories.ts';
import { changeState, history } from './support/issue-state.ts';
import { getIssue, waitFor } from './support/harness.ts';
import { bench, create, holding, planned, SELECTION, turnEnds, verdict } from './support/queue.ts';
import { caughtUp, checkUsageLimits, startedBy } from './support/engine.ts';
import {
  endTurn,
  issueOf,
  nextSession,
  reportingBench,
  say,
  started,
  turnReported,
} from './support/report-over-http.ts';
import { makesWorktrees } from './support/worktrees.ts';
import { loadFixture } from './support/fixtures.ts';
import limit from './fixtures/usage-limit-hit.json';

it('U3 工作中外部关闭不停进程，回合结束后仍自动开验证', async () => {
  const b = await reportingBench(
    { verificationMode: 'auto' },
    {
      prepare: (dispatcher) => dispatcher.replyWith('repo.status', 'result.repo.status'),
    },
  );
  const closed = changeState(b.server, b.issue.id, 'done');
  expect(closed.run).toMatchObject({ status: 'running', session: { id: b.sessionId, busy: true } });
  expect(closed.board.categoryId).toBe(b.issue.board.categoryId);
  expect(b.dispatcher.commandsNamed('session.stop')).toHaveLength(0);
  await turnReported(b, b.sessionId, { development: 'done' });
  await nextSession(b, 1);
  expect(await issueOf(b)).toMatchObject({
    state: 'done',
    run: { session: { source: 'verification', previousSessionId: b.sessionId } },
  });
});

for (const [name, release] of [
  ['U4 等审阅', false],
  ['U5 已释放', true],
] as const) {
  it(name + '关闭后仍在 Workbench 等人，不重启进程', async () => {
    const b = await bench();
    const { issue } = await planned(b);
    if (release) {
      expect((await b.server.api.post('/api/sessions/' + issue.run.session.id + '/release')).status).toBe(204);
      // 204: the device took it. That the process is gone it says on its own, a moment later.
      await waitFor(async () => (await getIssue(b.server, issue.id)).run.session.paused, 'the session paused');
      await caughtUp(b.server, b.dispatcher, issue.run.session.id);
    }
    const before = (await getIssue(b.server, issue.id)).run;
    expect(before.attention.reason).toBe('plan');
    if (release) expect(before.session.paused).toBe(true);
    expect(changeState(b.server, issue.id, 'dropped').run).toEqual(before);
    const future = new Date(b.server.clock.now().getTime() + 15 * 86400000);
    const card = listWorkbench(b.db, future).cards.find((c) => c.issue.id === issue.id)!;
    expect(card.issue.run.attention).toEqual(before.attention);
    expect(card.glance.category.type).toBe('in_progress');
    expect(b.dispatcher.commandsNamed('session.start')).toHaveLength(1);
  });
}

it('U6 等待额度时外部关闭，到点继续', async () => {
  const b = await bench({ usageLimit: { random: () => 0.5 } });
  b.server.clock.freeze();
  const { id, run: { session } } = await holding(b);
  const resetsAt = b.server.clock.now().getTime() / 1000 + 300;
  await say(b.dispatcher, session.id, {
    ...limit['85'],
    rate_limit_info: { ...limit['85'].rate_limit_info, resetsAt },
  });
  await say(b.dispatcher, session.id, limit['94']);
  await say(b.dispatcher, session.id, limit['95']);
  const closed = changeState(b.server, id, 'done');
  expect(closed.run).toMatchObject({ status: 'usage_limited', attention: { reason: 'usage_limit' } });
  b.server.clock.advance(400000);
  await b.dispatcher.heartbeat();
  await checkUsageLimits(b.server, b.dispatcher);
  await expect.poll(async () => (await getIssue(b.server, id)).run.status).toBe('running');
  expect((await getIssue(b.server, id)).run).toMatchObject({
    attention: null,
    session: { usageLimit: { phase: 'continuing' } },
  });
});

it('U7 有未合并工作时，已关的待验收执行仍进 To Merge', async () => {
  const b = await bench();
  const status = loadFixture<{ payload: Record<string, unknown> }>('result.worktree.status.ok').payload;
  b.dispatcher.on('worktree.status', (c) => ({
    kind: 'result',
    name: c.name,
    ok: true,
    payload: { ...status, ahead: 1, integrated: false },
  }));
  const { id, run: { session } } = await holding(b, { workspace: 'worktree' });
  await turnEnds(b.dispatcher, session.id);
  verdict(b, session.id, session.cwd, 'pass');
  expect(changeState(b.server, id, 'dropped').run.status).toBe('pending_acceptance');
  const accepted = await b.server.api.post('/api/issues/' + id + '/accept');
  expect(accepted.body.issue).toMatchObject({
    state: 'dropped',
    run: { status: 'pending_merge', attention: { reason: 'merge_ready' } },
  });
  expect(history(b.server, id).run.at(-1)).toMatchObject({ kind: 'accepted', data: { stage: 'to_merge' } });
});

it('U8 待合并时外部关闭保留 To Merge，合并完成只结束执行', async () => {
  const b = await reportingBench({ workspace: 'worktree' }, { prepare: makesWorktrees });
  const status = loadFixture<{ payload: Record<string, unknown> }>('result.worktree.status.ok').payload;
  let integrated = false;
  b.dispatcher.on('worktree.status', (c) => ({
    kind: 'result',
    name: c.name,
    ok: true,
    payload: { ...status, ahead: integrated ? 0 : 1, dirty: 0, integrated, wouldConflict: false },
  }));
  await endTurn(b.dispatcher, b.sessionId);
  const { id } = b.issue;
  await b.server.api.post('/api/issues/' + id + '/accept');
  const closed = changeState(b.server, id, 'dropped');
  const db = b.server.runtime.db;
  expect(closed.run.status).toBe('pending_merge');
  expect(closed.board.categoryId).toBe(firstCategoryOfType(db, b.project.id, 'to_merge').id);
  expect(b.dispatcher.commandsNamed('worktree.remove')).toHaveLength(0);
  const before = requireIssue(db, id);
  const merge = await startedBy(b.server, b.server.api.post('/api/issues/' + id + '/merge', SELECTION), b.dispatcher);
  const mergeId = merge.body.issue.run.session.id;
  await started(b.dispatcher, mergeId);
  integrated = true;
  await turnReported(b, mergeId, {});
  await expect.poll(async () => (await issueOf(b)).run.status).toBe('done');
  expect(requireIssue(db, id)).toEqual(before);
  expect(
    history(b.server, id)
      .run.filter((a) => a.kind === 'accepted')
      .map((a) => a.data),
  ).toMatchObject([{ stage: 'to_merge' }, { stage: 'merged' }]);
});

it('U9 持有者外部关闭不放开主分支，手动释放后队首才启动', async () => {
  const b = await bench();
  const holder = await holding(b);
  const { id } = (await create(b, { start: true })).body.issue;
  await turnEnds(b.dispatcher, holder.run.session.id);
  const closed = changeState(b.server, holder.id, 'done');
  expect(closed.run.mainHold).toMatchObject({ queuedBehind: 1 });
  expect((await getIssue(b.server, id)).run).toMatchObject({
    status: 'waiting',
    queue: { blockers: [{ id: holder.id }] },
  });
  expect((await b.server.api.post('/api/issues/' + holder.id + '/main-branch/release')).status).toBe(200);
  await expect.poll(async () => (await getIssue(b.server, id)).run.status).toBe('running');
});
