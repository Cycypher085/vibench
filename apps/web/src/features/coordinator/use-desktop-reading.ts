import { type RefObject, useEffect, useRef } from 'react';
import { userClock } from '@/app/runtime.ts';
import type { ThreadEntry } from '@/lib/coordinator-thread.ts';
import { watchPresence } from '@/lib/user-presence.ts';
import { type ReadMark, useRechecks, useThreadRead } from './use-thread-read.ts';

/**
 * The desktop layout reports reading only while the user is there (lib/user-presence.ts): a work page left
 * open on a screen nobody looks at must not take the phone's waiting replies away. Coming back, and each
 * click or key press (it may have closed a menu over the Thread), asks for another look. A failed report is
 * sent again only once the user comes back: every key press would otherwise send it once more.
 */
export function useDesktopReading(
  scroll: RefObject<HTMLElement | null>,
  mark: ReadMark | undefined,
  entries: readonly ThreadEntry[],
): void {
  const { recheck, fire } = useRechecks();
  const again = useRechecks();
  const watcher = useRef<{ present: () => boolean } | null>(null);
  const active = !!mark;
  useEffect(() => {
    if (!active) return;
    const watch = watchPresence(
      { now: () => userClock.now(), focused: () => userClock.focused(), page: document, win: window },
      { back: again.fire, acted: fire },
    );
    watcher.current = watch;
    return () => {
      watch.stop();
      watcher.current = null;
    };
  }, [active, fire, again.fire]);
  useThreadRead(scroll, mark, entries, {
    allowed: () => watcher.current?.present() ?? false,
    recheck,
    retry: again.recheck,
  });
}
