import { type ReactElement, type ReactNode, useEffect, useRef, useState } from 'react';
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from '@/components/ui/popover.tsx';
import { isTabbing, Tooltip, UNDER } from '@/components/ui/tooltip.tsx';
import { useHoverOpen } from '@/components/use-hover-open.ts';
import { useStable } from './stable.ts';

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

/** A panel with one action. The name (sometimes part of a row button) keeps its own click. */
export function HoverAction({
  label,
  children,
  panel,
}: {
  label: string;
  children: ReactElement;
  panel: (close: () => void) => ReactNode;
}) {
  const anchor = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const hover = usePanelHover();
  const change = useStable(hover.onOpenChange);
  const button = () => anchor.current?.closest('button');
  useEffect(() => {
    const trigger = button();
    if (!trigger) return;
    const focus = () => isTabbing() && change(true);
    const blur = (event: FocusEvent) => {
      if (!content.current?.contains(event.relatedTarget as Node | null)) change(false);
    };
    // The panel is portalled outside the row. Make its action the next Tab stop.
    const tab = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || event.shiftKey) return;
      const action = content.current?.matches('[data-state="open"]') && content.current.querySelector('button');
      if (!action) return;
      event.preventDefault();
      action.focus();
    };
    trigger.addEventListener('focus', focus);
    trigger.addEventListener('blur', blur);
    trigger.addEventListener('keydown', tab);
    return () => {
      trigger.removeEventListener('focus', focus);
      trigger.removeEventListener('blur', blur);
      trigger.removeEventListener('keydown', tab);
    };
  }, [change]);
  return (
    <Popover open={hover.open} onOpenChange={change}>
      <PopoverAnchor
        asChild
        ref={anchor}
        onPointerEnter={hover.trigger.onPointerEnter}
        onPointerLeave={hover.trigger.onPointerLeave}
        onClick={() => change(false)}
      >
        {children}
      </PopoverAnchor>
      <PopoverContent
        ref={content}
        {...hover.content}
        {...UNDER}
        container={anchor.current?.closest<HTMLElement>('.crd')}
        aria-label={label}
        className="tip worker-facts"
        onClick={(event) => event.stopPropagation()}
        onFocusOutside={(event) => {
          // Native Tab can deliver the anchor's focusin after the panel is already mounted.
          if (event.target === button()) event.preventDefault();
        }}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onEscapeKeyDown={() => {
          if (content.current?.contains(document.activeElement)) button()?.focus();
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Tab') return;
          if (event.shiftKey) event.preventDefault();
          button()?.focus();
        }}
      >
        {panel(() => change(false))}
      </PopoverContent>
    </Popover>
  );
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
