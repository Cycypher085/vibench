import { expect, it } from '@vibench/test-kit';
import { mergeOutcome } from '../src/domain/merge-result.ts';
const since = '2026-11-09T00:00:00.000Z';
const clean = { integrated: true, dirty: 0, checkedAt: since };
it.each([
  [null, clean, { end: 'done' }],
  ['pass', clean, { end: 'done' }],
  [null, { ...clean, dirty: null }, { end: 'done' }],
  ['fail', null, { attention: 'merge_verification_failed' }],
  ['fail', clean, { attention: 'merge_verification_failed' }],
  ['needs_user', clean, { attention: 'merge_needs_user' }],
  ['needs_user', null, { attention: 'merge_incomplete' }],
  [null, null, { attention: 'merge_incomplete' }],
  ['pass', { ...clean, checkedAt: '2000-01-01' }, { attention: 'merge_incomplete' }],
  [null, { ...clean, integrated: false }, { attention: 'merge_incomplete' }],
  [null, { ...clean, integrated: null }, { attention: 'merge_incomplete' }],
  [null, { ...clean, dirty: 1 }, { attention: 'merge_incomplete' }],
] as const)('settles %s with %j', (verdict, observation, result) => {
  expect(mergeOutcome(verdict, observation, since)).toEqual(result);
});
