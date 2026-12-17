import { expect, it } from 'vitest';
import { answerInput, cardView, emptyDraft, toggleOption } from '../src/lib/question.ts';
import type { RequestItem } from '../src/lib/api/types.ts';

it('renders and answers normalized questions with opaque IDs, without native tool input', () => {
  const item = { kind: 'request', requestId: 'req', toolName: 'a-native-name', input: {}, state: 'pending', request: { kind: 'question', native: true, questions: [{ id: 'color-id', question: '颜色？', options: [{ label: '蓝' }], multiSelect: false, allowCustom: true, isBlocking: true }] } } as RequestItem;
  const view = cardView(item);
  expect(view.kind).toBe('form');
  if (view.kind !== 'form') throw new Error('expected form');
  const draft = toggleOption(emptyDraft(view.questions), view.questions, 0, '蓝');
  expect(answerInput(view.questions, draft)).toEqual({ answers: [{ question: 'color-id', labels: ['蓝'] }] });
});
