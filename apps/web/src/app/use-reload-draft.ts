import { useEffect, useRef, useState } from 'react';
import { drafts } from './runtime.ts';

/**
 * Holds `current` ready to be written down should the page reload for a version change
 * (connection/reload-drafts.ts); after the reload the page gets it back under the same key
 * (`useHandedOverDraft`, `takeReloadDraft`). undefined: nothing worth keeping.
 */
export function useReloadDraft(key: string, current: unknown): void {
  const latest = useRef(current);
  latest.current = current;
  useEffect(() => drafts.keep(key, () => latest.current), [key]);
}

/**
 * The draft a reload handed over under `key`, for the state a component starts with: read as it
 * first renders, and no longer handed over once it is in place. `enabled` false leaves it for later.
 * Peeked while rendering and dropped only from the effect: a lazy page suspends and React throws that
 * first render away, so taking it there would lose the draft.
 */
export function useHandedOverDraft<T>(key: string, recognise: (kept: unknown) => T | undefined, enabled = true): T | undefined {
  const [kept] = useState(() => (enabled ? drafts.peek(key, recognise) : undefined));
  useEffect(() => {
    if (enabled) drafts.drop(key);
  }, [key, enabled]);
  return kept;
}

/** The draft a reload handed over under `key`, once, when `recognise` knows its shape: from an effect. */
export function takeReloadDraft<T>(key: string, recognise: (kept: unknown) => T | undefined): T | undefined {
  return drafts.take(key, recognise);
}

/** A kept message: text, exactly as written. */
export function keptText(kept: unknown): string | undefined {
  return typeof kept === 'string' ? kept : undefined;
}
