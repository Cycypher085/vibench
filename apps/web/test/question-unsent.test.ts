import { expect, it } from 'vitest';
import { draftText, emptyDraft, submissionDraft } from '../src/lib/question.ts';

const questions = [{ id: 'q', question: '在哪个分支？', multiSelect: false, allowCustom: true, isBlocking: true, options: [{ label: '当前分支', description: '' }] }];

it('只读草稿保留未选中的自填文字、空白与整体想法', () => {
  const draft = emptyDraft(questions);
  draft.questions[0] = { labels: ['当前分支'], customOn: false, custom: '  留着稍后用\n' };
  draft.comment = '\n  整体想法  ';
  expect(draftText(questions, draft)).toBe('在哪个分支？\n当前分支\n  留着稍后用\n\n\n整体想法\n\n  整体想法  ');
});

it('本机无草稿时可从 Server 保留的 submission 恢复只读内容', () => {
  const draft = submissionDraft(questions, { answers: [{ question: 'q', labels: [], custom: '  master\n' }], comment: '稍后再做' });
  expect(draft).toEqual({ questions: [{ labels: [], customOn: true, custom: '  master\n' }], comment: '稍后再做' });
  expect(submissionDraft(questions, { annotations: [] })).toBeUndefined();
});
