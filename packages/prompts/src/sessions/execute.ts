import { executionValues } from '../blocks/execution.ts';
import type { IssueFacts } from '../blocks/facts.ts';
import { EXECUTE_PROMPT_DEFAULT } from '../defaults/execute.ts';
import { renderPrompt } from '../render.ts';
import type { Message } from './message.ts';

// The first message of the session that executes a version of the plan (blocks/execution.ts): the
// execute prompt with the plan, and the sentence pointing at the transcript of the session that wrote
// it only when that can be read where the execution runs.

export interface ExecuteInput {
  kind: 'execute';
  issue: Pick<IssueFacts, 'id' | 'number' | 'title'>;
  /** The version's content, exactly as submitted. */
  plan: string;
  /** The transcript of the session that submitted the version; null when there is none or it is on another device. */
  transcriptPath: string | null;
  /** The user's execute prompt; the default without one. */
  template?: string;
}

export function composeExecute(input: ExecuteInput): Message {
  const text = renderPrompt(input.template ?? EXECUTE_PROMPT_DEFAULT, executionValues(input.issue, input.plan, input.transcriptPath));
  return { text, images: [], origin: 'execute' };
}
