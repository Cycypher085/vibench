import type { CoordinatorEntryVNext, CoordinatorQuestion } from '../../lib/api/types.ts';
import {
  idle,
  itemsOf,
  question,
  questionGroup,
  routerCall,
  routerReply,
  systemEvent,
  task,
  userAnswers,
  userSays,
  worker,
  workerReply,
  workerTaskOp,
  workerWrite,
} from '../coordinator/build.ts';
import { type DemoCoordinator, freshCoordinator } from '../coordinator/home-demo.ts';
import { demoAnswer, type WorkDemo } from '../coordinator/work-demo.ts';
import { coordinatorWorld } from './coordinators.ts';

// A Coordinator with Questions waiting, for the stories of answering them. The Thread is long: the
// first Question was asked in turn 20 of 45, before what the latest page holds, and the Worker's
// reply it links to is further back still (turn 2). Three more were just asked, so the 「等你回答」
// bar has one more than it shows.

export const ASKING_ID = 'crd_asking';

export const FIRST_QUESTION = '中文分词用哪种做法？';
const QUOTED_REPLY = '两种做法都试过了：trigram 中文能搜、索引大一倍；分词扩展要编译。';

const AT = '2026-12-03T07:00:00.000Z';
const at = (minute: number) => new Date(Date.UTC(2026, 11, 3, 7, minute)).toISOString();
const TURNS = 45;

export function askingCoordinator(): DemoCoordinator {
  const where = { project: 'vibench', device: 'Atlas', cwd: '~/code/vibench' };
  const record = freshCoordinator(ASKING_ID, 'p-vibench', 'dev_local', where, new Date(at(30)));
  const entries: CoordinatorEntryVNext[] = [];
  const seq = () => entries.length + 1;
  const asked = new Map<number, number>();
  const ask = (turn: number, n: number) => {
    asked.set(n, seq());
    entries.push(routerCall(seq(), AT, turn, 'ask_user', {}, [`Q${n}`]));
  };
  let quoted = 0;
  for (let turn = 1; turn <= TURNS; turn += 1) {
    entries.push(userSays(seq(), AT, `第 ${turn} 个问题`, turn));
    if (turn === 2) {
      quoted = seq();
      entries.push(workerReply(seq(), AT, 'search-api', QUOTED_REPLY, { inBatch: turn }));
    }
    if (turn === 20) ask(turn, 1);
    if (turn === TURNS) for (const n of [2, 3, 4]) ask(turn, n);
    entries.push(routerReply(seq(), AT, turn, `第 ${turn} 个回答`));
  }
  const each = (n: number, words: string, fields: Partial<CoordinatorQuestion>) =>
    question(n, words, { askedEntry: asked.get(n)!, createdAt: at(n), ...fields });
  const questions = [
    each(1, FIRST_QUESTION, {
      impact: 'T3 的查询写法取决于它，search-api 停在这里。',
      options: [
        { name: 'trigram', description: '中文能搜，索引大一倍' },
        { name: '分词扩展', description: '要另外编译一个扩展' },
      ],
      recommend: 'trigram',
      forWorker: 'search-api',
      links: ['search-api', `E:${quoted}`],
    }),
    each(2, '搜索结果要不要高亮？', { impact: 'Web 的结果页等着定。', recommend: '是' }),
    each(3, '已结束的 Issue 默认搜不搜？', { impact: '接口的默认参数。', recommend: '否' }),
    each(4, '评论要不要一起搜？', { impact: '索引表多一张。', recommend: '是' }),
  ];
  const session = itemsOf('as_search-api');
  return {
    ...record,
    script: 'none',
    demo: {
      ...record.demo,
      sessions: {
        'as_search-api': [
          session.input(AT, '做 T3：搜索接口和排序'),
          session.text(AT, QUOTED_REPLY),
          session.end(AT),
        ],
      },
      work: {
        ...record.demo.work,
        title: '要你定几件事',
        status: { goal: null, summary: null, next: '等你回答 Q1，再让 search-api 接着写。', updatedAt: at(30) },
        workers: [worker('search-api', idle(AT), { role: 'execute' })],
        questions,
        entries,
        blocks: Array.from({ length: TURNS }, (_, index) => ({ n: index + 1, state: 'done' })),
      },
    },
  };
}

export const askingWorld = () => coordinatorWorld({ coordinators: [askingCoordinator()] });

/**
 * The same long Thread with one Question asked while the Router had no attempt open: its call is in
 * no block, and stands between turn 20 and 21 beside a Worker's Task operation.
 */
function looseCoordinator(): DemoCoordinator {
  const record = askingCoordinator();
  const entries: CoordinatorEntryVNext[] = [];
  const seq = () => entries.length + 1;
  let askedEntry = 0;
  for (let turn = 1; turn <= TURNS; turn += 1) {
    entries.push(userSays(seq(), AT, `第 ${turn} 个问题`, turn), routerReply(seq() + 1, AT, turn, `第 ${turn} 个回答`));
    if (turn !== 20) continue;
    entries.push(workerTaskOp(seq(), AT, 'search-api', 'create_task', ['T1']));
    askedEntry = seq();
    const call = routerCall(askedEntry, AT, turn, 'ask_user', {}, ['Q1']);
    entries.push({ ...call, placement: { ...call.placement, byBatch: null, byAttempt: null } });
  }
  return {
    ...record,
    demo: {
      ...record.demo,
      work: {
        ...record.demo.work,
        title: '发布前问一句',
        status: { goal: null, summary: null, next: null, updatedAt: null },
        questions: [
          question(1, '这次发布要不要带迁移？', {
            impact: '发布等着定。',
            askedEntry,
            createdAt: at(1),
          }),
        ],
        entries,
      },
    },
  };
}

export const looseWorld = () => coordinatorWorld({ coordinators: [looseCoordinator()] });

// Two groups waiting, for the stories of the answer panel: three Questions asked for a Worker, then
// two of the Router's own, at the end of a Thread long enough to scroll, after the Router's summary.

export const GROUPED_ID = 'crd_grouped';
export const PLANNER = 'app-download-planning';
export const PLAN_REPLY = '看过了：后台能直接给下载链接，Agent 要另做一个命令。';
export const SUMMARY = '下载分两块：后台给链接，Agent 加一个命令。动手前有几件事要你定。';

const GROUPED_TURNS = 20;

export function groupedCoordinator(reply = PLAN_REPLY): DemoCoordinator {
  const where = { project: 'vibench', device: 'Atlas', cwd: '~/code/vibench' };
  const record = freshCoordinator(GROUPED_ID, 'p-vibench', 'dev_local', where, new Date(at(30)));
  const entries: CoordinatorEntryVNext[] = [];
  const seq = () => entries.length + 1;
  let quoted = 0;
  let first = 0;
  let second = 0;
  for (let turn = 1; turn <= GROUPED_TURNS; turn += 1) {
    entries.push(userSays(seq(), AT, `第 ${turn} 句话`, turn));
    if (turn === 2) {
      quoted = seq();
      entries.push(workerReply(seq(), AT, PLANNER, reply, { inBatch: turn }));
    }
    if (turn === GROUPED_TURNS) {
      first = seq();
      entries.push(routerCall(first, AT, turn, 'ask_user', {}, ['Q1', 'Q2', 'Q3']));
      second = seq();
      entries.push(routerCall(second, AT, turn, 'ask_user', {}, ['Q4', 'Q5']));
    }
    entries.push(routerReply(seq(), AT, turn, turn === GROUPED_TURNS ? SUMMARY : `第 ${turn} 个回答`));
  }
  const choose = (names: [string, string], recommend = names[0]) => ({
    options: [{ name: names[0], description: `${names[0]}，改动小` }, { name: names[1] }],
    recommend,
  });
  const questions = [
    ...questionGroup(
      1,
      { askedEntry: first, forWorker: PLANNER, links: [PLANNER, `E:${quoted}`], createdAt: at(1) },
      [
        ['下载做在哪一层？', { ...choose(['后台和 Agent 都做', '只做后台']), impact: '决定 T1 拆成几步。' }],
        ['要不要支持断点续传？', { ...choose(['要', '不要']), impact: '大文件下载中断后的行为。' }],
        ['安装包存多久？', { ...choose(['7 天', '一直存']), impact: '磁盘占用。' }],
      ],
    ),
    ...questionGroup(4, { askedEntry: second, createdAt: at(2) }, [
      ['功能叫什么名字？', { ...choose(['下载', '导出']), impact: '界面文字。' }],
      ['测试写到什么程度？', { ...choose(['只测核心', '全部都测']), impact: '工期。' }],
    ]),
  ];
  const session = itemsOf(`as_${PLANNER}`);
  return {
    ...record,
    script: 'none',
    demo: {
      ...record.demo,
      sessions: {
        [`as_${PLANNER}`]: [session.input(AT, '看一下下载怎么做'), session.text(AT, reply), session.end(AT)],
      },
      work: {
        ...record.demo.work,
        title: '下载功能怎么做',
        // Q2 written where it can be followed: the stories click it.
        status: { goal: null, summary: null, next: '等你回答，Q2 定了续传的做法再开始做。', updatedAt: at(30) },
        workers: [worker(PLANNER, idle(AT), { role: 'plan' })],
        questions,
        entries,
        blocks: Array.from({ length: GROUPED_TURNS }, (_, index) => ({ n: index + 1, state: 'done' })),
      },
    },
  };
}

export const groupedWorld = () => coordinatorWorld({ coordinators: [groupedCoordinator()] });

/** The Task the Worker had in hand when its three Questions were asked. */
export const PLAN_TASK = '后台和 Agent 都能下载安装包';
export const PLAN_NOTE = '先上后台，Agent 的命令下周再说。';

/** The same two groups to look back at, that Task beside them; `answered`: the Worker's three already are. */
export function lookBackWorld({ answered = false } = {}) {
  const record = groupedCoordinator();
  const { work } = record.demo;
  work.tasks = [task(1, PLAN_TASK, { status: 'doing', workers: [PLANNER], createdAt: AT, statusSince: AT })];
  if (answered) {
    const answers = [
      { n: 1, option: '后台和 Agent 都做' },
      { n: 2, option: '不要', text: '上线后再看' },
    ];
    record.demo = demoAnswer(record.demo, work.questions[0]!.askedEntry, answers, PLAN_NOTE);
  }
  return coordinatorWorld({ coordinators: [record] });
}

/**
 * The long Thread after its first Question was answered, before there were groups: the answer is an
 * entry of the old shape, in the last turn's bubble. Q2 to Q4 still wait.
 */
function answeredCoordinator(): DemoCoordinator {
  const record = askingCoordinator();
  const { work } = record.demo;
  const answer = { option: 'trigram' };
  record.demo.work = {
    ...work,
    questions: work.questions.map((each) =>
      each.n === 1 ? { ...each, status: 'answered', answer, answeredBy: 'demo' } : each,
    ),
    entries: [...work.entries, userAnswers(work.entries.length + 1, AT, 1, answer)],
  };
  return record;
}

export const answeredWorld = () => coordinatorWorld({ coordinators: [answeredCoordinator()] });

// A Worker proposed three Questions with its reply and the Coordinator has not sent them yet
// (kb/plans/2026-12-21-worker-questions-and-artifact-loop/worker-questions.md): they stand under the reply and in
// the left column, read only, and nothing waits for the user. `releaseProposed` sends them as the Coordinator
// does after the reminder: a group like any other, opened on the answer panel.

export const PROPOSING_ID = 'crd_proposing';
export const DESIGNER = 'home-layout';
export const PROPOSED = ['首页先放哪一版？', '搜索框放在顶栏还是正文？', '空状态要不要插图？'];
const PROPOSED_IDS = ['Q1', 'Q2', 'Q3'];
const PROPOSING_REPLY = '两版首页布局都做好了。有三处要你定，我提成了 Q1–Q3，定了再细化。';
/** The `propose_questions` call: the Questions' `proposedEntry`. */
const PROPOSE_CALL = 3;
const PROPOSING_REPLY_SEQ = 4;

export function proposingCoordinator(): DemoCoordinator {
  const where = { project: 'vibench', device: 'Atlas', cwd: '~/code/vibench' };
  const record = freshCoordinator(PROPOSING_ID, 'p-vibench', 'dev_local', where, new Date(at(30)));
  const reply = workerReply(PROPOSING_REPLY_SEQ, at(10), DESIGNER, PROPOSING_REPLY, { inBatch: 2 });
  if (reply.kind !== 'worker.turn_end') throw new Error('a Worker reply is a turn end');
  const entries: CoordinatorEntryVNext[] = [
    userSays(1, at(1), '首页出两版布局，要我定的提成题', 1),
    routerReply(2, at(2), 1, `交给 ${DESIGNER} 了。`),
    workerWrite(PROPOSE_CALL, at(9), DESIGNER, 'propose_questions', {}, 'Proposed Q1, Q2, Q3.', PROPOSED_IDS),
    { ...reply, content: { ...reply.content, proposed: PROPOSED_IDS }, links: PROPOSED_IDS },
    routerReply(5, at(11), 2, `${DESIGNER} 交了两版布局，先看它提的三道题和已有的决定有没有冲突。`),
  ];
  const choose = (names: [string, string], impact: string) => ({
    options: [{ name: names[0], description: `${names[0]}，改动小` }, { name: names[1] }],
    recommend: names[0],
    impact,
  });
  const questions = questionGroup(
    1,
    {
      askedEntry: PROPOSE_CALL,
      proposedEntry: PROPOSE_CALL,
      status: 'proposed',
      forWorker: DESIGNER,
      links: [DESIGNER],
      createdAt: at(9),
      statusSince: at(9),
    },
    [
      [PROPOSED[0]!, choose(['A 版：卡片', 'B 版：列表'], '决定接下来细化哪一版。')],
      [PROPOSED[1]!, choose(['顶栏', '正文'], '顶栏的高度和手机上的折叠。')],
      [PROPOSED[2]!, choose(['不要', '要'], '要的话还得出一张图。')],
    ],
  );
  const session = itemsOf(`as_${DESIGNER}`);
  return {
    ...record,
    script: 'none',
    demo: {
      ...record.demo,
      sessions: {
        [`as_${DESIGNER}`]: [
          session.input(at(3), '出两版首页布局'),
          session.text(at(10), PROPOSING_REPLY),
          session.end(at(10)),
        ],
      },
      work: {
        ...record.demo.work,
        title: '首页布局',
        status: { goal: null, summary: null, next: null, updatedAt: null },
        workers: [worker(DESIGNER, idle(at(10)), { role: 'design' })],
        questions,
        entries,
        blocks: [
          { n: 1, state: 'done' },
          { n: 2, state: 'done' },
        ],
      },
    },
  };
}

export const proposingWorld = () => coordinatorWorld({ coordinators: [proposingCoordinator()] });

/** The Coordinator, reminded, sends all three as one group in its next turn. */
export function releaseProposed(work: WorkDemo['work']): WorkDemo['work'] {
  const seq = work.entries.length + 1;
  const ask = seq + 1;
  return {
    ...work,
    questions: work.questions.map((each) =>
      each.status === 'proposed'
        ? {
            ...each,
            status: 'open',
            askedEntry: ask,
            statusSince: at(12),
            links: [DESIGNER, `E:${PROPOSING_REPLY_SEQ}`],
          }
        : each,
    ),
    entries: [
      ...work.entries,
      systemEvent(seq, at(12), { event: 'proposal_reminder' }, 3, PROPOSED_IDS),
      routerCall(ask, at(12), 3, 'ask_user', { release: PROPOSED_IDS }, PROPOSED_IDS),
      routerReply(ask + 1, at(12), 3, `把 ${DESIGNER} 提的三道题发给你了。`),
    ],
    blocks: [...work.blocks, { n: 3, state: 'done' }],
  };
}
