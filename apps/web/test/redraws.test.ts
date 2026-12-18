import { beforeEach, expect, test } from 'vitest';
import { forgetRedraws, redrawn, redraws } from '../src/lib/redraws.ts';

beforeEach(forgetRedraws);

test('按名字记下每一次，带着是哪一个；清零之后从头记', () => {
  redrawn('ThreadPiece', 'b1');
  redrawn('ThreadPiece', 'b2');
  redrawn('Rich');
  expect(redraws('ThreadPiece')).toEqual(['b1', 'b2']);
  expect(redraws('Rich')).toEqual(['']);
  expect(redraws('Opened')).toEqual([]);
  forgetRedraws();
  expect(redraws('ThreadPiece')).toEqual([]);
});
