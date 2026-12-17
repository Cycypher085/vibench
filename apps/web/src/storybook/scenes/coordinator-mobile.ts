import {
  flag,
  idle,
  itemsOf,
  questionGroup,
  routerCall,
  routerReply,
  task,
  userSays,
  worker,
  working,
} from '../coordinator/build.ts';
import { freshCoordinator } from '../coordinator/home-demo.ts';
import { coordinatorWorld } from './coordinators.ts';

export function mobileWorld() {
  const now = new Date();
  const ago = (minutes: number) => new Date(+now - minutes * 60000).toISOString();
  const make = (id: string, title: string) => {
    const record = freshCoordinator(
      id,
      'p-vibench',
      'dev_local',
      { project: 'vibench', device: 'Atlas', cwd: '~/code/vibench' },
      now,
    );
    record.script = 'none';
    record.demo.work.title = title;
    return record;
  };
  const search = make('search', 'Issue 全文搜索');
  const release = make('release', '发布流程整理');
  const direct = make('direct', '托管直连收尾');
  search.readSeq = 1;
  search.demo.work = {
    ...search.demo.work,
    status: {
      goal: '让 Web 和 CLI 都能搜 Issue 全文。',
      summary: '索引已建，等待确定分词方案。',
      next: [
        '**等你回答**',
        '- Q2：中文分词用哪一种',
        '- Q3：短词要不要兜底',
        '',
        '**接着做**',
        '- search-api 完成 T3 后，和 T2 一起交给 review',
      ].join('\n'),
      updatedAt: ago(39),
    },
    flags: [
      flag(2, '性能验证被阻塞', {
        blocking: true,
        impact: 'verify-perf 启动失败，一万条 Issue 的短词搜索耗时还没有人验证。',
        createdAt: ago(32),
      }),
    ],
    tasks: [task(3, '搜索接口和排序', { workers: ['search-api'], status: 'doing' })],
    workers: [
      worker('search-api', idle(ago(39))),
      worker('fts5-check', working(ago(42)), {
        interruptible: true,
        activity: { text: '检查 SQLite 版本', since: ago(15) },
        stalled: { line: 'silent', since: ago(15) },
      }),
      worker('verify-perf', {
        state: 'error',
        reason: { kind: 'start_failed', error: null, returnsOnMessage: false },
        since: ago(32),
      }),
      ...['search-index', 'review', 'cli'].map((name) => worker(name, working(ago(24)))),
      worker('prototype', idle(ago(50)), { status: 'archived' }),
    ],
    questions: questionGroup(2, { askedEntry: 2, forWorker: 'search-api', createdAt: ago(39) }, [
      [
        '中文分词用 FTS5 trigram，还是接 jieba？',
        { options: [{ name: 'trigram' }, { name: 'jieba' }], recommend: 'trigram' },
      ],
      ['两个字以下的搜索词用 LIKE 兜底吗？'],
    ]),
    entries: [
      userSays(1, ago(60), '实现 Issue 全文搜索', 1),
      routerCall(2, ago(39), 1, 'ask_user', {}, ['Q2', 'Q3']),
      routerReply(3, ago(39), 1, 'search-index 已交 T2，测试通过。现在只差你定下中文分词方案。'),
    ],
    blocks: [{ n: 1, state: 'done' }],
  };
  for (const name of ['search-api', 'fts5-check']) {
    const builder = itemsOf('as_' + name);
    search.demo.sessions['as_' + name] = [
      builder.input(ago(42), name + ' 的任务'),
      builder.text(ago(40), name === 'search-api' ? '第一个会话的回复' : '第二个会话的回复'),
      builder.end(ago(40)),
    ];
  }
  release.demo.work = {
    ...release.demo.work,
    router: {
      ...release.demo.work.router,
      state: 'stopped',
      since: ago(12),
      reason: { code: 'turn_timeout', final: true, entry: 1 },
    },
    entries: [userSays(1, ago(12), '整理发布流程', 1)],
    blocks: [{ n: 1, state: 'processing' }],
  };
  const preview = '直连已上线，手机能打开了，还需在 Safari 上确认。';
  direct.settledReply = { seq: 2, at: ago(5), preview };
  direct.demo.work = {
    ...direct.demo.work,
    entries: [userSays(1, ago(33), '检查直连', 1), routerReply(2, ago(5), 1, preview)],
    blocks: [{ n: 1, state: 'done' }],
  };
  return coordinatorWorld({ coordinators: [search, release, direct] });
}

export function repeatedWorld() {
  const world = mobileWorld();
  const [search, release] = world.coordinators!;
  release!.demo.work = {
    ...release!.demo.work,
    title: search!.demo.work.title,
    questions: search!.demo.work.questions.slice(1),
    entries: [...release!.demo.work.entries, routerCall(2, release!.createdAt, 1, 'ask_user', {}, ['Q3'])],
  };
  release!.projectId = 'p-notes';
  return world;
}
