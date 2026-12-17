import { cn } from 'cn';
import { TurnText } from './TurnText.tsx';
import { useStepStrip } from './use-step-strip.ts';
import { partKey } from '@/lib/turn-report.ts';
import { ChevronDown } from 'lucide-react';
import { type KeyboardEvent, type ReactNode, useContext, useLayoutEffect, useRef, useState } from 'react';
import { Lamp, type LampTone } from '@/components/panel.tsx';
import { Entry, RestartFold, ToolNode, WorkingContext } from '@/features/timeline/entries.tsx';
import { Row } from '@/features/timeline/parts.tsx';
import type { AssistantTextItem, Item, RequestItem, ToolCallItem } from '@/lib/api/types.ts';
import { formatDuration, formatSpan } from '@/lib/format.ts';
import { callStateLabel } from '@/lib/timeline.ts';
import {
  abnormalEnd,
  firstLine,
  type RestartRun,
  type Steps,
  stepLabel,
  stepState,
  toolLine,
  turnEndState,
  turnOf,
} from '@/lib/turns.ts';
import { PaneRequest } from './RequestMarker.tsx';
import { useNow } from './use-now.ts';
import { useWorkbenchFrame } from './workbench-context.ts';

/** The four folds on a turn share only the anchor that keeps the reader in place. */
export function TurnCard({
  block,
  number,
  report,
  live,
  waiting,
  timed,
  lit,
  keepInPlace,
}: {
  block: Item[];
  /** Counted from the session's start (`Timeline.turnsBefore`). */
  number: number;
  report: ReactNode;
  /** claude is at work in this turn. */
  live: boolean;
  /** claude waits in this turn for the user's answer. */
  waiting: boolean;
  timed: Set<number>;
  lit: number | undefined;
  /** The heading pressed stays where it is while the turn opens or folds. */
  keepInPlace: (heading: HTMLElement, pressed?: HTMLElement) => void;
}) {
  const { openedTurns, toggleTurn, openedParts, togglePart } = useWorkbenchFrame();
  const now = useNow();
  const first = block[0]!;
  const open = openedTurns.has(first.id);
  const turn = turnOf(block);
  // A streamed paragraph the reader already opened stays readable when it becomes the final reply.
  const lastOpenStep = useRef<number | undefined>(undefined);
  const carryReply = !!turn.reply && lastOpenStep.current === turn.reply.id;
  const replyKey = partKey(first.id, 'reply');
  useLayoutEffect(() => {
    lastOpenStep.current = open && !turn.end ? turn.steps.latest?.id : undefined;
    if (carryReply && !openedParts.has(replyKey)) togglePart(replyKey);
  }, [open, turn.end, turn.steps.latest?.id, carryReply, replyKey, openedParts, togglePart]);
  const going = live || waiting;
  const state: { tone: LampTone; label: string } = waiting
    ? { tone: 'ask', label: '等你回答' }
    : live
      ? { tone: 'work', label: '进行中' }
      : turnEndState(turn.end);
  const fault = state.tone === 'fault';
  const took = going
    ? formatSpan(now - Date.parse(first.createdAt))
    : turn.durationMs !== undefined
      ? formatDuration(turn.durationMs)
      : undefined;
  const opening = turn.opening;
  const ended = abnormalEnd(block);
  const visible = new Set<Item | undefined>([
    ...turn.extraMessages,
    ...turn.stops,
    ...turn.cleared,
    ...turn.compactions,
    ...turn.authMismatches,
    turn.pending,
    // Keep the outcome visible when an open question closes inside a folded turn.
    ...block.filter(
      (item) =>
        item.kind === 'request' &&
        ((item as RequestItem).closedReason === 'user' || (item as RequestItem).closedReason === 'superseded'),
    ),
    ...turn.failedInterrupts,
    ended,
  ]);
  const hasSteps = turn.steps.count > 0;
  const replyIndex = turn.reply ? block.indexOf(turn.reply) : block.length;
  const visibleRows = (items: Item[]) =>
    items.filter((item) => item !== opening && item !== turn.end && (open || visible.has(item) || lit === item.id));
  const toggle = (element: HTMLElement) => {
    const anchor = element.closest('[data-turn]')?.querySelector<HTMLElement>('[data-step-key]');
    keepInPlace(anchor ?? element, element);
    toggleTurn(first.id);
  };
  const textRow = (item: NonNullable<typeof opening | typeof turn.reply>, part: 'opening' | 'reply') => {
    const key = partKey(first.id, part);
    return (
      <Placed item={item} lit={lit === item.id}>
        <Row
          node={
            <span className={part === 'opening' ? 'size-2.5 rounded-[1px] bg-plate' : 'size-2 rounded-full bg-track'} />
          }
          tint={part === 'opening' ? 'user' : undefined}
          time={timed.has(item.id) ? item.createdAt : undefined}
        >
          <TurnText
            item={item}
            open={openedParts.has(key) || (part === 'reply' && carryReply)}
            toggle={(button) => {
              keepInPlace(button.closest<HTMLElement>('[data-turn-text]') ?? button, button);
              togglePart(key);
            }}
          />
        </Row>
      </Placed>
    );
  };
  return (
    <>
      <Row node={<Lamp tone={state.tone} size="sm" breathe={live} label={state.label} />} time={first.createdAt}>
        <div className="flex min-h-6 items-center gap-2 text-[0.8125rem]">
          <strong className="shrink-0">回合 {number}</strong>
          <span data-turn-facts className="flex-1 font-mono text-xs text-muted-foreground tabular">
            {took}
          </span>
          {turn.steps.errors > 0 && <strong className="text-xs text-danger-ink">{turn.steps.errors} 次出错</strong>}
          <span data-turn-state className={cn('text-xs', fault ? 'text-danger-ink' : 'text-muted-foreground')}>
            {state.label}
          </span>
        </div>
        {report}
      </Row>
      {opening &&
        (opening.delivery === 'delivered' ? (
          textRow(opening, 'opening')
        ) : (
          <Line item={opening} timed={timed} lit={lit} />
        ))}
      {hasSteps && (
        <Strip number={number} steps={turn.steps} reply={turn.reply} going={going} open={open} toggle={toggle} />
      )}
      <Lines items={visibleRows(block.slice(0, replyIndex))} timed={timed} lit={lit} />
      {open && hasSteps && (
        <li className="py-1 pr-12 text-right">
          <StepKey count={turn.steps.count} open toggle={toggle} />
        </li>
      )}
      {turn.reply && textRow(turn.reply, 'reply')}
      <Lines items={visibleRows(block.slice(replyIndex + 1))} timed={timed} lit={lit} />
      {turn.end && (ended || lit === turn.end.id) && <Line item={turn.end} timed={timed} lit={lit} />}
    </>
  );
}

function StepKey({ count, open, toggle }: { count: number; open: boolean; toggle: (el: HTMLElement) => void }) {
  return (
    <button
      type="button"
      data-step-key
      aria-expanded={open}
      onClick={(e) => toggle(e.currentTarget)}
      className={cn(
        'inline-flex min-h-10 shrink-0 items-center gap-1 rounded-sm border border-input px-2 text-xs font-semibold sm:min-h-7',
        open ? 'bg-secondary shadow-inner' : 'bg-card hover:bg-secondary',
      )}
    >
      {open ? '收起' : '展开'} {count} 步<ChevronDown className={cn('size-3', open && 'rotate-180')} />
    </button>
  );
}

/**
 * An entry in a ruled line of its own, carrying its id: entries are lines of the register (`<li>`),
 * so the line holds a list of one. Found from the issue's activity, it is lit for a moment: the
 * focus amber drawn round it on the touched tint, fading out.
 */
function Placed({ item, lit, children }: { item: Item; lit: boolean; children: ReactNode }) {
  return (
    <li
      data-item-id={item.id}
      data-lit={lit || undefined}
      className={cn(
        'border-b border-rule outline-2 -outline-offset-2 outline-transparent transition-[background-color,outline-color] duration-500 last:border-b-0 motion-reduce:transition-none',
        lit && 'bg-accent outline-ring duration-150',
      )}
    >
      <ol>{children}</ol>
    </li>
  );
}

/**
 * An entry as the register draws it, in its line carrying its id; claude's questions and plans as
 * the pane draws them: the main session's as their marks, an older session's as cards to answer.
 */
function Line({ item, timed, lit }: { item: Item; timed: Set<number>; lit: number | undefined }) {
  return (
    <Placed item={item} lit={item.id === lit}>
      {item.kind === 'request' ? (
        <PaneRequest item={item as RequestItem} time={timed.has(item.id) ? item.createdAt : undefined} />
      ) : (
        <Entry item={item} showTime={timed.has(item.id)} />
      )}
    </Placed>
  );
}

/** Entries as the register draws them, each in its line: an opened turn, or a block that is no turn. */
export function Lines({ items, timed, lit }: { items: Item[]; timed: Set<number>; lit: number | undefined }) {
  return items.map((item) => <Line key={item.id} item={item} timed={timed} lit={lit} />);
}

/**
 * A run of restarts of the dispatcher (`restartRun`), folded to a line until opened, which the
 * Workbench holds as it holds the opened turns; the interruption the session is still in stays out.
 */
export function RestartLines({ run, timed, lit }: { run: RestartRun; timed: Set<number>; lit: number | undefined }) {
  const { openedTurns, toggleTurn } = useWorkbenchFrame();
  const first = run.folded[0]!.id;
  const open = openedTurns.has(first);
  return (
    <>
      <RestartFold run={run} open={open} onToggle={() => toggleTurn(first)} />
      {open && <Lines items={run.folded} timed={timed} lit={lit} />}
      {run.tail && <Line item={run.tail} timed={timed} lit={lit} />}
    </>
  );
}

/** Folded entries on the track: three of its nodes stacked. */
function Stack() {
  return (
    <span aria-hidden className="flex flex-col items-center gap-[3px] bg-card py-0.5">
      <span className="block size-1 rounded-full bg-track" />
      <span className="block size-1 rounded-full bg-track" />
      <span className="block size-1 rounded-full bg-track" />
    </span>
  );
}

/**
 * The ticks of a turn's steps, and the line under them: the step pointed at (by the pointer, or the
 * keyboard's focus), else the newest while the turn goes on, else the tools used. One tick takes
 * the Tab key (the one last moved to or pressed, the last at first); the arrow keys, Home and End
 * move along the strip, Enter or Space finds the step in the opened turn, as a press does.
 */
function Strip({
  number,
  steps,
  going,
  reply,
  open,
  toggle,
}: {
  number: number;
  steps: Steps;
  going: boolean;
  reply?: AssistantTextItem;
  open: boolean;
  toggle: (el: HTMLElement) => void;
}) {
  const { locate } = useWorkbenchFrame();
  const [pointed, setPointed] = useState<number>();
  const [rover, setRover] = useState<number>();
  const focused = useRef<number | undefined>(undefined);
  const ticks = useRef<(HTMLButtonElement | null)[]>([]);
  const items = reply ? [...steps.items, reply] : steps.items;
  const pick = (index: number) => {
    const item = items[index];
    if (!item) return;
    setRover(index);
    setPointed(index);
    locate({ sessionId: item.sessionId, itemId: item.id });
  };
  const { strip, visible, sticky } = useStepStrip(open, items, setPointed, pick);
  const tabbable = rover !== undefined && rover < items.length ? rover : items.length - 1;
  const shown = pointed !== undefined ? items[pointed] : going ? steps.latest : undefined;

  const move = (event: KeyboardEvent, index: number) => {
    const to = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: items.length - 1 }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    ticks.current[Math.max(0, Math.min(items.length - 1, to))]?.focus();
  };

  return (
    <li
      ref={strip}
      className={cn(
        'relative border-y border-rule bg-card py-1 pr-2 pl-8 sm:pr-12',
        sticky && 'sticky top-0 z-20 shadow-sm',
      )}
    >
      <span className="absolute left-3 top-3">
        <Stack />
      </span>
      <div data-strip className="flex flex-col gap-0.5" onMouseLeave={() => setPointed(focused.current)}>
        <div
          role="toolbar"
          aria-label={`回合 ${number} 的 ${items.length} 步`}
          className="-mx-[2px] flex flex-wrap items-center"
          onBlur={(event) => {
            if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
            focused.current = undefined;
            setPointed(undefined);
          }}
        >
          {items.map((item, index) => (
            <Tick
              key={item.id}
              ref={(element) => {
                ticks.current[index] = element;
              }}
              item={item}
              visible={visible.has(item.id)}
              index={index}
              tabbable={index === tabbable}
              onPoint={() => setPointed(index)}
              onFocus={() => {
                focused.current = index;
                setRover(index);
                setPointed(index);
              }}
              onKeyDown={(event) => move(event, index)}
              onPick={() => pick(index)}
            />
          ))}
        </div>
        <div data-step-line className="flex min-h-7 min-w-0 items-center gap-2 text-[0.8125rem]">
          {shown ? (
            <StepLine item={shown} place={pointed !== undefined ? `${pointed + 1}/${items.length}` : undefined} />
          ) : (
            <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground">{toolLine(steps)}</span>
          )}
          <StepKey count={steps.count} open={open} toggle={toggle} />
        </div>
      </div>
    </li>
  );
}

const TICK: Record<string, string> = {
  running: 'sig-work bg-s-lamp lamp-breathe',
  waiting: 'sig-ask bg-s-lamp',
  done: 'bg-lamp-off',
  unfinished: 'bg-lamp-off',
  error: 'sig-fault bg-s-lamp',
  answered: 'bg-lamp-off',
  revised: 'bg-lamp-off',
  executed: 'bg-lamp-off',
};

/** One step: a call is a bar lit as its lamp would be, a note of claude's a dot on the track, what the web cannot show a dashed cell. */
function Tick({
  ref,
  item,
  index,
  visible,
  tabbable,
  onPoint,
  onFocus,
  onKeyDown,
  onPick,
}: {
  ref: (element: HTMLButtonElement | null) => void;
  item: Item;
  index: number;
  visible: boolean;
  tabbable: boolean;
  onPoint: () => void;
  onFocus: () => void;
  onKeyDown: (event: KeyboardEvent) => void;
  onPick: () => void;
}) {
  const block = useContext(WorkingContext);
  const state = stepState(item, block);
  return (
    <button
      ref={ref}
      type="button"
      tabIndex={tabbable ? 0 : -1}
      data-tick={state}
      data-index={index}
      data-visible={visible || undefined}
      aria-label={`第 ${index + 1} 步：${stepLabel(item, block)}`}
      onMouseEnter={onPoint}
      onFocus={onFocus}
      onKeyDown={onKeyDown}
      onClick={onPick}
      className="group/tick relative flex h-6 data-[visible]:after:absolute data-[visible]:after:inset-x-0 data-[visible]:after:bottom-0 data-[visible]:after:h-[3px] data-[visible]:after:bg-foreground items-center rounded-[2px] px-[2px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {item.kind === 'tool_call' ? (
        <span
          className={cn(
            'block h-4 w-1.5 rounded-[1px] transition-transform duration-150 group-hover/tick:scale-y-125 group-focus-visible/tick:scale-y-125',
            TICK[state] ?? 'bg-lamp-white border border-track',
          )}
        />
      ) : item.kind === 'assistant_text' ? (
        <span className="mx-px block size-1.5 rounded-full bg-track transition-transform duration-150 group-hover/tick:scale-150 group-focus-visible/tick:scale-150" />
      ) : (
        <span className="block h-4 w-1.5 rounded-[1px] border border-dashed border-muted-foreground" />
      )}
    </button>
  );
}

/** A step in words: the call with its lamp, what it was given and, when it matters, how it stands; the start of claude's note. */
function StepLine({ item, place }: { item: Item; place: string | undefined }) {
  const block = useContext(WorkingContext);
  const at = place && <span className="shrink-0 font-mono text-xs text-muted-foreground tabular">{place}</span>;
  if (item.kind === 'tool_call') {
    const call = item as ToolCallItem;
    const state = stepState(call, block);
    return (
      <>
        {at}
        <ToolNode state={state} />
        <span className="flex min-w-0 flex-1 items-center gap-2 font-mono">
          <span className="shrink-0 font-bold">{call.name}</span>
          <span className="min-w-0 flex-1 truncate text-muted-foreground">{call.summary}</span>
        </span>
        {state !== 'running' && state !== 'done' && (
          <span
            className={cn(
              'shrink-0 text-xs',
              state === 'error' ? 'font-bold text-danger-ink' : 'text-muted-foreground',
            )}
          >
            {callStateLabel(state)}
          </span>
        )}
      </>
    );
  }
  if (item.kind === 'assistant_text') {
    return (
      <>
        {at}
        <span aria-hidden className="block size-2 shrink-0 rounded-full bg-track" />
        <span className="min-w-0 flex-1 truncate">{firstLine((item as AssistantTextItem).text)}</span>
      </>
    );
  }
  return (
    <>
      {at}
      <span aria-hidden className="block size-2.5 shrink-0 rounded-full border border-dashed border-muted-foreground" />
      <span className="min-w-0 flex-1 truncate text-muted-foreground">{stepLabel(item, block)}</span>
    </>
  );
}
