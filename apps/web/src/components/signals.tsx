import { cn } from 'cn';
import { TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import type { LampTone, SignalPaint } from '@/lib/signal-scheme.ts';

// The lamps, plates and boxes of the signal panel (panel.tsx passes them on). Nothing here reads the
// app's runtime, the server or the router, so the hosted shell (src/hosted/) can use them too.

export type { LampTone };

const LAMP_TONE: Record<LampTone, string> = {
  work: 'sig-work bg-s-lamp border-[color-mix(in_oklch,var(--s-lamp),black_28%)] dark:shadow-[0_0_7px_1px_color-mix(in_oklch,var(--s-lamp)_55%,transparent)]',
  ask: 'sig-ask bg-s-lamp border-[color-mix(in_oklch,var(--s-lamp),black_25%)] dark:shadow-[0_0_7px_1px_color-mix(in_oklch,var(--s-lamp)_55%,transparent)]',
  done: 'sig-done bg-s-lamp border-[color-mix(in_oklch,var(--s-lamp),black_25%)] dark:shadow-[0_0_7px_1px_color-mix(in_oklch,var(--s-lamp)_50%,transparent)]',
  fault: 'sig-fault bg-s-lamp border-[color-mix(in_oklch,var(--s-lamp),black_25%)] dark:shadow-[0_0_7px_1px_color-mix(in_oklch,var(--s-lamp)_55%,transparent)]',
  // An issue that waits on you, lit in its reason's category: the same lamp as the others, the category's colour.
  'cat-fault': 'sig-cat-fault bg-s-lamp border-[color-mix(in_oklch,var(--s-lamp),black_25%)] dark:shadow-[0_0_7px_1px_color-mix(in_oklch,var(--s-lamp)_55%,transparent)]',
  'cat-decide': 'sig-cat-decide bg-s-lamp border-[color-mix(in_oklch,var(--s-lamp),black_25%)] dark:shadow-[0_0_7px_1px_color-mix(in_oklch,var(--s-lamp)_55%,transparent)]',
  'cat-stopped': 'sig-cat-stopped bg-s-lamp border-[color-mix(in_oklch,var(--s-lamp),black_25%)] dark:shadow-[0_0_7px_1px_color-mix(in_oklch,var(--s-lamp)_55%,transparent)]',
  'cat-wrapup': 'sig-cat-wrapup bg-s-lamp border-[color-mix(in_oklch,var(--s-lamp),black_25%)] dark:shadow-[0_0_7px_1px_color-mix(in_oklch,var(--s-lamp)_50%,transparent)]',
  idle: 'bg-lamp-white border-track dark:shadow-[0_0_6px_0_color-mix(in_oklch,var(--lamp-white)_40%,transparent)]',
  off: 'bg-lamp-off border-[color-mix(in_oklch,var(--lamp-off),black_18%)] shadow-[inset_0_1px_2px_oklch(0_0_0/0.25)]',
};

const LAMP_SIZE = { sm: 'size-2.5', md: 'size-3.5', lg: 'size-4.5' } as const;

/** A lit lamp in the swatch sheet: the colour its container sets (--s-lamp), no slot of its own, no glow by night. */
const SWATCH_LAMP = 'bg-s-lamp border-[color-mix(in_oklch,var(--s-lamp),black_25%)]';

/**
 * An indication lamp. `label` is what a screen reader says instead; `data-lamp` is what it says (stories read it).
 * `swatch` (the appearance page's swatch sheet only): lit in the colour of its container's --s-*, whatever its tone's slot is painted in.
 */
export function Lamp({
  tone,
  size = 'md',
  breathe = false,
  swatch = false,
  label,
  className,
}: {
  tone: LampTone;
  size?: keyof typeof LAMP_SIZE;
  breathe?: boolean;
  swatch?: boolean;
  label?: string;
  className?: string;
}) {
  return (
    <span
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      data-lamp={tone}
      className={cn(
        'inline-block shrink-0 rounded-full border transition-[background-color,box-shadow,border-color] duration-200',
        LAMP_SIZE[size],
        swatch && tone !== 'idle' && tone !== 'off' ? SWATCH_LAMP : LAMP_TONE[tone],
        breathe && 'lamp-breathe',
        className,
      )}
    />
  );
}

export type MarkShape = 'fill' | 'dashed' | 'ring' | 'check' | 'cross';

const MARK_FILL = 'bg-s-lamp border border-[color-mix(in_oklch,var(--s-lamp),black_25%)]';
const MARK_SHAPE: Record<MarkShape, string> = {
  fill: MARK_FILL,
  dashed: 'border-[1.5px] border-dashed border-s-lamp bg-transparent',
  ring: 'border-[1.5px] border-s-lamp bg-transparent',
  check: MARK_FILL,
  cross: MARK_FILL,
};
// Drawn here rather than from lucide: the marks are tiny and the hosted shell has them too.
const MARK_PATH: Partial<Record<MarkShape, string>> = { check: 'M2.2 5.3l1.9 1.9 3.8-4.2', cross: 'M3 3l4 4M7 3l-4 4' };

/**
 * A square mark in a slot's colour: a category of 待你处理, a workflow state. Square because it is
 * not a lamp (The Round Means Signal Rule). `label` is what a screen reader says; without one it is
 * left out, the words beside it saying the same. `swatch` (the swatch sheet only): in the colour of
 * its container's --s-*, not its slot's.
 */
export function SignalMark({
  slot,
  shape = 'fill',
  swatch = false,
  label,
  className,
}: {
  slot: SignalPaint;
  shape?: MarkShape;
  swatch?: boolean;
  label?: string;
  className?: string;
}) {
  const path = MARK_PATH[shape];
  return (
    <span
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      data-signal-mark={slot}
      className={cn(
        !swatch && `sig-${slot}`,
        'inline-flex size-2.5 shrink-0 items-center justify-center rounded-sm',
        MARK_SHAPE[shape],
        className,
      )}
    >
      {path && (
        <svg viewBox="0 0 10 10" className="size-2 fill-none stroke-card stroke-[1.8] [stroke-linecap:round]">
          <path d={path} />
        </svg>
      )}
    </span>
  );
}

export type PlateTone = 'ink' | 'red' | 'amber' | 'faint' | 'empty' | 'unknown';

const PLATE_TONE: Record<PlateTone, string> = {
  // A state in force: paper, ink lettering, an ink rim. No plate is filled black (The Black Is Rationed Rule).
  ink: 'bg-card text-foreground ring-1 ring-inset ring-foreground/60',
  red: 'bg-danger-fill text-white',
  // Fixed, not a signal: a device or a worktree that needs seeing to, under dark letters.
  amber: 'bg-plate-amber text-[oklch(0.26_0.05_70)]',
  // Inactive, default, void or offline: no face, faded lettering, a thin rim, one step back from ink.
  faint: 'bg-transparent font-semibold text-muted-foreground ring-1 ring-inset ring-input',
  empty: 'border border-dashed border-foreground/60 bg-transparent text-foreground',
  unknown: 'border border-dashed border-muted-foreground bg-transparent text-muted-foreground',
};

/** A state on a label plate (DESIGN.md「Components」`Plate`); `data-plate` says which tone. */
export function Plate({
  tone = 'ink',
  children,
  className,
}: {
  tone?: PlateTone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      data-plate={tone}
      className={cn(
        'inline-flex h-6 shrink-0 items-center rounded-sm px-2 text-xs leading-none font-bold tracking-[0.08em] whitespace-nowrap',
        PLATE_TONE[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

/** A fault: a red lamp, what went wrong, and the raw text exactly as it came. */
export function FaultBox({
  title,
  code,
  detail,
  children,
  className,
}: {
  title: ReactNode;
  code?: string;
  detail?: string | null;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <section
      role="alert"
      className={cn(
        'rounded-lg border border-[color-mix(in_oklch,var(--danger)_45%,transparent)] bg-danger-ground p-3 text-danger-ink',
        className,
      )}
    >
      {/* Titles from the dispatcher may carry a long path with nowhere to break: break it anywhere. */}
      <div className="flex items-start gap-2">
        <Lamp tone="fault" className="mt-[0.3125rem]" />
        <span className="min-w-0 flex-1 font-bold wrap-anywhere">{title}</span>
        {code && <code className="shrink-0 pt-1 text-xs opacity-80">{code}</code>}
      </div>
      {detail && (
        <pre className="mt-2 max-h-60 overflow-auto font-mono text-[0.8125rem] leading-relaxed break-words whitespace-pre-wrap">
          {detail}
        </pre>
      )}
      {children && <div className="mt-3 flex flex-wrap gap-2">{children}</div>}
    </section>
  );
}

/** Something the user should know that is not a fault. */
export function CautionBox({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        'flex gap-2 rounded-lg border border-[color-mix(in_oklch,var(--hand)_55%,transparent)] bg-caution-ground p-3 text-sm leading-relaxed text-caution-ink',
        className,
      )}
    >
      {/* Not a lamp: lamps only ever show the state of a session or a device. */}
      <TriangleAlert className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
