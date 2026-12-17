import { expect, it } from 'vitest';
import { authorName } from '@/lib/coordinator-author.ts';

it('自己写的写 Coordinator，Worker 写的带 Worker 的名字，都不说 Router', () => {
  const by = { type: 'coordinator', coordinatorId: 'c', title: '设计', worker: null, sessionId: 's' } as const;
  expect(authorName(by)).toBe('Coordinator『设计』');
  expect(authorName({ ...by, title: null })).toBe('Coordinator');
  expect(authorName({ ...by, worker: 'guide' })).toBe('Coordinator『设计』的 Worker guide');
});
