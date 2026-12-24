import { useEffect } from 'react';
import { recorder } from './runtime.ts';

/**
 * A page says that it now draws what it read rather than a stand-in: the traffic recorder, while it is on, takes the
 * first for how long the page took to open (lib/page-timing.ts).
 */
export function useContentShown(shown: boolean): void {
  useEffect(() => {
    if (shown) recorder.contentDrawn();
  }, [shown]);
}
