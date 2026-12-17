import type { Annotation, IssueItemVersion, PlanReview, RequestItem } from './api/types.ts';
import { ApiError } from './api/client.ts';
import { isBlank } from './forms.ts';

// The plan review: claude asks to leave plan mode (ExitPlanMode) with a plan; the user selects
// stretches of it, comments on them, and sends the comments back to claude, which revises the plan
// and asks again, or executes it in a new session (kb/plans/2026-09-30-plan-review.md). The plan
// is an item of its issue, and each request is one version of it, numbered over the issue
// (kb/plans/2026-09-30-plan-as-issue-item.md): the version holds the text, the review and what the
// user did with it, and the server says its state; the request on the register only points at it.
// The web keeps what the user selected and wrote and sends it as it is; the server turns it into
// what claude receives. Nothing the user wrote is changed here: these functions only read and judge.
// Finding the annotations in the text again is in annotation-anchoring.ts; which version of a plan
// is meant (on the register, at an address, next to another) is in plan-versions.ts.

/** The most characters a comment, and the comment on the plan as a whole, may hold (the server's limit). */
export const COMMENT_LIMIT = 8192;

export interface Plan {
  /** The plan exactly as claude wrote it, markdown. */
  text: string;
  /** Where claude keeps it, or the file the Reporter handed in; only shown. */
  filePath: string | undefined;
  /** The plan's first heading, without its inline markup. */
  title: string | undefined;
  lines: number;
  /** Handed in by the Reporter (spec B); a plan the agent gave in plan mode has none. */
  via?: 'reporter';
}

/**
 * The plan of a plan request (claude's ExitPlanMode, Codex's plan, the Reporter's), or undefined when
 * the request is not one the web can read. The request carries the same text as its version: the
 * register's card shows it without reading the version's.
 */
export function readPlan(item: RequestItem): Plan | undefined {
  if (item.request.kind !== 'plan') return undefined;
  const { plan, planFilePath } = item.request.plan ?? {};
  if (typeof plan !== 'string') return undefined;
  return planOf(plan, typeof planFilePath === 'string' ? planFilePath : undefined, item.request.via);
}

/**
 * The plan of a version: its text as it was read, where the version says it is kept, and who
 * handed it in (`via`, the version's or its request's: only the Reporter is named).
 */
export function planOf(text: string, filePath: string | null | undefined, via?: 'reporter'): Plan {
  return {
    text,
    filePath: filePath ?? undefined,
    title: planTitle(text),
    lines: countLines(text),
    ...(via === 'reporter' && { via }),
  };
}

/**
 * Where the plan came from, in a small line on its card and its review page (spec B「说法」): the
 * file the Reporter handed in; nothing for a plan the agent gave in plan mode, which is what a plan
 * without `via` is, whether it has a path or not.
 */
export function planSource(plan: Pick<Plan, 'filePath' | 'via'>): string | undefined {
  if (plan.via !== 'reporter') return undefined;
  return plan.filePath ? `由 Reporter 从 ${plan.filePath} 交上` : '由 Reporter 交上';
}

/** A version's number as the page writes it. */
export function versionLabel(version: number): string {
  return `V${version}`;
}

/**
 * A write was turned down because the version no longer waits (409 version_not_pending): it was
 * sent back or executed elsewhere, it is void, or it is being sent right now. What the page holds
 * of it is out of date.
 */
export function isNotPending(error: unknown): boolean {
  return error instanceof ApiError && error.code === 'version_not_pending';
}

/** The first heading of a markdown text, of any level, outside code blocks. */
export function planTitle(text: string): string | undefined {
  let fence: string | undefined;
  for (const line of text.split('\n')) {
    const marker = /^\s{0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (marker && (fence === undefined || marker.startsWith(fence))) {
      fence = fence === undefined ? marker : undefined;
      continue;
    }
    if (fence !== undefined) continue;
    const heading = /^\s{0,3}#{1,6}\s+(.*?)(?:\s+#+)?\s*$/.exec(line)?.[1];
    if (heading) return stripInlineMarkup(heading);
  }
  return undefined;
}

function stripInlineMarkup(text: string): string {
  return text
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1');
}

/** Lines of text; the line break at the end does not start another. */
function countLines(text: string): number {
  if (text === '') return 0;
  return text.split('\n').length - (text.endsWith('\n') ? 1 : 0);
}

// ---- the review ----

/** The review of one version of a plan as the page works with it: no comment is ''. */
export interface Review {
  annotations: Annotation[];
  comment: string;
}

export const EMPTY_REVIEW: Review = { annotations: [], comment: '' };

/** The review a version holds (its draft, or what was sent), or undefined when it is not what the web sends. */
function readReview(version: { annotations?: unknown; comment?: unknown }): Review | undefined {
  const { annotations, comment } = version;
  if (!Array.isArray(annotations)) return undefined;
  if (comment !== undefined && typeof comment !== 'string') return undefined;
  if (!annotations.every(isAnnotation)) return undefined;
  return { annotations, comment: comment ?? '' };
}

/** A review written down before a reload (connection/reload-drafts.ts), if it has the shape of one. */
export function keptReview(kept: unknown): Review | undefined {
  return isRecord(kept) ? readReview(kept) : undefined;
}

function isAnnotation(raw: unknown): raw is Annotation {
  if (!isRecord(raw)) return false;
  const { id, quote, start, end, comment, createdAt, updatedAt } = raw;
  return (
    typeof id === 'string' &&
    typeof quote === 'string' &&
    Number.isInteger(start) &&
    Number.isInteger(end) &&
    typeof comment === 'string' &&
    typeof createdAt === 'string' &&
    typeof updatedAt === 'string'
  );
}

export type PlanView =
  /** Waiting for the user: it can be annotated, sent or executed. */
  | { kind: 'pending'; review: Review }
  /** Sent back to claude with this review. */
  | { kind: 'revised'; review: Review }
  /** Executed: `sessionId` is the session that carries it out. What was written and never sent is not shown. */
  | { kind: 'executed'; sessionId: string | null }
  /** Nobody will answer it any more. `review` is what was written and never sent. */
  | { kind: 'cancelled'; review: Review }
  /**
   * In a state the web does not know, or sent with a review it cannot read. `unrecorded`: the
   * server's `closed`, answered while it was restarting, and what the answer was is not kept.
   */
  | { kind: 'closed'; state: string; unrecorded: boolean }
  /** Not a version the web can read. */
  | { kind: 'unknown' };

/** A version the review page can show: any the web can read. */
export type ShownView = Exclude<PlanView, { kind: 'unknown' }>;

/**
 * What a version of a plan shows as. Its state is the server's word, not worked out here. Only a
 * pending version can be annotated; its review starts from what the server holds (a review the
 * web cannot read counts as none).
 */
export function planView(version: IssueItemVersion): PlanView {
  // Read as it came: a newer server may send a version of a shape the web does not know.
  const raw: unknown = version;
  if (!isRecord(raw) || typeof raw.state !== 'string' || typeof raw.version !== 'number') return { kind: 'unknown' };
  const { state } = raw;
  const review = readReview(raw);
  if (state === 'pending') return { kind: 'pending', review: review ?? EMPTY_REVIEW };
  if (state === 'cancelled') return { kind: 'cancelled', review: review ?? EMPTY_REVIEW };
  if (state === 'revised' && review) return { kind: 'revised', review };
  if (state === 'executed') {
    return { kind: 'executed', sessionId: typeof raw.executionSessionId === 'string' ? raw.executionSessionId : null };
  }
  return { kind: 'closed', state, unrecorded: state === 'closed' };
}

// ---- changing the review ----

/** In the order of the text; at the same place, the one made first comes first. */
export function sortAnnotations(annotations: Annotation[]): Annotation[] {
  return [...annotations].sort(
    (a, b) => a.start - b.start || a.end - b.end || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
  );
}

export function addAnnotation(review: Review, annotation: Annotation): Review {
  return { ...review, annotations: sortAnnotations([...review.annotations, annotation]) };
}

export function editAnnotation(review: Review, id: string, comment: string, now: string): Review {
  return {
    ...review,
    annotations: review.annotations.map((held) => (held.id === id ? { ...held, comment, updatedAt: now } : held)),
  };
}

export function removeAnnotation(review: Review, id: string): Review {
  return { ...review, annotations: review.annotations.filter((held) => held.id !== id) };
}

export function writeComment(review: Review, comment: string): Review {
  return { ...review, comment };
}

/**
 * What is saved as the draft and what is sent to claude: the annotations in the order of the text
 * and the comment on the plan as a whole, exactly as written. A comment that is only whitespace
 * is left out, as the server asks.
 */
export function reviewInput(review: Review): PlanReview {
  const annotations = sortAnnotations(review.annotations);
  return isBlank(review.comment) ? { annotations } : { annotations, comment: review.comment };
}

/** Why an annotation's comment cannot be saved, if it cannot. */
export function commentProblem(comment: string): string | undefined {
  if (comment === '') return '写点什么才能保存';
  if (isBlank(comment)) return '评论不能只有空白';
  if (comment.length > COMMENT_LIMIT) return `评论不能超过 ${COMMENT_LIMIT} 个字符`;
  return undefined;
}

/**
 * Why a version cannot be sent back, though it may wait: the session that submitted it was deleted
 * (kb/plans/2026-11-11-plan-as-issue-data.md), or can only be read (from before the upgrade, or gone
 * from its device). It can still be executed.
 */
export function cannotSendBack(version: Pick<IssueItemVersion, 'sessionId' | 'sessionReadOnly'>): string | undefined {
  if (version.sessionId === null) return '交这一版的会话已删除，不能发回';
  return version.sessionReadOnly ? '交这一版的会话只能查看，不能发回' : undefined;
}

export interface SendCheck {
  ok: boolean;
  /** The button's text: what goes out. */
  label: string;
  /** Why it cannot be sent, or what of it will not go out. */
  note?: string;
}

/** Whether the review can be sent to claude: it needs an annotation or a comment on the whole. */
export function sendCheck(review: Review): SendCheck {
  const count = review.annotations.length;
  const hasComment = !isBlank(review.comment);
  const ok = count > 0 || hasComment;
  const label = ok ? `发送${reviewSummary(count, hasComment)}` : '发送给 Agent';
  if (review.comment.length > COMMENT_LIMIT) {
    return { ok: false, label, note: `整体意见不能超过 ${COMMENT_LIMIT} 个字符。` };
  }
  if (review.comment !== '' && !hasComment) return { ok, label, note: '整体意见只有空白，不会发出。' };
  if (!ok) return { ok, label, note: '选中正文写批注，或者写下整体意见，才能发送。' };
  return { ok, label };
}

/** "整体意见和 3 条批注", "3 条批注", "整体意见". */
function reviewSummary(count: number, hasComment: boolean): string {
  const annotations = count > 0 ? ` ${count} 条批注` : '';
  if (!hasComment) return annotations;
  return count > 0 ? `整体意见和${annotations}` : '整体意见';
}

// ---- on the register ----

/** unread: the web does not hold the entry's version (yet), so the card cannot say or do much. */
export type PlanCardState = Exclude<PlanView['kind'], 'unknown'> | 'unread';

export interface PlanCardView {
  state: PlanCardState;
  /** The version's number, once the web holds the version. */
  version: number | undefined;
  /** The plate's text. */
  plate: string;
  title: string;
  plan: Plan;
  /** What became of the review, or what of it waits to be sent. */
  note: string | undefined;
}

/**
 * The small card a plan gets on the register: the request claude asked with, which carries the
 * plan's text, and the version it points at, which says how the plan stands. The first version is
 * the plan claude gave, every later one a revision. While the web does not hold the version, the
 * card says what the request says and offers nothing to do. A request that points at no version
 * gets no card: there is nothing to review or execute.
 */
export function planCard(item: RequestItem, version: IssueItemVersion | undefined): PlanCardView | undefined {
  const plan = readPlan(item);
  if (!plan || item.issueItemVersionId == null) return undefined;
  const view: PlanView = version ? planView(version) : { kind: 'unknown' };
  if (!version || view.kind === 'unknown') {
    return {
      state: 'unread',
      version: undefined,
      plate: REQUEST_PLATE[item.state] ?? item.state,
      title: 'Agent 给出了 plan',
      plan,
      note: undefined,
    };
  }
  return {
    state: view.kind,
    version: version.version,
    plate: planPlate(view),
    title: version.version > 1 ? 'Agent 改好了 plan' : 'Agent 给出了 plan',
    plan,
    note: cardNote(view),
  };
}

/** The plate of a version: its state as the page says it; a state the web does not know, as it came. */
export function planPlate(view: Exclude<PlanView, { kind: 'unknown' }>): string {
  return PLATE[view.kind === 'closed' ? view.state : view.kind] ?? (view as { state: string }).state;
}

// kb/docs/glossary.md lists these and REQUEST_PLATE: a change goes there in the same commit. A call
// whose plan or question the user handled is written with them too (callStateLabel in timeline.ts).
export const PLATE: Record<string, string> = {
  pending: '等你审阅',
  revised: '已发送',
  executed: '已执行',
  cancelled: '已作废',
  closed: '已回答',
};

/** What the plate says while only the request is known. */
export const REQUEST_PLATE: Record<string, string> = {
  pending: '等你审阅',
  answered: '已回答',
  cancelled: '已作废',
};

/**
 * What the user wrote on a version that waits and has not sent yet (4 条批注还没发送, 整体意见和 1 条批注还没发送),
 * as the plan card says it: the pending action's plan says it too. Nothing once the version no longer waits.
 */
export function unsentReview(version: IssueItemVersion): string | undefined {
  const view = planView(version);
  return view.kind === 'pending' ? cardNote(view) : undefined;
}

function cardNote(view: Exclude<PlanView, { kind: 'unknown' }>): string | undefined {
  switch (view.kind) {
    case 'pending': {
      const { annotations, comment } = view.review;
      if (annotations.length === 0 && isBlank(comment)) return undefined;
      return `${reviewSummary(annotations.length, !isBlank(comment)).trim()}还没发送`;
    }
    case 'revised':
      return `已发送${reviewSummary(view.review.annotations.length, !isBlank(view.review.comment))}`;
    case 'executed':
      return '已执行：新会话以最大权限开始';
    case 'cancelled':
      return '已作废，没有发出';
    case 'closed':
      return view.unrecorded ? '回答已送到 Agent，内容没有保存下来' : undefined;
  }
}

// ---- on the issue page ----

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
