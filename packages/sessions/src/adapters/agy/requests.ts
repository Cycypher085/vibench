import type { JsonObject } from '@vibench/protocol';
import type { Question, RequestBody } from '../../items.ts';
import { object } from '../quota.ts';

const unknownForm: RequestBody = {
  kind: 'other',
  native: true,
  unsupportedReason: 'Antigravity 提问格式无法识别，已取消提问',
};

export function choicesOf(field: unknown): { title: string; const: string }[] | undefined {
  const data = object(field);
  const options = data?.type === 'string' ? data.oneOf : data?.type === 'array' ? object(data.items)?.anyOf : undefined;
  if (
    !Array.isArray(options) ||
    !options.length ||
    !options.every((o) => typeof o?.title === 'string' && o.title && typeof o.const === 'string')
  )
    return;
  if (new Set(options.map((o) => o.title)).size !== options.length) return;
  return options;
}
export function readRequest(name: string, input: JsonObject): RequestBody {
  const schema = object(input.requestedSchema);
  const fields = object(schema?.properties);
  if (name !== 'elicitation/create' || input.mode !== 'form' || schema?.type !== 'object' || !fields)
    return unknownForm;
  const questions: Question[] = [];
  for (const [id, value] of Object.entries(fields)) {
    const field = object(value);
    if (id.endsWith('_other')) {
      if (field?.type !== 'string' || !Object.hasOwn(fields, id.slice(0, -6))) return unknownForm;
      continue;
    }
    const choices = choicesOf(field);
    if (!id || typeof field?.title !== 'string' || !choices) return unknownForm;
    const labels = choices.map((o) => o.title);
    questions.push({
      id,
      question: field.title,
      labels,
      options: labels.map((label) => ({ label })),
      multiSelect: field.type === 'array',
      allowCustom: Object.hasOwn(fields, id + '_other'),
      isBlocking: true,
    });
  }
  return questions.length ? { kind: 'question', native: true, questions } : unknownForm;
}
