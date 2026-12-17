// Allowing a permission request on the device (issue-on-sessions.md 问题 2「请求」): every session has every
// permission (KI-101), so a session whose requests are asked about allows them itself. The format is the agent's
// own, the same the server sends for an allowed permission (apps/server/src/agents/claude/permissions.ts
// composePermission with { allow: true }): the tool runs with the input claude gave it.
import type { AgentId, JsonObject } from '@vibench/protocol';
import type { RequestData } from '../items.ts';

/** The response that allows a permission request; undefined: the agent has none (Codex asks no permissions). */
export function allowResponse(agent: AgentId, request: RequestData): JsonObject | undefined {
  if (agent !== 'claude' || request.request.kind !== 'permission') return undefined;
  return { behavior: 'allow', updatedInput: request.input as JsonObject };
}
