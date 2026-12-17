import { useQueryClient } from '@tanstack/react-query';
import { type RefObject, useEffect, useState } from 'react';
import { sync } from '@/app/runtime.ts';
import { queryKeys } from '@/lib/query-keys.ts';
import { oldestItemId, type Timeline } from '@/lib/timeline.ts';

/**
 * An entry of a session the session pane is asked to find, from an event of the issue's activity
 * or a tick of a turn's strip.
 * `nonce` is new on every ask, so that asking for the same entry again finds it again.
 */
export interface Seek {
  sessionId: string;
  itemId: number;
  nonce: number;
}

/** How finding it goes: older entries being read, not there, or a read that failed. */
export type SeekState =
  | { phase: 'idle' }
  | { phase: 'reading' }
  | { phase: 'missing' }
  | { phase: 'failed'; error: unknown };

/** How long a found entry stays lit. */
const LIT_MS = 1500;
/** At most this many pages of older entries are read to find one; past that it counts as not there. */
const MAX_PAGES = 100;
/** Frames to wait for a found entry to be drawn. */
const MAX_FRAMES = 120;

/**
 * Finds the asked-for entry of this pane's session: reads older pages while the session has them
 * and the entry is older than the oldest one held, has the pane open the turn it is folded in
 * (`reveal`), then scrolls the pane's container (not the page) to it, lets go of the end the pane
 * follows, and lights the entry for a moment. It gives up, and says so, when the entry is not in
 * the session, after a bounded number of pages, or when a page makes no progress. A failed read can
 * be tried again. Another ask, another session or the pane going away stops it where it is.
 */
export function useLocate({
  sessionId,
  seek,
  loaded,
  scroll,
  content,
  hold,
  onDone,
  reveal,
}: {
  sessionId: string;
  seek: Seek | undefined;
  loaded: boolean;
  scroll: RefObject<HTMLElement | null>;
  content: RefObject<HTMLElement | null>;
  hold: () => void;
  /** The ask is settled (found or not there): it is not asked again when the pane opens again. */
  onDone: (nonce: number) => void;
  /** The entry is held: the pane draws it (opens the turn it is folded in) before it is looked for. */
  reveal?: (itemId: number) => void;
}) {
  const queryClient = useQueryClient();
  const [state, setState] = useState<SeekState>({ phase: 'idle' });
  const [lit, setLit] = useState<{ itemId: number; nonce: number }>();
  const [attempt, setAttempt] = useState(0);
  const mine = seek?.sessionId === sessionId ? seek : undefined;
  const nonce = mine?.nonce;
  const itemId = mine?.itemId;

  useEffect(() => {
    if (nonce === undefined || itemId === undefined || !loaded) return;
    let cancelled = false;
    const held = () => queryClient.getQueryData<Timeline>(queryKeys.timeline(sessionId));
    const settle = (found: { itemId: number; nonce: number } | undefined) => {
      setState(found ? { phase: 'idle' } : { phase: 'missing' });
      if (found) setLit(found);
      onDone(nonce);
    };
    // Let go of the end the pane follows first: a new entry or a change of size meanwhile would pull
    // the pane back to its end.
    hold();
    setState({ phase: 'idle' });
    void (async () => {
      for (let page = 0; ; page++) {
        const timeline = held();
        if (!timeline) return;
        if (timeline.items.some((item) => item.id === itemId)) break;
        const oldest = oldestItemId(timeline);
        if (!timeline.hasOlder || oldest === undefined || oldest < itemId || page >= MAX_PAGES)
          return settle(undefined);
        setState({ phase: 'reading' });
        try {
          await sync.loadOlder(sessionId);
        } catch (error) {
          if (!cancelled) setState({ phase: 'failed', error });
          return;
        }
        if (cancelled) return;
        // A page that brought nothing older would be asked for again and again.
        if (oldestItemId(held() ?? timeline) === oldest) return settle(undefined);
      }
      if (reveal) {
        reveal(itemId);
        // Drawn opened, not as the folded card shows it.
        await new Promise((resolve) => requestAnimationFrame(resolve));
        if (cancelled) return;
      }
      const element = await drawn(scroll, itemId, () => cancelled);
      if (cancelled) return;
      if (!element || !scroll.current) return settle(undefined);
      hold();
      center(scroll.current, element);
      settle({ itemId, nonce });
    })();
    return () => {
      cancelled = true;
    };
    // onDone, hold and reveal are the pane's own, the same ask needs no new run when they change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nonce, itemId, loaded, attempt, sessionId, queryClient]);

  // Lit for a moment. Prose above it may still be drawn late and push it down: until the user
  // moves the pane, it is kept in view meanwhile.
  useEffect(() => {
    if (!lit) return;
    const element = scroll.current;
    const grown = content.current;
    let moved = false;
    const stop = () => {
      moved = true;
    };
    const inputs = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;
    for (const input of inputs) element?.addEventListener(input, stop, { passive: true });
    const observer = new ResizeObserver(() => {
      const target = element && find(element, lit.itemId);
      if (!moved && target) center(element, target);
    });
    if (grown) observer.observe(grown);
    const timer = setTimeout(() => setLit(undefined), LIT_MS);
    return () => {
      clearTimeout(timer);
      observer.disconnect();
      for (const input of inputs) element?.removeEventListener(input, stop);
    };
  }, [lit, scroll, content]);

  return {
    state,
    /** The entry lit right now. */
    lit: lit?.itemId,
    retry: () => setAttempt((value) => value + 1),
    dismiss: () => {
      setState({ phase: 'idle' });
      if (nonce !== undefined) onDone(nonce);
    },
  };
}

function find(container: HTMLElement, itemId: number): HTMLElement | null {
  return container.querySelector<HTMLElement>(`[data-item-id="${itemId}"]`);
}

/** The entry once it is drawn, or null when it never is (or the ask was dropped). */
function drawn(
  scroll: RefObject<HTMLElement | null>,
  itemId: number,
  cancelled: () => boolean,
): Promise<HTMLElement | null> {
  return new Promise((resolve) => {
    let frames = 0;
    const look = () => {
      if (cancelled()) return resolve(null);
      const element = scroll.current && find(scroll.current, itemId);
      if (element || frames++ >= MAX_FRAMES) resolve(element ?? null);
      else requestAnimationFrame(look);
    };
    look();
  });
}

/**
 * Scrolls the container, and only it, so that the element stands in its middle (its top, when taller).
 * Not `scrollIntoView`: it scrolls the ancestors too, overflow-hidden ones included.
 */
function center(container: HTMLElement, element: HTMLElement) {
  const box = container.getBoundingClientRect();
  const rect = element.getBoundingClientRect();
  const top = rect.top - box.top + container.scrollTop;
  container.scrollTop = Math.max(0, top - Math.max(0, (container.clientHeight - rect.height) / 2));
}
