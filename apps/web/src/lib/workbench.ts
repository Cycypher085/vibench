import type { Issue, Project, WorkbenchCard } from './api/types.ts';
import { atWork, issueSessions } from './session-state.ts';
import { displayStatus } from './workflow-state.ts';

/** 轮到你, 工作中, 暂缓, 已结束: who moves next (kb/docs/glossary.md「侧栏的 Tab」). */
export type WorkbenchTab = 'attention' | 'working' | 'hold' | 'ended';
export interface CardGroup { project: Project; cards: WorkbenchCard[] }
const ENDED_WINDOW_MS = 14 * 86400000;

/**
 * The tab of an issue, by who moves next: the user (attention), the agent or the server (working:
 * at work, queued for the main branch, or just stopped), nobody until the user decides (hold: drafts
 * and shelved issues), nobody at all (ended). A shelved issue whose agent went back to work by itself
 * is working while it works; a shelved question still asking is not at work, so it stays on hold.
 * Drafts and ended ones by the status shown (`displayStatus`): an issue closed while its execution
 * goes on is listed by the execution; ended, it stays 14 days after the issue was closed.
 */
export function tabOf(issue: Issue, now: number = Date.now()): WorkbenchTab | undefined {
  const status = displayStatus(issue);
  if (status === 'draft') return 'hold';
  if (status === 'done' || status === 'cancelled')
    return issue.endedAt && Date.parse(issue.endedAt) >= now - ENDED_WINDOW_MS ? 'ended' : undefined;
  if (issue.run.attention) return 'attention';
  return issue.run.shelf && !atWork(issue) ? 'hold' : 'working';
}

/** Stable sorting keeps equal-time cards in the order in which they were supplied. */
export function groupCards(cards: WorkbenchCard[], tab: WorkbenchTab, projects: Project[], now = Date.now()): CardGroup[] {
  const groups = projects.map(project => ({ project, cards: cards.filter(c => c.issue.projectId === project.id && tabOf(c.issue, now) === tab).sort((a, b) => cardOrder(a, b, tab)) })).filter(g => g.cards.length > 0);
  return tab === 'attention' ? groups.sort((a, b) => cardOrder(a.cards[0]!, b.cards[0]!, tab)) : groups;
}

/** The cards of one tab across all projects, in the order the tab lists them within a project. */
export function tabCards(cards: WorkbenchCard[], tab: WorkbenchTab, now = Date.now()): WorkbenchCard[] {
  return cards.filter(c => tabOf(c.issue, now) === tab).sort((a, b) => cardOrder(a, b, tab));
}

function cardOrder(a: WorkbenchCard, b: WorkbenchCard, tab: WorkbenchTab): number {
  switch (tab) {
    case 'attention': return (b.issue.run.attention?.since ?? '').localeCompare(a.issue.run.attention?.since ?? '');
    case 'working': return firstStarted(a.issue).localeCompare(firstStarted(b.issue));
    case 'hold': return holdOrder(a, b);
    case 'ended': return (b.issue.endedAt ?? '').localeCompare(a.issue.endedAt ?? '');
  }
}

/** The shelved ones first, the latest shelved first; then the drafts, To Do before Backlog, the newest first. */
function holdOrder(a: WorkbenchCard, b: WorkbenchCard): number {
  const [shelfA, shelfB] = [a.issue.run.shelf, b.issue.run.shelf];
  if (shelfA && shelfB) return shelfB.at.localeCompare(shelfA.at);
  if (shelfA || shelfB) return shelfA ? -1 : 1;
  return Number(a.glance.category.type !== 'todo') - Number(b.glance.category.type !== 'todo') || b.issue.createdAt.localeCompare(a.issue.createdAt);
}

function firstStarted(issue: Issue): string {
  // Historical started issues without a session sort last; their start time is unknown.
  return issueSessions(issue)[0]?.createdAt ?? '\uffff';
}

export function tabCounts(cards: WorkbenchCard[], now = Date.now()): Record<WorkbenchTab, number> {
  const counts = { attention: 0, working: 0, hold: 0, ended: 0 };
  for (const card of cards) { const tab = tabOf(card.issue, now); if (tab) counts[tab]++; }
  return counts;
}

/**
 * Returns a label only. The UI keeps the selected card's original project/position until selection changes.
 * `wasDraft`: the card was a draft while it was in the shown tab; leaving 暂缓 it was started, not handled.
 */
export function lingering(selected: string | undefined, shownTab: WorkbenchTab, card: WorkbenchCard, now = Date.now(), wasDraft = false): string | undefined {
  if (selected !== card.issue.id) return;
  const tab = tabOf(card.issue, now);
  if (tab === shownTab) return;
  if (displayStatus(card.issue) === 'done') return '已完成';
  if (displayStatus(card.issue) === 'cancelled') return '已取消';
  if (shownTab === 'ended') return '已重新打开';
  if (card.issue.run.attention) return '轮到你';
  if (tab === 'hold') return '已搁置';
  if (shownTab === 'hold') return wasDraft ? '已启动' : '已处理';
  return '已处理';
}

/** The name of the issue's main session, shown as it is; none for an issue that has never had a session. */
export function sessionNameOf(issue: Issue): string | undefined {
  return issue.run.session?.name;
}

/** The names of the issue's sessions, oldest first; names can repeat, and each session has its own. */
export function sessionNamesOf(issue: Issue): string[] {
  return issueSessions(issue).map((session) => session.name);
}
