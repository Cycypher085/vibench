import type { JsonObject } from '@vibench/protocol';
import type { RequestData } from '../../items.ts';
import { isSecretQuestion } from './requests.ts';

/**
 * Codex takes each kind of request back in its own way. Only some of them carry the reason: a secret
 * question gets no answers, an approval and an elicitation are cancelled, the rest get an RPC error.
 */
export function codexDecline({ toolName, input }: Pick<RequestData, 'toolName' | 'input'>, reason: string): JsonObject {
  if (toolName === 'item/tool/requestUserInput') {
    const questions = input.questions;
    if (Array.isArray(questions) && questions.some(isSecretQuestion)) return { answers: {} };
    return { $error: { code: -32602, message: reason } };
  }
  if (toolName === 'item/commandExecution/requestApproval' || toolName === 'item/fileChange/requestApproval')
    return { decision: 'cancel' };
  if (toolName === 'mcpServer/elicitation/request') return { action: 'cancel', content: null, _meta: null };
  return { $error: { code: -32601, message: reason } };
}
