import { cn } from 'cn';
import { GitBranch } from 'lucide-react';
import { useDevices } from '@/app/queries.ts';
import { Plate } from '@/components/panel.tsx';
import type { Issue, IssueRun } from '@/lib/api/types.ts';
import { checkedText, type WorktreeLine, worktreeDetail } from '@/lib/worktree.ts';

const LINE_TONE: Record<NonNullable<WorktreeLine['tone']>, string> = {
  caution: 'text-caution-ink',
  fault: 'text-danger-ink',
  faded: 'text-muted-foreground',
};

/**
 * Lines that say how a worktree stands, each after the tag's glyph (↑3, ↓2, =, ✓, *, !) in a column
 * of its own; a line without one takes the whole width. The detail card and the issue column's 提交.
 */
export function WorktreeLines({ lines, className }: { lines: WorktreeLine[]; className?: string }) {
  return (
    <ul className={cn('grid gap-1.5 leading-normal', className)}>
      {lines.map((line) => (
        <li
          key={`${line.glyph} ${line.text}`}
          className={cn(
            'grid grid-cols-[1.875rem_minmax(0,1fr)] items-baseline gap-1.5',
            line.tone && LINE_TONE[line.tone],
          )}
        >
          {line.glyph ? (
            <span aria-hidden className="font-mono text-xs font-semibold tabular">
              {line.glyph}
            </span>
          ) : null}
          <span className={cn(!line.glyph && 'col-span-2')}>{line.text}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * What the worktree tag opens (`WorktreeBadge`): 使用 worktree and its state, the task branch and the
 * branch it merges into, the lines of `worktreeDetail`, and when the master last looked, offline or
 * not. Only to read: refreshing, merging and catching up stay on the issue page's worktree card.
 * `bare`: in Issue 信息, whose row says worktree and its state: no card head, rims or ground, the
 * branches on one line (task branch → target).
 */
export function WorktreeDetail({
  issue,
  bare = false,
}: {
  issue: { run: Pick<IssueRun, 'workspace' | 'worktree' | 'taskBranch'> };
  bare?: boolean;
}) {
  const devices = useDevices().data;
  const detail = worktreeDetail(issue);
  if (!detail) return null;
  const worktree = issue.run.worktree;
  const master = worktree ? devices?.find((device) => device.id === worktree.deviceId) : undefined;
  const checked = worktree && checkedText(master?.name, detail.checkedAt, master !== undefined && !master.online);
  if (bare) {
    return (
      <div className="grid gap-1 text-[0.8125rem]">
        <p className="font-mono text-xs leading-relaxed wrap-anywhere">
          {worktree?.branch ?? issue.run.taskBranch}
          {worktree && <span className="text-muted-foreground"> → {worktree.target}</span>}
        </p>
        {detail.lines.length > 0 && <WorktreeLines lines={detail.lines} />}
        {checked && <p className="text-[0.78125rem] text-muted-foreground">{checked}</p>}
      </div>
    );
  }
  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-x-2.5 gap-y-1 border-b border-rule px-3 py-2">
        <h2 className="inline-flex items-center gap-1.5 text-sm font-bold">
          <GitBranch aria-hidden className="size-3.5" />
          使用 worktree
        </h2>
        <Plate tone="faint">{detail.state}</Plate>
      </header>
      <dl className="grid gap-1 border-b border-rule px-3 py-2 text-[0.78125rem]">
        <div className="flex min-w-0 gap-2.5">
          <dt className="w-[4.5em] shrink-0 text-muted-foreground">任务分支</dt>
          <dd className="min-w-0 font-mono text-xs leading-relaxed wrap-anywhere">
            {worktree?.branch ?? issue.run.taskBranch}
          </dd>
        </div>
        {worktree && (
          <div className="flex min-w-0 gap-2.5">
            <dt className="w-[4.5em] shrink-0 text-muted-foreground">合并到</dt>
            <dd className="min-w-0 font-mono text-xs leading-relaxed wrap-anywhere">{worktree.target}</dd>
          </div>
        )}
      </dl>
      {detail.lines.length > 0 && <WorktreeLines lines={detail.lines} className="px-3 py-2.5" />}
      {worktree && (
        <p className="border-t border-rule bg-desk px-3 py-2.5 text-[0.78125rem] text-muted-foreground">
          {checked}
        </p>
      )}
    </>
  );
}
