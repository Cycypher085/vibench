// The first message of the session that executes a plan, as @vibench/prompts composes it with the
// execute prompt (kb/docs/server-api.md "审阅 plan"): the checks compare what the agent received
// with it. The reason a plan is denied with is the package's too (composeReply).
import { composeLaunch } from '@vibench/prompts';

/** What an execute prompt of the user's own may show besides the plan; the default shows none of it. */
export interface ExecutionFacts {
  issue?: { id: string; number: number | null; title: string };
  /** The account's execute prompt; the default without one. */
  template?: string;
}

/**
 * The first message of the session that executes a plan. With the default prompt it is what the
 * terminal of Claude Code 2.1.283 sends for "Yes, clear context and bypass permissions".
 * transcript is the planning session's record.
 */
export function executionPrompt(plan: string, transcript: string | undefined, facts: ExecutionFacts = {}): string {
  const issue = facts.issue ?? { id: '', number: null, title: '' };
  const template = facts.template === undefined ? {} : { template: facts.template };
  return composeLaunch({ message: { kind: 'execute', issue, plan, transcriptPath: transcript ?? null, ...template } }).text;
}
