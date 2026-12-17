import type { ClaudeProvider } from './claude-api.ts';
import type { AgentSelection } from './follow-ups.ts';

/** One saved configuration; removed presets are never returned. */
export interface AgentPreset extends AgentSelection {
  id: string;
  modelName: string;
  effort: string | null;
  usedAt: string | null;
}

export interface AgentPresetState {
  presets: AgentPreset[];
  lastUsedId: string | null;
}

export interface SaveAgentPresetInput extends Omit<AgentSelection, 'provider'> {
  provider?: ClaudeProvider | null;
  modelName: string;
  effort: string | null;
}
