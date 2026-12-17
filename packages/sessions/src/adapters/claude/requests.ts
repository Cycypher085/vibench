import type { RequestBody } from '../../items.ts';
import { readQuestions, previewQuestions } from './questions.ts';
import { readPlan } from './plans.ts';

export function readRequest(name: string, input: Record<string, unknown>): RequestBody {
  if (name === 'AskUserQuestion') {
    const questions = readQuestions(input);
    return { kind: 'question', native: true, questions, ...(!questions ? { previewQuestions: previewQuestions(input) } : {}) };
  }
  if (name === 'ExitPlanMode') return { kind: 'plan', native: true, plan: readPlan(input) };
  // Everything else comes through canUseTool because the permission mode asks the user first
  // (plan mode, for a write): the user allows or denies the call.
  return { kind: 'permission', native: true };
}
