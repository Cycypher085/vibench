import { artifactId } from '../../lib/coordinator-artifacts.ts';
import type { CoordinatorArtifact, CoordinatorEntryVNext } from '../../lib/api/types.ts';
import {
  artifact,
  decision,
  idle,
  itemsOf,
  questionGroup,
  routerCall,
  routerReply,
  userSays,
  worker,
  workerReply,
  workerSubmit,
} from '../coordinator/build.ts';
import { type DemoCoordinator, freshCoordinator } from '../coordinator/home-demo.ts';
import type { World } from '../fake-server/world.ts';
import { coordinatorWorld } from './coordinators.ts';

// A Coordinator whose Workers submitted files, for the stories of the Artifact UI
// (kb/plans/2026-12-16-artifact-versions-and-storage/artifact-versions.md). Here two Workers, nine
// submissions over two days: two HTML designs, one of them submitted three times, a Markdown plan, a
// screenshot, a diff, an archive and a note with a long title. They are seven files: six listed by time,
// 「显示其余 1 个」 under them. One reply submitted three of them, a group of Questions asked for a Worker
// names two, and the Router's last reply writes `A1` and a number no Artifact has. Below it, one whose
// files have versions, and the same with its contents cleared.

export const ARTIFACTS_ID = 'crd_artifacts';
export const DESIGNER = 'search-web';
const PLANNER = 'search-split';

const DESIGN_A = '首页设计 A';
export const DESIGN_B = '首页设计 B';
export const LONG_TITLE = '搜索结果页在窄屏、平板和桌面三种宽度下的排版对比，含深色和浅色两套配色的截图说明';
const ROUTER_REPLY = '两版设计都交上来了，旧稿 A1 已归档；打印对比用 A12 纸就够，A99 不存在。';

const at = (day: number, minute: number) => new Date(Date.UTC(2026, 11, day, 6, minute)).toISOString();
const DIR = '/Users/me/code/vibench/design';

const PLAN_TEXT = `# 搜索接口的 plan

分两步做：先建索引，再接查询。

- 索引用 **FTS5 trigram**
- 查询先不分页

![结构图](https://example.com/structure.png)

| 步骤 | 说明 |
|---|---|
| 1 | 建表 |
| 2 | 回填 |
`;

const DIFF_TEXT = `diff --git a/src/search.ts b/src/search.ts
index 1f2e3d4..5a6b7c8 100644
--- a/src/search.ts
+++ b/src/search.ts
@@ -1,3 +1,3 @@
 export function search(query: string) {
-  return scan(query);
+  return index.match(query);
 }
`;

const page = (name: string) =>
  `<!doctype html><html><head><title>${name}</title></head><body><h1 id="design">${name}</h1></body></html>`;

/** The nine, numbered as submitted. A1, A3 and A7 are one file, from before versions. */
function submitted(): { list: CoordinatorArtifact[]; texts: Record<string, string> } {
  const html = (n: number, title: string, name: string, when: string, fields: Partial<CoordinatorArtifact> = {}) =>
    artifact(n, title, { name, path: `${DIR}/${name}`, createdAt: when, ...fields });
  const list = [
    html(1, `${DESIGN_A} 初稿`, 'home-a.html', at(2, 10)),
    artifact(2, '搜索接口的 plan', {
      worker: PLANNER,
      name: 'plan.md',
      path: '/Users/me/code/vibench/kb/plan.md',
      mime: 'text/markdown',
      createdAt: at(2, 20),
    }),
    html(3, `${DESIGN_A} 第二稿`, 'home-a.html', at(2, 40)),
    artifact(4, '结果页截图', {
      name: 'results.png',
      path: `${DIR}/results.png`,
      mime: 'image/png',
      createdAt: at(3, 5),
    }),
    artifact(5, '索引改动', {
      worker: PLANNER,
      name: 'index.diff',
      path: '/Users/me/code/vibench/tmp/index.diff',
      mime: 'text/x-diff',
      createdAt: at(3, 8),
    }),
    artifact(6, '素材包', {
      name: 'assets.zip',
      path: `${DIR}/assets.zip`,
      mime: 'application/zip',
      size: 3 * 1024 * 1024,
      createdAt: at(3, 12),
    }),
    html(7, DESIGN_A, 'home-a.html', at(3, 30), { turn: 2, entry: 8 }),
    html(8, DESIGN_B, 'home-b.html', at(3, 31), { turn: 2, entry: 9 }),
    artifact(9, LONG_TITLE, {
      name: 'layout.md',
      path: `${DIR}/layout.md`,
      mime: 'text/markdown',
      createdAt: at(3, 32),
      turn: 2,
      entry: 10,
    }),
  ];
  const texts: Record<string, string> = {};
  for (const each of list) {
    if (each.mime === 'text/html') texts[each.fileId] = page(each.title);
    else if (each.mime === 'text/x-diff') texts[each.fileId] = DIFF_TEXT;
    else if (each.mime === 'text/markdown') texts[each.fileId] = each.n === 2 ? PLAN_TEXT : `# ${each.title}\n`;
  }
  return { list, texts };
}

function artifactsCoordinator(): DemoCoordinator {
  const where = { project: 'vibench', device: 'Atlas', cwd: '~/code/vibench' };
  const record = freshCoordinator(ARTIFACTS_ID, 'p-vibench', 'dev_local', where, new Date(at(3, 40)));
  const { list } = submitted();
  const entries: CoordinatorEntryVNext[] = [];
  const seq = () => entries.length + 1;
  // The calls that submitted them have no row of their own in the Thread.
  for (const { n, worker: by, createdAt } of list.slice(0, 6))
    entries.push(workerSubmit(seq(), createdAt, by, [`A${n}-1`]));
  entries.push(userSays(seq(), at(3, 20), '出两版首页设计', 1));
  for (const n of [7, 8, 9]) entries.push(workerSubmit(seq(), at(3, 30), DESIGNER, [`A${n}-1`]));
  const reply = workerReply(seq(), at(3, 33), DESIGNER, '两版都做好了，说明在 A9。', { inBatch: 1 });
  entries.push({
    ...reply,
    content: {
      ...reply.content,
      artifacts: [7, 8, 9].map((n) => {
        const { title, path } = list[n - 1]!;
        return { id: `A${n}-1`, title, path };
      }),
    },
  } as CoordinatorEntryVNext);
  const asked = seq();
  entries.push(routerCall(asked, at(3, 34), 1, 'ask_user', {}, ['Q1', 'Q2']));
  entries.push(routerReply(seq(), at(3, 35), 1, ROUTER_REPLY));
  const session = itemsOf(`as_${DESIGNER}`);
  return {
    ...record,
    script: 'none',
    demo: {
      ...record.demo,
      sessions: {
        [`as_${DESIGNER}`]: [
          session.input(at(3, 20), '出两版首页设计'),
          session.text(at(3, 33), '两版都做好了，说明在 A9。'),
          session.end(at(3, 33)),
        ],
      },
      work: {
        ...record.demo.work,
        title: '首页改版',
        status: { goal: null, summary: null, next: '等你选一版设计（A7、A8）。', updatedAt: at(3, 35) },
        workers: [
          worker(DESIGNER, idle(at(3, 33)), { role: 'design' }),
          worker(PLANNER, idle(at(3, 8)), { role: 'plan' }),
        ],
        artifacts: list,
        questions: questionGroup(
          1,
          { askedEntry: asked, forWorker: DESIGNER, links: [DESIGNER, 'E:' + reply.seq], createdAt: at(3, 34) },
          [
            [
              '首页用哪一版设计？',
              {
                impact: '定了才能开始写页面。',
                options: [
                  { name: 'A 版', description: '见 A7' },
                  { name: 'B 版', description: '见 A8' },
                ],
                recommend: 'A 版',
              },
            ],
            ['要不要保留旧首页的入口？', { impact: '多一个跳转。' }],
          ],
        ),
        entries,
        blocks: [{ n: 1, state: 'done' }],
      },
    },
  };
}

export function artifactsWorld(parts: Partial<World> = {}): World {
  return coordinatorWorld({
    coordinators: [artifactsCoordinator()],
    coordinatorTexts: submitted().texts,
    ...parts,
  });
}

export const VERSIONS_ID = 'crd_versions';
const HOME_DESIGNER = 'home-design';
const API_PLANNER = 'search-plan';
export const API_WORKER = 'search-api';
const day = (date: number, clock: string) => `2026-12-${date}T${clock}:00.000Z`;

/** The versions' texts are their titles, so that a story reads which one is open. */
const textOf = ({ mime, title }: CoordinatorArtifact) => (mime === 'text/html' ? page(title) : `# ${title}\n`);

type Submission = Pick<CoordinatorArtifact, 'n' | 'version' | 'title'>;

/**
 * Files in versions: A5 in three, the last by another Worker; a home page that was A1, A3 and A4 before
 * versions and went on as A4-2; A6 in two; A2, A7 and A8 in one. The first turn is kept as it was before
 * versions, with a bare `A1`. `contents`: all there, all cleared with the Coordinator ended, or cleared
 * and then open again with A5-4.
 */
function versionsCoordinator(contents: 'kept' | 'cleared' | 'reopened' = 'kept'): DemoCoordinator {
  const where = { project: 'vibench', device: 'Atlas', cwd: '~/code/vibench' };
  const record = freshCoordinator(VERSIONS_ID, 'p-vibench', 'dev_local', where, new Date(day(16, '06:40')));
  const entries: CoordinatorEntryVNext[] = [];
  const list: CoordinatorArtifact[] = [];
  const add = (make: (seq: number) => CoordinatorEntryVNext) => {
    entries.push(make(entries.length + 1));
    return entries.length;
  };
  const submit = (at: string, by: string, [n, version]: [number, number], title: string, name: string, mime = 'text/markdown') => {
    const entry = add((seq) => workerSubmit(seq, at, by, [artifactId({ n, version })]));
    const path = `/Users/me/code/vibench/${mime === 'text/markdown' ? 'kb/plans/search' : 'design'}/${name}`;
    list.push(artifact(n, title, { version, worker: by, name, path, mime, entry, createdAt: at, size: 6144 + 1024 * version }));
  };
  const reply = (at: string, by: string, batch: number, words: string, submitted: Submission[], id = artifactId) =>
    add((seq) => {
      const turn = workerReply(seq, at, by, words, { inBatch: batch });
      const artifacts = submitted.map((each) => ({ id: id(each), title: each.title, path: '' }));
      return { ...turn, content: { ...turn.content, artifacts } } as CoordinatorEntryVNext;
    });
  const last = () => [list.at(-1)!];
  const HTML = 'text/html';

  add((seq) => userSays(seq, day(14, '01:00'), '出一版首页设计', 1));
  submit(day(14, '01:10'), HOME_DESIGNER, [1, 1], '首页设计（初稿）', 'home.html', HTML);
  reply(day(14, '01:11'), HOME_DESIGNER, 1, '初稿好了。', last(), ({ n }) => `A${n}`);
  add((seq) => routerReply(seq, day(14, '01:12'), 1, '首页设计的初稿是 A1。'));
  submit(day(14, '07:30'), API_WORKER, [2, 1], '索引改动', 'index.diff', 'text/x-diff');
  submit(day(14, '09:40'), HOME_DESIGNER, [3, 1], '首页设计（第二稿）', 'home.html', HTML);
  submit(day(15, '03:00'), HOME_DESIGNER, [4, 1], '首页设计（第三稿）', 'home.html', HTML);

  add((seq) => userSays(seq, day(15, '08:00'), '先出搜索接口的规划', 2));
  submit(day(15, '08:20'), API_PLANNER, [5, 1], '搜索接口的规划（待审阅）', 'search-api.md');
  reply(day(15, '08:21'), API_PLANNER, 2, '规划写好了，有两处要你定。', last());
  add((seq) => routerReply(seq, day(15, '08:22'), 2, '搜索接口的规划是 A5-1，有两处要你定。'));

  add((seq) => userSays(seq, day(16, '02:00'), 'A5 改成先建索引，别的照你说的', 3));
  submit(day(16, '02:05'), API_PLANNER, [5, 2], '搜索接口的规划（按 Q3 修订）', 'search-api.md');
  reply(day(16, '02:06'), API_PLANNER, 3, '按你的回答改完了。', last());
  add((seq) => routerReply(seq, day(16, '02:07'), 3, '规划改好了，见 A5-2。和 A5-1 比，改成先建索引。'));

  submit(day(16, '03:20'), DESIGNER, [6, 1], '搜索结果页原型', 'results.html', HTML);
  submit(day(16, '03:21'), DESIGNER, [7, 1], '搜索结果页手机截图', 'results-390.png', 'image/png');
  submit(day(16, '05:05'), HOME_DESIGNER, [4, 2], '首页设计（定稿）', 'home.html', HTML);
  submit(day(16, '05:48'), DESIGNER, [6, 2], '搜索结果页原型（加空结果）', 'results.html', HTML);
  submit(day(16, '06:10'), 'search-review', [8, 1], '搜索接口规划的评审报告', 'review.md');
  submit(day(16, '06:32'), API_WORKER, [5, 3], '搜索接口的规划（已认可）', 'search-api.md');
  const answered = reply(day(16, '06:33'), API_WORKER, 4, '按评审补了回填这一步。', last());
  const asked = add((seq) => routerCall(seq, day(16, '06:34'), 4, 'ask_user', {}, ['Q1']));
  add((seq) => routerReply(seq, day(16, '06:34'), 4, '规划定稿了，见 A5-3。评审意见在 A8-1，都已处理。'));

  const clearedAt = day(20, '03:00');
  const ended = contents === 'cleared';
  if (contents !== 'kept') for (const each of list) each.clearedAt = clearedAt;
  if (contents === 'reopened') {
    add((seq) => userSays(seq, day(21, '07:00'), '搜索结果太多，加个分页', 5));
    submit(day(21, '07:12'), API_WORKER, [5, 4], '搜索接口的规划（加分页）', 'search-api.md');
    reply(day(21, '07:13'), API_WORKER, 5, '规划里加了分页。', last());
    add((seq) => routerReply(seq, day(21, '07:14'), 5, '分页写进规划了，见 A5-4。'));
  }
  const blocks = [1, 2, 3, 4, ...(contents === 'reopened' ? [5] : [])];
  return {
    ...record,
    script: 'none',
    demo: {
      ...record.demo,
      work: {
        ...record.demo.work,
        title: '搜索改版',
        ...(ended ? { life: { state: 'ended', endedAt: day(17, '06:00') } } : {}),
        status: { goal: null, summary: null, next: '规划已认可，准备实现。', updatedAt: day(16, '06:35') },
        workers: [HOME_DESIGNER, API_PLANNER, DESIGNER, API_WORKER].map((name) => worker(name, idle(day(16, '06:33')))),
        artifacts: list,
        decisions: [decision(1, '首页照初稿的结构做', '入口最少。', { links: ['A1', 'A5-2'], createdAt: day(14, '02:00') })],
        questions:
          contents === 'kept'
            ? questionGroup(
                1,
                { askedEntry: asked, forWorker: API_WORKER, links: [API_WORKER, `E:${answered}`], createdAt: day(16, '06:34') },
                [['接着按这版规划做吗？', { impact: '定了就开工。' }]],
              )
            : [],
        entries,
        blocks: blocks.map((n) => ({ n, state: 'done' })),
      },
    },
  };
}

export function versionsWorld(contents?: 'kept' | 'cleared' | 'reopened', parts: Partial<World> = {}): World {
  const record = versionsCoordinator(contents);
  const held = record.demo.work.artifacts.filter((each) => !each.clearedAt);
  return coordinatorWorld({
    coordinators: [record],
    coordinatorTexts: Object.fromEntries(held.map((each) => [each.fileId, textOf(each)])),
    ...parts,
  });
}
