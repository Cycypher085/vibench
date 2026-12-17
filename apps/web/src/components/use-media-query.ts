import { useCallback, useSyncExternalStore } from 'react';

/** Whether the screen matches a media query, following it as the window changes. */
export function useMediaQuery(query: string): boolean {
  const watch = useCallback(
    (changed: () => void) => {
      const list = window.matchMedia(query);
      list.addEventListener('change', changed);
      return () => list.removeEventListener('change', changed);
    },
    [query],
  );
  return useSyncExternalStore(watch, () => window.matchMedia(query).matches);
}

/** From 640px the page is a column on the enamel, below it the register reaches the screen's edges. */
export const WIDE_SCREEN = '(min-width: 640px)';

/** From here an issue's session pane stands beside its column (the Workbench, the issue page); below it, a drawer or a page. */
export const SESSION_BESIDE = '(min-width: 1024px)';
