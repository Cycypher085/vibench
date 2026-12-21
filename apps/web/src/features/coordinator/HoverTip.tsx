import { type ReactElement, type ReactNode, useState } from 'react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover.tsx';
import { Tooltip, UNDER } from '@/components/ui/tooltip.tsx';
import { useHoverOpen } from '@/components/use-hover-open.ts';

// What opens when the mouse rests on something of the Coordinator's pages: one look (coordinator.css `.tip`)
// and one place, under it with the left edges in line (`UNDER`). No `title` attributes here: the browser
// draws those its own way.

/**
 * A hint. Words alone do as a `title` would: only the mouse opens them, and they are the element's
 * description, unless `named`: its accessible name says them already. Nothing to say, no hint.
 */
export function HoverTip({
  tip,
  named,
  inButton,
  children,
}: {
  tip: ReactNode;
  named?: boolean;
  inButton?: boolean;
  children: ReactElement;
}) {
  const words = typeof tip === 'string' ? tip : null;
  return (
    <Tooltip
      content={tip}
      inButton={inButton}
      focusable={words === null}
      className="crd tip"
      aria-description={(!named && words) || undefined}
    >
      {children}
    </Tooltip>
  );
}

export function usePanelHover() {
  return useHoverOpen({ openDelay: 150 });
}

/** A panel with more to read: the mouse opens it by resting, a click keeps it open. */
export function HoverPanel({
  label,
  className,
  children,
  panel,
  hoverable = true,
}: {
  label: string;
  className: string;
  children: ReactElement;
  panel: ReactNode;
  hoverable?: boolean;
}) {
  const [trigger, setTrigger] = useState<HTMLButtonElement | null>(null);
  const hover = usePanelHover();
  return (
    <Popover open={hover.open} onOpenChange={hover.onOpenChange}>
      <PopoverTrigger
        asChild
        ref={setTrigger}
        {...hover.trigger}
        onPointerEnter={hoverable ? hover.trigger.onPointerEnter : undefined}
      >
        {children}
      </PopoverTrigger>
      {/* Within the page, whose colours it takes. */}
      <PopoverContent
        {...hover.content}
        {...UNDER}
        container={trigger?.closest<HTMLElement>('.crd')}
        aria-label={label}
        className={`tip ${className}`}
      >
        {panel}
      </PopoverContent>
    </Popover>
  );
}
