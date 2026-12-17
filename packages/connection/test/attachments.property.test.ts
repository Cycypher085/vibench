import { describe, expect, it } from '@vibench/test-kit';
import { fc } from './support/property.ts';
import {
  ATTACHMENT_NAME_MAX_BYTES,
  ATTACHMENT_NAME_MAX_CHARS,
  attachmentName,
  attachmentPlaceholder,
  findPlaceholders,
  isAttachmentName,
  uniqueAttachmentName,
} from '../src/attachments.ts';

// Property tests: the rules attachments.ts states about every file name, tried on generated names
// instead of the ones we thought of. The examples are in attachments.test.ts.

const utf8 = (value: string) => new TextEncoder().encode(value).length;
const chars = (value: string) => Array.from(value).length;

/** The characters the rules are about, so that long runs of them come up. */
const tricky = fc.constantFrom(
  '.',
  ' ',
  '\t',
  '\n',
  '/',
  '\\',
  '[',
  ']',
  '|',
  '!',
  '-',
  '2',
  'a',
  '设',
  '😀',
  '　',
  '\u0000',
);
/** A short head, one character repeated past the limits, a tail: the cut lands inside the run. */
const padded = fc
  .tuple(
    fc.constantFrom('', '.', '..', 'a'),
    fc.constantFrom(' ', '\u3000', '.', 'a', '😀', '-'),
    fc.integer({ min: 0, max: 300 }),
    fc.constantFrom('', 'x', '.', '.png'),
  )
  .map(([head, fill, count, tail]) => head + fill.repeat(count) + tail);
/** A file name as a user's device gives it: any text, or the tricky characters, long enough to be cut. */
const rawName = fc.oneof(
  { weight: 1, arbitrary: fc.string({ unit: 'binary', maxLength: 300 }) },
  { weight: 1, arbitrary: fc.array(tricky, { maxLength: 300 }).map((parts) => parts.join('')) },
  { weight: 2, arbitrary: padded },
);
const text = fc.oneof(
  fc.string({ unit: 'binary', maxLength: 60 }),
  fc.array(tricky, { maxLength: 60 }).map((parts) => parts.join('')),
);

describe('attachmentName 的性质', () => {
  it('再规整一次不变', () => {
    fc.assert(
      fc.property(rawName, (raw) => {
        const name = attachmentName(raw);
        expect(attachmentName(name)).toBe(name);
        expect(isAttachmentName(name)).toBe(true);
      }),
    );
  });

  it('结果在字符和字节上限以内，能当路径的最后一段', () => {
    fc.assert(
      fc.property(rawName, (raw) => {
        const name = attachmentName(raw);
        expect(chars(name)).toBeLessThanOrEqual(ATTACHMENT_NAME_MAX_CHARS);
        expect(utf8(name)).toBeLessThanOrEqual(ATTACHMENT_NAME_MAX_BYTES);
        expect(name).not.toMatch(/[/\\[\]|\u0000-\u001f\u007f]/);
        expect(['', '.', '..']).not.toContain(name);
        expect(name).toBe(name.trim());
      }),
    );
  });
});

describe('占位符的性质', () => {
  it('规整过的名字写成占位符，放在任何文字中间都找得回来', () => {
    fc.assert(
      fc.property(rawName, text, text, (raw, before, after) => {
        const name = attachmentName(raw);
        const placeholder = attachmentPlaceholder(name);
        const found = findPlaceholders(before + placeholder + after, [name]);
        expect(found).toContainEqual({ name, start: before.length, end: before.length + placeholder.length });
      }),
    );
  });

  it('找到的每一处都正好是那个名字的占位符，互不重叠', () => {
    fc.assert(
      fc.property(
        fc.array(rawName, { minLength: 1, maxLength: 3 }),
        fc.array(text, { maxLength: 6 }),
        (raws, pieces) => {
          const names = raws.map(attachmentName);
          const body = pieces
            .map((piece, index) => piece + attachmentPlaceholder(names[index % names.length]!))
            .join('');
          let from = 0;
          for (const placeholder of findPlaceholders(body, names)) {
            expect(placeholder.start).toBeGreaterThanOrEqual(from);
            expect(body.slice(placeholder.start, placeholder.end)).toBe(attachmentPlaceholder(placeholder.name));
            expect(names).toContain(placeholder.name);
            from = placeholder.end;
          }
        },
      ),
    );
  });
});

describe('uniqueAttachmentName 的性质', () => {
  it('结果不在已用的名字里，仍是规整过的名字；没重名时不变', () => {
    fc.assert(
      fc.property(rawName, fc.integer({ min: 0, max: 12 }), (raw, clashes) => {
        const name = attachmentName(raw);
        // The names a run of pastes of the same file takes, one after another.
        const taken: string[] = [];
        for (let n = 0; n < clashes; n++) taken.push(uniqueAttachmentName(name, taken));
        const unique = uniqueAttachmentName(name, taken);
        expect(taken).not.toContain(unique);
        expect(isAttachmentName(unique)).toBe(true);
        if (clashes === 0) expect(unique).toBe(name);
      }),
    );
  });
});
