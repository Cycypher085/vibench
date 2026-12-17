import { expect, it } from '@vibench/test-kit';
import { dispatcherMessageSchema } from '../src/index.ts';

it('reports protection independently of any session and preserves the raw reason', () => {
  const message = { kind: 'claude.guard', guard: { state: 'halted', reason: ' pause\n', changedAt: '2026-10-16T10:00:00.000Z' } };
  expect(dispatcherMessageSchema.parse(message)).toEqual(message);
});
