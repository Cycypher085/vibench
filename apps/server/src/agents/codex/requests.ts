// Reading Codex's native requests moved to @vibench/sessions (kb/plans/coordinator/adapter-move.md); the
// words a request is declined with stay here, with @vibench/prompts.
import type { JsonObject } from '@vibench/protocol';
import { composeReply } from '@vibench/prompts';
import { type CodexDeclined, readRequest as readNativeRequest } from '@vibench/sessions/codex';
import type { RequestBody } from '../interface.ts';

/** Declined with the reason Codex is told (@vibench/prompts). */
export function declined(why: CodexDeclined): string {
  return composeReply({ kind: 'declined', agent: 'codex', why });
}

/** Only requestUserInput can be answered here; any other request carries the reason it is not supported. */
export function readRequest(name: string, input: JsonObject): RequestBody {
  return readNativeRequest(name, input, declined);
}
