import type { AgentDefaultKind } from '@vibench/http';
import { and, eq } from 'drizzle-orm';
import type { Tx } from '../../db/client.ts';
import { followUpAgentSettings } from '../../db/schema.ts';
import { executionSelection, type AgentSelection } from '../agent-selection.ts';
import type { IssueRow } from '../views.ts';

/** The newest Opus of the device the session opens on (agent-selection.ts); without xhigh, its highest effort. */
export const BUILT_IN_EXECUTION: AgentSelection = Object.freeze({ agent: 'claude', model: 'opus', effort: 'xhigh' });

/** Each layer is a complete choice; only an issue override merges with execution. */
export function followUpSelection(tx: Tx, userId: string, issue: IssueRow, kind: AgentDefaultKind): AgentSelection {
  const base = kind === 'execute' ? BUILT_IN_EXECUTION : followUpSelection(tx, userId, issue, 'execute');
  const agent = issue[`${kind}Agent`];
  const provider = issue[`${kind}Provider`];
  const model = issue[`${kind}Model`];
  const effort = issue[`${kind}Effort`];
  if (agent !== null || model !== null || effort !== null || provider !== null)
    return executionSelection(base, {
      agent: agent ?? undefined,
      model: model ?? undefined,
      effort,
      provider: provider ?? undefined,
    });
  return accountFollowUpSelection(tx, userId, kind) ?? base;
}

export function accountFollowUpSelection(tx: Tx, userId: string, kind: AgentDefaultKind): AgentSelection | undefined {
  const saved = tx
    .select()
    .from(followUpAgentSettings)
    .where(and(eq(followUpAgentSettings.userId, userId), eq(followUpAgentSettings.kind, kind)))
    .get();
  return saved
    ? {
        agent: saved.agent,
        model: saved.model,
        effort: saved.effort,
        provider: saved.agent === 'claude' ? (saved.provider ?? 'subscription') : null,
      }
    : undefined;
}
