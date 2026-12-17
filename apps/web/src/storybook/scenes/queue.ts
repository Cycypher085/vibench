import type { BranchHolder, Issue } from '@/lib/api/types.ts';
import type { World } from '../fake-server.ts';
import { ago, DEVICE_ID, issue, ISSUE_ID, PROJECT_ID, REPO } from '../fixtures.ts';
import { planReview } from './plans.ts';
import { workbenchOverview } from './workbench.ts';
import { withChanges } from '../issue-changes.ts';

// The main branch of shop-api (kb/docs/web/workbench.md「主分支」), on the Workbench's overview:
// 更新 README has held it for 3 hours, stopped at the end of its turn; 看板视图 (moved into shop-api)
// waits to execute its plan behind it; 订单导出 queued to start and could not.

const HOUR = 3600;

const holderOf = (held: Issue, queued: boolean): BranchHolder => ({
  id: held.id,
  number: held.number,
  title: held.title,
  status: queued ? 'waiting' : held.run.status,
  queued,
});

export function mainBranchQueue(): World {
  const scene = workbenchOverview();
  const byId = (id: string) => scene.issues.find((held) => held.id === id)!;
  const holder = byId('iss_turn');
  holder.run.mainHold = { since: ago(3 * HOUR), queuedBehind: 1, deviceId: DEVICE_ID, cwd: REPO };

  const queued = byId('iss_plan');
  queued.projectId = PROJECT_ID;
  queued.board.categoryId = `cat_${PROJECT_ID}_in_progress`;
  queued.run.status = 'waiting';
  queued.run.attention = null;
  queued.run.queue = {
    kind: 'execute',
    deviceId: queued.run.session!.deviceId,
    cwd: REPO,
    since: ago(20 * 60),
    auto: false,
    version: 1,
    sessionName: null,
    position: 1,
    blockers: [holderOf(holder, false)],
    failure: null,
  };

  const failedAt = ago(2 * 60);
  scene.issues.push(
    issue({
      id: 'iss_qfail',
      projectId: PROJECT_ID,
      title: '订单导出',
      createdAt: ago(2 * HOUR),
      run: {
        status: 'error',
        errorText: 'Claude Code 没有登录',
        session: null,
        attention: { reason: 'queue_failed', since: failedAt, note: null, reportId: null },
        queue: {
          kind: 'start',
          deviceId: DEVICE_ID,
          cwd: REPO,
          since: ago(HOUR),
          auto: false,
          version: null,
          sessionName: null,
          position: null,
          blockers: [],
          failure: { code: 'claude_not_authenticated', message: 'Claude Code 没有登录', detail: '在主机上运行 claude 登录后再启动', at: failedAt },
        },
      },
      board: { categoryId: `cat_${PROJECT_ID}_in_progress` },
    }),
  );
  return scene;
}

/**
 * mainBranchQueue on the project page: one more waits behind 看板视图, 优惠券接口 queued to start
 * (第 2 位), so the list shows both places and the strip three blocks.
 */
export function projectMainQueue(): World {
  const scene = mainBranchQueue();
  const holder = scene.issues.find((held) => held.id === 'iss_turn')!;
  const first = scene.issues.find((held) => held.id === 'iss_plan')!;
  holder.run.mainHold = { ...holder.run.mainHold!, queuedBehind: 2 };
  scene.issues.push(
    issue({
      id: 'iss_q2',
      projectId: PROJECT_ID,
      title: '优惠券接口',
      createdAt: ago(HOUR),
      run: {
        status: 'waiting',
        session: null,
        queue: {
          kind: 'start',
          deviceId: DEVICE_ID,
          cwd: REPO,
          since: ago(10 * 60),
          auto: false,
          version: null,
          sessionName: null,
          position: 2,
          blockers: [holderOf(holder, false), holderOf(first, true)],
          failure: null,
        },
      },
      board: { categoryId: `cat_${PROJECT_ID}_in_progress` },
    }),
  );
  return scene;
}


/**
 * The plan of planReview while 更新 README, of the same project, holds the main branch: executing it
 * asks first (409 main_branch_busy), naming the holder, which opens from there.
 */
export function planMainBusy(): World {
  const world = planReview();
  const planned = world.issues.find((held) => held.id === ISSUE_ID)!;
  world.issues.push(
    issue({
      id: 'iss_hold',
      projectId: planned.projectId,
      title: '更新 README',
      run: {
        status: 'running',
        session: null,
        mainHold: { since: ago(HOUR), queuedBehind: 0, deviceId: DEVICE_ID, cwd: REPO },
      },
    }),
  );
  return world;
}
