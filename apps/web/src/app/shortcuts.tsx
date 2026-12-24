import { createContext, type ReactNode, useContext, useLayoutEffect, useMemo, useRef } from 'react';
import { useStable } from '@/features/coordinator/stable.ts';
import { onApple, shortcutOf, type ShortcutKey } from '@/lib/shortcuts.ts';

// The one place that listens for the new interface's keys (kb/docs/web/home-and-projects.md「快捷键和 cmd bar」). A
// page or a layer only says what a key does while it is there, and none of them listens on its own: two would both
// answer the same press.

export const mac = onApple(navigator.platform);

/** Does the key's work. False: not mine, ask the next; nobody's, and the browser keeps the key. */
export type RunShortcut = () => boolean;

interface Shortcuts {
  /** False on the phone and in the setup guide: nothing answers, and no key is written anywhere. */
  on: boolean;
  /** Those that answer each key, the latest last. */
  held: Map<ShortcutKey, RunShortcut[]>;
}

const ShortcutContext = createContext<Shortcuts | null>(null);

/** `base`: what the keys do on every page, asked after everything a page or a layer has for them. */
export function ShortcutScope({
  on,
  base,
  children,
}: {
  on: boolean;
  base: Partial<Record<ShortcutKey, RunShortcut>>;
  children: ReactNode;
}) {
  const scope = useMemo(() => ({ on, held: new Map<ShortcutKey, RunShortcut[]>() }), [on]);
  const answers = useStable((key: ShortcutKey) =>
    [...(scope.held.get(key) ?? [])]
      .reverse()
      .concat(base[key] ?? [])
      .some((run) => run()),
  );
  // A key held down repeats: it does its work once, and the browser gets no more of it than of the first press.
  const taken = useRef(new Set<ShortcutKey>());
  useLayoutEffect(() => {
    if (!on) return;
    const press = (event: KeyboardEvent) => {
      const key = shortcutOf(event, mac);
      if (!key) return;
      if (!event.repeat) {
        taken.current.delete(key);
        if (answers(key)) taken.current.add(key);
      }
      if (taken.current.has(key)) event.preventDefault();
    };
    // Before the page's own keys: an input that takes every press would keep these too.
    window.addEventListener('keydown', press, true);
    return () => window.removeEventListener('keydown', press, true);
  }, [on, answers]);
  return <ShortcutContext value={scope}>{children}</ShortcutContext>;
}

/** What `key` does while this is on the page and `on`. The latest to say so is asked first. */
export function useShortcut(key: ShortcutKey, run: RunShortcut, on = true): void {
  const scope = useContext(ShortcutContext);
  const latest = useStable(run);
  useLayoutEffect(() => {
    if (!scope || !on) return;
    const { held } = scope;
    held.set(key, [...(held.get(key) ?? []), latest]);
    return () =>
      void held.set(
        key,
        (held.get(key) ?? []).filter((each) => each !== latest),
      );
  }, [scope, key, latest, on]);
}

/** Whether the keys work here, and so whether to write them beside what they open. */
export const useShortcutsOn = () => useContext(ShortcutContext)?.on === true;

/** Whether a dialog is open over `node`: a key pressed there is not for the page under it. */
export const underDialog = (node: Element | null) => !node || node.closest('[aria-hidden="true"]') !== null;
