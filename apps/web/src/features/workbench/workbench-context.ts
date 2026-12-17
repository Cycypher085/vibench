import { createContext, type RefObject, useContext } from 'react';
import { v1 } from '@/app/paths.ts';
import type { ActivitySessionTarget } from '@/lib/activities.ts';
import type { WorkbenchTab } from '@/lib/workbench.ts';

/**
 * What the parts of the Workbench's detail area ask of the page around them: the Workbench, and the
 * issue page, which shows the same issue column and session pane without the sidebar.
 */
export interface WorkbenchFrame {
  /** The dock edits inside its window; other surfaces keep their route link. */
  editIssue?: () => void;
  /** Where the parts link to: the page's own addresses for an issue and the review of its plan. */
  links: IssueLinks;
  /** The session pane stands beside the issue column; below 1024px it is a drawer. */
  sessionBeside: boolean;
  /** Opens the session pane where it is folded or a drawer, then puts the cursor in its composer. */
  reply: () => void;
  /** Opens the session drawer (below 1024px), or the main session's page. */
  openSession: () => void;
  /**
   * Each session opens on its own page (the issue page below 1024px): a row of the session list goes
   * there rather than opening its card, and the header has no 会话 of its own, the bar at the bottom being the way in.
   */
  sessionPages?: boolean;
  /**
   * Something above the issue column already says which issue it is (the issue page's top bar, the
   * pinned window's title), so its header has no line of the number and title (the Workbench's has).
   */
  titled?: boolean;
  /**
   * The question of the pending action showed another tab (the issue page on a phone): brings the
   * question into view, or the end of the block with its send button when the tab is the one that sends.
   */
  questionTabShown?: (sending: boolean) => void;
  /**
   * Goes back to the issue's pending action, which answers the main session's question or plan: the
   * session page's way there. Without it the pane only says where it is (the Workbench, beside it).
   */
  toPending?: () => void;
  /**
   * The session the session list and the session pane show, as the address has it (`?session=`, kept
   * across a reload); undefined is the issue's main session, which a new session takes over as.
   */
  sessionId: string | undefined;
  /** Shows this session in the session list and the pane, undefined the main one; a find under way is dropped. */
  selectSession: (sessionId: string | undefined) => void;
  /** Shows this session and opens the session pane where it is folded or a drawer. */
  showSession: (sessionId: string) => void;
  /**
   * Shows an event of the issue's activity in the session pane: opens the pane where it is folded
   * or a drawer, switches to the event's session and, when the event has an entry there, finds it
   * (reading older entries as needed), scrolls to it and lights it up for a moment.
   */
  locate: (target: ActivitySessionTarget) => void;
  /** The composer's focus, set by the composer while it is there. */
  composerFocus: RefObject<(() => void) | undefined>;
  /** The issue's activity shows only what was said (its cards), as remembered in this browser. */
  activityDetailsHidden: boolean;
  setActivityDetailsHidden: (hidden: boolean) => void;
  /**
   * The turns of the session pane the user opened, by the id of each turn's first entry (ids are
   * unique across sessions). The Workbench holds them while it is open, across issues and sessions;
   * a reload folds them all again. The earliest card may hold only the end of its turn: reading older
   * entries gives it another first entry, so an opening of it is lost.
   */
  openedParts: ReadonlySet<string>;
  togglePart: (key: string) => void;
  openedTurns: ReadonlySet<number>;
  /** Opens the turn, or folds it again. */
  toggleTurn: (firstItemId: number) => void;
  /** Opens these turns, for an entry in them to be found. */
  openTurns: (firstItemIds: number[]) => void;
}

/**
 * The addresses of an issue and of the review of one version of its plan, on the page the parts are
 * on: the Workbench keeps its sidebar's tab and the session shown in them, the issue page has its own.
 */
export interface IssueLinks {
  /** The issue, showing `session` in its session list and pane; without it, the main session. */
  issue: (issueId: string, session?: string) => string;
  /** One version of the issue's plan, reviewed; going back from it shows the session shown before. */
  plan: (issueId: string, itemId: string, version: number) => string;
}

export const WorkbenchContext = createContext<WorkbenchFrame | undefined>(undefined);

export function useWorkbenchFrame(): WorkbenchFrame {
  const frame = useContext(WorkbenchContext);
  if (!frame) throw new Error('useWorkbenchFrame outside the Workbench');
  return frame;
}

/**
 * The address of another issue from where a part is shown: the page's own (`links.issue`, the
 * Workbench keeping its tab) inside the Workbench or the issue page; the issue page elsewhere (首页).
 */
export function useIssueHref(): (issueId: string) => string {
  const links = useContext(WorkbenchContext)?.links;
  return (issueId) => (links ? links.issue(issueId) : v1.issue(issueId));
}

/**
 * The sidebar's tabs, in their order, and how each is called. kb/docs/glossary.md lists them: a
 * change goes there in the same commit.
 */
export const TABS: { tab: WorkbenchTab; label: string; empty: string; hint: string }[] = [
  { tab: 'attention', label: '轮到你', empty: '没有在等你的 Issue', hint: 'Agent 停下来等你时，Issue 会出现在这里。' },
  { tab: 'working', label: '工作中', empty: '没有工作中的 Issue', hint: 'Agent 在工作或在排队的 Issue 在这里。' },
  { tab: 'hold', label: '暂缓', empty: '没有暂缓的 Issue', hint: '草稿和你搁置的 Issue 在这里。' },
  { tab: 'ended', label: '已结束', empty: '最近 14 天没有结束的 Issue', hint: '完成和取消的 Issue 在这里留 14 天。' },
];

/** The tabs' ids before they were named by who moves next: links kept from then open the tab that took their issues. */
const FORMER_TABS: Record<string, WorkbenchTab> = { active: 'working', todo: 'hold' };

export function tabParam(value: string | null): WorkbenchTab {
  if (value !== null && Object.hasOwn(FORMER_TABS, value)) return FORMER_TABS[value]!;
  return TABS.some((held) => held.tab === value) ? (value as WorkbenchTab) : 'attention';
}
