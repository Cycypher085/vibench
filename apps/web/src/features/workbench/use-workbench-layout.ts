import { useEffect, useRef, useState } from 'react';
import { browserStorage, readLayout, type WorkbenchLayout, writeLayout } from '@/lib/workbench-layout.ts';

/** Dragging a seam changes the widths many times a second: they are written once it settles. */
const SAVE_DELAY_MS = 200;

/**
 * The widths and folds of the Workbench's panes, read once from this browser and written back as
 * they change. Without the storage the defaults hold and nothing is kept (lib/workbench-layout.ts).
 */
export function useWorkbenchLayout() {
  const [layout, setLayout] = useState(() => readLayout(browserStorage));
  const latest = useRef(layout);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(
    () => () => {
      // Leaving the page keeps what was last set, though its write was still waiting.
      if (timer.current !== undefined) writeLayout(browserStorage, latest.current);
      clearTimeout(timer.current);
    },
    [],
  );

  const update = (changes: Partial<WorkbenchLayout>) => {
    const next = { ...latest.current, ...changes };
    if (Object.keys(changes).every((key) => latest.current[key as keyof WorkbenchLayout] === next[key as keyof WorkbenchLayout])) return;
    latest.current = next;
    setLayout(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = undefined;
      writeLayout(browserStorage, latest.current);
    }, SAVE_DELAY_MS);
  };

  return { layout, update };
}

/** The layout and its setter, shared by everything on one page that reads or changes it. */
export type WorkbenchLayoutState = ReturnType<typeof useWorkbenchLayout>;
