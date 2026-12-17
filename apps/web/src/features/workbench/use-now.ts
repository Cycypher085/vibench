import { useEffect, useState } from 'react';

/** How often the waiting and running times on the Workbench move on. */
const TICK_MS = 30_000;

/** The time now, in milliseconds, moving on every 30 seconds (or `tick`) so that durations shown with it keep up. */
export function useNow(tick = TICK_MS): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), tick);
    return () => clearInterval(timer);
  }, [tick]);
  return now;
}
