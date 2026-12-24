import { createContext, type RefObject, useContext, useEffect, useLayoutEffect } from 'react';
import { useStable } from '@/features/coordinator/stable.ts';

/** What the frame around every page of the new interface (PageShell.tsx) holds for them. */
export interface PageShellHandle {
  /** 新建 Coordinator over the page; closed, the focus goes back to `opener`. */
  start: (opener: HTMLElement | null) => void;
  /** Closes what stands over the page, one by one. */
  layers: Set<() => void>;
  /** Where the user writes to a Coordinator. */
  writing: Writing;
}

interface Writing {
  /** The Coordinator gone to in order to write to it, until its page is there. */
  to: string | null;
  /** Puts the cursor in the input of the work page that is there. */
  here: (() => void) | null;
}

export const PageShellContext = createContext<PageShellHandle | null>(null);

export function useStartDialog(): PageShellHandle['start'] {
  const shell = useContext(PageShellContext);
  return (opener) => shell?.start(opener);
}

/**
 * For a dialog of a page, while it is open: going somewhere from the command bar over it closes it too. Without
 * this it would stay over the place gone to, where that is on the same page.
 */
export function useClosedByJump(close: () => void, on = true): void {
  const layers = useContext(PageShellContext)?.layers;
  const latest = useStable(close);
  useLayoutEffect(() => {
    if (!layers || !on) return;
    layers.add(latest);
    return () => void layers.delete(latest);
  }, [layers, latest, on]);
}

/** For a work page: come to in order to write (⌘L), it has the cursor in its input, behind what is written there. */
export function useWrittenTo(id: string, field: RefObject<HTMLTextAreaElement | null>): void {
  const writing = useContext(PageShellContext)?.writing;
  useEffect(() => {
    if (!writing) return;
    const write = () => {
      // Ended, it has no input.
      const input = field.current;
      input?.focus({ preventScroll: true });
      input?.setSelectionRange(input.value.length, input.value.length);
    };
    if (writing.to === id) write();
    writing.to = null;
    writing.here = write;
    return () => {
      if (writing.here === write) writing.here = null;
    };
  }, [writing, id, field]);
}
