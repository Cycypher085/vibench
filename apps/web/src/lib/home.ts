import type { Device, DeviceAgent, Issue, ProjectSummary, WorkbenchCard } from './api/types.ts';
import { agentPlan, agentShortName } from './devices.ts';
import { dayLabel, formatClock, formatSpan, formatWhen } from './format.ts';
import { sessionSpan } from './session-card.ts';
import { atWork, issueSessions } from './session-state.ts';
import { tabCards, tabOf } from './workbench.ts';
import { displayStatus, workflowOptions } from './workflow-state.ts';

// The home page (kb/plans/2026-10-27-nav-redesign/home-and-projects.md), worked out from what the
// Workbench reads (its cards), the devices and the project list: the four readouts, what waits
// (轮到你), what is at work (工作中), what was touched lately, and the projects at a glance. Nothing
// here asks the server for more: the Workbench and the home page count the same way.

/** A number the page could not read is null: its readout shows a dash. */
export interface HomeReadouts {
  /** Issues waiting on the user (the Workbench's 轮到你). */
  waiting: number | null;
  /** The Workbench's 工作中, as many as the block of that name: the queued ones included. */
  working: number | null;
  /** Some issue of 工作中 has its agent at work: the readout's lamp breathes. Queued ones alone do not. */
  anyAtWork: boolean | null;
  /** Issues ended today (local date), cancelled ones included. */
  endedToday: number | null;
  cancelledToday: number | null;
  online: number | null;
  total: number | null;
  /** The device offline by name when there is one, how many when more, none when all are online. */
  offline: string | null;
}

export function homeReadouts(
  cards: WorkbenchCard[] | undefined,
  devices: Device[] | undefined,
  now: Date,
): HomeReadouts {
  const time = now.getTime();
  const tabbed = (cards ?? []).map((card) => ({ issue: card.issue, tab: tabOf(card.issue, time) }));
  const today = tabbed.filter(({ issue, tab }) => tab === 'ended' && sameDay(issue.endedAt!, now));
  const offline = (devices ?? []).filter((device) => !device.online);
  const working = tabbed.filter(({ tab }) => tab === 'working');
  return {
    waiting: cards ? tabbed.filter(({ tab }) => tab === 'attention').length : null,
    working: cards ? working.length : null,
    anyAtWork: cards ? working.some(({ issue }) => atWork(issue)) : null,
    endedToday: cards ? today.length : null,
    cancelledToday: cards ? today.filter(({ issue }) => displayStatus(issue) === 'cancelled').length : null,
    online: devices ? devices.length - offline.length : null,
    total: devices ? devices.length : null,
    offline:
      offline.length === 0 ? null : offline.length === 1 ? `${offline[0]!.name} 离线` : `${offline.length} 台离线`,
  };
}

/** 轮到你: across the projects, the latest first, as the Workbench's tab of that name; shelved ones are not in it. */
export function waitingCards(cards: WorkbenchCard[], now: Date): WorkbenchCard[] {
  return tabCards(cards, 'attention', now.getTime());
}

/** How long a row of 轮到你 waits before it says how long: over 8 hours. */
const LONG_WAIT_MS = 8 * 3600_000;

/** How long an issue has waited, said only once it is over 8 hours; a shorter wait is plain from the order. */
export function waitedLong(since: string, now: number): string | undefined {
  const waited = now - Date.parse(since);
  return waited > LONG_WAIT_MS ? formatSpan(waited) : undefined;
}

/**
 * 工作中: started, not ended, not waiting on the user, not shelved (unless its agent went back to
 * work by itself), queued ones included, as the Workbench orders them.
 */
export function workingCards(cards: WorkbenchCard[], now: Date): WorkbenchCard[] {
  return tabCards(cards, 'working', now.getTime());
}

/** The session a row of 工作中 names: the main one, its number among the issue's sessions, how long it has run. */
export interface ActiveSession {
  number: number;
  name: string;
  ran: string;
}

/**
 * The main session of an issue at work, as the issue's header names it: its number, its name and
 * how long it has gone on (stopped at its end once it is over), not how long since the first session.
 */
export function activeSession(issue: Issue, now: number): ActiveSession | undefined {
  const { session } = issue.run;
  if (!session) return undefined;
  return {
    number: issueSessions(issue).findIndex((held) => held.id === session.id) + 1,
    name: session.name,
    ran: formatSpan(sessionSpan(session, now)),
  };
}

/** How many issues 最近动过的 Issue lists at most. */
const RECENT_LIMIT = 8;

/**
 * 最近动过的 Issue: the Workbench's cards (not ended, or ended within 14 days) but those shown in the
 * blocks above (`exclude`), the latest stir first: the issue's own change, its session's latest
 * activity or its end, whichever is latest.
 */
export function recentCards(
  cards: WorkbenchCard[],
  exclude: ReadonlySet<string>,
  now: Date,
  limit = RECENT_LIMIT,
): WorkbenchCard[] {
  return cards
    .filter((card) => !exclude.has(card.issue.id) && tabOf(card.issue, now.getTime()) !== undefined)
    .map((card) => ({ card, at: lastStir(card) }))
    .sort((a, b) => b.at - a.at)
    .slice(0, limit)
    .map(({ card }) => card);
}

/** The latest stir of an issue, as a time: its own change, its session's latest activity, its end. */
export function lastStir(card: WorkbenchCard): number {
  const { issue, glance } = card;
  return Math.max(
    Date.parse(issue.revision),
    glance.activity ? Date.parse(glance.activity.at) : -Infinity,
    issue.endedAt && ['done', 'cancelled'].includes(displayStatus(issue)) ? Date.parse(issue.endedAt) : -Infinity,
  );
}

/** One project at a glance: its issues, its latest stir, and how many wait on the user and are at work. */
export interface ProjectGlance {
  project: ProjectSummary;
  issues: number;
  lastActivityAt: string | null;
  waiting: number;
  working: number;
}

/**
 * Each project with how many issues it has (the server's counts) and, from the Workbench's cards, how
 * many wait on the user and how many are at work; the latest stir first, projects without any last.
 */
export function projectGlances(summaries: ProjectSummary[], cards: WorkbenchCard[], now: Date): ProjectGlance[] {
  const time = now.getTime();
  return summaries
    .map((project) => {
      const own = cards.filter((card) => card.issue.projectId === project.id);
      return {
        project,
        issues: project.categoryCounts.reduce((sum, category) => sum + category.count, 0),
        lastActivityAt: project.lastActivityAt,
        waiting: own.filter((card) => tabOf(card.issue, time) === 'attention').length,
        working: own.filter((card) => tabOf(card.issue, time) === 'working' && atWork(card.issue)).length,
      };
    })
    .sort((a, b) => stirOrder(a.lastActivityAt) - stirOrder(b.lastActivityAt));
}

function stirOrder(at: string | null): number {
  return at === null ? Infinity : -Date.parse(at);
}

/**
 * What a waiting row offers: the plan's review and execution, the verification to confirm, Merge (it
 * opens the merge sheet on the spot), or going to the issue.
 */
export type HomeAction = 'plan' | 'acceptance' | 'merge' | 'other';

/**
 * A plan the overview cannot name a version of (it could not be read) can only be gone to; so can an
 * verification while Done cannot be chosen (its worktree directory missing, `workflowOptions`).
 */
export function homeAction(card: WorkbenchCard): HomeAction {
  const reason = card.issue.run.attention?.reason;
  if (reason === 'plan' && card.glance.plan) return 'plan';
  if (reason === 'verification_passed' && workflowOptions(card.issue, []).some((o) => o.action === 'accept')) return 'acceptance';
  if (reason === 'merge_ready') return 'merge';
  return 'other';
}

/** The time of a row of 最近动过的 Issue: 今天 09:05, 昨天 18:15, 10月22日. */
export function recentWhen(iso: string, now: Date): string {
  const date = new Date(iso);
  const day = dayLabel(date, now);
  return day === '今天' || day === '昨天' ? `${day} ${formatClock(iso)}` : day;
}

/** A project's latest stir: 刚刚, 12 分钟前 within the hour, the clock today, 昨天, then the date. */
export function activityWhen(iso: string, now: Date): string {
  const date = new Date(iso);
  if (now.getTime() - date.getTime() < 3600_000) return formatWhen(iso, now);
  const day = dayLabel(date, now);
  return day === '今天' ? formatClock(iso) : day;
}

/**
 * The line over an agent's quota on a device card: its name and its plan (Claude · Max). The plan is
 * the agent's own word for it, which for Claude starts with its name (Claude Max): that is said once.
 */
export function agentLine(agent: DeviceAgent): string {
  const plan = agentPlan(agent);
  return plan ? `${agentShortName(agent.agent)} · ${plan}` : agentShortName(agent.agent);
}

/**
 * 主设备 or 子设备 on a device card. A main device holds a project's repository (`masterOf`); a sub
 * device works for one, so it is one only while another device is a main device. Before any project
 * (a fresh install, one Mac) neither is said.
 */
export function deviceRole(device: Device, devices: Device[]): '主设备' | '子设备' | undefined {
  if (device.masterOf.length > 0) return '主设备';
  return devices.some((other) => other.masterOf.length > 0) ? '子设备' : undefined;
}

/** When a window resets: the clock today, with the date on another day. */
export function resetWhen(iso: string, now: Date): string {
  const clock = formatClock(iso);
  if (sameDay(iso, now)) return clock;
  const date = new Date(iso);
  return `${date.getMonth() + 1}月${date.getDate()}日 ${clock}`;
}

function sameDay(iso: string, now: Date): boolean {
  return new Date(iso).toDateString() === now.toDateString();
}
