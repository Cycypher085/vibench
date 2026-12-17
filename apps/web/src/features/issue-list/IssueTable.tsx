import { Link } from 'react-router';
import { v1 } from '@/app/paths.ts';
import { useCategoryOf } from '@/app/signal-scheme.ts';
import { IssueNumber } from '@/components/issue-number.tsx';
import { indicationOf, issueLamp, NoDescriptionPlate } from '@/components/issue-state.tsx';
import { Lamp } from '@/components/panel.tsx';
import { STRETCHED_LINK } from '@/components/issue-summary.tsx';
import { WorkflowStatePlate } from '@/components/workflow-state.tsx';
import { HoldBadge, QueueBadge } from '@/features/queue/QueueBadge.tsx';
import { WorktreeBadge } from '@/features/worktree/WorktreeBadge.tsx';
import type { Issue } from '@/lib/api/types.ts';
import { formatWhen } from '@/lib/format.ts';
import { isQueued } from '@/lib/main-branch.ts';

const COLUMNS = 'grid-cols-[minmax(0,1fr)_9.5rem_6.5rem]';

/**
 * The project's issues as a table from 1024px: the issue (lamp, number, title, and under it what it
 * is doing, its worktree tag, its queue or hold badge, 无描述), its workflow state, and when it last moved, as the home
 * page's 最近动过的 Issue has them. A whole row opens the issue: its title is the link, stretched
 * over the row, and the tags stand above it (a button cannot sit inside a link).
 */
export function IssueTable({ issues }: { issues: Issue[] }) {
  return (
    <div className="overflow-hidden rounded-lg border border-panel-edge bg-card">
      <div
        aria-hidden
        className={`grid ${COLUMNS} gap-x-3 border-b border-rule px-3.5 py-2 text-xs font-bold text-muted-foreground`}
      >
        <span>Issue</span>
        <span>工作流状态</span>
        <span className="text-right">动过</span>
      </div>
      <ul>
        {issues.map((issue) => (
          <IssueTableRow key={issue.id} issue={issue} />
        ))}
      </ul>
    </div>
  );
}

function IssueTableRow({ issue }: { issue: Issue }) {
  const indication = indicationOf(issue);
  const lamp = issueLamp(issue, indication, useCategoryOf());
  return (
    <li
      data-issue-id={issue.id}
      className="relative border-b border-rule transition-colors last:border-b-0 hover:bg-secondary has-[a:active]:bg-accent"
    >
      <div className={`grid ${COLUMNS} items-center gap-x-3 px-3.5 py-2.5`}>
        <div className="flex min-w-0 items-center gap-3">
          <Lamp tone={lamp} breathe={indication.working} />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[0.9375rem] font-bold leading-snug">
              <Link to={v1.issue(issue.id)} className={STRETCHED_LINK}>
                <IssueNumber number={issue.number} /> {issue.title}
              </Link>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[0.8125rem] text-muted-foreground">
              {/* Queued, its badge says what it does: a planning session still up would read 等你回复, and a message to it cancels the queue. */}
              {!isQueued(issue) && <span>{indication.text}</span>}
              <WorktreeBadge issue={issue} className="ml-0.5" />
              <QueueBadge issue={issue} size="sm" />
              <HoldBadge issue={issue} size="sm" />
              <NoDescriptionPlate issue={issue} />
            </div>
          </div>
        </div>
        <span>
          <WorkflowStatePlate issue={issue} />
        </span>
        <time
          dateTime={issue.revision}
          className="text-right font-mono text-xs text-muted-foreground tabular"
        >
          {formatWhen(issue.revision)}
        </time>
      </div>
    </li>
  );
}
