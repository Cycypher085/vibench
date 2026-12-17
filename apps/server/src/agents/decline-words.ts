// The words a request the sessions of @vibench/sessions do not take is declined with, for the device that
// declines it (welcome's sessionsConfig.declineWords, protocol v26). The device's side does not import
// @vibench/prompts: the sentences are composed here, the same ones the server declines with itself.
import { composeReply, type CodexDeclined } from '@vibench/prompts';
import type { DeclineWords } from '@vibench/protocol';
import { declined } from './codex/requests.ts';

export function declineWords(): DeclineWords {
  const codex = (kind: Exclude<CodexDeclined['kind'], 'unsupported_request'>) => declined({ kind });
  return {
    claude: composeReply({ kind: 'permission_denied' }),
    codex: {
      // A template: the device puts the request's name where {name} stands.
      unsupported_request: declined({ kind: 'unsupported_request', name: '{name}' }),
      question_format: codex('question_format'),
      secret_question: codex('secret_question'),
      option_format: codex('option_format'),
      duplicate_question_id: codex('duplicate_question_id'),
    },
  };
}
