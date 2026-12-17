import { expect, it } from '@vibench/test-kit';
import { foldText } from '../src/index.ts';
import { fc } from './support/property.ts';

const brief = { maxBytes: 1000, maxLines: 20, headBytes: 200, tailBytes: 600, tailLines: 10 };
const bubble = { maxBytes: 2048, maxLines: 40, headBytes: 240, tailBytes: 900, tailLines: 15 };
const bytes = (s: string) => new TextEncoder().encode(s).length;

it('folds only beyond the byte or line limit', () => {
  const exact = '文'.repeat(327) + '\n'.repeat(19);
  expect(foldText(exact, brief)).toBeNull();
  expect(foldText(exact + 'x', brief)).not.toBeNull();
  expect(foldText('a\n'.repeat(20), brief)).not.toBeNull();
});

it('retains disjoint original lines and a suffix, counting missing code points including whitespace', () => {
  const token = fc.constantFrom('中', '👩🏽‍💻', 'e\u0301', '…', 'a', '。', ' ', '\n');
  fc.assert(
    fc.property(fc.array(token, { minLength: 20, maxLength: 80 }), (tokens) => {
      const text = tokens.join('').repeat(60) + '  ';
      for (const limits of [brief, bubble]) {
        const { head, tail, omitted } = foldText(text, limits)!;
        const start = text.trimEnd().length - tail.length;
        expect(text.slice(start).trimEnd()).toBe(tail);
        expect(bytes(tail)).toBeLessThanOrEqual(limits.tailBytes);
        expect(tail.split('\n').length).toBeLessThanOrEqual(limits.tailLines);
        expect(bytes(head)).toBeLessThanOrEqual(limits.headBytes);
        const lines = text
          .slice(0, start)
          .split('\n')
          .filter((s) => s.trim())
          .slice(0, 2);
        expect(lines.join('\n').startsWith(head)).toBe(true);
        expect(omitted).toBe([...text].length - [...head].length - [...tail].length);
      }
    }),
  );
});
