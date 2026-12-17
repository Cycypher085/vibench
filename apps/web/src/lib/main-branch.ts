import type { BranchHolder, Issue, IssueQueue, IssueRun, Project } from './api/types.ts';
import { deviceErrorWords, isPrivacyCode } from './device-error.ts';
import { formatSpan } from './format.ts';
import { issueStatusLabel } from './labels.ts';
import { issueSessions } from './session-state.ts';

// The main branch held by issues, and the queue for it (kb/docs/server-api.md「主分支持有与排队」,
// kb/docs/web/workbench.md「主分支」): what the web says of who holds it, who waits, and whether the
// issue can let it go.

export const SWITCH_EXECUTION_NOTE = '在主设备上为这个 Issue 新建 worktree 并在里面执行，之后的会话都在 worktree 里，结束前要合并；项目目录里没提交的改动不会带过去';

// One issue in the way is shown as #12 标题 · 运行中: the label opens it, its state follows.

/** One issue in the way, as its link says it: #12 标题. */
export const holderLabel = (holder: BranchHolder) => `#${holder.number} ${holder.title}`;

/** Where one issue in the way stands: its status, or 排队中 for a queue entry before this one. */
export const holderState = (holder: BranchHolder) => (holder.queued ? '排队中' : issueStatusLabel(holder.status));

/** 排队中 · 第 2 位 while it waits, 排队中 alone when its place is not known; the queue block adds 等 #12、#15. */
export const queuePlace = (queue: Pick<IssueQueue, 'position'>) =>
  queue.position === null ? '排队中' : `排队中 · 第 ${queue.position} 位`;

/** What a queue entry will do once admitted: 执行 plan V2, 启动, 新建会话 rework, 合并 (自动合并 when it queued itself). */
export function queueTask(task: { kind: string; version?: number | null; sessionName?: string | null; auto?: boolean }): string {
  switch (task.kind) {
    case 'execute':
      return task.version == null ? '执行 plan' : `执行 plan V${task.version}`;
    case 'start':
      return '启动';
    case 'session':
      return task.sessionName ? `新建会话 ${task.sessionName}` : '新建会话';
    case 'merge':
      return task.auto ? '自动合并' : '合并';
    default:
      return task.kind;
  }
}

/** What the queued issue will do once admitted. */
export const queueWhat = (queue: IssueQueue) => queueTask(queue);

/** How 排队的任务没能开始 offers it again, by the kind: its button, said after 再. */
const AGAIN: Record<string, string> = { execute: '点「执行 Plan」', merge: '点「Merge」', start: '点「重新启动」', session: '点「新建会话」' };

/**
 * Why a queue entry could not start (排队的任务没能开始), as 待你处理 says it. The device's own errors
 * (lib/device-error.ts) as a refused resume says them (attention.ts resumeRefusal): naming the device
 * the entry was to run on (Issue.queue.deviceId), what to do; a privacy prompt's locations in Chinese,
 * the others' raw text folded (`raw`). Any other code: its raw text and code in the open, as before.
 */
export interface QueueFailureWords {
  code: string;
  /** What stopped it, for the device's own errors. */
  reason?: string;
  /** What to do, for the device's own errors. */
  hint?: string;
  /** Shown in the open: the raw text, or the locations a privacy prompt holds, in Chinese. */
  detail: string | null;
  /** The raw text, where the words above say what it means: shown folded. */
  raw?: string;
}

/** kind: the queue entry's, for the button that tries again; device: the name of the device it was to run on. */
export function queueFailure(failure: NonNullable<IssueQueue['failure']>, kind: string, device?: string): QueueFailureWords {
  const { code, message, detail } = failure;
  const text = [message, detail].filter(Boolean).join('\n') || null;
  const retry = Object.hasOwn(AGAIN, kind) ? AGAIN[kind]! : '试一次';
  const words = deviceErrorWords({ code, message, ...(detail ? { detail } : {}) }, { device, retry });
  if (!words) return { code, detail: text };
  const said = { code, reason: words.title, ...(words.hint ? { hint: words.hint } : {}) };
  if (isPrivacyCode(code)) return { ...said, detail: words.detail ?? null };
  return { ...said, detail: null, ...(text ? { raw: text } : {}) };
}

/** The queue block's sentence: what the issue does on its own once its turn comes; a merge says 自动合并 once. */
export const queueStarts = (queue: IssueQueue) =>
  `在等主分支：前面的 Issue 结束、验证通过或释放后，自动${queueTask({ ...queue, auto: false })}。`;

/** The plan version the issue waits for the main branch to execute; none while it does not. */
export function queuedVersion(issue: { run: Pick<IssueRun, 'status' | 'queue'> } | undefined): number | undefined {
  const queue = issue?.run.queue;
  if (issue?.run.status !== 'waiting' || queue?.kind !== 'execute' || queue.failure || queue.version === null) return undefined;
  return queue.version;
}

/**
 * 占用主分支 · 3 小时: the header's hold badge. Only how long; who waits for it is the queue card's
 * to say. Nothing when it holds none.
 */
export function holdLine(issue: { run: Pick<IssueRun, 'mainHold'> }, now: number): string | undefined {
  if (!issue.run.mainHold) return undefined;
  return `占用主分支 · ${formatSpan(now - Date.parse(issue.run.mainHold.since))}`;
}

/** A queue or hold badge's name, said in full: 排队中 · 第 2 位，打开主分支排队. */
export const opensQueue = (line: string) => `${line}，打开主分支排队`;

// The project's main-branch queue (Issue #88): the queue card and the project page's strip read it
// from the project's issue list, kept live by issue.updated, grouped by place (a device and a
// directory) with Issue.queue's and Issue.mainHold's deviceId and cwd.

/** A place on the main branch: a device and a directory on it. */
export interface Place {
  deviceId: string;
  cwd: string;
}

/** One place of the project's queue: who holds it and who waits for it. */
export interface QueuePlace extends Place {
  /** The issues whose mainHold is this place, from the earliest hold. */
  holders: Issue[];
  /** The issues whose queue is this place and has a position (a failed entry has none), by position. */
  queued: Issue[];
}

export const samePlace = (a: Place, b: Place) => a.deviceId === b.deviceId && a.cwd === b.cwd;

/** In the queue with a place (its badge shows): not a failed entry. */
export const isQueued = (issue: { run: Pick<IssueRun, 'queue'> }) => issue.run.queue !== null && issue.run.queue.position !== null;

/** Where the issue holds the main branch, else where it waits for it (not a failed entry); none when neither. */
export function issuePlace(issue: { run: Pick<IssueRun, 'mainHold' | 'queue'> }): Place | undefined {
  if (issue.run.mainHold) return { deviceId: issue.run.mainHold.deviceId, cwd: issue.run.mainHold.cwd };
  if (issue.run.queue && issue.run.queue.position !== null) return { deviceId: issue.run.queue.deviceId, cwd: issue.run.queue.cwd };
}

/**
 * The project's main-branch queue by place, from its issue list; places with neither a holder nor a
 * queued issue are left out. `first`: the place of the issue the card opened from, put first; then
 * the project directory on the master (Project.deviceId, Project.path); the rest by device.
 */
export function projectQueue(issues: Issue[], project: Pick<Project, 'deviceId' | 'path'>, first?: Place): QueuePlace[] {
  const places: QueuePlace[] = [];
  const placeOf = (at: Place) => {
    let place = places.find((each) => samePlace(each, at));
    if (!place) places.push((place = { deviceId: at.deviceId, cwd: at.cwd, holders: [], queued: [] }));
    return place;
  };
  for (const issue of issues) {
    if (issue.run.mainHold) placeOf(issue.run.mainHold).holders.push(issue);
    if (issue.run.queue && issue.run.queue.position !== null) placeOf(issue.run.queue).queued.push(issue);
  }
  for (const place of places) {
    place.holders.sort((a, b) => Date.parse(a.run.mainHold!.since) - Date.parse(b.run.mainHold!.since) || a.number - b.number);
    place.queued.sort((a, b) => a.run.queue!.position! - b.run.queue!.position!);
  }
  const home = { deviceId: project.deviceId, cwd: project.path };
  const rank = (place: Place) => (first && samePlace(place, first) ? 0 : samePlace(place, home) ? 1 : 2);
  return places.sort(
    (a, b) => rank(a) - rank(b) || a.deviceId.localeCompare(b.deviceId) || a.cwd.localeCompare(b.cwd),
  );
}

/** One block of the project page's queue strip. */
export type StripBlock =
  | { kind: 'hold'; issue: Issue }
  /** Nobody holds the place, yet issues wait for it (its device offline, say): a dashed blank. */
  | { kind: 'none' }
  | { kind: 'queued'; issue: Issue }
  /** +N: the queued issues past STRIP_CAP. */
  | { kind: 'more'; count: number };

/** How many queued issues the strip draws before +N. */
export const STRIP_CAP = 5;

/** A place on the strip: its holders solid, then its queued issues hollow, by position. */
export function stripBlocks(place: QueuePlace): StripBlock[] {
  const blocks: StripBlock[] = place.holders.length
    ? place.holders.map((issue) => ({ kind: 'hold', issue }))
    : [{ kind: 'none' }];
  for (const issue of place.queued.slice(0, STRIP_CAP)) blocks.push({ kind: 'queued', issue });
  if (place.queued.length > STRIP_CAP) blocks.push({ kind: 'more', count: place.queued.length - STRIP_CAP });
  return blocks;
}

const numbersOf = (issues: Issue[]) => issues.map((issue) => `#${issue.number}`).join('、');

/** The strip's name, said in full: 主分支排队：#84 占用，#86、#87 在排队，打开排队卡片; per place, its device first, when more than one. */
export function stripLabel(places: QueuePlace[], deviceName: (deviceId: string) => string): string {
  const said = places.map((place) => {
    const holders = place.holders.length ? `${numbersOf(place.holders)} 占用` : '没有 Issue 占用';
    const queued = place.queued.length ? `${numbersOf(place.queued)} 在排队` : '没有 Issue 在排队';
    return `${places.length > 1 ? `${deviceName(place.deviceId)} ` : ''}${holders}，${queued}`;
  });
  return `主分支排队：${said.join('；')}，打开排队卡片`;
}

/** Beside 释放主分支: who starts once it lets the place go. */
export function releaseNext(place: QueuePlace | undefined): string {
  const next = place?.queued[0];
  return next ? `释放后 #${next.number} 马上开始` : '没有 Issue 在等它';
}

/** The card's line for a place nobody holds; when its device is offline, who starts once it is back. */
export function noHolderLine(place: QueuePlace, device: { name: string; online: boolean } | undefined): string {
  const next = place.queued[0];
  if (!device || device.online || !next) return '没有 Issue 占用';
  return `没有 Issue 占用。${device.name} 离线，上线后 #${next.number} 开始`;
}

/** The queue card's closing line, when it was not opened by a holder. */
export const QUEUE_RULE = '前面的 Issue 结束、验证通过或释放后，按顺序自动开始';

const UNSETTLED = 'Agent 正在工作或 Reporter 正在整理，请等它停下来';

/** An agent at work (not one that waits on a question or a plan), or a Reporter at its report. */
function unsettled(issue: Issue): boolean {
  return issueSessions(issue).some(
    (s) => s.report?.status === 'reporting' || (s.busy && s.waitingForUser !== 'question' && s.waitingForUser !== 'plan'),
  );
}

/** Why the issue cannot let its place go now (409 main_release_busy, said before asking). */
export function releaseBlock(issue: Issue): string | undefined {
  if (unsettled(issue)) return UNSETTLED;
}

/** What releasing does, asked before it goes. */
export function releaseConfirm(issue: { run: Pick<IssueRun, 'mainHold'> }): string {
  const first = issue.run.mainHold && issue.run.mainHold.queuedBehind > 0 ? '释放后，排在最前面的 Issue 会马上开始。' : '';
  return `${first}之后这个 Issue 新建改代码的会话要排队；给它改代码的旧会话发消息会直接重新占用。`;
}

/** What 立即开始 does, asked before it goes. */
export function runNowConfirm(queue: IssueQueue): string {
  const holders = queue.blockers.filter((holder) => !holder.queued).map((holder) => `#${holder.number}`);
  return holders.length
    ? `会和 ${holders.join('、')} 同时在这个目录里工作，可能改到同一些文件。`
    : '不再等前面排队的 Issue，马上开始。';
}

/**
 * The composer's hint: a message to a session that writes code, of an issue that let the main branch
 * go and is not over, takes the place back at once.
 */
export function reclaimHint(issue: Issue, session: { writesCode: boolean }): string | undefined {
  if (!session.writesCode || issue.run.mainReleasedAt === null || ['done', 'cancelled'].includes(issue.run.status)) return undefined;
  if (issue.run.workspace !== 'main' || issue.run.worktree) return undefined;
  return '这个 Issue 已释放主分支，发出后会重新占用，可能和别的 Issue 同时写';
}

export const canSwitchWorktree = (issue: Issue) => issue.run.workspace === 'main' && issue.run.session !== null && !['draft', 'done', 'cancelled'].includes(issue.run.status);
export function switchBlock(issue: Issue, master: string | undefined, online: boolean): string | undefined {
  if (!master) return '正在读取主设备…';
  if (issue.run.session?.deviceId !== master) return '旧会话仅供查看，不能改成 worktree';
  if (unsettled(issue)) return UNSETTLED;
  if (!online) return '主设备离线';
}
