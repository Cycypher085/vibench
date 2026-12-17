import { fixtureRequest } from '../src/storybook/agent-fixtures.ts';
import { describe, expect, it } from 'vitest';
import { ApiError } from '../src/lib/api/client.ts';
import type { Annotation, IssueItemVersion, RequestItem } from '../src/lib/api/types.ts';
import { reanchor } from '../src/lib/annotation-anchoring.ts';
import {
  addAnnotation,
  cannotSendBack,
  COMMENT_LIMIT,
  commentProblem,
  editAnnotation,
  EMPTY_REVIEW,
  isNotPending,
  planCard,
  unsentReview,
  planOf,
  planSource,
  planTitle,
  planView,
  readPlan,
  removeAnnotation,
  type Review,
  reviewInput,
  sendCheck,
  sortAnnotations,
  versionLabel,
  writeComment,
} from '../src/lib/plan-review.ts';
import { findVersion, neighbours, newerPending, versionAt, versionLeft } from '../src/lib/plan-versions.ts';
import handwritten from '../src/storybook/data/plan-annotations.handwritten.json';
import real from '../src/storybook/data/exit-plan-mode.json';
import { planItem, planVersion } from './support/items.ts';

// The plan review (kb/plans/2026-09-30-plan-review.md): claude asks to leave plan mode with a plan,
// the user comments on stretches of it and sends the comments back, or executes it. The web keeps
// what the user selected and wrote and sends that as it is; the server turns it into what claude
// receives. Nothing the user wrote is changed here.
//
// The plan is an item of its issue and each request is one of its versions
// (kb/plans/2026-09-30-plan-as-issue-item.md): the version holds the review and what the user did
// with it, and says its state; the request on the register only says that claude asked, and points
// at its version.
//
// `real` is the plan of a real plan mode session (8650 characters, 131 lines: headings, tables,
// lists, code). There are no real annotations: `handwritten` holds ones written by hand on it,
// with their offsets in the text the page renders for it.

const PLAN = real.input.plan;
const annotations = handwritten.annotations as Annotation[];
const [paragraph, twoItems, whitespace, dnd] = annotations as [Annotation, Annotation, Annotation, Annotation];
const unplaced = handwritten.unplaced as Annotation;

/** Spaces, line breaks, tabs, a no-break space and an ideographic space, alone and mixed. */
const BLANKS = [' ', '\n', '\t', ' \n\t \n', ' ', '　'];

function request(fields: Partial<RequestItem> = {}): RequestItem {
  return {
    id: 12,
    sessionId: 'ses_1',
    seq: 12,
    issueItemVersionId: 'iiv_1',
    createdAt: '2026-09-30T10:00:00.000Z',
    updatedAt: '2026-09-30T10:00:00.000Z',
    kind: 'request',
    requestId: 'req_12',
    toolName: 'ExitPlanMode',
    toolUseId: 'toolu_11',
    state: 'pending',
    request: fixtureRequest(fields.toolName ?? 'ExitPlanMode', fields.input ?? real.input),
    input: real.input,
    ...fields,
  };
}

/** A version of the plan as the server lists it: its number, then what differs from one that waits without a review. */
const version = (number = 1, fields: Partial<IssueItemVersion> = {}) => planVersion(number, fields);

function annotation(id: string, start: number, fields: Partial<Annotation> = {}): Annotation {
  return {
    id,
    quote: `第 ${id} 段`,
    start,
    end: start + 4,
    comment: `关于 ${id}`,
    createdAt: '2026-09-30T10:00:00.000Z',
    updatedAt: '2026-09-30T10:00:00.000Z',
    ...fields,
  };
}

const review = (fields: Partial<Review> = {}): Review => ({ ...EMPTY_REVIEW, ...fields });

describe('从请求里读出 plan', () => {
  it('真实的 plan：全文原样，路径，第一个标题，行数', () => {
    const plan = readPlan(request())!;
    expect(plan.text).toBe(PLAN);
    expect(plan.filePath).toBe('/Users/demo1/.claude/plans/sample-issue-planning-notes.md');
    expect(plan.title).toBe('看板：可定制的 Issue 状态（Workflow States）与项目看板视图');
    // 131 lines and a line break at the end.
    expect(plan.lines).toBe(131);
  });

  it('标题取第一个标题，不管它是第几级；去掉行内代码和加粗的标记', () => {
    expect(planTitle('先说明一下。\n\n## 登录接口 `POST /login`\n\n# 后面的一级标题\n')).toBe('登录接口 POST /login');
    expect(planTitle('# **重构**会话列表 #\n')).toBe('重构会话列表');
    expect(planTitle('```md\n# 代码块里的不算\n```\n\n## 真正的标题\n')).toBe('真正的标题');
  });

  it('没有标题时没有标题', () => {
    expect(planTitle('只有一段话。\n')).toBeUndefined();
    expect(readPlan(request({ input: { plan: '- 一项\n- 两项' } }))!.title).toBeUndefined();
  });

  it('行数：结尾的换行不算一行', () => {
    expect(readPlan(request({ input: { plan: '一\n二\n' } }))!.lines).toBe(2);
    expect(readPlan(request({ input: { plan: '一\n二' } }))!.lines).toBe(2);
    expect(readPlan(request({ input: { plan: '' } }))!.lines).toBe(0);
  });

  it('没有路径时没有路径', () => {
    expect(readPlan(request({ input: { plan: PLAN } }))!.filePath).toBeUndefined();
  });

  it('不是 plan 的请求、plan 不是文字时认不出来', () => {
    expect(readPlan(request({ toolName: 'AskUserQuestion' }))).toBeUndefined();
    expect(readPlan(request({ input: { planFilePath: '/tmp/a.md' } }))).toBeUndefined();
    expect(readPlan(request({ input: { plan: ['# 列表'] } }))).toBeUndefined();
  });
});

describe('从版本的全文读出 plan', () => {
  it('全文原样，路径是版本记下的出处，标题和行数从全文算', () => {
    const plan = planOf(PLAN, '/Users/demo1/.claude/plans/sample-issue-planning-notes.md');
    expect(plan.text).toBe(PLAN);
    expect(plan.filePath).toBe('/Users/demo1/.claude/plans/sample-issue-planning-notes.md');
    expect(plan.title).toBe('看板：可定制的 Issue 状态（Workflow States）与项目看板视图');
    expect(plan.lines).toBe(131);
  });

  it('版本没有记下路径时没有路径', () => {
    expect(planOf('一\n二\n', null)).toEqual({ text: '一\n二\n', filePath: undefined, title: undefined, lines: 2 });
  });

  it('和时间线上那次请求里读出的一样', () => {
    expect(planOf(real.input.plan, real.input.planFilePath)).toEqual(readPlan(request()));
  });
});

describe('plan 的来源（spec B「说法」）', () => {
  const FILE = '/Users/me/Code/demo/tmp/plan-login.md';
  /** What the Reporter handed in becomes a request of its own, not one the agent asked with. */
  const handedIn = (fields: Partial<RequestItem> = {}) =>
    request({
      requestId: 'plan_report_rpt_1',
      toolName: 'Plan',
      input: {},
      request: { kind: 'plan', native: false, via: 'reporter', plan: { plan: '# 登录页\n\n- 加接口\n', planFilePath: FILE } },
      ...fields,
    });

  it('Reporter 交的：请求带着 via，读出的 plan 记下来源和文件路径', () => {
    const plan = readPlan(handedIn())!;
    expect(plan).toEqual({ text: '# 登录页\n\n- 加接口\n', filePath: FILE, title: '登录页', lines: 3, via: 'reporter' });
  });

  it('版本也带着 via：从版本的全文读出的和时间线上那次请求的一样', () => {
    expect(planOf('# 登录页\n\n- 加接口\n', FILE, 'reporter')).toEqual(readPlan(handedIn()));
  });

  it('Reporter 交的写「由 Reporter 从 <文件路径> 交上」', () => {
    expect(planSource(readPlan(handedIn())!)).toBe(`由 Reporter 从 ${FILE} 交上`);
    expect(planSource(planOf('# 登录页\n', FILE, 'reporter'))).toBe(`由 Reporter 从 ${FILE} 交上`);
  });

  it('plan mode 交的不写：没有 via 就是 Agent 交的，有没有路径都一样（Claude 的 plan 也有路径）', () => {
    expect(readPlan(request())!.via).toBeUndefined();
    expect(planSource(readPlan(request())!)).toBeUndefined();
    expect(planSource(planOf('# 登录页\n', '/Users/me/.claude/plans/a.md', undefined))).toBeUndefined();
    expect(planSource(planOf('# 登录页\n', null, undefined))).toBeUndefined();
  });

  it('Reporter 交的却没有路径（不该出现）：只写由 Reporter 交上，不编路径', () => {
    expect(planSource(planOf('# 登录页\n', null, 'reporter'))).toBe('由 Reporter 交上');
  });

  it('时间线上的小卡片：标题、行数和 plan mode 交的一样，plan 带着来源', () => {
    const card = planCard(handedIn(), version(1))!;
    expect(card).toMatchObject({ state: 'pending', version: 1, title: 'Agent 给出了 plan', plate: '等你审阅' });
    expect(card.plan).toMatchObject({ title: '登录页', lines: 3, via: 'reporter', filePath: FILE });
  });
});

describe('审阅页显示成哪一种', () => {
  it('等待中：可以批注；版本上的草稿原样拿来', () => {
    const view = planView(version(1, { annotations, comment: handwritten.comment }));
    expect(view.kind).toBe('pending');
    if (view.kind !== 'pending') return;
    expect(view.review.annotations).toEqual(annotations);
    expect(view.review.comment).toBe(handwritten.comment);
  });

  it('等待中、还没有草稿：从空的开始（没有整体意见时版本不带这个字段）', () => {
    expect(planView(version())).toEqual({ kind: 'pending', review: { annotations: [], comment: '' } });
  });

  it('等待中、草稿读不懂：从空的开始', () => {
    const view = planView(version(1, { annotations: [{ id: 1 }] as never }));
    expect(view).toEqual({ kind: 'pending', review: { annotations: [], comment: '' } });
  });

  it('已发送：批注和整体意见是发出去的那些', () => {
    const view = planView(
      version(1, { state: 'revised', decision: 'revise', annotations: [paragraph], comment: ' 整体 ' }),
    );
    expect(view).toEqual({ kind: 'revised', review: { annotations: [paragraph], comment: ' 整体 ' } });
  });

  it('已发送、没写整体意见', () => {
    const view = planView(version(1, { state: 'revised', decision: 'revise', annotations: [paragraph] }));
    expect(view).toEqual({ kind: 'revised', review: { annotations: [paragraph], comment: '' } });
  });

  it('已执行：带着执行它的会话；没发出的草稿留在版本上，但不显示', () => {
    const view = planView(
      version(2, { state: 'executed', decision: 'execute', executionSessionId: 'ses_2', annotations: [dnd] }),
    );
    expect(view).toEqual({ kind: 'executed', sessionId: 'ses_2' });
  });

  it('已执行、执行会话还没建好（Server 先记下决定，停掉规划会话之后才写 executionSessionId）：照样是已执行', () => {
    expect(planView(version(2, { state: 'executed', decision: 'execute', executionSessionId: null }))).toEqual({
      kind: 'executed',
      sessionId: null,
    });
  });

  it('已作废：没发出的草稿还在就一起显示', () => {
    expect(planView(version(1, { state: 'cancelled', annotations: [dnd] }))).toEqual({
      kind: 'cancelled',
      review: { annotations: [dnd], comment: '' },
    });
    expect(planView(version(1, { state: 'cancelled' }))).toEqual({ kind: 'cancelled', review: EMPTY_REVIEW });
  });

  it('状态由 Server 给：不从批注和决定里推', () => {
    // States the other fields would not give: the web takes the server's word.
    expect(planView(version(1, { state: 'cancelled', decision: 'revise', annotations: [dnd] })).kind).toBe('cancelled');
    expect(planView(version(1, { state: 'pending', decision: 'execute', executionSessionId: 'ses_2' })).kind).toBe(
      'pending',
    );
  });

  it('closed（回答送到 claude 时 Server 正在重启）：只读，标明内容没有保存下来', () => {
    expect(planView(version(1, { state: 'closed' }))).toEqual({ kind: 'closed', state: 'closed', unrecorded: true });
  });

  it('状态不认识：只读，带着原来的状态', () => {
    expect(planView(version(1, { state: 'superseded' }))).toEqual({
      kind: 'closed',
      state: 'superseded',
      unrecorded: false,
    });
  });

  it('已发送但发出去的批注读不懂：只读，不把它当成发了 0 条', () => {
    expect(planView(version(1, { state: 'revised', annotations: [{ quote: 1 }] as never }))).toEqual({
      kind: 'closed',
      state: 'revised',
      unrecorded: false,
    });
    expect(planView(version(1, { state: 'revised', annotations: [paragraph], comment: 3 as never }))).toMatchObject({
      kind: 'closed',
    });
  });

  it('形状不认识（不是一个版本）：认不出来', () => {
    expect(planView({ id: 'iiv_1' } as never)).toEqual({ kind: 'unknown' });
    expect(planView(version(1, { state: undefined as never }))).toEqual({ kind: 'unknown' });
    expect(planView(version(1, { version: 'first' as never }))).toEqual({ kind: 'unknown' });
    expect(planView(undefined as never)).toEqual({ kind: 'unknown' });
  });
});

describe('按引用重新定位批注', () => {
  // The text the page renders for a small plan: a paragraph and a list of two items.
  const text = '先做 Server。\n\n写好测试再实现。\n第二项：改 Web。\n';

  it('偏移处就是引用的文字：原样', () => {
    const start = text.indexOf('写好测试');
    const held = annotation('a', start, { quote: '写好测试', end: start + 4 });
    const result = reanchor([held], text);
    expect(result.annotations[0]).toBe(held);
    expect(result.unplaced).toEqual([]);
    expect(result.changed).toBe(false);
  });

  it('文字挪了位置：找离原来的偏移最近的那一处', () => {
    const twice = '改 Web。改 Server。再改 Web。';
    const held = annotation('a', 14, { quote: '改 Web', end: 19 });
    const result = reanchor([held], twice);
    expect(result.annotations[0]).toMatchObject({ start: 16, end: 21, quote: '改 Web' });
    expect(result.changed).toBe(true);
  });

  it('只差空白（跨列表项的引用里原来的换行没了）：按去掉空白后的文字找到，引用换成现在的文字', () => {
    const held = annotation('a', 3, { quote: '实现。\n\n第二项', end: 12 });
    const result = reanchor([held], text);
    const start = text.indexOf('实现。');
    expect(result.annotations[0]).toMatchObject({
      start,
      end: start + '实现。\n第二项'.length,
      quote: '实现。\n第二项',
    });
    expect(result.unplaced).toEqual([]);
  });

  it('哪里都找不到：留着，标为未定位', () => {
    const held = annotation('a', 3, { quote: '改文档', end: 6 });
    const result = reanchor([held], text);
    expect(result.annotations[0]).toBe(held);
    expect(result.unplaced).toEqual(['a']);
    expect(result.changed).toBe(false);
  });

  it('真实的 plan 和手写的批注：四条都在原处，找不到的那一条未定位', () => {
    // The offsets were taken from the rendered text; here they are checked against the quotes only.
    const rendered = renderedTextOf(annotations);
    const result = reanchor([...annotations, unplaced], rendered);
    expect(result.annotations.slice(0, 4)).toEqual(annotations);
    expect(result.unplaced).toEqual([unplaced.id]);
  });
});

describe('批注列表', () => {
  it('按在正文里的位置排；位置相同的先建的在前', () => {
    const later = annotation('b', 10, { createdAt: '2026-09-30T10:05:00.000Z' });
    const earlier = annotation('c', 10, { createdAt: '2026-09-30T10:01:00.000Z' });
    const first = annotation('a', 2);
    expect(sortAnnotations([later, first, earlier]).map((held) => held.id)).toEqual(['a', 'c', 'b']);
  });

  it('加一条：排进它的位置', () => {
    const next = addAnnotation(review({ annotations: [paragraph, dnd] }), twoItems);
    expect(next.annotations.map((held) => held.id)).toEqual(['ann_paragraph', 'ann_two_items', 'ann_dnd']);
  });

  it('改一条的评论：只改它的评论和修改时间，评论原样', () => {
    const held = review({ annotations: [paragraph, dnd] });
    const next = editAnnotation(held, 'ann_dnd', ' 改成\n两行 ', '2026-09-30T11:00:00.000Z');
    expect(next.annotations[1]).toEqual({ ...dnd, comment: ' 改成\n两行 ', updatedAt: '2026-09-30T11:00:00.000Z' });
    expect(next.annotations[0]).toBe(paragraph);
  });

  it('删一条', () => {
    const next = removeAnnotation(review({ annotations: [paragraph, dnd] }), 'ann_paragraph');
    expect(next.annotations).toEqual([dnd]);
  });

  it('整体意见原样', () => {
    expect(writeComment(review(), handwritten.comment).comment).toBe(handwritten.comment);
  });
});

describe('保存草稿、发给 claude 的请求内容', () => {
  it('批注按位置排，一字不改；整体意见原样，首尾空白都在', () => {
    const input = reviewInput(review({ annotations: [whitespace, paragraph], comment: handwritten.comment }));
    expect(input).toEqual({ annotations: [paragraph, whitespace], comment: handwritten.comment });
    expect(input.annotations[1]!.comment).toBe('  cancelled 单独一列吧，和完成的混在一起不好找。 \n');
  });

  it('跨两个列表项的批注：引用里带着换行', () => {
    expect(reviewInput(review({ annotations: [twoItems] })).annotations[0]!.quote).toBe(
      '用标准叫法 “In Review”，不用 “Reviewing”。\n看板只显示前 4 列',
    );
  });

  it('没写整体意见、或者只有空白：不带这个字段', () => {
    expect(reviewInput(review({ annotations: [dnd] }))).toEqual({ annotations: [dnd] });
    for (const blank of BLANKS) {
      expect(reviewInput(review({ annotations: [dnd], comment: blank }))).toEqual({ annotations: [dnd] });
    }
  });

  it('删光了：批注是空的', () => {
    expect(reviewInput(review())).toEqual({ annotations: [] });
  });
});

describe('能不能保存一条批注', () => {
  it('写了字就能保存，首尾空白不影响', () => {
    expect(commentProblem('要改')).toBeUndefined();
    expect(commentProblem('  要改\n')).toBeUndefined();
  });

  it('空的、只有空白：不能保存', () => {
    expect(commentProblem('')).toBe('写点什么才能保存');
    for (const blank of BLANKS) expect(commentProblem(blank)).toBe('评论不能只有空白');
  });

  it('零宽字符不算空白', () => {
    expect(commentProblem('​')).toBeUndefined();
  });

  it(`超过 ${COMMENT_LIMIT} 个字符：不能保存`, () => {
    expect(commentProblem('字'.repeat(COMMENT_LIMIT))).toBeUndefined();
    expect(commentProblem('字'.repeat(COMMENT_LIMIT + 1))).toBe(`评论不能超过 ${COMMENT_LIMIT} 个字符`);
  });
});

describe('交这一版的会话删了（kb/plans/2026-11-11-plan-as-issue-data.md）', () => {
  it('仍等你审阅、可以执行，只是不能发回', () => {
    const orphan = version(2, { sessionId: null, requestId: null });
    expect(planView(orphan)).toEqual({ kind: 'pending', review: EMPTY_REVIEW });
    expect(cannotSendBack(orphan)).toBe('交这一版的会话已删除，不能发回');
    expect(cannotSendBack(version(2))).toBeUndefined();
  });
  it('交这一版的会话只能查看（升级前的，或设备上没有了）：同样不能发回、可以执行', () => {
    const kept = version(2, { sessionReadOnly: true });
    expect(planView(kept)).toEqual({ kind: 'pending', review: EMPTY_REVIEW });
    expect(cannotSendBack(kept)).toBe('交这一版的会话只能查看，不能发回');
  });
});

describe('能不能发送给 Agent，按钮写明发出什么', () => {
  it('什么都没有：不能发送', () => {
    expect(sendCheck(review())).toEqual({
      ok: false,
      label: '发送给 Agent',
      note: '选中正文写批注，或者写下整体意见，才能发送。',
    });
  });

  it('只有批注', () => {
    expect(sendCheck(review({ annotations: [paragraph, twoItems, dnd] }))).toEqual({
      ok: true,
      label: '发送 3 条批注',
    });
  });

  it('整体意见和批注', () => {
    expect(sendCheck(review({ annotations: [paragraph, twoItems, dnd], comment: '方向可以' }))).toEqual({
      ok: true,
      label: '发送整体意见和 3 条批注',
    });
  });

  it('只有整体意见', () => {
    expect(sendCheck(review({ comment: '\n方向可以\n' }))).toEqual({ ok: true, label: '发送整体意见' });
  });

  it('整体意见只有空白：当作没写，并说明', () => {
    expect(sendCheck(review({ annotations: [dnd], comment: ' \n' }))).toEqual({
      ok: true,
      label: '发送 1 条批注',
      note: '整体意见只有空白，不会发出。',
    });
    expect(sendCheck(review({ comment: '　' }))).toEqual({
      ok: false,
      label: '发送给 Agent',
      note: '整体意见只有空白，不会发出。',
    });
  });

  it(`整体意见超过 ${COMMENT_LIMIT} 个字符：不能发送`, () => {
    expect(sendCheck(review({ annotations: [dnd], comment: '字'.repeat(COMMENT_LIMIT + 1) }))).toEqual({
      ok: false,
      label: '发送整体意见和 1 条批注',
      note: `整体意见不能超过 ${COMMENT_LIMIT} 个字符。`,
    });
  });
});

describe('待你处理里等着的那一版：还没发出的批注', () => {
  it('和旧的 plan 卡片同一个说法：几条批注、整体意见，或两者', () => {
    expect(unsentReview(version(1, { annotations }))).toBe('4 条批注还没发送');
    expect(unsentReview(version(1, { comment: '整体' }))).toBe('整体意见还没发送');
    expect(unsentReview(version(1, { annotations: [dnd], comment: '整体' }))).toBe('整体意见和 1 条批注还没发送');
  });

  it('什么都没写、只有空白的整体意见、或者这一版已经不在等，都不说', () => {
    expect(unsentReview(version(1))).toBeUndefined();
    expect(unsentReview(version(1, { comment: '  \n' }))).toBeUndefined();
    expect(unsentReview(version(1, { state: 'revised', annotations: [dnd] }))).toBeUndefined();
  });
});

describe('时间线上的小卡片', () => {
  const planRequest = (id: number, fields: Partial<RequestItem> = {}) =>
    request({ id, requestId: `req_${id}`, ...fields });

  it('等待中、第一版：Agent 给出了 plan；版本号、标题、路径、行数', () => {
    const card = planCard(planRequest(12), version(1))!;
    expect(card).toMatchObject({
      state: 'pending',
      version: 1,
      plate: '等你审阅',
      title: 'Agent 给出了 plan',
      note: undefined,
    });
    expect(card.plan).toMatchObject({ title: readPlan(request())!.title, lines: 131 });
  });

  it('等待中、有没发出的批注：几条批注还没发送', () => {
    expect(planCard(planRequest(12), version(1, { annotations }))!.note).toBe('4 条批注还没发送');
    expect(planCard(planRequest(12), version(1, { comment: '整体' }))!.note).toBe('整体意见还没发送');
    expect(planCard(planRequest(12), version(1, { annotations: [dnd], comment: '整体' }))!.note).toBe(
      '整体意见和 1 条批注还没发送',
    );
  });

  it('第二版起：Agent 改好了 plan，看版本号，不看时间线上前面有什么', () => {
    expect(planCard(planRequest(20), version(2))).toMatchObject({ version: 2, title: 'Agent 改好了 plan' });
    expect(planCard(planRequest(40), version(7))).toMatchObject({ version: 7, title: 'Agent 改好了 plan' });
    // The first version stays the first, whatever came after it.
    expect(planCard(planRequest(12), version(1, { state: 'revised', annotations: [dnd] }))!.title).toBe(
      'Agent 给出了 plan',
    );
  });

  it('已发送：发了几条批注', () => {
    const card = planCard(
      planRequest(12, { state: 'answered' }),
      version(1, { state: 'revised', decision: 'revise', annotations }),
    )!;
    expect(card).toMatchObject({ state: 'revised', plate: '已发送', note: '已发送 4 条批注' });
    const both = planCard(
      planRequest(12, { state: 'answered' }),
      version(1, { state: 'revised', decision: 'revise', annotations: [dnd], comment: '整体' }),
    )!;
    expect(both.note).toBe('已发送整体意见和 1 条批注');
  });

  it('已执行', () => {
    const card = planCard(
      planRequest(12, { state: 'answered' }),
      version(2, { state: 'executed', decision: 'execute', executionSessionId: 'ses_2' }),
    )!;
    expect(card).toMatchObject({ state: 'executed', plate: '已执行', note: '已执行：新会话以最大权限开始' });
  });

  it('已作废', () => {
    expect(planCard(planRequest(12, { state: 'cancelled' }), version(1, { state: 'cancelled' }))).toMatchObject({
      state: 'cancelled',
      plate: '已作废',
      note: '已作废，没有发出',
    });
  });

  it('状态不认识：铭牌是原来的值', () => {
    expect(planCard(planRequest(12, { state: 'expired' }), version(1, { state: 'expired' }))).toMatchObject({
      state: 'closed',
      plate: 'expired',
      note: undefined,
    });
  });

  it('claude 已不在等的 plan（detached）：版本仍在等待，和等待中的一样', () => {
    expect(planCard(planRequest(12, { detached: true }), version(1))).toMatchObject({
      state: 'pending',
      plate: '等你审阅',
      title: 'Agent 给出了 plan',
    });
  });

  it('closed（回答送到 claude 时 Server 正在重启）：写明回答送到了，内容没有保存下来', () => {
    expect(planCard(planRequest(12, { state: 'answered' }), version(1, { state: 'closed' }))).toMatchObject({
      state: 'closed',
      plate: '已回答',
      note: '回答已送到 Agent，内容没有保存下来',
    });
  });

  it('版本还没读到：没有版本号，状态照请求的说，不能打开也不能执行', () => {
    expect(planCard(planRequest(12), undefined)).toMatchObject({
      state: 'unread',
      version: undefined,
      plate: '等你审阅',
      title: 'Agent 给出了 plan',
      note: undefined,
      plan: { lines: 131 },
    });
    expect(planCard(planRequest(12, { state: 'answered' }), undefined)).toMatchObject({
      state: 'unread',
      plate: '已回答',
    });
    expect(planCard(planRequest(12, { state: 'cancelled' }), undefined)).toMatchObject({
      state: 'unread',
      plate: '已作废',
    });
    expect(planCard(planRequest(12, { state: 'expired' }), undefined)).toMatchObject({
      state: 'unread',
      plate: 'expired',
    });
  });

  it('读到的版本形状不认识：当作还没读到', () => {
    expect(planCard(planRequest(12), { id: 'iiv_1' } as never)).toMatchObject({ state: 'unread', version: undefined });
  });

  it('不是 plan：没有小卡片，有没有版本都一样', () => {
    expect(planCard(planRequest(12, { input: {} }), undefined)).toBeUndefined();
    expect(planCard(planRequest(12, { input: {} }), version(1))).toBeUndefined();
  });

  it('请求没有指向任何版本（读得出 plan 的请求不该这样）：没有小卡片，没有可以审阅、执行的对象', () => {
    expect(planCard(planRequest(12, { issueItemVersionId: null }), undefined)).toBeUndefined();
    expect(planCard({ ...planRequest(12), issueItemVersionId: undefined }, undefined)).toBeUndefined();
  });

  it('版本号写成 V1、V2', () => {
    expect(versionLabel(1)).toBe('V1');
    expect(versionLabel(12)).toBe('V12');
  });
});

describe('写操作被拒绝：这一版已经不在等待', () => {
  it('409 version_not_pending：页面上的这一版过时了', () => {
    expect(isNotPending(new ApiError(409, 'version_not_pending', '这一版已经发送、执行过，或者已作废'))).toBe(true);
  });

  it('别的错误不是：提问的 request_not_pending、Dispatcher 不在线、不是接口的错误', () => {
    expect(isNotPending(new ApiError(409, 'request_not_pending', '这个提问已经回答过'))).toBe(false);
    expect(isNotPending(new ApiError(503, 'dispatcher_offline', 'Dispatcher 不在线'))).toBe(false);
    expect(isNotPending(new Error('version_not_pending'))).toBe(false);
    expect(isNotPending(undefined)).toBe(false);
  });
});

describe('在 Issue 的 items 里找版本', () => {
  const plan = planItem([version(1, { state: 'revised' }), version(2)]);
  const other = planItem([version(1, { id: 'iiv_other', issueItemId: 'ii_2' })], { id: 'ii_2' });

  it('按时间线条目指向的版本 id 找：连同它所在的 item', () => {
    expect(findVersion([plan, other], 'iiv_2')).toEqual({ item: plan, version: plan.versions[1] });
    expect(findVersion([plan, other], 'iiv_other')).toEqual({ item: other, version: other.versions[0] });
  });

  it('条目没有指向版本、items 还没读到、里面没有这一版：找不到', () => {
    expect(findVersion([plan], null)).toBeUndefined();
    expect(findVersion([plan], undefined)).toBeUndefined();
    expect(findVersion(undefined, 'iiv_1')).toBeUndefined();
    expect(findVersion([plan], 'iiv_9')).toBeUndefined();
  });

  it('按审阅页地址里的 item 和版本号找', () => {
    expect(versionAt([plan, other], 'ii_1', 2)).toEqual({ item: plan, version: plan.versions[1] });
    expect(versionAt([plan, other], 'ii_2', 1)).toEqual({ item: other, version: other.versions[0] });
    expect(versionAt([plan, other], 'ii_2', 2)).toBeUndefined();
    expect(versionAt([plan], 'ii_9', 1)).toBeUndefined();
    expect(versionAt(undefined, 'ii_1', 1)).toBeUndefined();
    expect(versionAt([plan], 'ii_1', Number.NaN)).toBeUndefined();
  });
});

describe('审阅页上切换版本', () => {
  const [first, second, third] = [version(1, { state: 'revised' }), version(2, { state: 'cancelled' }), version(3)];

  it('上一版、下一版、一共几版', () => {
    const plan = planItem([first, second, third]);
    expect(neighbours(plan, second)).toEqual({ previous: first, next: third, count: 3 });
    expect(neighbours(plan, first)).toEqual({ previous: undefined, next: second, count: 3 });
    expect(neighbours(plan, third)).toEqual({ previous: second, next: undefined, count: 3 });
  });

  it('只有一版：没有可以切换的', () => {
    expect(neighbours(planItem([first]), first)).toEqual({ previous: undefined, next: undefined, count: 1 });
  });

  it('按版本号排，不按列表里的先后', () => {
    expect(neighbours(planItem([third, first, second]), second)).toEqual({ previous: first, next: third, count: 3 });
  });
});

describe('正在看的这一版被单独删掉（kb/plans/2026-11-24-delete-plan-version-and-artifact-batch.md）', () => {
  const [first, third, fourth] = [version(1, { state: 'revised' }), version(3, { state: 'revised' }), version(4)];

  it('去剩下最大的那一版，不管它是不是在等审阅；有空号也按号比', () => {
    expect(versionLeft([planItem([third, first])], 'ii_1', 4, true)).toBe(third);
    expect(versionLeft([planItem([first, fourth])], 'ii_1', 3, true)).toBe(fourth);
  });

  it('不是被删掉的（列表落后了、地址不对），或者这一版还在：不动', () => {
    expect(versionLeft([planItem([first, third])], 'ii_1', 4, false)).toBeUndefined();
    expect(versionLeft([planItem([first, third, fourth])], 'ii_1', 4, true)).toBeUndefined();
  });

  it('整个 plan 没了、列表还没读到：不归它管', () => {
    expect(versionLeft([], 'ii_1', 4, true)).toBeUndefined();
    expect(versionLeft(undefined, 'ii_1', 4, true)).toBeUndefined();
    expect(versionLeft([planItem([])], 'ii_1', 4, true)).toBeUndefined();
  });
});

describe('发出之后，新的一版到了', () => {
  const sent = version(1, { state: 'revised', decision: 'revise', annotations: [dnd] });

  it('同一个 item 里更新的、等待中的版本', () => {
    const second = version(2);
    expect(newerPending(planItem([sent, second]), sent)).toBe(second);
  });

  it('后面没有、或者后面的已经不在等待：没有', () => {
    expect(newerPending(planItem([sent]), sent)).toBeUndefined();
    expect(newerPending(planItem([sent, version(2, { state: 'cancelled' })]), sent)).toBeUndefined();
    expect(newerPending(planItem([sent, version(2, { state: 'executed' })]), sent)).toBeUndefined();
  });

  it('更早的版本还在等待：不算新的', () => {
    const second = version(2, { state: 'revised' });
    expect(newerPending(planItem([version(1), second]), second)).toBeUndefined();
  });

  it('后面有几版：取最新的那一版等待中的', () => {
    const third = version(3);
    expect(newerPending(planItem([sent, version(2, { state: 'cancelled' }), third]), sent)).toBe(third);
  });
});


/**
 * A stand-in for the rendered text: long enough, with each handwritten quote at its offset. The
 * real rendered text is checked against the offsets in the browser (test/annotation-text.test.tsx).
 */
function renderedTextOf(placed: Annotation[]): string {
  const length = Math.max(...placed.map((held) => held.end)) + 10;
  const chars = Array.from({ length }, () => '·');
  for (const held of placed) chars.splice(held.start, held.quote.length, ...held.quote.split(''));
  return chars.join('');
}
