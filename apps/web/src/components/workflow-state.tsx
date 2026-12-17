import { cn } from 'cn';
import { Check, ChevronDown } from 'lucide-react';
import { useId } from 'react';
import { useCategories } from '@/app/queries.ts';
import type { Issue } from '@/lib/api/types.ts';
import { workflowPaint } from '@/lib/signal-scheme.ts';
import {
  needsReopen,
  workflowOptions,
  workflowStateOf,
  type WorkflowAction,
  type WorkflowState,
  type WorkflowType,
} from '@/lib/workflow-state.ts';
import { type MarkShape, Plate, SignalMark } from './signals.tsx';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from './ui/dropdown-menu';

const WORKFLOW_SHAPE: Record<WorkflowType, MarkShape> = {
  backlog: 'dashed',
  todo: 'ring',
  in_progress: 'fill',
  in_review: 'fill',
  to_merge: 'fill',
  done: 'check',
  cancelled: 'cross',
};

/**
 * A workflow state's square, in its slot's colour and by its type, never its name (a board column
 * the user renamed keeps it): Backlog a dashed outline, To Do an empty one, Done checked, Cancelled
 * crossed, the others filled. A type this version does not know is a neutral square.
 */
export function WorkflowMark({ type, className }: { type: string; className?: string }) {
  const shape = Object.hasOwn(WORKFLOW_SHAPE, type) ? WORKFLOW_SHAPE[type as WorkflowType] : 'fill';
  return <SignalMark slot={workflowPaint(type)} shape={shape} className={className} />;
}

/** A workflow state's plate: ink for a state under way or done, faint for Backlog, To Do and Cancelled; its square before the name. */
export function WorkflowPlate({ state }: { state: WorkflowState }) {
  return (
    <Plate tone={state.tone} className="gap-1.5">
      <WorkflowMark type={state.type} />
      {state.name}
    </Plate>
  );
}

export function WorkflowStatePlate({ issue, state }: { issue: Issue; state?: WorkflowState }) {
  const categories = useCategories(issue.projectId).data ?? [];
  return <WorkflowPlate state={state ?? workflowStateOf(issue, categories)} />;
}

export function WorkflowStatePicker({
  issue,
  onSelect,
  disabled,
  startDisabled,
  most,
}: {
  issue: Issue;
  onSelect: (action: WorkflowAction, categoryId?: string) => void;
  disabled?: boolean;
  startDisabled?: boolean;
  /** The most the plate may take, in px (the header's line: `HEADER_PLATE_MOST`): a longer name is cut, whole in its label and on hover. */
  most?: number;
}) {
  const query = useCategories(issue.projectId);
  const categories = query.data ?? [];
  const state = workflowStateOf(issue, categories);
  const id = useId();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          disabled={disabled || !query.data}
          aria-label={`工作流状态：${state.name}，点击修改`}
          title={most === undefined ? undefined : state.name}
          style={most === undefined ? undefined : { maxWidth: most }}
          className="relative inline-flex shrink-0 items-center rounded-sm outline-none before:absolute before:inset-x-0 before:top-1/2 before:h-11 before:-translate-y-1/2 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
        >
          <Plate tone={state.tone} className={cn('gap-1.5', most !== undefined && 'max-w-full min-w-0')}>
            <WorkflowMark type={state.type} />
            {most === undefined ? (
              state.name
            ) : (
              // Its own line height: cut, the plate's tight one would clip the descenders.
              <span data-plate-name className="min-w-0 truncate leading-normal">
                {state.name}
              </span>
            )}
            <ChevronDown aria-hidden className="size-3" />
          </Plate>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-[min(320px,calc(100vw-32px))]">
        {issue.state === 'open' && needsReopen(issue) && (
          <DropdownMenuItem disabled={disabled} onSelect={() => onSelect('reopen')}>
            重开执行（Issue 已打开）
          </DropdownMenuItem>
        )}
        {workflowOptions(issue, categories).map((option) => (
          <DropdownMenuItem
            key={option.type}
            disabled={!option.action || (issue.state === 'open' && option.action === 'reopen') || disabled || (option.action === 'start' && startDisabled)}
            aria-current={option.current ? 'true' : undefined}
            aria-labelledby={`${id}-${option.type}`}
            aria-describedby={`${id}-${option.type}-why`}
            className="items-start"
            onSelect={() => {
              if (option.action) onSelect(option.action, option.categoryId);
            }}
          >
            <span className="mt-0.5 w-4 shrink-0">{option.current && <Check aria-hidden className="size-4" />}</span>
            <span>
              <span id={`${id}-${option.type}`} className="flex items-center gap-1.5 text-sm font-semibold">
                <WorkflowMark type={option.type} />
                {option.name}
              </span>
              <span id={`${id}-${option.type}-why`} className="block text-xs leading-snug text-muted-foreground">
                {option.description}
              </span>
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
