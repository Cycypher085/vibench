// Q2: in Bun 1.4.2, does a passing toMatchObject with an asymmetric matcher change the object it checked?
// Found in packages/coordinator/test/work-reads.test.ts: after
//   expect(record).toMatchObject({ text: expect.stringContaining('…') })
// record.text was no longer a string. Run: bun test q2/to-match-object.test.ts (and vitest for the control)
import { expect, test } from 'vitest';

test('toMatchObject with stringContaining leaves the received object alone', () => {
  const record = { ok: true, text: 'abc characters omitted xyz' };
  expect(record).toMatchObject({ text: expect.stringContaining('characters omitted') });
  expect(typeof record.text).toBe('string');
});

test('toMatchObject with a nested asymmetric matcher', () => {
  const record = { a: { b: 'hello world' } };
  expect(record).toMatchObject({ a: { b: expect.stringContaining('world') } });
  expect(typeof record.a.b).toBe('string');
});

test('toEqual with an asymmetric matcher', () => {
  const record = { text: 'hello world' };
  expect(record).toEqual({ text: expect.stringContaining('world') });
  expect(typeof record.text).toBe('string');
});
