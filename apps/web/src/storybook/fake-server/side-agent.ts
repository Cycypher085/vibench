import type { ApiClient } from '@/lib/api/client.ts';
import type { SaveSideAgentSettingsInput, SideAgentSettings } from '@/lib/api/types.ts';
import { isBlank } from '@/lib/forms.ts';
import { REPORTER_DEFAULT } from '@/lib/side-agent.ts';
import { apiError, type Stage } from './stage.ts';

// What Reporter runs on (kb/docs/server-api.md「会话的总结」, Side Agent 的
// 设置): one per user, the server's default until the user saves their own (world.sideAgentSettings).
// Checked as the server's strict body: Claude only, a model that is not blank, no other field; kept
// as written, no effort saved as null. Whether a device has the model is not checked: looking for a
// summary checks it, and the pretend server does not play that.

/** The server's REPORTER_DEFAULT (apps/server/src/domain/prompts.ts): the newest Sonnet, with the model's own effort. */
const SIDE_AGENT_DEFAULT: SideAgentSettings = { ...REPORTER_DEFAULT, provider: 'subscription' };

export function sideAgentCalls(stage: Stage): Pick<ApiClient, 'getSideAgentSettings' | 'saveSideAgentSettings'> {
  return {
    getSideAgentSettings: () => stage.answer('getSideAgentSettings', () => settingsOf(stage)),
    saveSideAgentSettings: (input) => {
      stage.sideAgentWrites.push(structuredClone(input));
      return stage.answer('saveSideAgentSettings', () => {
        check(input);
        stage.world.sideAgentSettings = {
          agent: 'claude',
          provider: input.provider ?? 'subscription',
          model: input.model,
          effort: input.effort ?? null,
        };
        return settingsOf(stage);
      });
    },
  };
}

function settingsOf(stage: Stage): SideAgentSettings {
  return {
    ...SIDE_AGENT_DEFAULT,
    ...stage.world.sideAgentSettings,
    provider: stage.world.sideAgentSettings?.provider ?? 'subscription',
  };
}

/** The server's saveSideAgentSettingsBody, its first complaint in zod's words. */
function check(input: SaveSideAgentSettingsInput): void {
  const extra = Object.keys(input).filter((key) => !['agent', 'model', 'effort', 'provider'].includes(key));
  const problem =
    input.agent !== 'claude'
      ? ['Invalid input: expected "claude"', 'agent']
      : typeof input.model !== 'string' || isBlank(input.model)
        ? ['model不能为空或只有空白', 'model']
        : extra.length
          ? [`Unrecognized key: "${extra[0]}"`, '']
          : undefined;
  if (!problem) return;
  const [message, path] = problem;
  throw apiError({
    status: 400,
    code: 'invalid_request',
    message: path ? `✖ ${message}\n  → at ${path}` : `✖ ${message}`,
  });
}
