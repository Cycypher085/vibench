import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { v1 } from '@/app/paths.ts';
import { useIssueItems, useVersionContent } from '@/app/queries.ts';
import { sync } from '@/app/runtime.ts';
import { useIssueCrumbs } from '@/components/app-header.tsx';
import { ApiFault, Page, RowsSkeleton, TopBar, useInPlace } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
import { PlanReview } from '@/features/plan-review/PlanReview.tsx';
import { useLeaveDeletedPlan, useLeaveDeletedVersion } from '@/features/plan-review/use-plan-removal.tsx';
import { ExecutePlanDialog } from '@/features/session/ExecutePlanDialog.tsx';
import type { IssueItem } from '@/lib/api/types.ts';
import { planOf, planView, versionLabel } from '@/lib/plan-review.ts';
import { versionAt } from '@/lib/plan-versions.ts';

/**
 * The review page of one version of an issue's plan (`v1.planReview`): the item and the
 * version's number. How the version stands, and its review, come from the issue's items, which
 * the pushes keep up to date and which hold the other versions to go to; its text is read on its
 * own. So the page opens straight from a link. A version that waits can be executed here: it may
 * wait with nothing else on the phone offering that (its session went on, or was deleted).
 */
export function PlanReviewPage() {
  const { issueId = '', itemId = '', version: number = '' } = useParams();
  const items = useIssueItems(issueId);
  const content = useVersionContent(issueId, itemId, number);
  const found = versionAt(items.data, itemId, Number(number));
  const crumbs = useIssueCrumbs(issueId);
  const deleted = useLeaveDeletedPlan(issueId, itemId, v1.issue(issueId));
  const leaving = useLeaveDeletedVersion(issueId, itemId, Number(number), (other) =>
    v1.planReview(issueId, itemId, other),
  );
  const [executing, setExecuting] = useState(false);
  const navigate = useNavigate();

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
  if (deleted || leaving) return <TopBar crumbs={crumbs} />;
  if (error) {
    return (
      <>
        <TopBar crumbs={crumbs} />
        <Page>
          <ApiFault error={error} title="读不到这一版 plan">
            <Latest issueId={issueId} item={items.data?.find((held) => held.id === itemId)} />
          </ApiFault>
        </Page>
      </>
    );
  }
  if (listBehind && askedFor === readId && !items.isFetching) {
    // Read again, and the list still does not have what the read of the version returned.
    return (
      <>
        <TopBar crumbs={crumbs} />
        <Page>
          <ApiFault error={new Error(`${readId} 不在 Issue ${issueId} 的 items 里`)} title="读不到这一版 plan 的状态">
            <Button variant="secondary" size="sm" onClick={() => void items.refetch()}>
              再试一次
            </Button>
          </ApiFault>
        </Page>
      </>
    );
  }
  if (!content.data || !found) {
    return (
      <>
        <TopBar crumbs={crumbs} />
        <Page>
          <RowsSkeleton rows={4} />
        </Page>
      </>
    );
  }
  const view = planView(found.version);
  if (view.kind === 'unknown') {
    return (
      <>
        <TopBar crumbs={crumbs} />
        <Page>
          <ApiFault error={new Error(JSON.stringify(found.version, null, 2))} title="这一版 plan 的数据读不懂" />
        </Page>
      </>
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
        onExecute={() => setExecuting(true)}
      />
      {executing && (
        <ExecutePlanDialog
          issueId={issueId}
          version={found.version}
          onClose={() => setExecuting(false)}
          onExecuted={() => void navigate(v1.issue(issueId))}
        />
      )}
    </>
  );
}

/** Where to go when the address names a version the plan does not have: its newest one. */
function Latest({ issueId, item }: { issueId: string; item: IssueItem | undefined }) {
  const inPlace = useInPlace();
  const latest = item?.versions.toSorted((a, b) => b.version - a.version)[0];
  if (!item || !latest) return null;
  return (
    <>
      <p className="w-full text-[0.8125rem] leading-relaxed">这个 plan 现在有 {item.versions.length} 版。</p>
      <Button asChild variant="secondary" size="sm">
        <Link to={v1.planReview(issueId, item.id, latest.version)} {...inPlace}>
          打开最新的一版（{versionLabel(latest.version)}）
        </Link>
      </Button>
    </>
  );
}
