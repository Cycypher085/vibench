import { cn } from 'cn';
import { WorkflowMark } from '@/components/workflow-state.tsx';
import { Checkbox } from '@/components/ui/checkbox';
import {
  GROUPS,
  group,
  groupCount,
  litOf,
  only,
  toggle,
  type Selection,
  type StateNames,
} from '@/lib/issue-list.ts';
import type { WorkflowType } from '@/lib/workflow-state.ts';

const ROW = 'flex w-full items-center gap-2 rounded-md px-2.5 text-left text-[0.9375rem] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring';

/**
 * 工作流状态 as three groups and their states (the project's categories, Cancelled with Done). A row
 * is a button that shows that row alone; the checkbox in a state's indent adds it to or takes it off
 * what is shown. On the side (`side`) the checkboxes show while the pointer or the focus is on the
 * row, and on a touch screen; in the sheet they always show. The row that is lit is pressed in: the
 * group the selection equals, else the one state in it. `counts` is each state's number (… while
 * the issues are read).
 */
export function StateFilter({
  selection,
  counts,
  names,
  onChange,
  variant,
}: {
  selection: Selection;
  counts: Record<WorkflowType, number> | undefined;
  names: StateNames;
  onChange: (selection: Selection) => void;
  variant: 'side' | 'sheet';
}) {
  const lit = litOf(selection);
  const number = (value: number | undefined) => (value === undefined ? '…' : String(value));
  const height = variant === 'sheet' ? 'min-h-11' : 'min-h-9';
  return (
    <div role="group" aria-label="工作流状态" className="rounded-lg border border-panel-edge bg-card p-1.5">
      {GROUPS.map(({ name, label, members }, index) => (
        <div key={name} className={cn(index > 0 && 'mt-1.5 border-t border-rule pt-1.5')}>
          <button
            type="button"
            aria-pressed={lit === name}
            onClick={() => onChange(group(name))}
            className={cn(
              ROW,
              height,
              'font-bold',
              lit === name ? 'pressed-in' : 'hover:bg-accent',
              ![...members].every((type) => selection.has(type)) && 'text-muted-foreground',
            )}
          >
            <span className="min-w-0 flex-1">{label}</span>
            <span className="font-mono text-xs tabular">{number(counts && groupCount(counts, members))}</span>
          </button>
          {name !== 'all' &&
            [...members].map((type) => (
              <StateRow
                key={type}
                type={type}
                name={names[type]}
                count={counts?.[type]}
                selected={selection.has(type)}
                lit={lit === type}
                showBox={variant === 'sheet' || (lit === null && selection.has(type))}
                height={height}
                onShow={() => onChange(only(type))}
                onToggle={() => onChange(toggle(selection, type))}
              />
            ))}
        </div>
      ))}
    </div>
  );
}

function StateRow({
  type,
  name,
  count,
  selected,
  lit,
  showBox,
  height,
  onShow,
  onToggle,
}: {
  type: WorkflowType;
  name: string;
  count: number | undefined;
  selected: boolean;
  lit: boolean;
  /** The checkbox shows without the pointer on the row. */
  showBox: boolean;
  height: string;
  onShow: () => void;
  onToggle: () => void;
}) {
  return (
    <div data-state-row={type} className="group relative mt-0.5">
      {/* Opacity, not visibility: a checkbox that is not visible can still be reached with Tab and pressed. */}
      <Checkbox
        checked={selected}
        onCheckedChange={onToggle}
        aria-label={`多选 ${name}`}
        className={cn(
          'absolute top-1/2 left-3 z-10 -translate-y-1/2 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100',
          showBox && 'opacity-100',
        )}
      />
      <button
        type="button"
        aria-pressed={lit}
        onClick={onShow}
        className={cn(
          ROW,
          height,
          'pl-10',
          lit ? 'pressed-in' : 'hover:bg-accent',
          !selected && 'text-muted-foreground',
        )}
      >
        <WorkflowMark type={type} />
        <span className="min-w-0 flex-1 truncate">{name}</span>
        <span className="font-mono text-xs tabular">{count === undefined ? '…' : count}</span>
      </button>
    </div>
  );
}
