import { it, expect } from '@vibench/test-kit';
import { readFileSync } from 'node:fs';
import { fc } from './support/property.ts';
import { parse, check, merge } from '../src/components/overview-text.ts';
const tasks = Array.from({ length: 32 }, (_, i) => ({ n: i + 1, title: 'Title' + (i + 1) }));
function inspect(lines: string, n = 32) {
  const all = tasks.slice(0, n);
  return check(parse(lines, all), all);
}
const groups = (s: string, n = 32) => inspect(s, n).lines.map((l) => l.rows.flatMap((r) => r.tasks));
it('reads the anonymized tree including fragments, nested notes and work without tasks', () => {
  expect(groups(readFileSync(new URL('./fixtures/overview-tree.txt', import.meta.url), 'utf8'))).toEqual([
    [2, 21, 22, 24, 25, 26, 29, 31, 28, 32],
    [1, 11, 23, 16, 27],
    [5, 13, 14, 12, 15],
    [17],
    [30],
    [9, 18, 19, 20],
    [3, 10, 7, 8, 4, 6],
    [],
    [],
  ]);
});
it('accepts fences, overall indentation, headings, lists, icons, variants, ranges and unindented task rows', () => {
  const s = [
    '~~~',
    '  All',
    '    - Alpha: now',
    '\t\t1. [x] ✅ **[t1]**、T 2,T-3 Ｔ４ Task 5',
    '        T6–8 T9~T11',
    '    Beta',
    '    T7 T12-T14',
    '~~~',
  ].join('\n');
  expect(groups(s)).toEqual([
    [1, 2, 3, 4, 5, 6, 8, 9, 10, 11],
    [7, 12, 13, 14],
  ]);
  expect(groups(' # Alpha\n T1\n # Beta\n  T2')).toEqual([[1], [2]]);
  const line = inspect('A\n T1 Title1: check T2\n     more\n     T3\n T99: unknown\n #128 issue').lines[0]!;
  expect(line.rows.map((r) => r.text)).toEqual(['check T2 more', '', 'T99: unknown', '#128 issue']);
  expect(line.rows.flatMap((r) => r.tasks)).toEqual([1, 3]);
  expect(groups('A\n T1 note · T3 x\nB\n T2 note · T3 y')).toEqual([[1], [2]]);
});
it('checks exact row numbers, moves corrections and bounds huge ranges', () => {
  expect(inspect('A\n T1: Title1 — wait for T2').lines[0]!.rows[0]!.text).toBe('wait for T2');
  const c = inspect('A\n T1 T2\nB\n T2\n T99', 3);
  expect(c.duplicates).toEqual([{ n: 2, first: { line: 2, name: 'A' }, second: { line: 4, name: 'B' } }]);
  expect(c.unknown).toEqual([{ n: 99, line: 5 }]);
  expect(c.unplaced).toEqual([3]);
  expect(merge(c.lines, inspect('B\n T2 T3', 3).lines).map((l) => l.rows.flatMap((r) => r.tasks))).toEqual([
    [1],
    [2, 3],
  ]);
  expect(groups('A\n T1-T999999999', 3)).toEqual([[1, 2, 3]]);
});
it('preserves partitions under noise and checks every omission and duplicate against source positions', () => {
  fc.assert(
    fc.property(
      fc.array(fc.integer({ min: 1, max: 8 }), { minLength: 1, maxLength: 25 }),
      fc.constantFrom('   ', '\t', '       '),
      fc.constantFrom('✅ ', '- ', '1. ', '[x] '),
      fc.string({ unit: 'binary' }),
      (ns, indent, bullet, random) => {
        const s = ns.map((n, i) => 'L' + i + '\n' + indent + bullet + 'T' + n).join('\n');
        const c = inspect(s, 8);
        expect(c.unplaced).toEqual(
          tasks
            .slice(0, 8)
            .map((t) => t.n)
            .filter((n) => !ns.includes(n)),
        );
        expect([...new Set(c.duplicates.map((d) => d.n))].sort()).toEqual(
          [...new Set(ns.filter((n, i) => ns.indexOf(n) !== i))].sort(),
        );
        for (const d of c.duplicates)
          for (const p of [d.first, d.second]) expect(s.split('\n')[p.line - 1]).toContain('T' + d.n);
        expect(c.lines.map((l) => l.rows.flatMap((r) => r.tasks))).toEqual(
          ns.map((n, i) => (ns.indexOf(n) === i ? [n] : [])),
        );
        for (const v of [c, inspect(random, 8), inspect(s + '\n' + random, 8)])
          expect([...v.lines.flatMap((l) => l.rows.flatMap((r) => r.tasks)), ...v.unplaced].sort()).toEqual([
            1, 2, 3, 4, 5, 6, 7, 8,
          ]);
      },
    ),
    { seed: 4023, numRuns: 250 },
  );
});
