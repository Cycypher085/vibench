import type { ContextUsageObservation, ContextUsagePatch } from './items.ts';

// A session's context usage (kb/plans/2026-10-26-issue-column-redesign/session-context-usage.md): what the agent's
// events say about its context, kept as raw token counts. views.ts works out the percent.

/**
 * previous with what one event says merged in, at the event's time. A Claude result's windows give
 * the window of the stored model: its own key, else the key whose canonicalModel it is
 * (claude-opus-5-5 for claude-opus-5-5[1m]), else the window stays. A compaction or /clear leaves
 * the window and the model. previous itself when nothing changes, so that nothing is written.
 */
export function mergeContextUsage(
  previous: ContextUsageObservation | null,
  patch: ContextUsagePatch | undefined,
  at: string,
): ContextUsageObservation | null {
  if (!patch) return previous;
  const usedTokens = patch.usedTokens !== undefined ? patch.usedTokens : (previous?.usedTokens ?? null);
  const model = patch.model ?? previous?.model ?? null;
  const windowTokens = windowOf(model, patch) ?? patch.windowTokens ?? previous?.windowTokens ?? null;
  const cacheTtlMinutes = patch.cacheTtlMinutes ?? previous?.cacheTtlMinutes ?? null;
  const estimated = patch.estimated ?? previous?.estimated ?? false;
  const unchanged =
    cacheTtlMinutes === (previous?.cacheTtlMinutes ?? null) && estimated === (previous?.estimated ?? false) &&
    usedTokens === (previous?.usedTokens ?? null) &&
    windowTokens === (previous?.windowTokens ?? null) &&
    model === (previous?.model ?? null);
  return unchanged ? previous : { usedTokens, windowTokens, model, at, cacheTtlMinutes, ...(estimated ? {estimated} : {}) };
}

function windowOf(model: string | null, patch: ContextUsagePatch): number | undefined {
  if (!patch.windows || model === null) return undefined;
  const found = patch.windows[model] ?? Object.values(patch.windows).find((entry) => entry.canonicalModel === model);
  return found?.contextWindow;
}
