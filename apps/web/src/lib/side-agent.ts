import type { AgentSelection, Device, SaveSideAgentSettingsInput, SideAgentSettings } from './api/types.ts';
import { sameSelection } from './agent-picker.ts';
import { selectionRequest } from './claude-provider.ts';

// What the side agent that finds a session's summary runs on (M2 PRD「辅助 Agent 用什么模型」,
// kb/docs/server-api.md「会话的总结」), set under the Reporter prompt: one per user, Claude only, since
// Codex has no read-only side sessions. The prompts page belongs to no project, so the models offered
// are those of one device's directory: the side agent runs where the session it looks for ran, and
// a device without the model makes the look fail there, not the saving.

/**
 * The device whose model directory the choice is made from: the one chosen while it is still
 * listed; otherwise an online master of a project, where most sessions run; any online device;
 * an offline master; the first. None before the devices are read, or when there are none.
 */
export function directoryDevice(devices: Device[] | undefined, chosen?: string): string | undefined {
  const listed = devices?.filter((device) => !device.removed) ?? [];
  const pick =
    listed.find((device) => device.id === chosen) ??
    listed.find((device) => device.online && device.masterOf.length > 0) ??
    listed.find((device) => device.online) ??
    listed.find((device) => device.masterOf.length > 0) ??
    listed[0];
  return pick?.id;
}

/** Reporter's default (the server's REPORTER_DEFAULT): the newest Sonnet of the device it runs on, with the model's own effort. */
export const REPORTER_DEFAULT = { agent: 'claude', model: 'sonnet', effort: null } as const satisfies AgentSelection;

/** The form differs from what is saved. */
export function sideAgentEdited(saved: SideAgentSettings, draft: AgentSelection): boolean {
  return !sameSelection(saved, draft);
}

/** What 保存 sends: the choice as it is. No effort is null: the side agent runs with the model's own default. */
export function sideAgentRequest(draft: AgentSelection): SaveSideAgentSettingsInput {
  return { ...selectionRequest(draft), agent: 'claude' };
}
