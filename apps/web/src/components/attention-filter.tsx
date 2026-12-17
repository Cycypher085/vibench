import { cn } from 'cn';
import { ToggleGroup as ToggleGroupPrimitive } from 'radix-ui';
import {
  ATTENTION_CATEGORIES,
  type AttentionCategory,
  type CategoryCounts,
  categoryPaint,
  categorySlot,
} from '@/lib/attention.ts';
import type { SignalSlot } from '@/lib/signal-scheme.ts';
import { SignalMark } from './signals.tsx';

// Looking at one category of 待你处理 (kb/plans/2026-11-10-theme-settings/signal-colors.md「首页的『待你处理』」
// 「Workbench 的『待关注』」): the strip that picks it and the tag a row's reason is written on. Which
// category a reason is in comes from the caller (app/signal-scheme.ts `useCategoryOf`); what is
// looked at is the caller's state, never the address or the browser's storage.

/** 全部's value: the strip always has one segment chosen, and 全部 is the null category. */
const ALL = 'all';

export function categoryLabel(category: AttentionCategory): string {
  return ATTENTION_CATEGORIES.find(({ id }) => id === category)!.label;
}

/**
 * The strip: 全部 and the four categories in their order, each with its square and how many wait in
 * it; one with none is greyed and cannot be pressed. The chosen segment is pressed in, as every
 * segmented strip's; pressing it again, or 全部, is all of them again. `compact` (the Workbench's
 * sidebar) leaves the categories' words out: the square and the count, the reader hearing
 * 「只看出了问题，1 个」. Too wide for its place it scrolls sideways, never wraps.
 */
export function CategoryFilter({
  counts,
  value,
  onChange,
  compact = false,
  className,
}: {
  counts: CategoryCounts;
  value: AttentionCategory | null;
  onChange: (category: AttentionCategory | null) => void;
  compact?: boolean;
  className?: string;
}) {
  return (
    <div className={cn('max-w-full overflow-x-auto [scrollbar-width:none]', className)}>
      <ToggleGroupPrimitive.Root
        type="single"
        value={value ?? ALL}
        // Radix gives '' when the chosen segment is pressed again: that, like 全部, is all of them.
        onValueChange={(next) => onChange(next === '' || next === ALL ? null : (next as AttentionCategory))}
        aria-label="按分类筛选"
        className={cn(
          'flex overflow-hidden rounded-[3px] border border-input bg-secondary',
          compact ? 'w-full' : 'w-max',
        )}
      >
        <Segment value={ALL} label="全部" count={counts.total} compact={compact} />
        {ATTENTION_CATEGORIES.map(({ id, label }) => (
          <Segment key={id} value={id} label={label} count={counts[id]} mark={categorySlot(id)} compact={compact} />
        ))}
      </ToggleGroupPrimitive.Root>
    </div>
  );
}

function Segment({
  value,
  label,
  count,
  mark,
  compact,
}: {
  value: string;
  label: string;
  count: number;
  mark?: SignalSlot;
  compact: boolean;
}) {
  const named = mark ? `只看${label}，${count} 个` : `${label}，${count} 个`;
  return (
    <ToggleGroupPrimitive.Item
      value={value}
      disabled={Boolean(mark) && count === 0}
      aria-label={named}
      className={cn(
        'group/segment flex shrink-0 items-center justify-center gap-1.5 text-[0.8125rem] font-bold whitespace-nowrap text-foreground outline-none not-first:border-l not-first:border-input',
        'transition-colors duration-150 ease-out hover:bg-card focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
        'data-[state=on]:pressed-in data-[state=on]:hover:bg-pressed',
        'disabled:text-muted-foreground disabled:opacity-70 disabled:hover:bg-transparent',
        compact ? 'h-8 min-w-0 flex-1 gap-[5px] px-1.5' : 'h-10 px-3 sm:h-7.5 sm:px-2.5',
      )}
    >
      {mark && <SignalMark slot={mark} />}
      {(!compact || !mark) && label}
      <span className="font-mono text-xs font-normal text-muted-foreground tabular group-data-[state=on]/segment:text-foreground">
        {count}
      </span>
    </ToggleGroupPrimitive.Item>
  );
}

/**
 * The reason a row waits for, on a small tag in its category's colour, its square first (the home
 * page's rows in `md`, the sidebar's cards in `sm`). Pressable when `onPress` is given: it looks at
 * that category only, and while it is looked at the tag is held down (an ink outline), pressing it
 * again being all of them. A reason the web does not know is the neutral grey and cannot be pressed.
 * The reader hears the reason, then what pressing does.
 */
export function CategoryTag({
  category,
  text,
  pressed = false,
  onPress,
  size = 'md',
  className,
}: {
  category: AttentionCategory | undefined;
  text: string;
  pressed?: boolean;
  onPress?: () => void;
  size?: 'sm' | 'md';
  className?: string;
}) {
  const paint = categoryPaint(category);
  const look = cn(
    `sig-${paint} inline-flex max-w-full min-w-0 items-center rounded-sm border border-s-edge bg-s-ground leading-none font-bold whitespace-nowrap text-s-ink`,
    size === 'sm' ? 'h-5 gap-[5px] px-1.5 text-xs' : 'h-[22px] gap-1.5 px-[7px] text-[0.8125rem]',
    className,
  );
  const content = (
    <>
      <SignalMark slot={paint} />
      <span className="min-w-0 truncate">{text}</span>
    </>
  );
  if (!onPress || !category)
    return (
      <span data-category={category ?? 'none'} className={look}>
        {content}
      </span>
    );
  return (
    <button
      type="button"
      data-category={category}
      aria-pressed={pressed}
      aria-label={`${text}，${pressed ? '看全部' : `只看${categoryLabel(category)}`}`}
      onClick={onPress}
      className={cn(
        look,
        'relative cursor-pointer outline-none transition-colors duration-150 ease-out',
        'hover:bg-[color-mix(in_oklch,var(--s-edge)_22%,var(--s-ground))] focus-visible:ring-2 focus-visible:ring-ring',
        'aria-pressed:outline-2 aria-pressed:outline-offset-1 aria-pressed:outline-s-ink aria-pressed:outline-solid',
      )}
    >
      {content}
    </button>
  );
}
