import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef } from 'react';

// Keeps a reader's place in a scrolled column while what is above it changes: older entries read in
// front, a queued bubble moving into its block, a block's reply arriving higher up. The place is the
// first marked element (`data-anchor`) in view and how far from the top it sits; after the content
// changed, the column scrolls so that element is there again. A reader at the end is left to the
// follower (use-follow-end.ts). Two changes are the reader's own: folding or unfolding every call
// (`folded`) holds what they read besides the calls, and opening one fold holds the line they pressed.

interface Place {
  key: string;
  top: number;
  atEnd: boolean;
  /** The one after it, for when the first is drawn under another key: a run of steps goes by its first step. */
  next: { key: string; top: number } | null;
  /** The first in view that is not a call (`data-call`): it is drawn alike whether the calls are folded. */
  kept: { key: string; top: number } | null;
}

export function useScrollAnchor(
  scroll: RefObject<HTMLElement | null>,
  content: unknown,
  /** Whether the follower keeps the column at its end now, also when the place was taken on its way there. */
  following: () => boolean,
  followPx = 24,
  /** Told the marked element now first in view, at the end too; null when nothing is marked. */
  onPlace?: (key: string | null) => void,
  folded = false,
): {
  /** The next change of the content leaves this element where it is. */
  pin: (element: HTMLElement) => void;
  /**
   * The page itself has just taken the column elsewhere: the reader's place is there now. The browser tells
   * the scroll a frame later, and what is drawn in between would put them back where they were.
   */
  moved: () => void;
} {
  const place = useRef<Place | null>(null);
  const pinned = useRef<{ element: HTMLElement; top: number } | null>(null);
  const wasFolded = useRef(folded);
  const capture = useRef(() => {});
  capture.current = () => {
    const element = scroll.current;
    if (!element) return;
    const { top, bottom } = element.getBoundingClientRect();
    const marks = [...element.querySelectorAll<HTMLElement>('[data-anchor]')];
    const at = marks.findIndex((marked) => marked.getBoundingClientRect().bottom > top);
    const spot = (marked: HTMLElement) => ({
      key: marked.dataset.anchor!,
      top: marked.getBoundingClientRect().top - top,
    });
    const kept = at < 0 ? undefined : marks.slice(at).find((marked) => marked.dataset.call === undefined);
    // Past the last of them (cards at the end), what grows above it still moves what is read.
    const first = at < 0 ? marks.at(-1) : marks[at];
    const next = at < 0 ? undefined : marks[at + 1];
    place.current = first
      ? {
          ...spot(first),
          atEnd: element.scrollHeight - element.scrollTop - element.clientHeight <= followPx,
          next: next ? spot(next) : null,
          kept: kept && kept.getBoundingClientRect().top < bottom ? spot(kept) : null,
        }
      : null;
    onPlace?.(at < 0 ? null : place.current!.key);
  };

  useEffect(() => {
    const element = scroll.current;
    if (!element) return;
    const keep = () => capture.current();
    // A narrower or shorter window moves things without a scroll: the place is taken anew.
    const observer = new ResizeObserver(keep);
    observer.observe(element);
    element.addEventListener('scroll', keep, { passive: true });
    return () => {
      observer.disconnect();
      element.removeEventListener('scroll', keep);
    };
  }, [scroll]);

  useLayoutEffect(() => {
    const element = scroll.current;
    const pin = pinned.current;
    pinned.current = null;
    const regrouped = wasFolded.current !== folded;
    wasFolded.current = folded;
    const held = regrouped && place.current?.kept ? { ...place.current, ...place.current.kept } : place.current;
    if (element && pin?.element.isConnected) {
      const moved = pin.element.getBoundingClientRect().top - element.getBoundingClientRect().top - pin.top;
      if (Math.abs(moved) >= 1) element.scrollTop += moved;
    } else if (element && held && !held.atEnd && !following()) {
      // What is drawn from several entries lists them (`data-holds`) and goes by its first: once it has grown at
      // its front, the one the reader was at is found among them.
      for (const spot of [held, held.next]) {
        const marked = spot && markOf(element, spot.key);
        if (!marked) continue;
        const moved = marked.getBoundingClientRect().top - element.getBoundingClientRect().top - spot.top;
        if (Math.abs(moved) >= 1) element.scrollTop += moved;
        break;
      }
    }
    capture.current();
  }, [content, folded, scroll]);

  const moved = useCallback(() => capture.current(), []);
  return {
    moved,
    pin: (element) => {
      const column = scroll.current;
      if (!column) return;
      pinned.current = { element, top: element.getBoundingClientRect().top - column.getBoundingClientRect().top };
    },
  };
}

function markOf(root: HTMLElement, key: string): HTMLElement | null {
  const escaped = CSS.escape(key);
  return (
    root.querySelector<HTMLElement>(`[data-anchor="${escaped}"]`) ??
    root.querySelector<HTMLElement>(`[data-holds~="${escaped}"]`)
  );
}
