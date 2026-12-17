import type { CoordinatorRecap } from '@/lib/api/types.ts';
import { recapQuote } from '@/lib/coordinator-recap.ts';
import type { ThreadEntry } from '@/lib/coordinator-thread.ts';
import {
  artifact,
  flag,
  questionGroup,
  recapMaterials,
  recapWritten,
  routerCall,
  routerReply,
  task,
  userRecap,
  userSays,
  worker,
  working,
} from '../coordinator/build.ts';
import { type DemoCoordinator, freshCoordinator } from '../coordinator/home-demo.ts';
import { routerAt, VIBENCH } from '../coordinator/work-demo.ts';
import { coordinatorWorld } from './coordinators.ts';

// Recap (kb/plans/2026-12-16-recap.html「界面」), after the record its mockups were written from: the user asked
// about agy, left for two hours, came back and said two more things. `latest` is how the Recap asked for just
// now stands; without it nothing was asked since, and the older one is what the Thread has. Times count back
// from now, so that 「3 分钟前」 stays true.

export const RECAP_ID = 'crd_recap';

export const AGY = '查一下有没有之前写好的对接 agy 的 plan 或 note';

const FIRST: CoordinatorRecap = {
  headline: 'agy 的调研早就找到了，在等你说要不要接着做',
  waiting: [{ text: '要不要正式接入 agy。', refs: ['E:3'] }],
};

const RECAP: CoordinatorRecap = {
  headline: 'agy 的调研早就找到了，在等你说要不要接着做；live 已经发布，还有两处要你在 iPhone 上看。',
  outcome: {
    text: '有一篇调研笔记 `kb/notes/2026-11-19-agy-integration-guide.md`，没有接入 plan，Vibench 里也没有实施。它基于 agy 1.5.x，接入前版本行为和接法要重新核对。',
    refs: ['E:3'],
  },
  waiting: [
    { text: '要不要正式接入 agy。Coordinator 可以先开一个 Issue，等你说一声。', refs: ['E:3'] },
    {
      text: '在 iPhone 上看两处：主屏幕 App 打开的是不是新版首页；点 Issue 通知是不是进旧版里的那个 Issue。',
      refs: ['E:6'],
    },
  ],
  findings: [
    {
      text: '本地 master 比 live 多 3 个别的 Coordinator 的提交，下次发布会一起带出去，动手前会先问你。',
      refs: ['F2'],
    },
    { text: '发布后子设备 node 因「Git 提交身份未通过」被挡住，还没有安排处理。', refs: ['E:6'] },
  ],
  done: [
    { text: '新旧界面分离和接管机制已发布到 live，独立验证通过。', refs: ['T18', 'F1'] },
    { text: 'Neon 评审了 Rewind 设计稿，设计稿已按评审改好，仍然暂不开工。', refs: ['A12', 'A13'] },
  ],
  decided: [{ text: 'Rewind：退回期间拒收新消息，第一版只回填文字。', refs: ['Q47', 'Q48'] }],
  running: [
    { text: '三处措辞已合入 master，正在独立验证。', refs: ['T19'] },
    { text: '测试机规划：机器每晚 1:30–6:00 睡眠，试跑完再写。', refs: ['E:12'] },
    { text: '每晚 1:30 的备份照常在跑。', refs: ['E:14'] },
  ],
};

export type LatestRecap = 'queued' | 'writing' | 'written' | 'failed' | 'from-time';

/** `asked`: the message it starts from. */
function recapCoordinator(latest?: LatestRecap, asked = AGY): DemoCoordinator {
  const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
  const entries: ThreadEntry[] = [
    userSays(1, ago(122), asked, 1),
    routerCall(2, ago(121), 1, 'read', {}, ['T18'], { read: true }),
    routerReply(
      3,
      ago(121),
      1,
      '有一篇调研笔记：`kb/notes/2026-11-19-agy-integration-guide.md`。没有接入 plan，Vibench 里也没有实施。\n\n要不要正式接入？可以先开一个 Issue。',
    ),
    userSays(4, ago(100), '发布 live', 2),
    routerCall(5, ago(99), 2, 'set_task_status', {}, ['T18']),
    routerReply(
      6,
      ago(97),
      2,
      'live 已经发布，独立验证通过（T18）。\n\n- 请在 iPhone 上看主屏幕 App 打开的是不是新版首页\n- 子设备 node 因「Git 提交身份未通过」被挡住',
    ),
    userRecap(7, ago(60), '/recap', 3),
    recapMaterials(8, ago(60), 3, { from: 4, until: 6 }),
    recapWritten(9, ago(59), 3, FIRST, { from: 1, until: 6 }),
    routerReply(10, ago(59), 3, 'recap 写好了。'),
    userSays(11, ago(7), '两个事情：「日志方案调研」这个 coordinator 最近有个用户消息发了两遍，不知道怎么做到的', 4),
    routerReply(12, ago(6), 4, '在查，交给 T19 的 Worker 一起看。'),
    userSays(13, ago(3), '我们有没有做关于分开新旧版的工作？当时把旧版命名为什么了？', 5),
    routerReply(14, ago(2), 5, '旧版界面叫 Signal Box，搬到了 /v1 下面；新版就叫 Coordinator，从根地址打开。'),
  ];
  const done = (n: number) => ({ n, state: 'done' });
  const blocks = [1, 2, 3, 4, 5].map(done);
  const said = `/recap 从「${recapQuote(asked)}」这条消息开始`;
  const range = { from: 1, until: 14 };
  const now = ago(0);
  if (latest === 'queued') {
    entries.push(userSays(15, now, '顺便把 T19 的验证结果贴出来', 6), userRecap(16, now, '/recap'));
    blocks.push({ n: 6, state: 'processing' });
  } else if (latest) {
    const byTime = latest === 'from-time';
    entries.push(userRecap(15, now, byTime ? '/recap 两小时前到现在' : said, 6));
    entries.push(recapMaterials(16, now, 6, range, byTime ? { since_time: ago(123) } : { since_message: recapQuote(asked) }));
    if (latest === 'written') entries.push(recapWritten(17, now, 6, RECAP, range));
    if (byTime) entries.push(recapWritten(17, now, 6, { ...RECAP, outcome: undefined }, range));
    if (latest === 'written' || byTime)
      entries.push(routerReply(18, now, 6, 'recap 写好了，先看「等你处理」的两件事。'));
    if (latest === 'failed')
      entries.push(routerReply(18, now, 6, '这段时间主要是 agy 的调研和 live 发布，两件都有结果了。'));
    blocks.push(latest === 'writing' ? { n: 6, state: 'processing' } : done(6));
  }
  const busy = latest === 'writing' || latest === 'queued';
  const record = freshCoordinator(RECAP_ID, 'p-vibench', 'dev_local', VIBENCH, new Date(ago(130)));
  return {
    ...record,
    script: 'none',
    demo: {
      ...record.demo,
      now: new Date(now),
      work: {
        ...record.demo.work,
        title: 'Coordinator 机制优化',
        router: routerAt(busy ? 'processing' : 'idle', now, { n: 1, id: 'as_router' }),
        tasks: [
          task(18, '新旧界面分离，发布到 live', { status: 'done' }),
          task(19, 'Router 的三处措辞', { status: 'doing', workers: ['archive-wording-exec'] }),
        ],
        flags: [flag(1, '/v1 可能打不开', { status: 'closed' }), flag(2, 'master 比 live 多 3 个提交')],
        artifacts: [artifact(12, 'Rewind 设计稿', { entry: 6 }), artifact(13, 'Rewind 评审', { entry: 6 })],
        questions: questionGroup(47, { askedEntry: 5, status: 'answered' }, [
          ['退回期间收不收新消息？', { answer: { text: '拒收' } }],
          ['第一版回填什么？', { answer: { text: '只回填文字' } }],
        ]),
        workers: [worker('archive-wording-exec', working(ago(20)), { role: 'execute' })],
        entries,
        blocks,
      },
    },
  };
}

export const recapWorld = (latest?: LatestRecap, asked?: string) =>
  coordinatorWorld({ coordinators: [recapCoordinator(latest, asked)] });
