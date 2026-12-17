import { describe, expect, it } from '@vibench/test-kit';
import { omittedNote } from '@vibench/prompts';
import { cut, firstSentence, LINE_LIMIT } from '../src/composer/truncate.ts';
import { fc } from './support/property.ts';

// kb/plans/coordinator/coordinator-loop.md「测试与验证」, the third property: any text through the cut.
// Not longer than the limit: as it was. Longer: its start and its end as in the text, and the count of
// what was left out as it is. Emoji, whitespace at either end, text that looks like a template variable.

const hostile = fc.constantFrom('{{title}}', '{{ a }}', '$&', '  ', '\n', '\t', '😀', '👩‍👩‍👧', '中文', 'é');
const text = fc.oneof(
  fc.string({ unit: 'binary', maxLength: 120 }),
  fc
    .array(fc.oneof(hostile, fc.string({ unit: 'grapheme', maxLength: 6 })), { maxLength: 40 })
    .map((parts) => parts.join('')),
);

describe('cut', () => {
  it('examples: as it was up to the limit; else the first quarter, the note, the rest from the end', () => {
    expect(cut('abcdef', 6)).toBe('abcdef');
    expect(cut('abcdefghij', 8)).toBe(`ab\n${omittedNote(2)}\nefghij`);
    expect(cut('😀😀😀😀😀', 4)).toBe(`😀\n${omittedNote(1)}\n😀😀😀`);
  });

  it('any text, any limit: unchanged when it fits; otherwise start and end kept, the count right', () => {
    fc.assert(
      fc.property(text, fc.integer({ min: 0, max: 80 }), (input, limit) => {
        const points = Array.from(input);
        const out = cut(input, limit);
        if (points.length <= limit) return out === input;
        const head = Math.floor(limit / 4);
        const tail = limit - head;
        const start = points.slice(0, head).join('');
        const end = points.slice(points.length - tail).join('');
        expect(out).toBe(`${start}\n${omittedNote(points.length - limit)}\n${end}`);
        expect(out.startsWith(start)).toBe(true);
        expect(out.endsWith(end)).toBe(true);
        return true;
      }),
    );
  });
});

describe('firstSentence', () => {
  it('examples', () => {
    expect(firstSentence('  Stripe. Then more.')).toBe('Stripe.');
    expect(firstSentence('选 Stripe。之后再说')).toBe('选 Stripe。');
    expect(firstSentence('one line\nsecond')).toBe('one line');
    expect(firstSentence('v1.2 is out')).toBe('v1.2 is out');
  });

  it('any text: one line, at most the line limit, the start of the text', () => {
    fc.assert(
      fc.property(text, (input) => {
        const line = firstSentence(input);
        expect(line).not.toContain('\n');
        expect(Array.from(line).length).toBeLessThanOrEqual(LINE_LIMIT);
        const kept = line.endsWith('…') ? Array.from(line).slice(0, -1).join('') : line;
        expect(input.trimStart().startsWith(kept)).toBe(true);
        return true;
      }),
    );
  });
});
