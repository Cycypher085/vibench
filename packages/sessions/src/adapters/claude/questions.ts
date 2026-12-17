import type { Question } from '../../items.ts';
type Json = Record<string, unknown>;
/**
 * The questions of an AskUserQuestion input, or undefined when the input has another shape than
 * the one this module knows how to answer: choice questions with a text and labelled options.
 * Questions of the extended format (kind) are not supported.
 */
export function readQuestions(input: Json): Question[] | undefined {
  if (!Array.isArray(input.questions) || input.questions.length === 0) return undefined;
  const questions = input.questions.map(readQuestion);
  if (!questions.every((question) => question !== undefined)) return undefined;
  // Answers are keyed by the text of the question.
  if (new Set(questions.map((question) => question.question)).size !== questions.length) return undefined;
  return questions;
}

function readQuestion(value: unknown, index: number): Question | undefined {
  if (!isObject(value) || typeof value.question !== 'string' || value.question === '' || 'kind' in value) return undefined;
  if (value.header !== undefined && typeof value.header !== 'string') return undefined;
  if (value.multiSelect !== undefined && typeof value.multiSelect !== 'boolean') return undefined;
  if (!Array.isArray(value.options) || value.options.length === 0) return undefined;
  const options = value.options.map(readOption);
  if (!options.every(option => option !== undefined)) return undefined;
  const labels = options.map(option => option.label);
  if (new Set(labels).size !== labels.length) return undefined;
  return { id: String(index), question: value.question, header: value.header as string | undefined,
    multiSelect: value.multiSelect === true, labels, options, allowCustom: true, isBlocking: true };
}

function readOption(value: unknown): Question['options'][number] | undefined {
  if (!isObject(value) || typeof value.label !== 'string' || value.label === '') return undefined;
  if (value.description !== undefined && typeof value.description !== 'string') return undefined;
  return { label: value.label, ...(typeof value.description === 'string' ? { description: value.description } : {}) };
}

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Read-only parts of unfamiliar native questions; never used to encode answers. */
export function previewQuestions(input: Record<string, unknown>) {
  if (!Array.isArray(input.questions)) return [];
  return input.questions.filter(isObject).map(question => ({
    question: typeof question.question === 'string' ? question.question : '',
    multiSelect: question.multiSelect === true,
    options: Array.isArray(question.options) ? question.options.filter(isObject).map(option => ({
      label: typeof option.label === 'string' ? option.label : '',
      ...(typeof option.description === 'string' ? { description: option.description } : {}),
    })) : [],
  }));
}
