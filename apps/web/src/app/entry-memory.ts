import {
  createContext,
  createElement,
  type Dispatch,
  type ReactNode,
  type RefObject,
  type SetStateAction,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { useLocation } from 'react-router';
import { EntryMemory, type Kept, scrollStep } from '@/lib/entry-memory.ts';

// What the Issue column keeps per history entry, as `ScrollRestoration` does for the window: going
// back or forward to an entry finds the column scrolled where it was left and its folds as they were,
// while a page opened new (push) starts at the top with everything folded. Not `app/runtime.ts`'s:
// the hosted page's entry must not reach it, and this needs no network.

const STORAGE_KEY = 'vibench.entry-memory.v1';

/** Reaching for this tab's storage can itself be refused. */
function tabStorage(): Storage | undefined {
  try {
    return window.sessionStorage;
  } catch {
    return undefined;
  }
}

/** The key the browser gives the first entry of a tab: every address typed into the tab gets it, not only the first. */
const FIRST_ENTRY = 'default';

/** Whether this page was opened by an address (typed, a link), not reloaded or come back to. */
function openedAnew(): boolean {
  const [navigation] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
  return navigation?.type === 'navigate';
}

function load(): EntryMemory {
  if (typeof window === 'undefined') return new EntryMemory();
  try {
    const memory = EntryMemory.parse(tabStorage()?.getItem(STORAGE_KEY));
    // As the browser restores the scroll only for a reload or going back: a page opened anew at the same
    // address in this tab starts at the top, though what the first entry held is still there.
    if (openedAnew()) memory.forget(FIRST_ENTRY);
    return memory;
  } catch {
    return new EntryMemory();
  }
}

/** The page's one memory, read from the tab's storage once. */
export const entryMemory = load();

/** Writes the whole memory down, for a page the system takes back and loads again (iOS in the background). */
function save(): void {
  try {
    tabStorage()?.setItem(STORAGE_KEY, entryMemory.serialize());
  } catch {
    // Storage refused or full: the memory stays in this page only.
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', save);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') save();
  });
}

/** Whether the components below keep and recall anything; they do unless an `EntryMemoryOff` says not. */
const Keeping = createContext(true);

/**
 * The components inside neither read nor write the memory: a window that stays mounted across pages
 * (the dock) keeps its own state, and would overwrite the entry the same issue has on the page.
 */
export function EntryMemoryOff({ children }: { children: ReactNode }) {
  return createElement(Keeping, { value: false }, children);
}

/** `false` kept as a `boolean`, so that the setter takes `true` too. */
type Widen<T> = T extends boolean ? boolean : T extends number ? number : T extends string ? string : T;

function recall<T extends Kept>(entry: string, name: string | undefined, initial: T): Widen<T> {
  const saved = name === undefined ? undefined : entryMemory.read(entry, name);
  return (typeof saved === typeof initial ? saved : initial) as Widen<T>;
}

/**
 * `useState` whose value is kept for the history entry. `name` says what it is for (with the id of
 * what it shows, so that a new reply or another issue does not inherit it); none, or inside an
 * `EntryMemoryOff`, it is plain `useState`. Recalled when the component mounts, in the first render,
 * so the first frame is already as it was; and again when `name` changes (the same column showing
 * another issue). The entry changing under a mounted component (the address pushed) is not a
 * reason to recall: its value is written under the new entry instead.
 */
export function useEntryState<T extends Kept>(
  name: string | undefined,
  initial: T,
): [Widen<T>, Dispatch<SetStateAction<Widen<T>>>] {
  const key = useLocation().key;
  const kept = useContext(Keeping) ? name : undefined;
  const [held, setHeld] = useState(() => ({ name: kept, value: recall(key, kept, initial) }));
  let value = held.value;
  if (held.name !== kept) {
    // The name changed during this render: start from what the new name has kept.
    value = recall(key, kept, initial);
    setHeld({ name: kept, value });
  }
  useEffect(() => {
    if (kept !== undefined) entryMemory.write(key, kept, value);
  }, [key, kept, value]);
  const set = useCallback<Dispatch<SetStateAction<Widen<T>>>>(
    (next) =>
      setHeld((current) => ({
        name: current.name,
        value: typeof next === 'function' ? (next as (value: Widen<T>) => Widen<T>)(current.value) : next,
      })),
    [],
  );
  return [value, set];
}

/** What the user does that makes putting the scroll back stop: it is theirs again. */
const USER_MOVES = ['pointerdown', 'touchstart', 'wheel', 'keydown'] as const;

/** Putting the scroll back gives up after this long, when the content has not grown to where it was. */
const RESTORE_WITHIN = 1500;

/**
 * Keeps how far the container `ref` is scrolled for the history entry, and puts it back when the
 * component mounts (or `name` changes) on an entry that has one. When the content is still too
 * short for it (a file or the timeline is being read), it scrolls as far as it can and goes on as the
 * content grows, until it is there, the user touches the container, or 1.5 seconds have passed.
 * While it is putting back, the scrolling it does itself is not written down: the shortened position
 * would replace the target. Call it before anything in the same component that measures the
 * container: layout effects run in the order of declaration.
 */
export function useEntryScroll(ref: RefObject<HTMLElement | null>, name: string | undefined): void {
  const key = useLocation().key;
  const kept = useContext(Keeping) ? name : undefined;
  // The entry of this render, for the effects below, which must not run again when only it changes.
  const latestKey = useRef(key);
  // The entry the scroll was last written under.
  const placed = useRef<string>(undefined);
  const restoring = useRef(false);
  useLayoutEffect(() => {
    latestKey.current = key;
  });

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || kept === undefined) return;
    placed.current = latestKey.current;
    const saved = entryMemory.read(latestKey.current, kept);
    const target = typeof saved === 'number' ? saved : 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let observer: ResizeObserver | undefined;

    const onScroll = () => {
      if (!restoring.current) entryMemory.write(latestKey.current, kept, element.scrollTop);
    };
    const stop = () => {
      if (!restoring.current) return;
      restoring.current = false;
      clearTimeout(timer);
      observer?.disconnect();
      for (const type of USER_MOVES) element.removeEventListener(type, stop);
    };
    const step = () => {
      const { top, reached } = scrollStep(target, element.scrollHeight, element.clientHeight);
      element.scrollTop = top;
      if (reached) stop();
    };

    element.addEventListener('scroll', onScroll, { passive: true });
    if (target > 0) {
      restoring.current = true;
      step();
      if (restoring.current) {
        observer = new ResizeObserver(step);
        observer.observe(element);
        if (element.firstElementChild) observer.observe(element.firstElementChild);
        for (const type of USER_MOVES) element.addEventListener(type, stop, { passive: true });
        timer = setTimeout(stop, RESTORE_WITHIN);
      }
    } else {
      entryMemory.write(latestKey.current, kept, element.scrollTop);
    }
    return () => {
      stop();
      restoring.current = false;
      element.removeEventListener('scroll', onScroll);
    };
  }, [ref, kept]);

  // The entry changed under a column that stays (the address pushed): where it is now is what the new entry holds.
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || kept === undefined || placed.current === key) return;
    placed.current = key;
    if (!restoring.current) entryMemory.write(key, kept, element.scrollTop);
  }, [ref, key, kept]);
}
