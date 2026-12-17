import { cn } from 'cn';
import { GitBranch } from 'lucide-react';
import type { SyntheticEvent } from 'react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useHoverOpen } from '@/components/use-hover-open.ts';
import type { Issue, IssueRun } from '@/lib/api/types.ts';
import { type WorktreeTag, type WorktreeTone, worktreeTag } from '@/lib/worktree.ts';
import { WorktreeDetail } from './WorktreeDetail.tsx';

const TONE: Record<WorktreeTone, string> = {
  plain: 'border-input text-muted-foreground',
  caution: 'border-[color-mix(in_oklch,var(--hand)_55%,transparent)] bg-caution-ground text-caution-ink',
  fault: 'border-[color-mix(in_oklch,var(--danger)_45%,transparent)] bg-danger-ground text-danger-ink',
  none: 'border-dashed border-input text-muted-foreground',
  off: 'border-rule text-track',
};

/** Pointed at or open: the rimmed ones darken their rim and take the hover ground; the coloured keep theirs. */
const LIVE: Record<WorktreeTone, string> = {
  plain: 'hover:border-track hover:bg-secondary aria-expanded:border-track aria-expanded:bg-secondary',
  caution: '',
  fault: '',
  none: 'hover:bg-secondary aria-expanded:bg-secondary',
  off: 'hover:bg-secondary aria-expanded:bg-secondary',
};

const SHAPE =
  'inline-flex h-5 shrink-0 items-center gap-[5px] rounded-sm border px-1.5 text-xs leading-none font-semibold whitespace-nowrap';

/** Neither a drag of the board's card it sits on (dnd-kit's mouse and touch sensors) nor its link. */
const keep = (event: SyntheticEvent) => event.stopPropagation();

/**
 * A worktree issue's tag on the lists, the board's and the sidebar's cards (Issue #88): a branch,
 * then the commit difference with its target as a terminal prompt has it, ↑ahead ↓behind, and * for
 * uncommitted changes (`worktreeTag`). Not a plate, which is the issue's status: a 1px rimmed tag,
 * amber when merging would conflict, red when the directory is missing or recycling failed, dashed
 * before the worktree is made, faded once recycled. Main-branch issues have none.
 *
 * A button over the row's stretched link: hovering it with a mouse or pressing it opens the detail
 * card (`WorktreeDetail`), neither opens the issue nor drags the card. `inert`: only its face, for
 * the card dnd-kit draws under the pointer.
 */
export function WorktreeBadge({
  issue,
  className,
  inert = false,
}: {
  issue: { run: Pick<IssueRun, 'workspace' | 'worktree' | 'taskBranch'> };
  className?: string;
  inert?: boolean;
}) {
  const tag = worktreeTag(issue);
  if (!tag) return null;
  if (inert) {
    return (
      <span data-worktree-tag={tag.tone} className={cn(SHAPE, TONE[tag.tone], className)}>
        <Face tag={tag} />
        <span className="sr-only">{tag.label}</span>
      </span>
    );
  }
  return <TagButton issue={issue} tag={tag} className={className} />;
}

function TagButton({
  issue,
  tag,
  className,
}: {
  issue: { run: Pick<IssueRun, 'workspace' | 'worktree' | 'taskBranch'> };
  tag: WorktreeTag;
  className?: string;
}) {
  const hover = useHoverOpen();
  return (
    <Popover open={hover.open} onOpenChange={hover.onOpenChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={tag.label}
          data-worktree-tag={tag.tone}
          {...hover.trigger}
          onMouseDown={keep}
          onTouchStart={keep}
          className={cn(
            SHAPE,
            'relative z-10 cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-ring',
            TONE[tag.tone],
            LIVE[tag.tone],
            className,
          )}
        >
          <Face tag={tag} />
        </button>
      </PopoverTrigger>
      <PopoverContent
        aria-label="worktree 详情"
        align="start"
        {...hover.content}
        className="w-[min(330px,calc(100vw-32px))] gap-0 overflow-hidden p-0 text-[0.8125rem]"
      >
        <WorktreeDetail issue={issue} />
      </PopoverContent>
    </Popover>
  );
}

/** The branch, then ↑3 ↓2 * in figures that keep their width; numbers in ink on a rimmed tag. */
function Face({ tag }: { tag: WorktreeTag }) {
  const count = cn('font-mono text-[0.71875rem] font-semibold tabular', tag.tone === 'plain' && 'text-foreground');
  return (
    <>
      <GitBranch aria-hidden className="size-3" />
      {tag.ahead > 0 && (
        <span aria-hidden className={count}>
          ↑{tag.ahead}
        </span>
      )}
      {tag.behind > 0 && (
        <span aria-hidden className={count}>
          ↓{tag.behind}
        </span>
      )}
      {tag.dirty && (
        <span aria-hidden className={count}>
          *
        </span>
      )}
    </>
  );
}
