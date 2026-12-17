import type { AgentId, Open } from './common.ts';
import type { ClaudeProvider } from './claude-api.ts';

// kb/docs/glossary.md lists the values of the types here: a change goes there in the same commit.
export type FollowUpKind = 'review' | 'verification';
/** Merge is manually started, but shares the account's agent defaults. */
export type AgentDefaultKind = FollowUpKind | 'merge' | 'execute';
export interface AgentSelection {
  agent: AgentId;
  /** Responses use a provider for Claude and null for Codex. Omitted Claude input means subscription. */
  provider?: Open<ClaudeProvider> | null;
  model: string;
  effort?: string | null;
}
/** null: execute uses the built-in default; the other kinds use the execution selection. */
export interface FollowUpAgentSettings {
  execute: AgentSelection | null;
  review: AgentSelection | null;
  verification: AgentSelection | null;
  merge: AgentSelection | null;
}
export interface SaveFollowUpAgentSettingsInput {
  kind: AgentDefaultKind;
  selection: (Omit<AgentSelection, 'provider'> & { provider?: ClaudeProvider | null }) | null;
}
