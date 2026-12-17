import type {
  AppearanceCategory, AppearanceSettings, Session, AttentionReason, IssueRun, IssueGlance, IssueWorktree, SessionVerification, UsageLimitView, WorkbenchCard,
} from './api/types.ts';
import { type DeviceErrorWords, deviceErrorWords, isPrivacyCode } from './device-error.ts';
import { runGoingOn } from './workflow-state.ts';
import { formatWhen } from './format.ts';
import { startErrorReason } from './labels.ts';
import type { LampTone, SignalPaint, SignalSlot } from './signal-scheme.ts';
import { usageLimitNext } from './usage-limit.ts';

type AttentionAction = 'answer' | 'review' | 'execute' | 'retry' | 'reply' | 'accept' | 'continue' | 'rework' | 'merge' | 'requeue';
export interface AttentionTask { label: string; content: string; actions: readonly AttentionAction[] }
/**
 * Actions are affordances, still gated by availableActions/session/version state in the UI. A session
 * that is gone comes back with a message: 回复 (决定 24), there is no resume on its own.
 */
export const attentionTasks: Record<AttentionReason, AttentionTask> = {
  development_done: { label: '开发完成，等你看', content: '回报结论', actions: ['accept', 'reply'] },
  // A verdict to confirm: the user may not agree with it, and 返工 is there besides 确认通过.
  verification_needs_user: { label: '待你确认', content: '待确认项和回报结论', actions: ['accept', 'rework', 'reply'] },
  question: { label: '提问', content: '提问前的回复、全部问题和选项', actions: ['answer'] },
  plan: { label: 'plan 审阅', content: '版本号、plan 标题和开头几行', actions: ['review', 'execute'] },
  error: { label: '出错', content: '原始错误文本', actions: ['retry', 'reply'] },
  usage_limit: { label: '等待额度', content: '重置时间和下一步', actions: ['continue'] },
  // The agent only stopped: no verdict, nothing claims it is done. 完成 stays in 「⋯」.
  turn_end: { label: '回合结束', content: 'Agent 最后一段话', actions: ['reply'] },
  interrupted: { label: '你打断了', content: '打断时间', actions: ['reply'] },
  resume_needed: { label: '中断，需要恢复', content: '中断原因', actions: ['reply'] },
  reopened: { label: '重新打开', content: '重新打开的时间', actions: ['reply'] },
  verification_passed: { label: '验证通过了，等你确认', content: '报告的开头', actions: ['accept', 'rework', 'reply'] },
  verification_failed: { label: '验证没通过', content: '报告的开头', actions: ['rework', 'reply'] },
  verification_missing: { label: '验证会话没有给出结论', content: 'Agent 最后一段话', actions: ['reply'] },
  review_missing: { label: 'Code Review 没有交报告', content: 'Agent 最后一段话', actions: ['reply'] },
  // To Merge: accept on a merge_needs_user is 完成, the work being merged already (acceptLabel).
  merge_ready: { label: '等你合并', content: '目标分支、任务分支和要合并的提交', actions: ['merge'] },
  merge_incomplete: { label: '合并没有完成', content: 'Reporter 的结论', actions: ['merge', 'reply'] },
  merge_verification_failed: { label: '合并后验证没通过', content: '验证报告的开头', actions: ['reply', 'rework'] },
  merge_needs_user: { label: '已合并，还有项目要你确认', content: '待确认项和回报结论', actions: ['accept'] },
  // What queued is offered again, by its kind (QueueNotice): execute, merge, start, a new session.
  queue_failed: { label: '排队的任务没能开始', content: '要做的事和没能开始的原因', actions: ['requeue', 'reply'] },

};

export function attentionLabel(reason: string): string {
  return Object.hasOwn(attentionTasks, reason) ? attentionTasks[reason as AttentionReason].label : reason;
}

/**
 * The categories of 待你处理 (kb/docs/glossary.md「待你处理的分类」): each reason is in one, which gives
 * it its colour and is what 待你处理 filters by. Only the Web has them: what happens goes by the reason.
 * The account keeps the reasons the user moved (外观设置), by @vibench/http's names of the categories.
 */
export type AttentionCategory = AppearanceCategory;
export const ATTENTION_CATEGORIES: readonly { id: AttentionCategory; label: string }[] = [
  { id: 'fault', label: '出了问题' },
  { id: 'decide', label: '要你决定' },
  { id: 'stopped', label: '停下来了' },
  { id: 'wrapup', label: '可以收尾' },
];
export const DEFAULT_REASON_CATEGORY: Record<AttentionReason, AttentionCategory> = {
  error: 'fault',
  resume_needed: 'fault',
  verification_failed: 'fault',
  merge_incomplete: 'fault',
  merge_verification_failed: 'fault',
  queue_failed: 'fault',
  question: 'decide',
  plan: 'decide',
  verification_needs_user: 'decide',
  merge_needs_user: 'decide',
  turn_end: 'stopped',
  interrupted: 'stopped',
  reopened: 'stopped',
  usage_limit: 'stopped',
  verification_missing: 'stopped',
  review_missing: 'stopped',
  verification_passed: 'wrapup',
  development_done: 'wrapup',
  merge_ready: 'wrapup',
};

/** A reason's category: the user's grouping (`overrides`) over the default; none for a reason the Web does not know. */
export function attentionCategory(
  reason: string,
  overrides?: Partial<Record<string, AttentionCategory>>,
): AttentionCategory | undefined {
  if (!Object.hasOwn(DEFAULT_REASON_CATEGORY, reason)) return undefined;
  return (overrides && Object.hasOwn(overrides, reason) ? overrides[reason] : undefined) ??
    DEFAULT_REASON_CATEGORY[reason as AttentionReason];
}

/** How a component tells a reason's category (app/signal-scheme.ts `useCategoryOf`). */
export type CategoryOf = (reason: string) => AttentionCategory | undefined;

/** The categories as the user grouped them: `reasons` is the account's moved reasons (sanitized), none for the default. */
export function categoryOfReasons(reasons: AppearanceSettings['reasons'] | undefined): CategoryOf {
  return (reason) => attentionCategory(reason, reasons);
}
type Waiting = { issue: { run: { attention: { reason: string } | null } } };
export type CategoryCounts = Record<AttentionCategory, number> & { total: number };

/** How many wait in each category; the total counts those of reasons the Web does not know too. */
export function categoryCounts(cards: readonly Waiting[], categoryOf: CategoryOf): CategoryCounts {
  const counts: CategoryCounts = { total: cards.length, fault: 0, decide: 0, stopped: 0, wrapup: 0 };
  for (const { issue } of cards) {
    const category = issue.run.attention && categoryOf(issue.run.attention.reason);
    if (category) counts[category] += 1;
  }
  return counts;
}

/** The cards of one category in their order; `null` is all of them, as they were. */
export function cardsInCategory<C extends Waiting>(cards: C[], category: AttentionCategory | null, categoryOf: CategoryOf): C[] {
  if (category === null) return cards;
  return cards.filter(({ issue }) => issue.run.attention !== null && categoryOf(issue.run.attention.reason) === category);
}

export function categorySlot(category: AttentionCategory): SignalSlot {
  return `cat-${category}`;
}

/** What a reason is painted in: its category's slot, the neutral grey for one the Web does not know. */
export function categoryPaint(category: AttentionCategory | undefined): SignalPaint {
  return category ? categorySlot(category) : 'neutral';
}

/**
 * The lamp of an issue that waits for the user, and of its main session: lit in its reason's
 * category, as the user grouped them (`categoryOf`, from useCategoryOf), so that the lamp says what
 * 待你处理 says (2026-11-11). A reason the Web does not know waits on you all the same: the lamp of
 * 等你, never the neutral grey, which could not be told from a lamp that is off.
 */
export function attentionLamp(reason: string, categoryOf: CategoryOf): LampTone {
  const category = categoryOf(reason);
  return category ? `cat-${category}` : 'ask';
}

// kb/docs/glossary.md lists these and the notes below: a change goes there in the same commit.
const headings: Record<string, string> = {
  development_done: '开发完成，等你看',
  verification_needs_user: '待你确认',
  question: 'Agent 有问题要问你',
  plan: 'plan 等你审阅',
  error: '出错了',
  usage_limit: '额度用完了',
  turn_end: '回合结束，Agent 停下来了',
  interrupted: '你打断了会话',
  resume_needed: '会话中断了，需要恢复',
  reopened: '你重新打开了它',
  verification_passed: '验证通过了，等你确认',
  verification_failed: '验证没通过',
  verification_missing: '验证会话没有给出结论',
  review_missing: 'Code Review 没有交报告',
  merge_ready: '等你合并',
  merge_incomplete: '合并没有完成',
  merge_verification_failed: '合并后验证没通过',
  merge_needs_user: '已合并，还有项目要你确认',
  queue_failed: '排队的任务没能开始',
};

/** What waits, as 待你处理 says it in its label (the Workbench's issue column, the home page's rows). */
export function attentionHeading(reason: string): string {
  return Object.hasOwn(headings, reason) ? headings[reason]! : `需要关注：${reason}`;
}

const notes: Record<string, string> = {
  recently_resumed: '5 分钟内已经自动恢复过一次',
  auto_resume_off: '自动恢复没有开启',
  session_lost: 'Dispatcher 找不到这个会话的进程',
};
export function attentionNote(note: string | null | undefined): string {
  return note ? (Object.hasOwn(notes, note) ? notes[note]! : note) : '';
}

/**
 * Why the server did not resume the session, in one line (resume_needed's note, the activity's
 * notResumed). A note that is not one of the three is the code of the startError that refused the
 * server's own resume in its preflight (KI-85): the device's own errors as 待你处理 says them
 * (resumeRefusal's reason: naming the session's device, 设备 when not known); any other code the words
 * a refused start has for it (labels.ts startErrorReason), else the raw text's first line (the issue's
 * errorText), else the code.
 */
export function notResumedText(note: string | null | undefined, errorText?: string | null, where: RefusalPlace = {}): string {
  if (!note) return '';
  if (Object.hasOwn(notes, note)) return notes[note]!;
  return `自动恢复失败：${refusalWords(note, errorText, where)?.title ?? startErrorReason(note) ?? firstLine(errorText) ?? note}`;
}

/** How the user resumes it where the refusal shows, said after 再: a message, which brings the session back (决定 24). */
const RESUME = '发一条消息';

/** Where the refused session runs: its device's name (设备 when not known), and its agent, for a timeout. */
export interface RefusalPlace {
  device?: string;
  agent?: string;
}

/** The device's own errors (lib/device-error.ts) in their words; undefined for any other code. */
function refusalWords(note: string, text: string | null | undefined, { device, agent }: RefusalPlace): DeviceErrorWords | undefined {
  // The server keeps one raw text (the detail, else the message): the words read it as either.
  const error = { code: note, message: text ?? '', ...(text ? { detail: text } : {}) };
  return deviceErrorWords(error, { device, retry: RESUME, agent });
}

/**
 * The server's own resume refused in its preflight, as 待你处理 shows it. The device's own errors
 * (lib/device-error.ts: a privacy prompt, an unexpected error, a timeout) in their words, naming the
 * device, and what to do; their raw English text is not laid out: a privacy prompt's locations show
 * in Chinese instead, the others' raw text goes folded (`raw`). Any other code: its words if any and
 * the raw text, as before.
 */
export interface ResumeRefusal {
  code: string;
  reason: string | undefined;
  /** What to do, for the device's own errors. */
  hint?: string;
  /** Shown under it in the open: the raw text, or the locations a privacy prompt holds, in Chinese. */
  detail: string | null;
  /** The raw text, for tracking it down, where the words above say what it means: shown folded. */
  raw?: string;
}

/** where: the device the session runs on, by name, and its agent, for a timeout. */
export function resumeRefusal(issue: Pick<IssueRun, 'attention' | 'errorText'>, where: RefusalPlace = {}): ResumeRefusal | null {
  const note = issue.attention?.reason === 'resume_needed' ? issue.attention.note : null;
  if (!note || Object.hasOwn(notes, note)) return null;
  const text = issue.errorText;
  const words = refusalWords(note, text, where);
  if (!words) return { code: note, reason: startErrorReason(note), detail: text };
  const said = { code: note, reason: words.title, ...(words.hint ? { hint: words.hint } : {}) };
  if (isPrivacyCode(note)) return { ...said, detail: words.detail ?? null };
  return { ...said, detail: null, ...(text ? { raw: text } : {}) };
}

/**
 * What waitingDetail reads of an issue: the card's whole Issue, or the part a Web Push carries
 * (the notice of a PushNotice in @vibench/http, PushNoticeContent), which the service worker puts into the same words.
 * The worktree only the card has: 等你合并 is never pushed. A push carries the session's agent only
 * for resume_needed (null otherwise).
 */
export type WaitingIssue = Pick<IssueRun, 'attention' | 'errorText'> & {
  worktree?: Pick<IssueWorktree, 'branch' | 'target' | 'observation'> | null;
  session: {
    agent?: Session['agent'] | null;
    errorMessage: string | null;
    errorDetail: string | null;
    usageLimit?: UsageLimitView | null;
    verification: (Pick<SessionVerification, 'number'> & { confirmCount?: number }) | null;
    report?: Session['report'];
  } | null;
};
export type WaitingGlance = Pick<IssueGlance, 'question' | 'plan' | 'lastText'>;

/**
 * What exactly waits, by the reason: the first question, the plan's title, the error's first line…
 * device: the name of the device the issue's session runs on, for a resume refused there; 设备 when
 * not given (a Web Push carries none).
 */
export function waitingDetail(issue: WaitingIssue, glance: WaitingGlance, now: number = Date.now(), device?: string): string {
  const attention = issue.attention;
  if (!attention) return '';
  switch (attention.reason) {
    case 'question':
      return glance.question
        ? `${glance.question.first}${glance.question.count > 1 ? `（共 ${glance.question.count} 题）` : ''}`
        : '';
    case 'plan':
      return glance.plan ? `V${glance.plan.version} · ${glance.plan.title ?? '没有标题的 plan'}` : '';
    case 'error':
      return firstLine(issue.errorText ?? issue.session?.errorDetail ?? issue.session?.errorMessage) ?? '没有错误文本';
    case 'usage_limit':
      return usageLimitNext(issue.session?.usageLimit ?? null, now).text;
    case 'turn_end':
    case 'interrupted':
      return glance.lastText?.excerpt ?? '';
    case 'resume_needed':
      return notResumedText(attention.note, issue.errorText, { device, agent: issue.session?.agent ?? undefined }) || '会话中断了';
    case 'reopened':
      return `重新打开于 ${formatWhen(attention.since)}`;
    case 'verification_passed':
    case 'verification_failed': {
      const verification = issue.session?.verification;
      const verdict = attention.reason === 'verification_passed' ? '结论是通过' : '结论是不通过';
      return verification ? `第 ${verification.number} 次验证 · ${verdict}` : verdict;
    }
    case 'verification_needs_user':
    case 'merge_needs_user': {
      const count = issue.session?.verification?.confirmCount;
      return count === undefined ? '有项目待你确认' : `还有 ${count} 项要你确认`;
    }
    case 'development_done':
    case 'merge_incomplete':
      return issue.session?.report?.conclusion ?? '';
    case 'merge_ready':
      return issue.worktree ? mergeWork(issue.worktree) : '';
    case 'merge_verification_failed': {
      const verification = issue.session?.verification;
      return verification ? `第 ${verification.number} 次验证（合并时）· 结论是不通过` : '合并时的验证 · 结论是不通过';
    }
    case 'verification_missing':
      return glance.lastText?.excerpt ?? '';
    default:
      return '';
  }
}

/**
 * What a Workbench sidebar card says under its tag: what waitingDetail says, but never the opening
 * of the agent's last paragraph (回合结束、被打断、验证没给结论): too little of it to tell what it is about.
 */
export function cardDetail(issue: WaitingIssue, glance: WaitingGlance, now: number = Date.now(), device?: string): string {
  return waitingDetail(issue, { ...glance, lastText: undefined }, now, device);
}

/**
 * 把 vibench/12 合并到 main · 3 个提交 · 2 处未提交的改动: the counts git last told, when not zero.
 * In words, not the tag's ↑ and *: a line to read, not a tag to glance at.
 */
function mergeWork(worktree: NonNullable<WaitingIssue['worktree']>): string {
  const seen = worktree.observation;
  return [
    `把 ${worktree.branch} 合并到 ${worktree.target}`,
    seen?.ahead ? `${seen.ahead} 个提交` : '',
    seen?.dirty ? `${seen.dirty} 处未提交的改动` : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

function firstLine(text: string | null | undefined): string | undefined {
  return text?.split('\n').find((line) => line.trim() !== '');
}

/** Highest seen attention.since per issue. Keep it through clears, missing cards and reconnects. */
export type AttentionSeen = ReadonlyMap<string, string>;
export interface NewAttentions { cards: WorkbenchCard[]; seen: AttentionSeen }

/**
 * First reads include only attention created strictly after openedAt. Always retain the returned
 * seen state, even while visible or without notification permission: those candidates are consumed.
 * 等你合并 is consumed but never a candidate: the user's own 确认通过 or 完成 raised it (nor does the server push it).
 * Browser visibility, permission and notification creation belong to the caller.
 */
export function newAttentions(previous: AttentionSeen | undefined, cards: readonly WorkbenchCard[], openedAt: string): NewAttentions {
  const seen = new Map(previous);
  const fresh: WorkbenchCard[] = [];
  const latest = new Map<string, WorkbenchCard>();
  for (const card of cards) {
    const held = latest.get(card.issue.id);
    if (!held || Date.parse(card.issue.revision) >= Date.parse(held.issue.revision)) latest.set(card.issue.id, card);
    // A superseded attention is consumed too, even if this batch already includes its clear.
    const since = card.issue.run.attention?.since;
    const seenSince = seen.get(card.issue.id);
    if (since !== undefined && (seenSince === undefined || Date.parse(since) > Date.parse(seenSince))) seen.set(card.issue.id, since);
  }
  for (const card of latest.values()) {
    const { issue } = card;
    if (!issue.run.attention || issue.run.attention.reason === 'merge_ready') continue;
    const { since } = issue.run.attention;
    const held = previous?.get(issue.id);
    if (held !== undefined && Date.parse(since) <= Date.parse(held)) continue;
    if (Date.parse(since) < Date.parse(seen.get(issue.id)!)) continue;
    if (Date.parse(since) > Date.parse(openedAt) && runGoingOn(issue.run.status) && issue.run.status !== 'waiting') fresh.push(card);
  }
  return { cards: fresh, seen };
}
