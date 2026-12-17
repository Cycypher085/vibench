import { cn } from 'cn';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { v1 } from '@/app/paths.ts';
import { categoryLabel } from '@/components/attention-filter.tsx';
import { Lamp, SignalMark } from '@/components/panel.tsx';
import { ATTENTION_CATEGORIES, type AttentionCategory, type CategoryCounts, categorySlot } from '@/lib/attention.ts';
import type { HomeReadouts } from '@/lib/home.ts';
import { HOME_BLOCK, scrollToBlock } from './parts.tsx';

/**
 * The four readouts above the blocks: 轮到你, 工作中 (as many as its block, the queued ones included),
 * 今天结束 with how many were cancelled, 设备在线 with the device offline or how many are. A lamp says
 * what its readout counts, so it is lit in that meaning's colour whatever the number, 0 included: 等你
 * amber, 工作中 blue, online green; only 工作中's breathes, while an agent is at work (not while the
 * issues only queue). 今天结束 counts what is over, no state: no lamp. A number not read yet is a grey
 * bar, one that could not be read a dash. Four across from 640px, two by two on a phone.
 *
 * A readout is pressed anywhere in its cell (its title is the button, stretched over the cell):
 * 轮到你 brings its block into view with all its categories, 工作中 its block, 今天结束 最近动过的
 * Issue (where what ended today is, the latest first), 设备在线 opens the devices page. 轮到你's small
 * counts by category lie over that and are pressed on their own.
 */
export function Readouts({
  readouts,
  issuesPending,
  devicesPending,
  categories,
  category,
  onCategory,
}: {
  readouts: HomeReadouts;
  issuesPending: boolean;
  devicesPending: boolean;
  /** How many wait in each category; none while the issues are not read. */
  categories: CategoryCounts | undefined;
  category: AttentionCategory | null;
  onCategory: (category: AttentionCategory | null) => void;
}) {
  const { waiting, working, anyAtWork, endedToday, cancelledToday, online, total, offline } = readouts;
  return (
    <section
      aria-label="读数"
      className="grid grid-cols-2 overflow-hidden rounded-lg border border-panel-edge bg-card sm:grid-cols-4"
    >
      <Readout
        title="轮到你"
        lamp={<Lamp tone="ask" size="sm" />}
        value={issuesPending ? undefined : waiting}
        extra={categories && <ByCategory counts={categories} category={category} onCategory={onCategory} />}
        go={() => {
          onCategory(null);
          scrollToBlock(HOME_BLOCK.waiting);
        }}
      />
      <Readout
        title="工作中"
        lamp={<Lamp tone="work" breathe={Boolean(anyAtWork)} size="sm" />}
        value={issuesPending ? undefined : working}
        go={() => scrollToBlock(HOME_BLOCK.working)}
        className="border-l border-rule"
      />
      <Readout
        title="今天结束"
        value={issuesPending ? undefined : endedToday}
        note={cancelledToday ? `${cancelledToday} 取消` : undefined}
        go={() => scrollToBlock(HOME_BLOCK.recent)}
        className="border-t border-rule sm:border-t-0 sm:border-l"
      />
      <Readout
        title="设备在线"
        lamp={<Lamp tone="done" size="sm" />}
        value={devicesPending ? undefined : online === null ? null : `${online}/${total}`}
        note={offline ?? undefined}
        go={v1.devices()}
        className="border-t border-l border-rule sm:border-t-0"
      />
    </section>
  );
}

/**
 * Beside 轮到你's number, how many wait in each category that has any, each on its square: pressed,
 * that category alone (again: all of them), and 轮到你 scrolled to. Not on a phone: the cell is half
 * as wide there, and the strip that does the same sits right under it.
 */
function ByCategory({
  counts,
  category,
  onCategory,
}: {
  counts: CategoryCounts;
  category: AttentionCategory | null;
  onCategory: (category: AttentionCategory | null) => void;
}) {
  const press = (pressed: AttentionCategory) => {
    onCategory(pressed === category ? null : pressed);
    scrollToBlock(HOME_BLOCK.waiting);
  };
  return (
    <span className="hidden flex-wrap gap-0.5 sm:flex">
      {ATTENTION_CATEGORIES.filter(({ id }) => counts[id] > 0).map(({ id }) => (
        <button
          key={id}
          type="button"
          aria-pressed={category === id}
          aria-label={`只看${categoryLabel(id)}，${counts[id]} 个`}
          onClick={() => press(id)}
          className={cn(
            // Over the readout's own button, which covers the cell.
            `sig-${categorySlot(id)} relative z-[1] inline-flex h-5 items-center gap-1 rounded-sm border border-transparent px-[5px] font-mono text-xs text-muted-foreground tabular outline-none`,
            // The hit is the cell's height, the square stays small.
            'before:absolute before:inset-x-0 before:-inset-y-2.5 hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring',
            'aria-pressed:border-s-lamp aria-pressed:text-foreground',
          )}
        >
          <SignalMark slot={categorySlot(id)} />
          {counts[id]}
        </button>
      ))}
    </span>
  );
}

/** A readout's title, its button: its ::after covers the whole cell, so that the cell is pressed anywhere. */
const TITLE =
  'inline-flex items-center gap-1.5 self-start text-[0.8125rem] font-semibold text-muted-foreground outline-none hover:text-foreground after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset';

function Readout({
  title,
  lamp,
  value,
  note,
  extra,
  go,
  className,
}: {
  title: string;
  lamp?: ReactNode;
  /** undefined: not read yet; null: could not be read. */
  value: number | string | null | undefined;
  note?: string;
  /** What follows the number once it is read (轮到你's counts by category). */
  extra?: ReactNode;
  /** Pressed: the page it opens, or what it does on this page. */
  go: string | (() => void);
  className?: string;
}) {
  const label = (
    <>
      {lamp}
      {title}
    </>
  );
  return (
    <div
      role="group"
      aria-label={title}
      className={cn(
        'relative flex min-w-0 flex-col gap-1 px-4 py-3.5 transition-colors',
        // The whole cell lights as its title is hovered or pressed, not as a count by category is.
        '[@media(hover:hover)]:has-[>[data-readout-go]:hover]:bg-secondary has-[>[data-readout-go]:active]:bg-accent',
        className,
      )}
    >
      {typeof go === 'string' ? (
        <Link to={go} data-readout-go className={TITLE}>
          {label}
        </Link>
      ) : (
        <button type="button" data-readout-go onClick={go} className={TITLE}>
          {label}
        </button>
      )}
      <span className="flex min-w-0 items-baseline gap-2">
        {value === undefined ? (
          <span aria-label="读取中" className="my-1 h-4 w-8 animate-pulse rounded-sm bg-muted" />
        ) : (
          <span data-readout className="font-mono text-[1.0625rem] font-bold tabular">
            {value === null ? '—' : value}
          </span>
        )}
        {note && value !== undefined && value !== null && (
          <span className="min-w-0 truncate text-xs text-muted-foreground">{note}</span>
        )}
        {value !== undefined && value !== null && extra}
      </span>
    </div>
  );
}
