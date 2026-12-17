import { useLayoutEffect, useRef } from 'react';
import type { PanelImperativeHandle } from 'react-resizable-panels';
import { useLocation, useParams } from 'react-router';
import { useIssuePageFrame, useNarrowIssueFrame } from '@/features/issue/use-issue-page-frame.ts';
import { useIssue } from '@/app/queries.ts';
import { asCurrent, type Crumb, useIssueCrumbs } from '@/components/app-header.tsx';
import { TopBar } from '@/components/panel.tsx';
import { SESSION_BESIDE, useMediaQuery } from '@/components/use-media-query.ts';
import { IssueFill, IssueUnread, type SessionPageState } from '@/features/issue/issue-page.tsx';
import { MainSessionBar } from '@/features/issue/MainSessionBar.tsx';
import { IssueColumn } from '@/features/workbench/IssueColumn.tsx';
import { IssueBesideSession, unfoldSession } from '@/features/workbench/panes.tsx';
import { SessionPane } from '@/features/workbench/SessionPane.tsx';
import { useWorkbenchLayout } from '@/features/workbench/use-workbench-layout.ts';
import { WorkbenchContext } from '@/features/workbench/workbench-context.ts';
import type { Issue } from '@/lib/api/types.ts';

/**
 * An issue (`/issues/:issueId`), with the Workbench's parts. On a desktop it is the Workbench without
 * its sidebar: the issue column and, beside it, the session pane (`?session=` keeps which session).
 * Below 1024px it is the issue column alone, with the main session's bar at the bottom; a session
 * opens on its own page (`IssueSessionPage`). A draft shows here too, with 编辑 and 启动 in its header.
 */
export function IssuePage() {
  const { issueId = '' } = useParams();
  const issue = useIssue(issueId);
  const beside = useMediaQuery(SESSION_BESIDE);
  const crumbs = issueCrumbs(useIssueCrumbs(issueId), issue.error);
  return (
    <IssueFill top={<TopBar crumbs={crumbs} full phoneTrail />}>
      {issue.error ? (
        <IssueUnread error={issue.error} onRetry={() => void issue.refetch()} />
      ) : !issue.data ? (
        <IssueUnread />
      ) : beside ? (
        <IssueDesktop key={issueId} issue={issue.data} />
      ) : (
        <IssueNarrow key={issueId} issue={issue.data} />
      )}
    </IssueFill>
  );
}

/** 项目 / 〈项目名〉 / 〈Issue 标题〉, the issue the page itself; 项目 / … / Issue when it cannot be read. */
function issueCrumbs(crumbs: Crumb[], error: unknown): Crumb[] {
  if (error) return [crumbs[0]!, { label: '…' }, { label: 'Issue' }];
  return asCurrent(crumbs);
}

/**
 * Two columns side by side, each scrolling on its own: the issue, and its session, which drags wider
 * and folds as the Workbench's does, the two pages sharing its width and fold.
 */
function IssueDesktop({ issue }: { issue: Issue }) {
  const workbench = useWorkbenchLayout();
  const { layout, update } = workbench;
  const sessionPanel = useRef<PanelImperativeHandle>(null);
  const { frame, pinned, pin, seek, seekDone } = useIssuePageFrame(issue, {
    sessionBeside: true,
    workbench,
    openSessionPane: () => unfoldSession(sessionPanel, layout),
  });
  return (
    <WorkbenchContext value={{ ...frame, titled: true }}>
      <div className="flex min-h-0 flex-1">
        <IssueBesideSession
          issue={issue}
          panelRef={sessionPanel}
          layout={layout}
          update={update}
          session={(onCollapse) => (
            <SessionPane
              issue={issue}
              pinned={pinned}
              onPin={pin}
              onCollapse={onCollapse}
              seek={seek}
              onSeekDone={seekDone}
            />
          )}
        />
      </div>
    </WorkbenchContext>
  );
}

/**
 * The issue column filling the page, the main session's bar below it. Every way to a session (a row
 * of the session list, 打开会话, 回复, 在会话里看) goes to its page; switching between the questions
 * scrolls 待你处理 into view, and so does coming back from a session page's request. The top bar
 * names the issue (`titled`).
 */
function IssueNarrow({ issue }: { issue: Issue }) {
  const { state } = useLocation() as { state: SessionPageState | null };
  const narrowFrame = useNarrowIssueFrame(issue);
  // Back from a session page's request that waits here: 待你处理 comes into view, after the address's own scroll.
  const toPending = state?.toPending === true;
  useLayoutEffect(() => {
    if (toPending) document.getElementById('pending-action')?.scrollIntoView({ block: 'start' });
  }, [toPending]);

  return (
    <WorkbenchContext value={{ ...narrowFrame, titled: true }}>
      <div className="flex min-h-0 flex-1 flex-col">
        <IssueColumn issue={issue} />
      </div>
      <MainSessionBar issue={issue} />
    </WorkbenchContext>
  );
}
