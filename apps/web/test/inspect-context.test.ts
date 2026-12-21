import { expect, it } from 'vitest';
import { foldRanges, adjacent, rawFields, fieldHits, direction } from '../src/lib/inspect-context.ts';

it('keeps a retried input in the input direction', () => expect(direction('retry')).toEqual(direction('input')));

it('can locate identifiers in the retained fields without counting the preview or message twice', () => {
  const row = {
    sid: 's',
    key: 'e1-0',
    source: 'native',
    kind: 'call',
    toolId: 'call_A',
    tool: 'read',
    text: 'T9',
    turn: 1,
    at: '',
    length: 2,
    preview: 'call_A',
  } as const;
  const [at] = fieldHits(row, 'call_A');
  expect(fieldHits(row, 'call_A')).toHaveLength(1);
  expect(rawFields(row).slice(at, at! + 6)).toBe('call_A');
  expect(fieldHits(row, 'T9')).toEqual([]);
});
it('folds sections and nested data without dropping line numbers', () => {
  expect([...foldRanges(['## Title', 'line', '## End', '{', '  "key": [', '    1', '  ]', '}'])]).toEqual(
    expect.arrayContaining([
      [0, 1],
      [2, 7],
      [3, 7],
      [4, 6],
    ]),
  );
});
it('moves between visible calls even when returns arrive in reverse order', () => {
  const rows = [
    { kind: 'call', key: '41', pair: '44' },
    { kind: 'call', key: '42', pair: '43' },
    { kind: 'result', key: '43', pair: '42' },
    { kind: 'result', key: '44', pair: '41' },
  ];
  expect(adjacent(rows, rows[2]!).prev).toEqual(rows[0]);
  expect(adjacent(rows, rows[2]!).next).toBeUndefined();
});
