import type { AttentionReason, Issue, Session } from '@/lib/api/types.ts';
import { fixtureWaiting, type World } from '../fake-server.ts';
import { type IssueChanges } from '../issue-changes.ts';
import { ago, defaultCategories, issue, project, PROJECT_ID, session, Timeline, world } from '../fixtures.ts';
import { question } from './questions.ts';
import { planReview } from './plans.ts';
import { bash, BOARD_TASK, read } from './timeline.ts';

// The Workbench's situations: issues of two projects in every tab of the sidebar, and one issue
// waiting on the user for each reason of attention. Attention is set on the issue explicitly, as
// the server would have set it when claude stopped (the pretend server does not work it out from
// a scene's history).

const ADMIN_PROJECT_ID = 'prj_admin';

const MINUTE = 60;

/** The issue of a scene, waiting on the user for `reason` since `minutes` ago. */
function attending(scene: World, reason: AttentionReason, minutes: number, note: string | null = null): World {
  const held = scene.issues[0]!;
  held.run.attention = { reason, since: ago(minutes * MINUTE), note, reportId: null };
  return scene;
}

function ofIssue(
  id: string,
  projectId: string,
  fields: IssueChanges,
  sessionFields?: Partial<Session>,
  t?: Timeline,
): Issue {
  const held = sessionFields && session({ id: `ses_${id.replace(/^iss_/, '')}`, issueId: id, ...sessionFields });
  if (held && t) Object.assign(held, fixtureWaiting(held, t.items));
  return issue({
    id,
    projectId,
    board: {
      categoryId: `cat_${projectId}_${fields.run?.status === 'draft' ? 'backlog' : fields.run?.status === 'done' || fields.run?.status === 'cancelled' ? 'done' : 'in_progress'}`,
    },
    ...fields,
    run: {
      session: held ?? null,
      ...fields.run,
    },
  });
}

const PAGING_QUESTION = {
  questions: [
    {
      question: '分页用游标还是页码？',
      header: '分页方式',
      multiSelect: false,
      options: [
        { label: '游标', description: '按 createdAt 和 id 翻页，新数据不会让页码错位。' },
        { label: '页码', description: '实现简单，可以直接跳到第几页。' },
      ],
    },
    {
      question: '每页多少条？',
      header: '每页条数',
      multiSelect: false,
      options: [{ label: '20' }, { label: '50' }],
    },
  ],
};

/**
 * Two projects (shop-api, then admin-web in the project list) with issues in every tab:
 * waiting on the user: a plan for 40 minutes (admin-web), a question for 25 and the end of a turn
 * for 5 (shop-api); in progress: one at work and one shelved; not started: a To Do draft that
 * depends on the working one and a Backlog draft in plan mode; ended within 14 days: one done
 * after planning and executing, one cancelled; and one done 20 days ago, in no tab.
 */
export function workbenchOverview(): World {
  const projects = [
    project(),
    project({ id: ADMIN_PROJECT_ID, name: 'admin-web', path: '/Users/me/Code/admin-web', createdAt: ago(3600) }),
  ];

  const plan = new Timeline({ sessionId: 'ses_plan', issueId: 'iss_plan', firstId: 100, startedAgo: 50 * MINUTE })
    .user(BOARD_TASK)
    .started()
    .tool('Read', 'src/routes/issues.ts', 'done', read('src/routes/issues.ts', '// issues.ts\n'))
    .request('ExitPlanMode', {
      plan: '# 看板视图的计划\n\n1. 列按类别排开\n2. 拖动换列\n',
      planFilePath: '/Users/me/.claude/plans/board.md',
    });
  const asked = new Timeline({ sessionId: 'ses_q', issueId: 'iss_q', firstId: 200, startedAgo: 30 * MINUTE })
    .user('给订单列表加分页。先问我用哪种分页。')
    .started()
    .text('开始之前有两个问题需要你决定。')
    .request('AskUserQuestion', PAGING_QUESTION);
  const turn = new Timeline({ sessionId: 'ses_turn', issueId: 'iss_turn', firstId: 300, startedAgo: 20 * MINUTE })
    .user('把 README 里的安装步骤更新到 pnpm 10。')
    .started()
    .tool('Read', 'README.md', 'done', read('README.md', '# shop-api\n'))
    .text('README 的安装步骤已经改成 pnpm 10，顺便删掉了 npm 的写法。要不要我把 CI 里的 pnpm 版本也一起升级？')
    .turnEnd('completed', { durationMs: 41_000, numTurns: 3 });
  const work = new Timeline({ sessionId: 'ses_work', issueId: 'iss_work', firstId: 400, startedAgo: 50 * MINUTE })
    .user('给登录接口加上限流。')
    .started()
    .text('我先看一下现在的中间件。')
    .tool('Bash', 'pnpm test test/rate-limit.test.ts', 'running', bash('pnpm test test/rate-limit.test.ts'));
  const shelved = new Timeline({ sessionId: 'ses_shelf', issueId: 'iss_shelf', firstId: 500, startedAgo: 3 * 3600 })
    .user('后台的用户列表加一个导出。')
    .started()
    .request('AskUserQuestion', {
      questions: [
        {
          question: '导出 CSV 还是 Excel？',
          header: '格式',
          multiSelect: false,
          options: [{ label: 'CSV' }, { label: 'Excel' }],
        },
      ],
    });
  const done = new Timeline({ sessionId: 'ses_done', issueId: 'iss_done', firstId: 600, startedAgo: 5 * 3600 })
    .user('执行看板的 plan')
    .started()
    .text('做完了。')
    .turnEnd();
  const cancelled = new Timeline({
    sessionId: 'ses_cancel',
    issueId: 'iss_cancel',
    firstId: 700,
    startedAgo: 30 * 3600,
  })
    .user('试一下 Bun')
    .started()
    .text('好的。')
    .turnEnd();

  const planning = session({
    id: 'ses_done_plan',
    issueId: 'iss_done',
    status: 'ended',
    planMode: true,
    endReason: 'stopped',
    createdAt: ago(6 * 3600),
    endedAt: ago(5 * 3600),
  });
  const executing = session({
    id: 'ses_done',
    issueId: 'iss_done',
    status: 'ended',
    endReason: 'stopped',
    canResume: false,
    createdAt: ago(5 * 3600),
    endedAt: ago(2 * 3600),
  });

  const issues = [
    ofIssue(
      'iss_plan',
      ADMIN_PROJECT_ID,
      {
        title: '看板视图',
        createdAt: ago(55 * MINUTE),
        run: {
          planMode: true,
          attention: { reason: 'plan', since: ago(40 * MINUTE), note: null, reportId: null },
        },
      },
      { busy: true, planMode: true, createdAt: ago(50 * MINUTE), lastSeq: plan.lastSeq },
      plan,
    ),
    ofIssue(
      'iss_q',
      PROJECT_ID,
      {
        title: '订单列表分页',
        createdAt: ago(35 * MINUTE),
        run: {
          planMode: true,
          attention: { reason: 'question', since: ago(25 * MINUTE), note: null, reportId: null },
        },
      },
      { busy: true, planMode: true, createdAt: ago(30 * MINUTE), lastSeq: asked.lastSeq },
      asked,
    ),
    ofIssue(
      'iss_turn',
      PROJECT_ID,
      {
        title: '更新 README',
        createdAt: ago(21 * MINUTE),
        run: {
          attention: { reason: 'turn_end', since: ago(5 * MINUTE), note: null, reportId: null },
        },
      },
      { createdAt: ago(20 * MINUTE), lastSeq: turn.lastSeq },
      turn,
    ),
    ofIssue(
      'iss_work',
      PROJECT_ID,
      { title: '登录限流', createdAt: ago(55 * MINUTE) },
      { busy: true, createdAt: ago(50 * MINUTE), lastSeq: work.lastSeq },
      work,
    ),
    ofIssue(
      'iss_shelf',
      ADMIN_PROJECT_ID,
      { title: '用户列表导出', createdAt: ago(4 * 3600), run: { shelf: { reason: 'question', at: ago(2 * 3600) } } },
      { busy: true, createdAt: ago(3 * 3600), lastSeq: shelved.lastSeq },
      shelved,
    ),
    ofIssue('iss_todo', PROJECT_ID, {
      title: '退款接口',
      createdAt: ago(3600),
      dependsOn: ['iss_work'],
      run: {
        status: 'draft',
      },
      board: { categoryId: `cat_${PROJECT_ID}_todo` },
    }),
    ofIssue('iss_backlog', PROJECT_ID, {
      title: '整理错误码',
      createdAt: ago(7200),
      run: { status: 'draft', planMode: true },
    }),
    issue({
      id: 'iss_done',
      projectId: ADMIN_PROJECT_ID,
      title: '看板视图第一版',
      endedAt: ago(2 * 3600),
      createdAt: ago(7 * 3600),
      run: {
        status: 'done',
        session: executing,
        sessions: [planning, executing],
      },
      board: { categoryId: `cat_${ADMIN_PROJECT_ID}_done` },
    }),
    ofIssue(
      'iss_cancel',
      PROJECT_ID,
      { title: '换成 Bun 运行', endedAt: ago(26 * 3600), createdAt: ago(31 * 3600), run: { status: 'cancelled' } },
      { status: 'ended', endReason: 'stopped', createdAt: ago(30 * 3600) },
    ),
    ofIssue(
      'iss_old',
      PROJECT_ID,
      { title: '很久以前完成的', endedAt: ago(20 * 86_400), createdAt: ago(21 * 86_400), run: { status: 'done' } },
      { status: 'ended', endReason: 'stopped' },
    ),
  ];

  const timelines = [plan, asked, turn, work, shelved, done, cancelled];
  return world({
    projects,
    categories: projects.flatMap((held) => defaultCategories(held.id)),
    issues,
    issueItems: plan.issueItems,
    items: Object.assign({}, ...timelines.map((t) => t.world.items)),
    details: Object.assign({}, ...timelines.map((t) => t.world.details)),
    sessionWork: { ses_work: { turnActive: true, backgroundTasks: 0 } },
  });
}

export function waitingQuestion(): World {
  return attending(question(), 'question', 12);
}

export function waitingPlan(): World {
  return attending(planReview(), 'plan', 18);
}
