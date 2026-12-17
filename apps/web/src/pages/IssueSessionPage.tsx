import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router';
import { v1 } from '@/app/paths.ts';
import { useIssue } from '@/app/queries.ts';
import { sync } from '@/app/runtime.ts';
import { type Crumb, useIssueCrumbs } from '@/components/app-header.tsx';
import { FaultBox, TopBar } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
import { SESSION_BESIDE, useMediaQuery, WIDE_SCREEN } from '@/components/use-media-query.ts';
import { IssueFill, IssueUnread, issueLinks, type SessionPageState } from '@/features/issue/issue-page.tsx';
import { SessionPane } from '@/features/workbench/SessionPane.tsx';
import { focusSoon, useIssueFrame, useOpenedTurns } from '@/features/workbench/use-issue-frame.ts';
import type { Seek } from '@/features/workbench/use-locate.ts';
import { useWorkbenchLayout } from '@/features/workbench/use-workbench-layout.ts';
import { type WorkbenchFrame, WorkbenchContext } from '@/features/workbench/workbench-context.ts';
import type { Issue } from '@/lib/api/types.ts';
import { issueSessions } from '@/lib/session-state.ts';

/**
 * One session of an issue on its own page (`/issues/:issueId/sessions/:sessionId`), the level below
 * the issue page on a phone or a tablet: the Workbench's session pane filling the screen, its
 * composer at the bottom above the keyboard. The top bar goes back to the issue. A phone does not
 * show the session's summary, a tablet does. From 1024px it is the issue page with this session
 * beside the column.
 */
export function IssueSessionPage() {
  const { issueId = '', sessionId = '' } = useParams();
  const beside = useMediaQuery(SESSION_BESIDE);
  const { search, hash, state } = useLocation();
  if (beside) {
    const query = new URLSearchParams(search);
    query.set('session', sessionId);
    return <Navigate to={{ pathname: v1.issue(issueId), search: query.toString(), hash }} state={state} replace />;
  }
  return <SessionPage issueId={issueId} sessionId={sessionId} />;
}

function SessionPage({ issueId, sessionId }: { issueId: string; sessionId: string }) {
  const navigate = useNavigate();
  const [seen, setSeen] = useState(false);
  const issue = useIssue(issueId);
  const trail = useIssueCrumbs(issueId);
  const sessions = issue.data ? issueSessions(issue.data) : [];
  const index = sessions.findIndex((held) => held.id === sessionId);
  const session = sessions[index];
  useEffect(() => {
    if (session) setSeen(true);
    else if (seen && issue.data) navigate(v1.issue(issueId), { replace: true });
  }, [session, seen, issue.data, issueId, navigate]);
  const crumbs: Crumb[] = [
    ...trail,
    { label: session ? `#${index + 1} ${session.name}` : issue.data ? '没有这条会话' : issue.error ? '会话' : '…' },
  ];

  return (
    <IssueFill top={<TopBar crumbs={crumbs} full />}>
      {issue.error ? (
        <IssueUnread error={issue.error} onRetry={() => void issue.refetch()} />
      ) : !issue.data ? (
        <IssueUnread />
      ) : !session ? (
        <NoSession issueId={issueId} />
      ) : (
        <ShownSession key={sessionId} issue={issue.data} sessionId={sessionId} />
      )}
    </IssueFill>
  );
}

/** The session the address names is not the issue's: it was never one of its sessions. */
function NoSession({ issueId }: { issueId: string }) {
  return (
    <div className="mx-auto w-full max-w-2xl px-4 pt-4">
      <FaultBox title="没有这条会话" detail="这条会话不存在或已被删除。">
        <Button asChild variant="secondary">
          <Link to={v1.issue(issueId)}>回到 Issue</Link>
        </Button>
      </FaultBox>
    </div>
  );
}

/**
 * The session pane on its page. Picking another session (回到主会话) replaces the page with that
 * session's; 回复 from the issue page comes with the cursor for the composer, a find from the issue's
 * activity with the entry to find; a request the pending action answers goes back to it.
 */
function ShownSession({ issue, sessionId }: { issue: Issue; sessionId: string }) {
  const navigate = useNavigate();
  const { state } = useLocation() as { state: SessionPageState | null };
  const summary = useMediaQuery(WIDE_SCREEN);
  const { layout, update } = useWorkbenchLayout();
  const turns = useOpenedTurns();
  const [seek, setSeek] = useState<Seek | undefined>(() =>
    state?.seek != null ? { sessionId, itemId: state.seek, nonce: 1 } : undefined,
  );
  const toSession = (id: string | undefined) => {
    // The issue as just stored: right after a plan here is executed, `issue` still has the old main session.
    const now = sync.currentIssue(issue);
    navigate(
      id === undefined && !now.run.sessions.some((s) => s.id === sessionId)
        ? v1.issue(issue.id)
        : v1.issueSession(issue.id, id ?? now.run.session!.id),
      { replace: true },
    );
  };
  const { frame } = useIssueFrame({
    issue,
    links: issueLinks(),
    sessionBeside: false,
    turns,
    activity: {
      activityDetailsHidden: layout.activityDetailsHidden,
      setActivityDetailsHidden: (hidden) => update({ activityDetailsHidden: hidden }),
    },
  });
  const sessionFrame: WorkbenchFrame = {
    ...frame,
    sessionId,
    selectSession: toSession,
    showSession: toSession,
    reply: () => {
      if (sessionId !== issue.run.session?.id) toSession(undefined);
      focusSoon(frame.composerFocus);
    },
    locate: (target) => {
      if (target.sessionId !== sessionId) {
        navigate(v1.issueSession(issue.id, target.sessionId), { replace: true, state: { seek: target.itemId } });
        return;
      }
      if (target.itemId !== null)
        setSeek((held) => ({ sessionId, itemId: target.itemId!, nonce: (held?.nonce ?? 1) + 1 }));
    },
    toPending: () => navigate(v1.issue(issue.id), { state: { toPending: true } satisfies SessionPageState }),
  };

  // 回复 on the issue page: the cursor goes to the composer once it is there.
  const focus = state?.focus === true;
  useEffect(() => {
    if (focus) focusSoon(frame.composerFocus);
  }, [focus, frame.composerFocus]);

  return (
    <WorkbenchContext value={sessionFrame}>
      <SessionPane
        issue={issue}
        pinned={sessionId}
        onPin={toSession}
        onDeleted={() => navigate(v1.issue(issue.id), { replace: true })}
        seek={seek}
        onSeekDone={(nonce) => setSeek((held) => (held?.nonce === nonce ? undefined : held))}
        summary={summary}
        docked
      />
    </WorkbenchContext>
  );
}
