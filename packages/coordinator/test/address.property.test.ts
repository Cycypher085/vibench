import { describe, expect, it } from '@vibench/test-kit';
import { addressee, mentionedName } from '../src/control/address.ts';
import { CoordinatorsError } from '../src/index.ts';
import { directWorld, NAME } from './support/direct.ts';
import { fc, runs } from './support/property.ts';

// Who the user's words are for (kb/plans/coordinator/coordinator-interactions.md「直通」, G1a): an @ at the
// very start, a Worker's name, then whitespace or the end; anything else is the Router's; a given to wins.
// Examples, then any text against the rule written out again here. And the words go as written, whoever
// they are for: the verbatim rule (packages/prompts/test/verbatim.property.test.ts) for words to a Worker.

const ARCHIVED = 'old';
/** Whitespace at the ends of the words, which stays. */
const space = fc.string({ unit: fc.constantFrom(' ', '\n', '\t', '\u3000') });

/** The rule, read off the text a character at a time: the Worker it names, or null. */
function byRule(text: string, workers: string[]): string | null {
  if (!text.startsWith('@')) return null;
  const chars = Array.from(text.slice(1));
  const end = chars.findIndex((c) => /\s/u.test(c));
  const name = (end === -1 ? chars : chars.slice(0, end)).join('');
  return workers.includes(name) ? name : null;
}

async function world() {
  const t = await directWorld();
  expect(t.w.call(t.id, 'open_worker', { name: ARCHIVED, message: 'Wait.' }).ok).toBe(true);
  expect(t.w.call(t.id, 'archive_worker', { name: ARCHIVED }).ok).toBe(true);
  const to = (text: string, given?: string) => t.w.db.transaction((tx) => addressee(tx, t.id, text, given)?.name ?? null);
  return { ...t, to };
}

describe('mentionedName and addressee', () => {
  it('examples: whitespace or the end after a valid name; punctuation, case, a later @ or none are the Router’s', async () => {
    const { to } = await world();
    expect(mentionedName('@notes look')).toBe('notes');
    expect(mentionedName('@notes')).toBe('notes');
    expect(mentionedName('@notes\u3000看一下')).toBe('notes');
    for (const text of ['@notes：看一下', '@notes, look', '@Notes look', ' @notes look', 'look @notes', '@ notes', '@', '@-x y'])
      expect(mentionedName(text)).toBeNull();
    expect(to('@notes\tlook')).toBe(NAME);
    expect(to('@old look')).toBe(ARCHIVED);
    expect(to('@nobody look')).toBeNull();
    expect(to('@nobody look', NAME)).toBe(NAME);
    expect(to('@notes look', ARCHIVED)).toBe(ARCHIVED);
    expect(() => to('look', 'nobody')).toThrow(CoordinatorsError);
  });

  it('any text: the Worker the rule names, archived or not; a given to wins over it', async () => {
    const { to } = await world();
    const head = fc.constantFrom('@notes', '@old', '@nobody', '@Notes', '@', '', 'x@notes', '@notes-2', '@no');
    const after = fc.constantFrom('', ' ', '\n', '\t', '\u3000', '\u00a0', '：', ',', '.', '-x', '_', 'é');
    fc.assert(
      fc.property(head, after, fc.string({ unit: 'grapheme' }), fc.option(fc.constantFrom(NAME, ARCHIVED)), (h, a, rest, given) => {
        const text = h + a + rest;
        expect(to(text, given ?? undefined)).toBe(given ?? byRule(text, [NAME, ARCHIVED]));
      }),
    );
    fc.assert(fc.property(fc.string({ unit: 'grapheme' }), (text) => expect(to(text)).toBe(byRule(text, [NAME, ARCHIVED]))));
  });

  it('any words to a Worker, by @name, by to or in its session, go to it and stay in the Thread as written', async () => {
    const t = await directWorld();
    let n = 0;
    await fc.assert(
      fc.asyncProperty(
        fc.tuple(space, fc.string({ unit: 'grapheme' }), fc.constantFrom('', '{{title}}', '$&', '$1', '\r\n'), space),
        fc.constantFrom('mention', 'to', 'session'),
        async (parts, how) => {
          const body = parts.join('');
          const text = how === 'mention' ? `@${NAME} ${body}` : body;
          const seq = how === 'session' ? t.sayIn(text) : t.w.coordinators.say(t.id, text, how === 'to' ? { to: NAME } : {});
          await t.w.settle();
          n += 1;
          expect(t.entry(seq).content.text).toBe(text);
          expect(t.w.inputs(t.id, t.session()).find((i) => i.inputId === t.sent(seq))!.text).toBe(text);
        },
      ),
      { numRuns: runs(40) },
    );
    expect(n).toBeGreaterThan(0);
  });
});
