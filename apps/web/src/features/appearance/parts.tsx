import { cn } from 'cn';
import { ChevronRight } from 'lucide-react';
import { type ReactNode, useId } from 'react';
import { SignalMark } from '@/components/signals.tsx';
import { SLOT_NAME } from '@/lib/appearance-page.ts';
import { HUE_LABEL, type Hue, type SignalSlot } from '@/lib/signal-scheme.ts';

// The pieces every section of the appearance page is built of: a section with its heading and
// hint, a card of ruled rows, and the button that says a slot's colour and opens the swatch sheet.

/** A group of the page: its heading (Section heading), the hint under it, then what it sets. */
export function Section({ title, hint, children }: { title: string; hint?: ReactNode; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="text-sm font-bold text-muted-foreground">
        {title}
      </h2>
      {hint && <p className="mt-0.5 mb-2.5 text-[0.8125rem] leading-relaxed text-muted-foreground">{hint}</p>}
      {!hint && <div className="mb-2" />}
      {children}
    </section>
  );
}

/** Ruled rows on a sheet of Register Paper. */
export function RowsCard({ label, children }: { label: string; children: ReactNode }) {
  return (
    <ul aria-label={label} className="rounded-lg border border-panel-edge bg-card">
      {children}
    </ul>
  );
}

/** One row of a card: its sample, its name and what it is for, the colour button at its right. */
export function Row({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <li className={cn('flex min-h-13 items-center gap-2.5 px-3.5 py-2 not-first:border-t not-first:border-rule', className)}>
      {children}
    </li>
  );
}

/**
 * A slot's colour, its square first, and 已改 when it is not its preset's: pressing it opens the
 * swatch sheet. Read aloud as「工作中的颜色：青，已改」.
 */
export function ColorButton({
  slot,
  hue,
  changed,
  onPress,
}: {
  slot: SignalSlot;
  hue: Hue;
  changed: boolean;
  onPress: () => void;
}) {
  return (
    <button
      type="button"
      data-slot-color={slot}
      aria-label={`${SLOT_NAME[slot]}的颜色：${HUE_LABEL[hue]}${changed ? '，已改' : ''}`}
      onClick={onPress}
      className="ml-auto inline-flex h-10 shrink-0 items-center gap-1.5 rounded-md border border-input bg-secondary pr-1.5 pl-2.5 text-[0.8125rem] font-bold whitespace-nowrap text-foreground transition-colors duration-150 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring active:translate-y-px"
    >
      <SignalMark slot={slot} />
      {HUE_LABEL[hue]}
      {changed && <span className="text-xs font-normal text-muted-foreground">已改</span>}
      <ChevronRight aria-hidden className="size-3.5 text-muted-foreground" />
    </button>
  );
}
