import type { JsonObject } from '@vibench/protocol';
import type { Question, RequestBody } from '../../items.ts';

/**
 * Why a request of Codex is declined. The words for each are the host's: the server's are
 * composeReply's of @vibench/prompts, whose CodexDeclined this has to match.
 */
export type CodexDeclined =
  | { kind: 'unsupported_request'; name: string }
  | { kind: 'question_format' }
  | { kind: 'secret_question' }
  | { kind: 'option_format' }
  | { kind: 'duplicate_question_id' };
/** The words a declined request is shown in the timeline with and sent to Codex with. */
export type DeclinedText = (why: CodexDeclined) => string;

/** The fields of a native question that are read. The rest stay on the request's input. */
interface NativeQuestion {
  id: string;
  question: string;
  /** Shown as Codex sent it. */
  header?: unknown;
  isOther?: unknown;
  options?: unknown[] | null;
}
interface NativeOption {
  label: string;
}

/** Only requestUserInput can be answered here; any other request carries the reason it is not supported. */
export function readRequest(name: string, input: JsonObject, declined: DeclinedText): RequestBody {
  if (name !== 'item/tool/requestUserInput') return unsupported({ kind: 'unsupported_request', name }, declined);
  const raw = input.questions;
  if (!Array.isArray(raw) || !raw.length) return unsupported({ kind: 'question_format' }, declined);
  if (raw.some(isSecretQuestion)) return unsupported({ kind: 'secret_question' }, declined);
  const questions: Question[] = [];
  for (const value of raw) {
    if (!isNativeQuestion(value)) return unsupported({ kind: 'question_format' }, declined);
    const options = value.options ?? [];
    if (!options.every(isNativeOption)) return unsupported({ kind: 'option_format' }, declined);
    questions.push({
      id: value.id,
      header: value.header as Question['header'],
      question: value.question,
      options,
      labels: options.map((option) => option.label),
      multiSelect: false,
      allowCustom: value.isOther === true || options.length === 0,
      isBlocking: input.isBlocking !== false,
    });
  }
  if (new Set(questions.map((question) => question.id)).size !== questions.length)
    return unsupported({ kind: 'duplicate_question_id' }, declined);
  return { kind: 'question', native: true, questions };
}

/** Secret answers never pass through Vibench: such a question is declined, not shown. */
export function isSecretQuestion(value: unknown): boolean {
  return isRecord(value) && Boolean(value.isSecret);
}

/** Declined with the reason Codex is told, in the host's words. */
function unsupported(why: CodexDeclined, declined: DeclinedText): RequestBody {
  return { kind: 'other', native: true, unsupportedReason: declined(why) };
}

function isNativeQuestion(value: unknown): value is NativeQuestion {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.question === 'string' &&
    (value.options == null || Array.isArray(value.options))
  );
}

function isNativeOption(value: unknown): value is NativeOption {
  return isRecord(value) && typeof value.label === 'string';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
