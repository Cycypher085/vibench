import type { Annotation, RequestItem } from '@/lib/api/types.ts';
import realPlan from '../data/exit-plan-mode.json';
import handwrittenAnnotations from '../data/plan-annotations.handwritten.json';
import type { World } from '../fake-server.ts';
import type { SubmittedFile } from '../fake-server/world.ts';
import { addVersion, holdFile, refOf } from '../fake-server/files.ts';
import { ago, DEVICE_ID, ISSUE_ID, PLAN_ITEM_ID, REPO, session, Timeline, type VersionFields } from '../fixtures.ts';
import { EMPTY_REPORT, seedReport } from '../report-fixture.ts';
import { afterRestart, BOARD_TASK, read, type RestartState, restartLine, scene } from './timeline.ts';
import type { IssueChanges } from '../issue-changes.ts';

// ---- the plan review ----

/** The plan a real plan mode session asked to leave plan mode with (data/exit-plan-mode.json): 8650 characters, 131 lines. */
const REAL_PLAN = realPlan.input;

/**
 * Annotations written by hand on the real plan (data/plan-annotations.handwritten.json): in the
 * middle of a paragraph, across two list items, with a comment of three lines, with a comment
 * with leading and trailing whitespace. `UNPLACED` quotes words the plan does not have.
 */
export const ANNOTATIONS = handwrittenAnnotations.annotations as Annotation[];
/** The comment on the plan as a whole, with a line break before and whitespace after. */
export const PLAN_COMMENT = handwrittenAnnotations.comment;

/**
 * The first version of the plan in every plan scene, the second in the ones that have one, and the
 * third in planThreeVersions: what the write calls and the address of the review page name.
 */
export const PLAN_VERSION = { issueId: ISSUE_ID, itemId: PLAN_ITEM_ID, version: 1 };

/**
 * How the first version of a plan scene stands: waiting by default; with `review`, a draft on the
 * server; with `decision`, sent back (then `review` is what was sent) or executed; answered
 * without a decision, the answer was not kept. detached: the dispatcher restarted while claude
 * waited with it, and the plan still waits.
 */
export interface PlanState extends VersionFields {
  /** How the request stands. */
  state?: RequestItem['state'];
  detached?: boolean;
}

/** claude reads, writes the plan into its file and asks to leave plan mode with it: the plan's first version. */
function planned(
  { state = 'pending', detached, ...version }: PlanState = {},
  plan = REAL_PLAN,
  startedAgo = 900,
): Timeline {
  return new Timeline({ startedAgo })
    .user(BOARD_TASK)
    .started()
    .tool('Read', `${REPO}/src/routes/issues.ts`, 'done', read(`${REPO}/src/routes/issues.ts`, '// issues.ts\n'))
    .text('代码读完了，plan 写在下面。')
    .tool('Write', plan.planFilePath, 'done', { input: { file_path: plan.planFilePath, content: plan.plan } })
    .request('ExitPlanMode', plan, state, { ...(detached && { detached }) }, version);
}

function planScene(t: Timeline, busy: boolean, issueFields: IssueChanges = {}): World {
  return scene(
    {
      title: '看板视图',
      description: BOARD_TASK,
      ...issueFields,
      run: {
        planMode: true,
        session: session({ busy, planMode: true, lastSeq: t.lastSeq }),
        ...issueFields.run,
      },
    },
    t,
  );
}

/**
 * A plan mode session asks to leave plan mode with the real plan: V1 of the issue's plan. `how`
 * says how it stands: waiting (claude still waits: the session is busy), with a draft of the
 * review on the server, or cancelled (the turn was interrupted). With `detached` the dispatcher
 * restarted while claude waited: the plan still waits, and the session was resumed without a
 * message (`resumed: false`: it is still interrupted); `paused` (detached too): the server kept it
 * paused, as it does now; with `pausedBy` the server released its process (空闲释放) instead.
 */
export function planReview(how: PlanState & RestartState = {}): World {
  const { resumed = true, paused = false, pausedBy, ...plan } = how;
  const t = planned(plan);
  const waiting = how.state === undefined || how.state === 'pending';
  if (how.state === 'cancelled') t.interrupt().turnEnd('interrupted', { durationMs: 412_000, numTurns: 9 });
  if (how.detached || paused) {
    restartLine(t, { resumed, paused, pausedBy });
    const ended = pausedBy && { endReason: 'stopped' };
    return planScene(t, false, {
      run: { session: afterRestart(t, resumed, { planMode: true, ...(paused && { paused }), ...ended }) },
    });
  }
  return planScene(t, waiting);
}

// ---- a plan that names the issue's artifacts (kb/plans/2026-11-14-plan-artifact-links/) ----

const MOCKUPS = '2026-11-12-model-picker-mockups';
/** Where the Reporter found the plan of planNamingArtifacts; its links are relative to this file's directory. */
const NAMING_PLAN_PATH = `${REPO}/kb/plans/2026-11-12-model-picker.md`;

/**
 * The plan of planNamingArtifacts, the ways a plan names a design page: a link whose words are inline
 * code (issue #68's), a path in inline code from the repository's root, a link with words of its
 * own, a link to a file that is no artifact, and an address.
 */
const NAMING_PLAN = `# 模型选择：重新设计

## 设计稿

设计稿：[\`${MOCKUPS}/d-cards-and-list.html\`](${MOCKUPS}/d-cards-and-list.html)（倾向这一版）。

备选是搜索优先、把清单收进下拉的 \`kb/plans/${MOCKUPS}/e-search.html\`。两版的取舍写在[设计说明](${MOCKUPS}/notes.md)里，模型清单的字段见[接口文档](https://example.com/docs/models)。

## 实施步骤

1. 抽出 \`ModelPicker\` 的数据层，改 \`src/models.ts\`。
2. 照[卡片与清单](./${MOCKUPS}/d-cards-and-list.html)实现「最近用过」的一行卡片。
3. 清单按厂商分组，补上搜索。

## 验证

- \`pnpm test test/model-picker.test.ts\`
- 对着设计稿在 390 像素宽下走一遍。
`;

/** The artifacts planNamingArtifacts' plan names: the cards page has a newer version than the plan recorded. */
const NAMED_DESIGNS = {
  cards: { itemId: 'ii_d-cards-and-list.html', name: 'd-cards-and-list.html', recorded: 1, latest: 2 },
  search: { itemId: 'ii_e-search.html', name: 'e-search.html', recorded: 1, latest: 1 },
};

const namingPage = (title: string, body: string) =>
  `<main style="padding:24px;font-family:system-ui"><h1>${title}</h1><p>${body}</p></main>`;

/**
 * A design session without plan mode wrote `pages` (under the mockups directory) and a plan that
 * names them; the Reporter handed in the pages and the plan (V1, waiting for review, recording
 * `recorded`) in one report. Asked for a change, the agent then rewrote only the first page. The
 * scene without its files: `hand` submits one as the session did, the next version of the artifact
 * of its name.
 */
function designScene(
  pages: string[],
  plan: string,
  recorded: Record<string, string>,
  review?: VersionFields['review'],
) {
  const t = new Timeline({ startedAgo: 40 * 60 }).user('重新设计模型选择：先出设计稿，再写一份 plan。').started();
  for (const name of pages) t.tool('Write', `${REPO}/kb/plans/${MOCKUPS}/${name}`);
  t.tool('Write', NAMING_PLAN_PATH)
    .text('两版设计稿和 plan 都写好了，plan 里链到了设计稿。')
    .turnEnd('completed', { durationMs: 180_000, numTurns: 8 })
    .reporterPlan(plan, NAMING_PLAN_PATH, 'pending', { review, artifactVersions: recorded })
    .pause(20 * 60)
    .user('卡片再大一点。')
    .started()
    .tool('Edit', `${REPO}/kb/plans/${MOCKUPS}/${pages[0]}`)
    .text('卡片改大了，plan 不用动。')
    .turnEnd('completed', { durationMs: 40_000, numTurns: 3 });
  const handedIn = ago(37 * 60);
  const revised = ago(15 * 60);
  const design = session({
    name: 'design',
    title: '重新设计模型选择',
    purpose: 'design',
    status: 'running',
    busy: false,
    lastSeq: t.lastSeq,
    report: {
      ...EMPTY_REPORT,
      status: 'reported',
      error: null,
      at: revised,
      development: 'none',
      verification: 'none',
      conclusion: '卡片与清单那一版的卡片改大了，plan 没有变。',
      id: 'rep_design_2',
      submissions: [{ id: 'sub_design_2', kind: 'artifacts', number: 2 }],
    },
  });
  const held = planScene(t, false, {
    title: '重新设计模型选择',
    description: '重新设计模型选择：先出设计稿，再写一份 plan。',
    run: {
      planMode: false,
      session: design,
      attention: { reason: 'plan', since: handedIn, note: null, reportId: null },
    },
  });
  seedReport(held, design);
  const ids = {
    file: (name: string) => `fil_${name}_${held.issueItems.find((item) => item.name === name)?.versions.length ?? 0}`,
    item: (name: string) => `ii_${name}`,
    version: (name: string, version: number) => `iiv_${name}_${version}`,
  };
  const hand = (file: SubmittedFile, at: string) => {
    const made = holdFile(held, ids, file, {
      issueId: ISSUE_ID,
      deviceId: DEVICE_ID,
      path: `${REPO}/kb/plans/${MOCKUPS}/${file.name}`,
      at,
    });
    addVersion(held, ids, made, design.id, at);
    return refOf(held, made);
  };
  return { held, design, handedIn, revised, hand };
}

/**
 * A design session without plan mode wrote two design pages and a plan that links to them; the
 * Reporter handed in the pages (an artifacts submission) and the plan (V1, waiting for review) in
 * one report, so the plan recorded V1 of both. Asked for a change, the agent then rewrote only the
 * cards page: its V2, which the plan's V1 does not mean. `review`: a draft on the server.
 */
export function planNamingArtifacts(review?: VersionFields['review']): World {
  const cards = NAMED_DESIGNS.cards;
  const search = NAMED_DESIGNS.search;
  const recorded = { [cards.itemId]: `iiv_${cards.name}_1`, [search.itemId]: `iiv_${search.name}_1` };
  const { held, design, handedIn, revised, hand } = designScene(
    [cards.name, search.name],
    NAMING_PLAN,
    recorded,
    review,
  );
  const submit = (name: string, title: string, body: string, at: string) =>
    hand({ name, mime: 'text/html', text: namingPage(title, body) }, at);
  const first = [
    submit(cards.name, '卡片与清单', '最近用过的三个模型排成一行卡片，下面是全部清单。', handedIn),
    submit(search.name, '搜索优先', '打开就是搜索框，常用的列在下面。', handedIn),
  ];
  const second = [
    submit(cards.name, '卡片与清单（卡片改大）', '卡片改成两行高，一行放两个，下面是全部清单。', revised),
  ];
  held.submissions = [
    {
      kind: 'artifacts',
      id: 'sub_design_1',
      number: 1,
      title: '模型选择的两版设计稿',
      sessionId: design.id,
      submittedAt: handedIn,
      files: first,
    },
    {
      kind: 'artifacts',
      id: 'sub_design_2',
      number: 2,
      title: '卡片改大',
      sessionId: design.id,
      submittedAt: revised,
      files: second,
    },
  ];
  return held;
}
