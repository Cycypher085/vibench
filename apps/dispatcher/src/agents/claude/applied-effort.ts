// session.started.effort: the effort claude runs at. With none asked for claude picks it, from the model's default,
// the user's settings and its environment, and says it nowhere in its messages (kb/docs/claude-code-behavior.md).
// The SDK has getSettings() in its code and not in its types: anything but the expected answer is "not known".
import { answerBy, type McpStatusClock } from './mcp-status.ts';

/** How long a start waits for the answer. Measured at 1 to 3 ms; a start does not fail for want of it. */
const EFFORT_LIMIT_MS = 1_000;

/** undefined: no such method, an error, no answer in time, or an answer without an effort. */
export async function appliedEffort(query: object, clock: McpStatusClock): Promise<string | undefined> {
  const { getSettings } = query as { getSettings?: () => Promise<unknown> };
  if (typeof getSettings !== 'function') return undefined;
  const answer = await answerBy(async () => getSettings.call(query), clock.now() + EFFORT_LIMIT_MS, clock).catch(
    () => undefined,
  );
  const effort = (answer as { applied?: { effort?: unknown } | null } | null | undefined)?.applied?.effort;
  return typeof effort === 'string' && /^[a-z]{1,16}$/.test(effort) ? effort : undefined;
}
