import { useParams } from 'react-router';
import { useIssue } from '@/app/queries.ts';
import { useIssueCrumbs } from '@/components/app-header.tsx';
import { TopBar } from '@/components/panel.tsx';
import { SESSION_BESIDE, useMediaQuery } from '@/components/use-media-query.ts';
import { IssueFill, issueLinks } from '@/features/issue/issue-page.tsx';
import { useIssueFrame, useOpenedTurns } from '@/features/workbench/use-issue-frame.ts';
import { useWorkbenchLayout } from '@/features/workbench/use-workbench-layout.ts';
import { WorkbenchContext } from '@/features/workbench/workbench-context.ts';
import { WorkbenchPlanReview } from '@/features/workbench/WorkbenchPlanReview.tsx';
import { PlanReviewPage } from './PlanReviewPage.tsx';

/**
 * The review of one version of an issue's plan (`v1.planReview`). On a desktop it opens in the
 * issue page, filling it where the two columns were, as in the Workbench: the trail stops at the
 * issue, which goes back to it, and the plan can be executed here. Below 1024px it is a page of its own.
 */
export function PlanReviewRoute() {
  const beside = useMediaQuery(SESSION_BESIDE);
  if (!beside) return <PlanReviewPage />;
  return <IssuePlanReview />;
}

function IssuePlanReview() {
  const { issueId = '', itemId = '', version = '' } = useParams();
  const issue = useIssue(issueId);
  const crumbs = useIssueCrumbs(issueId);
  const { layout, update } = useWorkbenchLayout();
  const { frame, pinned } = useIssueFrame({
    issue: issue.data,
    links: issueLinks(() => pinned),
    sessionBeside: true,
    turns: useOpenedTurns(),
    activity: {
      activityDetailsHidden: layout.activityDetailsHidden,
      setActivityDetailsHidden: (hidden) => update({ activityDetailsHidden: hidden }),
    },
  });
  return (
    <IssueFill top={<TopBar crumbs={crumbs} full />}>
      <WorkbenchContext value={frame}>
        <WorkbenchPlanReview issueId={issueId} itemId={itemId} version={version} />
      </WorkbenchContext>
    </IssueFill>
  );
}
