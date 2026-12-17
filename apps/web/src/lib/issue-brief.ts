import { authorName } from './coordinator-author.ts';
import type { Issue, IssueActivity, KnownIssueActivity, IssueQueue, IssueRun } from './api/types.ts';
import type { CategoryOf } from './attention.ts';
import { dayLabel, formatClock, formatFull, formatWhen } from './format.ts';
import { headerState } from './issue-header.ts';
import { isQueued } from './main-branch.ts';
import { type SessionLampView, sessionRowLamp } from './session-card.ts';
import { issueSessions } from './session-state.ts';
import { displayStatus, needsReopen, runGoingOn, inToMerge } from './workflow-state.ts';
import { usageLimitDisplay } from './usage-limit.ts';

// The issue brief (issue header plan「5. Issue 概况」): one line on top of the issue column's
// content, straight on its ground, that says which workspace the issue uses, its current session
// and when it last moved; and the top of Issue 信息 (「6. Issue 信息」), which says the same at
// length. The words and the rules are here; features/workbench/IssueBrief.tsx and IssueMeta.tsx draw them.

/**
 * What the brief's workspace item holds, in its order: the worktree tag of a worktree issue, the
 * hold badge while it holds a place on the main branch, the queue badge while it waits for one (a
 * worktree's merge too, beside its tag); 主分支, alone, for a main-branch issue doing neither.
 */
export type BriefMark = 'worktree' | 'hold' | 'queued' | 'main';

export function briefWorkspace(issue: { run: Pick<IssueRun, 'workspace' | 'mainHold' | 'queue'> }): BriefMark[] {
  const marks: BriefMark[] = [];
  if (issue.run.workspace === 'worktree') marks.push('worktree');
  if (issue.run.mainHold) marks.push('hold');
  // A failed entry has no place and no badge (QueueBadge): it is said in 待你处理.
  if (isQueued(issue)) marks.push('queued');
  return marks.length ? marks : ['main'];
}

/** 还没启动: an issue without a session (never started, or its sessions cleared back to a draft). */
export const NOT_STARTED = '还没启动';

/** A push may precede the matching activity. Never attribute this close to an older author. */
export function executionNotice(issue: Issue, activities: readonly IssueActivity[] = []): string | undefined {
  if (issue.state === 'open') {
    if (needsReopen(issue)) return 'Issue 已重新打开，执行尚未恢复。点「重开执行」可以继续。';
    return;
  }
  if (!runGoingOn(issue.run.status)) return;
  const change = activities.findLast((a): a is Extract<KnownIssueActivity, { kind: 'state_changed' }> =>
    a.kind === 'state_changed' && a.createdAt === issue.endedAt && a.data.to === issue.state);
  const by = change?.data.by;
  const who = by?.type === 'coordinator' ? authorName(by) : by?.type === 'user' ? '你' : '';
  const when = issue.endedAt ? formatFull(issue.endedAt) : '';
  const outcome = issue.state === 'done' ? '完成' : '放弃';
  const closed = who ? who + '在 ' + when + ' 将 Issue 标为' + outcome : 'Issue 已标为' + outcome + (when ? '（' + when + '）' : '');
  const run = issue.run;
  const next = run.status === 'usage_limited'
    ? run.session?.usageLimit?.continueAt ? '额度恢复后会自动继续' : '仍在等额度恢复'
    : run.status === 'waiting' ? '执行仍在排队'
    : run.status === 'error' ? '执行出错，仍等你处理'
    : run.status === 'pending_merge' ? '执行仍待合并'
    : inToMerge(issue) ? run.attention ? '合并仍等你处理' : '合并还在进行'
    : run.status === 'pending_acceptance' ? '执行仍待验收'
    : run.attention ? '执行仍等你处理' : '执行还在进行';
  return closed + '。' + next + '。' + (run.mainHold ? '仍占用主分支，可在占用标签中释放。' : '');
}

/**
 * The brief's session item: the current (main) session's lamp, its number among the issue's
 * sessions and its name, and how many there are; none before the issue has a session. The lamp is
 * its row's in the session list (`sessionRowLamp`): the category's colour while the issue waits,
 * breathing while claude works.
 */
export type BriefSession =
  | { kind: 'none' }
  | { kind: 'session'; lamp: SessionLampView; number: number; name: string; count: number };

export function briefSession(issue: Issue, categoryOf: CategoryOf): BriefSession {
  const { session } = issue.run;
  if (!session) return { kind: 'none' };
  const sessions = issueSessions(issue);
  return {
    kind: 'session',
    lamp: sessionRowLamp(issue, session, categoryOf),
    number: sessions.findIndex((held) => held.id === session.id) + 1,
    name: session.name,
    count: sessions.length,
  };
}

/** · 共 3 条会话 after the brief's session; 共 3 条 in Issue 信息, which says 会话 already. */
export const sessionCount = (count: number) => `· 共 ${count} 条会话`;
export const infoSessionCount = (count: number) => `共 ${count} 条`;

/**
 * The last time anything of the issue moved: the latest updatedAt of the issue and of its sessions.
 * A session's updatedAt is not pushed on each event of a turn, only when what it shows changes
 * (kb/docs/web/workbench.md「Issue 概况」): while claude works through a long turn it can lag.
 */
export function lastUpdate(issue: Pick<Issue, 'revision'> & { run: Pick<IssueRun, 'session' | 'sessions'> }): string {
  const times = [issue.revision, ...issue.run.sessions.map((held) => held.updatedAt)];
  if (issue.run.session) times.push(issue.run.session.updatedAt);
  return times.reduce((latest, time) => (Date.parse(time) > Date.parse(latest) ? time : latest));
}

/**
 * The brief's time item, its kind by the status alone: when it was made for a draft, when it ended
 * for one over (the day; an issue that ended before end times were kept says only how, the day not
 * made up), when it last moved otherwise (`lastUpdate`). `at`: the time behind it, whole on hover.
 */
export interface BriefTime {
  kind: 'created' | 'ended' | 'updated';
  at: string | null;
  text: string;
}

const ENDED_WORD: Record<string, string> = { done: '完成', cancelled: '取消' };

export function briefTime(issue: Issue, now: number): BriefTime {
  const today = new Date(now);
  if (displayStatus(issue) === 'draft')
    return { kind: 'created', at: issue.createdAt, text: `${dayClock(issue.createdAt, today)} 创建` };
  const ended = ENDED_WORD[displayStatus(issue)];
  if (ended) {
    if (!issue.endedAt) return { kind: 'ended', at: null, text: `已${ended}` };
    return { kind: 'ended', at: issue.endedAt, text: `${dayLabel(new Date(issue.endedAt), today)}${ended}` };
  }
  const at = lastUpdate(issue);
  return { kind: 'updated', at, text: updatedText(at, today) };
}

/**
 * The time row of Issue 信息: when it ended, to the minute, for one over; else when it last moved
 * (a draft too: editing it moves it); then when it was made. `leadAt`: the time behind the lead,
 * whole on hover; none for an end that was not kept.
 */
export function infoTime(issue: Issue, now: number): { lead: string; leadAt: string | null; made: string } {
  const today = new Date(now);
  const made = `${dayClock(issue.createdAt, today)} 创建`;
  const ended = ENDED_WORD[displayStatus(issue)];
  if (ended) {
    if (!issue.endedAt) return { lead: `已${ended}`, leadAt: null, made };
    return { lead: `${dayClock(issue.endedAt, today)} ${ended}`, leadAt: issue.endedAt, made };
  }
  const at = lastUpdate(issue);
  return { lead: updatedText(at, today), leadAt: at, made };
}

/** ⓘ in the header: the day it was made, 今天创建, 11月20日创建. */
export function madeLabel(issue: Pick<Issue, 'createdAt'>, now: number): string {
  return `${dayLabel(new Date(issue.createdAt), new Date(now))}创建`;
}

/**
 * The session row of Issue 信息: the brief's session, and how it stands (`headerState`): 回合结束 ·
 * 等了 11 分钟, Agent 在工作 · 已进行 5 分钟, 已结束; waiting for the usage limit, when it resets and
 * what comes next (`limitLine`); the lamp's words when that says nothing (idle, stopped).
 */
export type InfoSession = { kind: 'none' } | (Extract<BriefSession, { kind: 'session' }> & { line: string });

export function infoSession(issue: Issue, now: number, categoryOf: CategoryOf): InfoSession {
  const brief = briefSession(issue, categoryOf);
  if (brief.kind === 'none') return brief;
  return { ...brief, line: standingLine(issue, now) ?? brief.lamp.label };
}

function standingLine(issue: Issue, now: number): string | undefined {
  const state = headerState(issue, now);
  switch (state?.kind) {
    case 'waiting':
      return (issue.run.attention?.reason === 'usage_limit' && limitLine(issue, now)) || `${state.reason} · 等了 ${state.waited}`;
    case 'working':
      return `${state.label} · 已进行 ${state.ran}`;
    case 'condition':
      return (!state.fault && issue.run.status === 'usage_limited' && limitLine(issue, now)) || state.reason;
    case 'queued':
      return state.line;
    case 'ended':
      return '已结束';
    default:
      return undefined;
  }
}

/**
 * 等待额度 with when it resets and what comes next, as 待你处理 says them (`usageLimitDisplay`):
 * 17:00 重置，约 17:01 自动继续; 正在继续…; past its time, only that. Undefined while the session
 * knows neither time and is not continuing: the line stays as it was.
 */
function limitLine(issue: Issue, now: number): string | undefined {
  const wait = issue.run.session?.usageLimit;
  if (!wait || (wait.phase !== 'continuing' && !wait.resetsAt && !wait.continueAt)) return undefined;
  const { resets, next } = usageLimitDisplay(issue, now);
  const said = next.kind === 'auto' || next.kind === 'manual' ? [resets && `${resets} 重置`, next.text] : [next.text];
  return `等待额度 · ${said.filter(Boolean).join('，')}`;
}

/** A worktree's merge in the queue, in Issue 信息: whom it waits for to let the main branch go. */
export function mergeWaits(queue: Pick<IssueQueue, 'blockers'>): string {
  const holders = queue.blockers.filter((blocker) => !blocker.queued);
  if (holders.length === 0) return '等排在前面的 Issue 之后合并';
  return `等 ${holders.map((holder) => `#${holder.number}`).join('、')} 释放主分支后合并`;
}

/** What Issue 信息 says of a main-branch issue holding nothing. */
export const MAIN_BRANCH = '主分支';
export const MAIN_FREE = '没有占用';

/** The links of Issue 信息 to the blocks that act on what it shows. */
export const JUMP_TEXT = {
  queue: '立即开始、取消排队在「排队」那块',
  worktree: '合并、Rebase 在「worktree」那块',
  pending: '重新检查在「待你处理」那块',
} as const;

/** 今天 09:12, 11月20日 16:54. */
function dayClock(iso: string, today: Date): string {
  return `${dayLabel(new Date(iso), today)} ${formatClock(iso)}`;
}

/** 5 分钟前更新, 刚刚更新; 10:30 更新, a space where the figures meet the word. */
function updatedText(iso: string, today: Date): string {
  const when = formatWhen(iso, today);
  return /\d$/.test(when) ? `${when} 更新` : `${when}更新`;
}
