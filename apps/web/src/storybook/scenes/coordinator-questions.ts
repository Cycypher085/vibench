import type { CoordinatorEntryVNext, CoordinatorQuestion } from '../../lib/api/types.ts';
import {
  idle,
  itemsOf,
  question,
  questionGroup,
  routerCall,
  routerReply,
  userAnswers,
  userSays,
  worker,
  workerReply,
  workerTaskOp,
} from '../coordinator/build.ts';
import { type DemoCoordinator, freshCoordinator } from '../coordinator/home-demo.ts';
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
