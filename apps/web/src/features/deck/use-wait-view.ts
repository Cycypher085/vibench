import { useEffect, useState } from 'react';
import { DECK_WAITS_KEY, keepWaitView, readWaitView, type WaitView } from '@/lib/deck-waits.ts';

/** How this browser lays out 「等你处理」; another tab's choice shows here too. */
export function useWaitView(): [WaitView, (next: WaitView) => void] {
  const [view, setView] = useState(() => readWaitView(window));
  useEffect(() => {
    const changed = (event: StorageEvent) => {
      if (event.key === DECK_WAITS_KEY || event.key === null) setView(readWaitView(window));
    };
    window.addEventListener('storage', changed);
    return () => window.removeEventListener('storage', changed);
  }, []);
  return [
    view,
    (next) => {
      setView(next);
      keepWaitView(window, next);
    },
  ];
}
