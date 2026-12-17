import { type KeyboardEvent, type ReactNode, useState } from 'react';
import { Popover, PopoverAnchor, PopoverContent } from './ui/popover';

/** What marks a dead link in the page: a press on one says why, and opens nothing under it. */
export const DEAD_LINK_ATTRIBUTE = 'data-dead-link';

/**
 * A link Vibench cannot open (a path of the repository the text came from, `isLocalHref`): its
 * words as they were written, not looking like a link, under a dotted line. Why it does not open
 * (`hint`) shows on hover, and in a popover on a press or Enter. A press that ends a selection (the
 * plan's words are selected to annotate them) says nothing. It is a span and keeps its children as
 * they are: the text can be selected from its middle, and annotation offsets do not move.
 */
export function DeadLink({ hint, children }: { hint: string; children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const keys = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    setOpen(true);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      {/* An anchor, not a trigger: the annotation library cancels the clicks in the plan, which a trigger gives way to. */}
      <PopoverAnchor asChild>
        <span
          {...{ [DEAD_LINK_ATTRIBUTE]: '' }}
          role="button"
          tabIndex={0}
          aria-haspopup="dialog"
          aria-expanded={open}
          title={hint}
          onClick={() => document.getSelection()?.isCollapsed !== false && setOpen(true)}
          onKeyDown={keys}
          className="cursor-help rounded-xs underline decoration-muted-foreground/60 decoration-dotted underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {children}
        </span>
      </PopoverAnchor>
      <PopoverContent
        align="start"
        onOpenAutoFocus={(event) => event.preventDefault()}
        className="w-auto max-w-[min(20rem,calc(100vw-2rem))] px-3 py-2 text-[0.8125rem] leading-relaxed"
      >
        {hint}
      </PopoverContent>
    </Popover>
  );
}
