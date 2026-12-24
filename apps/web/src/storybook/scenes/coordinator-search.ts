import type { CoordinatorEntryVNext } from '../../lib/api/types.ts';
import {
  artifact,
  decision,
  idle,
  itemsOf,
  questionGroup,
  recapMaterials,
  recapWritten,
  routerCall,
  routerReply,
  task,
  userGroupAnswers,
  userMentions,
  userRecap,
  userSays,
  userTalks,
  worker,
  workerMessage,
  workerReply,
  workerSubmit,
} from '../coordinator/build.ts';
import { freshCoordinator, type DemoCoordinator } from '../coordinator/home-demo.ts';
import type { World } from '../fake-server.ts';
import { longThreadEntries } from './coordinator-long-thread.ts';
import { coordinatorWorld } from './coordinators.ts';

// 「搜索消息」 (kb/docs/coordinator/ui/02-work.md): a docs site begun days ago, with one of each kind of thing that is
// found, then some two hundred entries about something else. The page reads the latest fifty: whatever is looked
// for here is not read when the list opens.

export const SEARCH_ID = 'crd_search';

export const FIRST_WORDS = '把文档站搭起来，首页要有搜索框，样式先不管';

const DOCS = 'docs-site';
const SESSION = { id: `as_${DOCS}`, n: 1, who: DOCS };

const LONG_REPLY = [
  '文档站搭好了第一版，`docs-site` 交了 T1。下面是现在的样子和没做的部分。',
  '',
  ...Array.from({ length: 9 }, (_, index) => [
    `## 第 ${index + 1} 部分`,
    '',
    '- 页面从仓库里的 Markdown 直接生成，改了文字不用改代码',
    '- 目录按文件夹来，标题取自文件的第一行',
    '',
    '构建一次大约八秒，改一页只重建那一页。现在没有版本切换，等有第二个版本时再加。',
    '',
  ]).flat(),
  '**没做的**：反向代理的配置要等域名定下来，见 `deploy/caddy.md`。',
  '',
  '等你看过首页，我再安排上线。',
].join('\n');

const HANDED_BACK = [
  '首页和目录页都好了，本机走查过。',
  '',
  '- 搜索框按标题和正文找，结果点了直接到那一节',
  '- 手机上目录收在左上角',
  '',
  ...['安装', '配置', '部署', '升级', '备份', '排查'].map(
    (part) =>
      `「${part}」这一节从旧文档搬过来，逐段对过一遍：命令都在本机重跑过，写错的参数改了，过时的截图删掉，指向旧站的链接换成了站内的；拿不准的几处没有动，记在 T1 的备注里，等你看过再定。`,
  ),
  '',
  '灰度发布的开关留在 `docs.config.ts`，默认关着。',
].join('\n');

const IN_ITS_TURN = [
  '构建过了，先报一下看到的几件事，我接着做：',
  '一、目录里有三个文件没有标题，用文件名顶着；',
  '二、有两张图超过 2 MB，已经压过；',
  '三、旧文档里的内链有十一处指向不存在的页面，列在 T1 的备注里；',
  '四、代码块的高亮用了和仓库页面同一套颜色；',
  '五、构建机上的 Node 是 22，本机是 24，产物比过，一样；',
  '六、站点的证书再过九天到期，不是我这一项的事，但上线前要换。',
].join('\n');

/** What docs-site wrote on the way to its replies, longer than a result shows; the last of a turn is its reply. */
const ON_THE_WAY = [
  '先看旧文档的目录。三十多个文件里有七个已经没有页面指向它们，另外四个只剩标题，我先列出来，不直接删。',
  '',
  ...['安装', '配置', '部署', '升级', '备份', '排查'].map(
    (part) => `- 「${part}」：正文还能用，图换过两次路径，内链按新目录改一遍；示例里的端口和仓库现在的默认值对不上，以仓库为准。`,
  ),
  '',
  '搜索要给中文分词，现成的索引器按空格切，中文整段成一个词。我试了三种做法，最后用二元切分，索引大了一倍，但不用装词典。',
].join('\n');

const STILL_AT_IT = '正在给搜索接口加分页，先把游标的写法定下来。';

/** The Workers' sessions: docs-site's three turns, and search-api in the middle of its first. */
function writtenInSessions(): DemoCoordinator['demo']['sessions'] {
  const at = (minute: number) => new Date(Date.UTC(2026, 11, 16, 6, minute)).toISOString();
  const docs = itemsOf(SESSION.id);
  const api = itemsOf('as_search-api');
  return {
    [SESSION.id]: [
      docs.input(at(20), '导航栏太挤了，收成两层'),
      docs.text(at(21), '第二层用 details 做，不加脚本。'),
      docs.text(at(24), '收成两层了，第二层点了才展开。'),
      docs.end(at(24)),
      docs.input(at(28), '侧边栏的字再大一号'),
      docs.text(at(32), '改成 15px 了，行距跟着放宽。'),
      docs.end(at(32)),
      docs.input(at(33), '接着做 T1'),
      docs.text(at(34), ON_THE_WAY),
      docs.step(at(35), 'Bash', 'pnpm build'),
      docs.text(at(44), HANDED_BACK),
      docs.end(at(44)),
    ],
    'as_search-api': [api.input(at(50), '做搜索接口'), api.text(at(51), STILL_AT_IT)],
  };
}

/** The part things are looked for in; block 4 is its last. */
function docsEntries(): CoordinatorEntryVNext[] {
  let seq = 0;
  let minute = 0;
  const start = Date.UTC(2026, 11, 16, 6, 0);
  const next = () => [++seq, new Date(start + (minute += 4) * 60_000).toISOString()] as const;
  const inBatch = (entry: CoordinatorEntryVNext, n: number): CoordinatorEntryVNext => ({
    ...entry,
    placement: { ...entry.placement, inBatch: n },
  });
  const turn = (entry: CoordinatorEntryVNext, n: number): CoordinatorEntryVNext => ({
    ...entry,
    session: SESSION,
    turn: n,
  });
  const entries: CoordinatorEntryVNext[] = [
    userSays(...next(), FIRST_WORDS, 1),
    routerCall(
      ...next(),
      1,
      'create_task',
      { title: '搭文档站', content: '用 Astro 搭，首页放搜索框。\n静态导出，不要服务端渲染。' },
      ['T1'],
    ),
    routerCall(...next(), 1, 'open_worker', { name: DOCS, task: 'T1', message: '先读 T1，再列出要搬的页面。' }, [
      DOCS,
      'T1',
    ]),
    routerReply(...next(), 1, LONG_REPLY),
    userTalks(...next(), DOCS, '导航栏太挤了，收成两层', true, SESSION),
    { ...turn(workerReply(...next(), DOCS, '收成两层了，第二层点了才展开。'), 1), expects: null },
    userTalks(...next(), DOCS, '侧边栏的字再大一号', false, SESSION),
    { ...turn(workerReply(...next(), DOCS, '改成 15px 了，行距跟着放宽。'), 2), expects: null },
    turn(inBatch(workerMessage(...next(), SESSION, 3, IN_ITS_TURN), 2), 3),
  ];
  const submitted = workerSubmit(...next(), DOCS, ['A1-1']);
  const submitting = { tool: 'submit_artifact', args: { title: '首页截图', path: '/tmp/home.png' }, result: 'ok' };
  entries.push(turn({ ...submitted, content: submitting } as CoordinatorEntryVNext, 3));
  const back = turn(workerReply(...next(), DOCS, HANDED_BACK, { inBatch: 2, task: 'T1' }), 3);
  const artifacts = [{ id: 'A1-1', title: '首页截图', path: '/tmp/home.png' }];
  entries.push(
    { ...back, content: { ...back.content, artifacts } } as CoordinatorEntryVNext,
    routerCall(...next(), 2, 'ask_user', { questions: QUESTIONS }, ['Q1', 'Q2']),
    routerReply(...next(), 2, '首页可以看了。上线前有两件事要你定，见上面的问题。'),
    userGroupAnswers(
      ...next(),
      [
        { n: 1, option: '用现有的域名' },
        { n: 2, text: '周末夜里' },
      ],
      3,
      '先通知一声再动',
    ),
    userMentions(...next(), DOCS, '页脚加上许可证的链接', 3),
    routerCall(...next(), 3, 'record_decision', { chose: '文档站用现有的域名', why: '少一张证书要管' }, ['D1']),
    routerReply(...next(), 3, '好，按现有的域名准备。'),
    userRecap(...next(), '/recap', 4),
  );
  const range = { from: 1, until: seq };
  entries.push(
    recapMaterials(...next(), 4, range),
    recapWritten(
      ...next(),
      4,
      { headline: '文档站第一版好了，等周末上线', done: [{ text: '首页和目录页走查过，图片压缩过。', refs: ['T1'] }] },
      range,
    ),
    routerReply(...next(), 4, 'recap 写好了。'),
  );
  return entries;
}

const QUESTIONS = [
  {
    question: '文档站用哪个域名？',
    impact: '决定证书和跳转怎么配',
    recommend: '用现有的域名',
    options: [
      { name: '用现有的域名', description: '挂在 /docs 下面' },
      { name: '单独买一个', description: '要多等备案' },
    ],
  },
  { question: '什么时候上线？', impact: '上线时搜索会停几分钟', recommend: '', options: [] },
];

/** The same entries later in a Thread. */
const after = (entry: CoordinatorEntryVNext, seq: number, block: number): CoordinatorEntryVNext => {
  const { inBatch, byBatch } = entry.placement;
  const moved = { inBatch: inBatch && inBatch + block, byBatch: byBatch && byBatch + block };
  return { ...entry, seq: entry.seq + seq, placement: { ...entry.placement, ...moved } };
};

function searchCoordinator(ended: boolean): DemoCoordinator {
  const docs = docsEntries();
  const blocks = 44;
  const asked = docs.find((entry) => entry.kind === 'router.call' && entry.content.tool === 'ask_user')!;
  const submitted = docs.find((entry) => entry.kind === 'worker.call')!;
  const entries = [...docs, ...longThreadEntries(blocks - 4).map((entry) => after(entry, docs.length, 4))];
  const last = entries.at(-1)!.at;
  const where = { project: 'vibench', device: 'Atlas', cwd: '~/code/vibench' };
  const record = freshCoordinator(SEARCH_ID, 'p-vibench', 'dev_local', where, new Date(docs[0]!.at));
  return {
    ...record,
    script: 'none',
    demo: {
      ...record.demo,
      now: new Date(Date.parse(last) + 60_000),
      sessions: writtenInSessions(),
      work: {
        ...record.demo.work,
        title: '文档站和全文搜索',
        ...(ended && { life: { state: 'ended' as const, endedAt: last } }),
        workers: [DOCS, 'search-index', 'search-api', 'web-results', 'cli-search', 'review-search', 'docs-search'].map(
          (name) => worker(name, idle(last), { role: 'execute' }),
        ),
        tasks: [task(1, '搭文档站', { status: 'done', workers: [DOCS] })],
        decisions: [decision(1, '文档站用现有的域名', '少一张证书要管')],
        artifacts: [artifact(1, '首页截图', { worker: DOCS, entry: submitted.seq })],
        questions: questionGroup(1, { askedEntry: asked.seq, status: 'answered' }, [
          [QUESTIONS[0]!.question, { ...QUESTIONS[0], answer: { option: '用现有的域名' } }],
          [QUESTIONS[1]!.question, { ...QUESTIONS[1], answer: { text: '周末夜里' } }],
        ]),
        entries,
        blocks: Array.from({ length: blocks }, (_, index) => ({ n: index + 1, state: 'done' })),
      },
    },
  };
}

export const searchWorld = ({ ended = false } = {}): World =>
  coordinatorWorld({ coordinators: [searchCoordinator(ended)] });
