import type { ClaudeProvider } from './claude-api.ts';
import type { AgentId, Open, ProtocolError } from './common.ts';

export interface AgentModel {
  id: string;
  displayName: string;
  isDefault: boolean;
  efforts: string[];
  defaultEffort?: string;
}

/** An entry in GET /api/devices/:id/agents. */
export interface AgentEntry {
  canRunCoordinator: boolean;
  agent: AgentId;
  provider: Open<ClaudeProvider> | null;
  capabilities: { planMode: boolean; questions: boolean; side: boolean };
  inspection: {
    agent: AgentId;
    installed: boolean;
    authenticated: boolean;
    version?: string;
    account?: { label: string; plan?: string } | null;
    models: AgentModel[];
    error?: ProtocolError;
  } | null;
  /** What a name without a version names here now: { opus: 'claude-opus-5-6', sonnet: 'claude-sonnet-5-6' }. Claude only. */
  latest?: Record<string, string>;
  checkedAt: string | null;
  stale: boolean;
  error?: ProtocolError;
}

/** An entry in GET /api/devices/:id/agents/versions: one for each Agent, installed or not. */
export interface AgentVersion {
  agent: AgentId;
  /** null: not installed, or never answered since the Server started. */
  current: string | null;
  /** The newest version its installer publishes. null: not known, error says why. */
  latest: string | null;
  /** When current and latest were asked; null before the first answer. */
  checkedAt: string | null;
  /**
   * Why the latest version is not known, or why the device was not asked now: offline, paused, no answer.
   * agent_update_unsupported: the command line is inside an app, which updates it; it cannot be updated from here.
   */
  error?: ProtocolError;
  /** The sessions of this Agent with a process running on the device, from its last sample. */
  sessions: number;
  update: AgentUpdateState;
}

export type AgentUpdateState =
  | { state: 'idle' }
  | { state: 'running'; startedAt: string }
  /**
   * output is the end of what the update command printed, empty when it said nothing or never ran. error.code tells a
   * failed command (agent_update_failed) from an outcome the Server does not know (dispatcher_disconnected,
   * command_timeout): the update may still finish on the device then. agent_update_unsupported: nothing was run.
   */
  | { state: 'failed'; at: string; output: string; error: ProtocolError };

export interface AgentVersionsResponse {
  versions: AgentVersion[];
}

/** POST /api/devices/:id/agents/:agent/update, 202: the update runs on; GET .../agents/versions says how it goes. */
export interface AgentUpdateResponse {
  version: AgentVersion;
}
