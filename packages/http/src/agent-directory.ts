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
  checkedAt: string | null;
  stale: boolean;
  error?: ProtocolError;
}
