import { ChevronLeft } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useIssueItems, useVersionContent } from '@/app/queries.ts';
import { sync } from '@/app/runtime.ts';
import { ApiFault, RowsSkeleton } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
import { PlanReview } from '@/features/plan-review/PlanReview.tsx';
import { useLeaveDeletedPlan, useLeaveDeletedVersion } from '@/features/plan-review/use-plan-removal.tsx';
import { ExecutePlanDialog } from '@/features/session/ExecutePlanDialog.tsx';
import { planOf, planView, versionLabel } from '@/lib/plan-review.ts';
import { versionAt } from '@/lib/plan-versions.ts';
import { useWorkbenchFrame } from './workbench-context.ts';

/**
 * One version of the issue's plan, reviewed in the Workbench's detail area, which it fills while the
 * sidebar stays: the review page's PlanReview in its pane frame. Going back or sending the review
 * returns to the issue and the session it showed (the address keeps it, an older session's plan
 * being reviewed from that session); executing the plan returns to its main session, the one that
 * carries the plan out. The version is read the way the review page reads it: how it stands from
 * the issue's items, its text on its own.
 */
export function WorkbenchPlanReview({
  issueId,
  itemId,
  version: number,
}: {
  issueId: string;
  itemId: string;
  version: string;
}) {
  const { links, sessionId } = useWorkbenchFrame();
  const navigate = useNavigate();
  const items = useIssueItems(issueId);
  const content = useVersionContent(issueId, itemId, number);
  const found = versionAt(items.data, itemId, Number(number));
  const [executing, setExecuting] = useState(false);
  const back = links.issue(issueId, sessionId);
  const deleted = useLeaveDeletedPlan(issueId, itemId, back);
  const leaving = useLeaveDeletedVersion(issueId, itemId, Number(number), (other) =>
    links.plan(issueId, itemId, other),
  );

  // The version could be read but the list does not have it: the list is behind, and is read again.
  const readId = content.data?.id;
  const listBehind = readId !== undefined && items.data !== undefined && !found;
  const [askedFor, setAskedFor] = useState<string>();
  useEffect(() => {
    if (!listBehind) return;
    sync.ensureVersion(issueId, readId);
    setAskedFor(readId);
  }, [listBehind, issueId, readId, items.data]);

  const error = content.error ?? items.error;
  if (deleted || leaving) return <Frame back={back}>{null}</Frame>;
  if (error) {
    const item = items.data?.find((held) => held.id === itemId);
    const latest = item?.versions.toSorted((a, b) => b.version - a.version)[0];
    return (
      <Frame back={back}>
        <ApiFault error={error} title="读不到这一版 plan">
          {item && latest && (
            <Button asChild variant="secondary" size="sm">
              <Link to={links.plan(issueId, item.id, latest.version)} replace>
                打开最新的一版（{versionLabel(latest.version)}）
              </Link>
            </Button>
          )}
        </ApiFault>
      </Frame>
    );
  }
  if (listBehind && askedFor === readId && !items.isFetching) {
    return (
      <Frame back={back}>
        <ApiFault error={new Error(`${readId} 不在 Issue ${issueId} 的 items 里`)} title="读不到这一版 plan 的状态">
          <Button variant="secondary" size="sm" onClick={() => void items.refetch()}>
            再试一次
          </Button>
        </ApiFault>
      </Frame>
    );
  }
  if (!content.data || !found) {
    return (
      <Frame back={back}>
        <RowsSkeleton rows={4} />
      </Frame>
    );
  }
  const view = planView(found.version);
  if (view.kind === 'unknown') {
    return (
      <Frame back={back}>
        <ApiFault error={new Error(JSON.stringify(found.version, null, 2))} title="这一版 plan 的数据读不懂" />
      </Frame>
    );
  }
  return (
    <>
      <PlanReview
        key={found.version.id}
        issueId={issueId}
        item={found.item}
        version={found.version}
        plan={planOf(content.data.content, found.version.filePath, found.version.via)}
        view={view}
        frame="pane"
        links={{ back, version: (other) => links.plan(issueId, itemId, other) }}
        onExecute={() => setExecuting(true)}
        onSent={() => navigate(back)}
      />
      {executing && (
        <ExecutePlanDialog
          issueId={issueId}
          version={found.version}
          onClose={() => setExecuting(false)}
          onExecuted={() => navigate(links.issue(issueId))}
        />
      )}
    </>
  );
}

/** The pane before the version is there: back, and what stands in for it. */
function Frame({ back, children }: { back: string; children: ReactNode }) {
  return (
    <div className="flex h-full min-h-0 flex-col bg-background" data-review-frame="pane">
      <header className="flex h-13 shrink-0 items-center gap-1 border-b border-panel-edge px-2">
        <Button asChild variant="ghost" size="icon" aria-label="返回">
          <Link to={back}>
            <ChevronLeft className="size-5" />
          </Link>
        </Button>
        <h2 className="min-w-0 flex-1 truncate text-[1.0625rem] font-bold">Plan 审阅</h2>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-4">{children}</div>
    </div>
  );
}
