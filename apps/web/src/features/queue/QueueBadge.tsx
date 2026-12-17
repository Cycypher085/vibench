import { cn } from 'cn';
import { ChevronDown, Hourglass } from 'lucide-react';
import { useRef, useState } from 'react';
import { useIssues } from '@/app/queries.ts';
import { VersionMark } from '@/components/panel.tsx';
import { useNow } from '@/features/workbench/use-now.ts';
import type { Issue, IssueQueue, MainHold } from '@/lib/api/types.ts';
import { holdLine, isQueued, opensQueue, queuePlace } from '@/lib/main-branch.ts';
import { INK_RIM, QueuePopover } from './QueueCard.tsx';

// The marks of the main-branch queue on an issue (Issue #88): 排队 with its place in the queue, or
// 占用 while it holds a place, under the title on the project's lists (sm) and in the issue brief
// (lg). Each opens the project's queue card in place, above the row's stretched link. `inert`: only
// the lg face, in Issue 信息, which shows the queue itself beside it (a card in it would be a popover
// in a popover).

type Size = 'sm' | 'lg';

const SHAPE: Record<Size, string> = {
  sm: 'h-5 gap-[5px] px-1.5 text-xs',
  lg: 'h-6 gap-1.5 px-1.5 text-[0.78125rem]',
};

const BUTTON =
  'relative z-10 inline-flex shrink-0 cursor-pointer items-center rounded-sm border leading-none whitespace-nowrap transition-colors outline-none focus-visible:outline-2 focus-visible:outline-ring';

/**
 * What a badge shows, kept while its card is open: the card follows the queue as it stays open, and
 * the issue it opened from may start or let go meanwhile; the badge goes once the card closes.
 */
function useKept<T>(now: T | undefined, open: boolean): T | undefined {
  const last = useRef(now);
  if (now !== undefined) last.current = now;
  return now ?? (open ? last.current : undefined);
}

/** Reads the project's issues as soon as a badge shows: on the issue page the card has them when opened. */
function ReadIssues({ projectId }: { projectId: string }) {
  useIssues(projectId);
  return null;
}

const QUEUED_FACE = 'border-input font-semibold text-muted-foreground';
const HOLD_FACE = 'border-transparent bg-card font-bold text-foreground';

/** 排队 [2] on a list, 排队中 · 第 2 位 ⌄ in the brief: a 1px rim, faded words; none once its entry failed. */
export function QueueBadge({ issue, size, inert = false }: { issue: Issue; size: Size; inert?: boolean }) {
  const [open, setOpen] = useState(false);
  const queue = useKept<IssueQueue>(isQueued(issue) ? issue.run.queue! : undefined, open);
  if (!queue) return null;
  const line = queuePlace(queue);
  if (inert) return <Face look={QUEUED_FACE} line={line} />;
  return (
    <QueuePopover projectId={issue.projectId} from={issue} open={open} onOpenChange={setOpen}>
      <button
        type="button"
        aria-label={opensQueue(line)}
        data-queue-badge="queued"
        className={cn(
          BUTTON,
          SHAPE[size],
          QUEUED_FACE,
          'hover:border-track hover:bg-secondary hover:text-foreground aria-expanded:border-track aria-expanded:bg-secondary aria-expanded:text-foreground',
          size === 'sm' && 'pr-[3px]',
        )}
      >
        <ReadIssues projectId={issue.projectId} />
        <Hourglass aria-hidden className={size === 'sm' ? 'size-3' : 'size-[0.8125rem]'} />
        {size === 'sm' ? (
          <>
            排队
            <VersionMark className="h-3.5 min-w-3.5 px-[3px] text-[0.65625rem]">{queue.position}</VersionMark>
          </>
        ) : (
          <>
            {line}
            <ChevronDown aria-hidden className="-ml-px size-3 opacity-70" />
          </>
        )}
      </button>
    </QueuePopover>
  );
}

/** 占用 on a list, 占用主分支 · 3 小时 ⌄ in the brief: the ink rim and bold words, the heaviest mark of the row. */
export function HoldBadge({ issue, size, inert = false }: { issue: Issue; size: Size; inert?: boolean }) {
  const [open, setOpen] = useState(false);
  const hold = useKept<MainHold>(issue.run.mainHold ?? undefined, open);
  if (!hold) return null;
  if (inert) return <HoldFace hold={hold} />;
  return <HoldButton issue={issue} hold={hold} size={size} open={open} onOpenChange={setOpen} />;
}

function HoldFace({ hold }: { hold: MainHold }) {
  const now = useNow();
  return <Face look={cn(INK_RIM, HOLD_FACE)} line={holdLine({ run: { mainHold: hold } }, now)!} />;
}

/** The lg face alone: no button, no chevron. */
function Face({ look, line }: { look: string; line: string }) {
  return (
    <span className={cn('inline-flex shrink-0 items-center rounded-sm border leading-none whitespace-nowrap', SHAPE.lg, look)}>
      <Hourglass aria-hidden className="size-[0.8125rem]" />
      {line}
    </span>
  );
}

function HoldButton({
  issue,
  hold,
  size,
  open,
  onOpenChange,
}: {
  issue: Issue;
  hold: MainHold;
  size: Size;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const now = useNow();
  const line = holdLine({ run: { mainHold: hold } }, now)!;
  return (
    <QueuePopover projectId={issue.projectId} from={issue} open={open} onOpenChange={onOpenChange}>
      <button
        type="button"
        aria-label={opensQueue(line)}
        data-queue-badge="hold"
        className={cn(
          BUTTON,
          SHAPE[size],
          INK_RIM,
          HOLD_FACE,
          'hover:bg-secondary aria-expanded:bg-secondary',
        )}
      >
        <ReadIssues projectId={issue.projectId} />
        <Hourglass aria-hidden className={size === 'sm' ? 'size-3' : 'size-[0.8125rem]'} />
        {size === 'sm' ? (
          '占用'
        ) : (
          <>
            {line}
            <ChevronDown aria-hidden className="-ml-px size-3 opacity-70" />
          </>
        )}
      </button>
    </QueuePopover>
  );
}
