import { IssueNumber } from '@/components/issue-number.tsx';
import type { MouseEvent, ReactNode } from 'react';
import { Link } from 'react-router';
import { useCategoryOf } from '@/app/signal-scheme.ts';
import type { Issue } from '@/lib/api/types.ts';
import { HoldBadge, QueueBadge } from '@/features/queue/QueueBadge.tsx';
import { formatWhen } from '@/lib/format.ts';
import { isQueued } from '@/lib/main-branch.ts';
import { indicationOf, IssueStatusPlate, issueLamp, NoDescriptionPlate } from './issue-state.tsx';
import { Lamp } from './panel.tsx';
import { WorkflowStatePlate } from './workflow-state.tsx';
import { displayStatus } from '@/lib/workflow-state.ts';

/**
 * A link stretched over the nearest positioned ancestor (the row or the card, `relative`): the whole
 * of it opens the issue, while the tags in it stand above (`relative z-10`) and open their own cards.
 * The focus ring is drawn on the stretch.
 */
export const STRETCHED_LINK =
  'outline-none after:absolute after:inset-0 after:rounded-md focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset';

/**
 * Shared list/card content, entirely from the Server's issue/session projection. `mark` closes its
 * second line (the worktree tag). `queue`: the queue or hold badge after it (the phone's list, not the
 * board); queued, the badge says what it does, so the status words and their · go. `href`: the title
 * is a link stretched over the parent, which is `relative` (`STRETCHED_LINK`); `onLinkClick` sees its
 * clicks (the board drops one that ends a drag).
 */
export function IssueSummary({
  issue,
  workflow = false,
  pending,
  mark,
  queue = false,
  href,
  onLinkClick,
}: {
  issue: Issue;
  workflow?: boolean;
  pending?: string;
  mark?: ReactNode;
  queue?: boolean;
  href?: string;
  onLinkClick?: (event: MouseEvent<HTMLAnchorElement>) => void;
}) {
  const title = (
    <>
      <IssueNumber number={issue.number} /> {issue.title}
    </>
  );
  const indication = indicationOf(issue);
  const lamp = issueLamp(issue, indication, useCategoryOf());
  return (
    <>
      <Lamp tone={lamp} breathe={indication.working} />
      <div className="min-w-0 flex-1">
        <div className="line-clamp-2 text-[0.9375rem] font-bold leading-snug">
          {href ? (
            <Link to={href} onClick={onLinkClick} className={STRETCHED_LINK}>
              {title}
            </Link>
          ) : (
            title
          )}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-1.5 text-[0.8125rem] text-muted-foreground">
          {!(queue && pending === undefined && isQueued(issue)) && (
            <>
              <span>{pending ?? indication.text}</span>
              <span aria-hidden>·</span>
            </>
          )}
          <span className="font-mono text-xs tabular">{formatWhen(issue.revision)}</span>
          {mark}
          {queue && <QueueBadge issue={issue} size="sm" />}
          {queue && <HoldBadge issue={issue} size="sm" />}
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
        <NoDescriptionPlate issue={issue} />
        {workflow ? <WorkflowStatePlate issue={issue} /> : <IssueStatusPlate status={displayStatus(issue)} />}
      </div>
    </>
  );
}
