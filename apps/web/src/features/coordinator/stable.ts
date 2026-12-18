import { replaceEqualDeep } from '@tanstack/react-query';
import { useCallback, useInsertionEffect, useRef } from 'react';

// What keeps the props of the Thread's blocks the same from one render to the next, so that a block whose
// content did not change is skipped (kb/plans/2026-12-18-coordinator-page-render-cost.md, apps/web/AGENTS.md).

/**
 * A function of the same identity for the component's life that calls the latest `fn` given: for a callback
 * handed down to the blocks, which then need not be drawn again when only the closure changed. For events
 * and effects; not to be called while rendering.
 */
export function useStable<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  const latest = useRef(fn);
  useInsertionEffect(() => {
    latest.current = fn;
  });
  return useCallback((...args: A) => latest.current(...args), []);
}

const NOTHING = () => undefined;

/** `useStable` for a callback that may be missing, where whether it is there changes what is drawn. */
export function useStableOptional<A extends unknown[], R>(fn: ((...args: A) => R) | undefined) {
  const stable = useStable<A, R | undefined>(fn ?? NOTHING);
  return fn ? (stable as (...args: A) => R) : undefined;
}

/**
 * `value`, with every part equal to the one given last time replaced by that earlier object (plain objects and
 * arrays, compared deeply; TanStack Query's structural sharing). A Thread drawn anew after a new entry keeps
 * the objects of the blocks that did not change, and those blocks are skipped.
 */
export function useKept<T>(value: T): T {
  const held = useRef(value);
  const kept = replaceEqualDeep(held.current, value);
  useInsertionEffect(() => {
    held.current = kept;
  });
  return kept;
}
