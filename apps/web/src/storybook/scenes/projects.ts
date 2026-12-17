import type { World } from '../fake-server.ts';
import { ago, issue, LOGIN_TASK, session, Timeline, world } from '../fixtures.ts';
import { question } from './questions.ts';
import { bash } from './timeline.ts';

// A project's issues, one in each state: as the issue list and the board show them.

export function board(): World {
  const questionScene = question();
  return world({
    ...questionScene,
    issues: [
      issue({ id: 'iss_backlog', title: '整理需求', run: { status: 'draft', session: null } }),
      issue({
        id: 'iss_todo',
        title: '实现分页',
        run: { status: 'draft', session: null },
        board: { categoryId: 'cat_prj_shop_todo' },
      }),
      issue({ ...questionScene.issues[0], title: '等待回答' }),
      issue({
        id: 'iss_error',
        title: '启动出错',
        run: {
          status: 'error',
          session: session({ id: 'ses_error', issueId: 'iss_error', status: 'failed' }),
          errorText: 'Error: board failure',
        },
      }),
      issue({ id: 'iss_review', title: '验证登录接口', run: { status: 'pending_acceptance', session: null } }),
      issue({ id: 'iss_done', title: '完成的任务', run: { status: 'done', session: null } }),
    ],
  });
}

/** A project with an issue in each state, as its issue list shows them. */
export function projectOverview(): World {
  const ofIssue = (n: number, fields: Parameters<typeof session>[0] = {}) =>
    session({ id: `ses_${n}`, issueId: `iss_${n}`, ...fields });
  const working = new Timeline({ sessionId: 'ses_2', firstId: 200, startedAgo: 60 })
    .user(LOGIN_TASK)
    .started()
    .tool('Bash', 'pnpm test', 'running', bash('pnpm test'));
  const asking = new Timeline({ sessionId: 'ses_3', firstId: 300, startedAgo: 900 })
    .user('登录状态保存在 cookie 还是 localStorage？先问我。')
    .started()
    .request('AskUserQuestion', {
      questions: [
        {
          question: '登录状态保存在哪里？',
          header: '登录状态',
          multiSelect: false,
          options: [{ label: 'Cookie' }, { label: 'localStorage' }],
        },
      ],
    });
  return world({
    issues: [
      issue({
        id: 'iss_1',
        title: '给订单列表加分页',
        createdAt: ago(60),
        updatedAt: ago(60),
        run: {
          status: 'draft',
          session: null,
        },
      }),
      issue({
        id: 'iss_2',
        title: '登录接口',
        createdAt: ago(900),
        updatedAt: ago(20),
        run: {
          session: ofIssue(2, { busy: true }),
        },
      }),
      issue({
        id: 'iss_3',
        title: '选一种登录状态的保存方式',
        createdAt: ago(1800),
        updatedAt: ago(840),
        run: {
          session: ofIssue(3, { busy: true, waitingForUser: 'question' }),
        },
      }),
      issue({
        id: 'iss_4',
        title: '修复价格计算的舍入误差',
        createdAt: ago(3600),
        updatedAt: ago(1500),
        run: {
          session: ofIssue(4),
        },
      }),
      issue({
        id: 'iss_5',
        title: '升级依赖',
        createdAt: ago(7200),
        updatedAt: ago(7000),
        run: {
          status: 'error',
          errorText: 'Not logged in · Please run /login',
          session: ofIssue(5),
        },
      }),
      issue({
        id: 'iss_6',
        title: '清理旧的数据库迁移脚本',
        createdAt: ago(10_000),
        updatedAt: ago(9000),
        run: {
          session: ofIssue(6, { status: 'interrupted', canResume: true }),
        },
      }),
      issue({
        id: 'iss_7',
        title: '导出报表',
        createdAt: ago(20_000),
        updatedAt: ago(19_000),
        run: {
          status: 'error',
          errorText: 'spawn /opt/homebrew/bin/claude ENOENT',
          session: ofIssue(7, { status: 'failed', startedAt: null, canResume: false }),
        },
      }),
      issue({
        id: 'iss_8',
        title:
          '把所有第三方登录的回调都挪到 authentication 模块下面，并且补上集成测试，覆盖 GitHub、Google 和邮件验证码三种方式',
        createdAt: ago(200_000),
        updatedAt: ago(190_000),
        run: {
          session: ofIssue(8, { status: 'ended', canResume: true }),
        },
      }),
      issue({
        id: 'iss_9',
        title: '发布 1.0 版本',
        createdAt: ago(300_000),
        updatedAt: ago(250_000),
        run: {
          status: 'done',
          session: null,
        },
      }),
      issue({
        id: 'iss_10',
        title: '放弃的实验：换成 Postgres',
        createdAt: ago(400_000),
        updatedAt: ago(350_000),
        run: {
          status: 'cancelled',
          session: null,
        },
      }),
    ],
    items: { ...working.world.items, ...asking.world.items },
    details: { ...working.details, ...asking.details },
  });
}
