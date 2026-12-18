// How many times a component's body ran, by its name and a key of what it drew, for the tests that hold
// the Coordinator's work page to redrawing only what changed (test/coordinator-redraw.test.tsx). React's
// Profiler counts commits of a subtree, not how often one component ran. Not kept in a production build.

const held = new Map<string, string[]>();

/** One run of `name`'s body; `key` says which one when there are many (a block's key). */
export function redrawn(name: string, key = ''): void {
  if (import.meta.env.PROD) return;
  const runs = held.get(name);
  if (runs) runs.push(key);
  else held.set(name, [key]);
}

/** The keys of `name`'s runs since the last `forgetRedraws`, in order. */
export function redraws(name: string): readonly string[] {
  return held.get(name) ?? [];
}

export function forgetRedraws(): void {
  held.clear();
}
