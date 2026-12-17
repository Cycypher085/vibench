import { type RefObject } from 'react';
import { useNavigate } from 'react-router';
import { v1 } from '@/app/paths.ts';
import { sync } from '@/app/runtime.ts';
import type { Issue } from '@/lib/api/types.ts';
import { issueLinks, type SessionPageState } from './issue-page.tsx';
import { type IssueFrame, useIssueFrame, useOpenedTurns } from '@/features/workbench/use-issue-frame.ts';
import { useWorkbenchLayout, type WorkbenchLayoutState } from '@/features/workbench/use-workbench-layout.ts';
import type { WorkbenchFrame } from '@/features/workbench/workbench-context.ts';
/**
 * The frame of the issue page: its own links, the turns opened and the activity's details, kept in
 * the Workbench's layout (`workbench`, one for the page: the session pane's width and fold are in it
 * too). On a desktop `openSessionPane` unfolds the session pane before 回复 and finding an entry.
 */
export function useIssuePageFrame(
  issue: Issue,
  {
    sessionBeside,
    workbench: { layout, update },
    openSessionPane,
  }: { sessionBeside: boolean; workbench: WorkbenchLayoutState; openSessionPane?: () => void },
): IssueFrame {
  const held: IssueFrame = useIssueFrame({
    issue,
    links: issueLinks(() => held.pinned),
    sessionBeside,
    openSessionPane,
    turns: useOpenedTurns(),
    activity: {
      activityDetailsHidden: layout.activityDetailsHidden,
      setActivityDetailsHidden: (hidden) => update({ activityDetailsHidden: hidden }),
    },
  });
  return held;
}

export function useNarrowIssueFrame(
  issue: Issue,
  editIssue?: () => void,
  root?: RefObject<HTMLElement | null>,
): WorkbenchFrame {
  const navigate = useNavigate();
  const { frame } = useIssuePageFrame(issue, { sessionBeside: false, workbench: useWorkbenchLayout() });
  const main = issue.run.session?.id;
  const toSession = (sessionId: string, how?: SessionPageState) =>
    navigate(v1.issueSession(issue.id, sessionId), { state: how });
  return {
    ...frame,
    links: issueLinks(),
    editIssue,
    sessionPages: true,
    sessionId: undefined,
    selectSession: (sessionId) => {
      // The main session as just stored: right after a session is made or the sessions are cleared,
      // `main` is still the one this page rendered with.
      const to = sessionId ?? sync.currentIssue(issue).run.session?.id;
      if (to) toSession(to);
    },
    showSession: (sessionId) => toSession(sessionId),
    openSession: () => {
      if (main) toSession(main);
    },
    reply: () => {
      if (main) toSession(main, { focus: true });
    },
    locate: (target) => toSession(target.sessionId, { seek: target.itemId }),
    questionTabShown: (sending) => bringPending(sending, root?.current ?? document),
  };
}
function bringPending(sending: boolean, root: ParentNode) {
  const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  const pending = root.querySelector('#pending-action');
  const target = pending?.querySelector('[data-last-words]') ? pending.querySelector('form') : pending;
  target?.scrollIntoView({ block: sending ? 'end' : 'start', behavior: still ? 'auto' : 'smooth' });
}
