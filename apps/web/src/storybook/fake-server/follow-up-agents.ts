import type { ApiClient } from '@/lib/api/client.ts';
import type { FollowUpAgentSettings, SaveFollowUpAgentSettingsInput } from '@/lib/api/types.ts';
import { isBlank } from '@/lib/forms.ts';
import { providerOf } from '@/lib/claude-provider.ts';
import { apiError, type Stage } from './stage.ts';

// What the sessions after the initial one run on by default (kb/docs/server-api.md「提示词页的接力 Agent
// 配置」): one per user and kind, 执行, Code Review, verification and merge, set under their prompts on the
// prompts page (world.followUpAgentSettings). None saved: 执行 the built-in default, the others 与执行相同
// (verification.ts followUpSelection). Saved as a whole choice, no effort saved as null; null drops it.
// Checked as the server's body: a known kind and agent, a model that is not blank. Whether a device
// has the model is checked when a session starts.

export function followUpAgentCalls(
  stage: Stage,
): Pick<ApiClient, 'getFollowUpAgentSettings' | 'saveFollowUpAgentSettings'> {
  return {
    getFollowUpAgentSettings: () => stage.answer('getFollowUpAgentSettings', () => settingsOf(stage)),
    saveFollowUpAgentSettings: (input) => {
      stage.followUpAgentWrites.push(structuredClone(input));
      return stage.answer('saveFollowUpAgentSettings', () => {
        check(input);
        const held = (stage.world.followUpAgentSettings = settingsOf(stage));
        held[input.kind] = input.selection && {
          ...input.selection,
          provider: providerOf(input.selection),
          effort: input.selection.effort ?? null,
        };
        return settingsOf(stage);
      });
    },
  };
}

/** Every kind is there, null where none is saved (a story's world may name only some). */
function settingsOf(stage: Stage): FollowUpAgentSettings {
  const settings: FollowUpAgentSettings = { execute: null, review: null, verification: null, merge: null };
  for (const kind of ['execute', 'review', 'verification', 'merge'] as const) {
    const selection = stage.world.followUpAgentSettings?.[kind];
    if (selection) settings[kind] = { ...selection, provider: providerOf(selection), effort: selection.effort ?? null };
  }
  return settings;
}

/** The server's saveFollowUpAgentSettingsBody, its first complaint in zod's words. */
function check(input: SaveFollowUpAgentSettingsInput): void {
  const selection = input.selection;
  if (selection && selection.agent !== 'claude' && selection.provider != null)
    throw apiError({ status: 400, code: 'invalid_request', message: '只有 Claude 可以选择 Provider' });
  const problem = !['execute', 'review', 'verification', 'merge'].includes(input.kind)
    ? ['Invalid option: expected one of "execute"|"review"|"verification"|"merge"', 'kind']
    : selection && !['claude', 'codex', 'agy'].includes(selection.agent)
      ? ['Invalid option: expected one of "claude"|"codex"|"agy"', 'selection.agent']
      : selection && (typeof selection.model !== 'string' || isBlank(selection.model))
        ? ['model不能为空或只有空白', 'selection.model']
        : undefined;
  if (!problem) return;
  const [message, path] = problem;
  throw apiError({ status: 400, code: 'invalid_request', message: `✖ ${message}\n  → at ${path}` });
}
