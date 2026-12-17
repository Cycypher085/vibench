import { Clock } from 'lucide-react';
import { useActivities } from '@/app/queries.ts';
import { isBlank } from '@/lib/forms.ts';
import { editableDraft, runGoingOn } from '@/lib/workflow-state.ts';
import { useCategoryOf } from '@/app/signal-scheme.ts';
import { NoDescriptionPlate } from '@/components/issue-state.tsx';
import { Lamp, Plate } from '@/components/panel.tsx';
import { HoldBadge, QueueBadge } from '@/features/queue/QueueBadge.tsx';
import { WorktreeBadge } from '@/features/worktree/WorktreeBadge.tsx';
import type { Issue } from '@/lib/api/types.ts';
import { attentionLabel } from '@/lib/attention.ts';
import { formatFull } from '@/lib/format.ts';
import { executionNotice, briefSession, briefTime, briefWorkspace, MAIN_BRANCH, NOT_STARTED, sessionCount } from '@/lib/issue-brief.ts';
import type { IssueJump } from './issue-jump.ts';
import { useNow } from './use-now.ts';

/**
 * The issue brief (issue header plan「5. Issue 概况」): one line of words straight on the column's
 * ground, on top of its first block (closer to it than the blocks are to each other: `mb-4` over the
 * column's `space-y-6`), scrolling away with it, wrapping where it has no room. In
 * order: the workspace (`briefWorkspace`: the worktree tag, which opens its detail; the hold or the
 * queue badge, which open the project's queue card; 主分支 otherwise), 无描述 for a draft not yet
 * described and 已搁置 · 原因 for a shelved issue, the current session (its row's lamp, its number
 * and name, how many there are: a press scrolls to the sessions), and when it last moved.
 *
 * The queue and hold badges are always there and say themselves whether they show: each keeps its
 * face while its card stays open, after the issue let go (`QueueBadge`'s `useKept`).
 */
export function IssueBrief({ issue, onJump }: { issue: Issue; onJump: (target: IssueJump) => void }) {
  const now = useNow();
  const categoryOf = useCategoryOf();
  const activities = useActivities(issue.state !== 'open' && runGoingOn(issue.run.status) ? issue.id : undefined);
  const notice = executionNotice(issue, activities.data);
  const marks = briefWorkspace(issue);
  const session = briefSession(issue, categoryOf);
  const time = briefTime(issue, now);
  return (
    <div
      role="group"
      aria-label="Issue 概况"
      data-issue-brief
      className="mb-4 flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-[0.8125rem] text-muted-foreground"
    >
      {marks.includes('worktree') && <WorktreeBadge issue={issue} />}
      <HoldBadge issue={issue} size="lg" />
      <QueueBadge issue={issue} size="lg" />
      {marks.includes('main') && <span>{MAIN_BRANCH}</span>}
      {editableDraft(issue) && <NoDescriptionPlate issue={issue} />}
      {issue.run.shelf && <Plate tone="faint">已搁置 · {attentionLabel(issue.run.shelf.reason)}</Plate>}
      {session.kind === 'none' ? (
        <span data-brief-session="none">{NOT_STARTED}</span>
      ) : (
        <button
          type="button"
          data-brief-session
          aria-label={`当前会话 #${session.number} ${session.name}，共 ${session.count} 条会话。跳到会话`}
          onClick={() => onJump('sessions')}
          className="group inline-flex min-w-0 items-center gap-1.5 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Lamp tone={session.lamp.tone} size="sm" breathe={session.lamp.breathe} />
          <span className="font-mono text-xs font-semibold text-foreground">
            #{session.number} {session.name}
          </span>
          <span className="underline-offset-[3px] group-hover:underline">{sessionCount(session.count)}</span>
        </button>
      )}
      <time
        data-brief-time={time.kind}
        dateTime={time.at ?? undefined}
        title={time.at ? formatFull(time.at) : undefined}
        className="inline-flex items-center gap-1.5 whitespace-nowrap"
      >
        <Clock aria-hidden className="size-3.5" />
        {time.text}
      </time>
      {editableDraft(issue) && isBlank(issue.description) && (
        <p className="basis-full">请先点「编辑」补充描述，再启动执行。</p>
      )}
      {notice && <p role="status" className="basis-full wrap-anywhere text-foreground">{notice}</p>}
    </div>
  );
}
