import { eq } from 'drizzle-orm';
import { describe, expect, it } from '@vibench/test-kit';
import { asItems } from '@vibench/sessions';
import type { AcceptancePage, PageItem } from '../src/index.ts';
import { textWidth } from '../src/files/acceptance-page.ts';
import { crdArtifacts, crdWorkerSessions } from '../src/schema.ts';
import { pageMarks } from '../src/workers/page-marks.ts';
import { item } from './support/pages.ts';
import { fc } from './support/property.ts';
import { CWD, reviewWorld } from './support/reviews.ts';

// Whatever is not sure gets no mark (point 11 of kb/plans/2026-12-21-worker-questions-and-artifact-loop/
// verification-evidence.md), for any page and any calls in its Worker's session, read by the sessions package itself.
// The rule is written again here from what a user would say of it: looked at is any picture opened since, but
// the page's others, or any before when it was copied; found is any line of it.

const at = (minute: number) => new Date(Date.parse('2026-12-01T10:00:00.000Z') + minute * 60_000).toISOString();
const NAMES = ['a.png', 'b.png', 'c.png'];
const LINES = ['保存成功，稍后会同步', 'Checked 12 files', '这句话是编的，谁也没见过', '短', '}'];
/** What a tool printed, never with the third line. */
const COPY = 'cp shots/*.png .';
const PRINTED = ['> 保存成功，稍后\n会同步 <', '✓ Checked 12 files in 3s', '短', '{}', 'nothing'];

const text = fc.uniqueArray(fc.constantFrom(...LINES), { minLength: 1, maxLength: 3 }).map((lines) => lines.join('\n'));
const page: fc.Arbitrary<AcceptancePage> = fc
  .record({ pictures: fc.shuffledSubarray(NAMES), texts: fc.array(text, { maxLength: 3 }), paired: fc.boolean() })
  .map(({ pictures, texts, paired }) => {
    const shown = [...pictures.map((image) => ({ image })), ...texts.map((words) => ({ text: words }))];
    const items: PageItem[] = [];
    for (let n = 0; n < shown.length; n += paired ? 2 : 1)
      items.push(
        item(`C${items.length + 1}`, 'done', paired && shown[n + 1] ? { before: shown[n], now: shown[n + 1]! } : { now: shown[n]! }),
      );
    return { format: 1, summary: 's', items };
  });
const call = fc.oneof(
  { weight: 6, arbitrary: fc.record({ name: fc.constant('Read'), path: fc.constantFrom(...NAMES.map((name) => CWD + name), ...NAMES.map((name) => CWD + name), '/tmp/sheet.png', '/tmp/notes.md'), result: fc.constant('[image]'), state: fc.constantFrom('done', 'done', 'done', 'error'), minute: fc.nat(9) }) },
  { weight: 5, arbitrary: fc.record({ name: fc.constant('Bash'), path: fc.constant(COPY), result: fc.constant('nothing'), state: fc.constant('done'), minute: fc.nat(9) }) },
  { weight: 6, arbitrary: fc.record({ name: fc.constantFrom('Bash', 'Bash', 'Write'), path: fc.constant('x'), result: fc.constantFrom(...PRINTED), state: fc.constant('done'), minute: fc.nat(9) }) },
);
const story = fc.record({
  page,
  calls: fc.array(call, { maxLength: 8 }),
  changed: fc.tuple(fc.nat(9), fc.nat(9), fc.nat(9)),
  doubt: fc.constantFrom('none', 'none', 'none', 'none', 'agent', 'unread', 'cut'),
});
type Story = typeof story extends fc.Arbitrary<infer T> ? T : never;

describe('marks on any page', () => {
  it('only what nobody saw, and nothing at all when a record is missing or another Agent did a part', async () => {
    const t = await reviewWorld();
    const { db, host } = t.w;
    const sessionId = t.session();
    await t.submit('notes.md');
    const kept = db.select().from(crdArtifacts).get()!;
    const seen = { pictures: 0, texts: 0, clear: 0, silent: 0, copied: 0 };
    const check = ({ page, calls, changed, doubt }: Story) => {
      db.delete(asItems).run();
      db.delete(crdWorkerSessions).where(eq(crdWorkerSessions.sessionId, 'as_lost')).run();
      const all = [
        ...calls.map((each) => ({ ...each, truncated: false })),
        ...(doubt === 'agent' ? [{ name: 'Agent', path: 'x', result: 'ok', state: 'done', minute: 0, truncated: false }] : []),
        ...(doubt === 'cut' ? [{ name: 'Bash', path: 'x', result: 'the first part', state: 'done', minute: 0, truncated: true }] : []),
      ];
      for (const [n, { name, path, result, state, minute, truncated }] of all.entries())
        db.insert(asItems)
          .values({
            sessionId,
            kind: 'tool_call',
            toolUseId: `c${n}`,
            data: { kind: 'tool_call', toolUseId: `c${n}`, name, summary: '', state: state as 'done' },
            detail: { input: name === 'Read' ? { file_path: path } : { command: path }, result: { text: result, truncated } },
            createdAt: at(minute),
            updatedAt: at(minute),
          })
          .run();
      if (doubt === 'unread') {
        const session = db.select().from(crdWorkerSessions).where(eq(crdWorkerSessions.sessionId, sessionId)).get()!;
        db.insert(crdWorkerSessions).values({ ...session, n: 99, sessionId: 'as_lost' }).run();
      }
      const changedAt = Object.fromEntries(NAMES.map((name, n) => [name, at(changed[n]!)]));
      const row = { ...kept, page, path: CWD + 'result.acceptance.json', pageChecks: { changedAt, unmatched: null } };
      const marks = pageMarks(host, db, row);
      if (doubt === 'agent' || doubt === 'unread') {
        expect(marks).toEqual([]);
        seen.silent++;
        return;
      }
      const own = page.items.flatMap(({ before, now }) => [before, now].flatMap((it) => (it && 'image' in it ? [CWD + it.image] : [])));
      const expected = page.items.flatMap(({ id, before, now }) =>
        (['before', 'now'] as const).flatMap((side) => {
          const shown = { before, now }[side];
          if (!shown) return [];
          if ('image' in shown) {
            const changed = changedAt[shown.image]!;
            const copied = calls.some(({ path, minute }) => path === COPY && at(minute) === changed);
            const looked = calls.some(
              ({ name, path, state, minute }) =>
                name === 'Read' &&
                path.endsWith('.png') &&
                state === 'done' &&
                (at(minute) < changed ? copied : path === CWD + shown.image || !own.includes(path)),
            );
            if (looked && copied) seen.copied++;
            return looked ? [] : [{ item: id, side, kind: 'image' }];
          }
          const found = calls.some(
            ({ name, result }) =>
              name === 'Bash' &&
              ((shown.text.includes(LINES[0]!) && result === PRINTED[0]) ||
                (shown.text.includes(LINES[1]!) && result === PRINTED[1]) ||
                (shown.text.split('\n').includes('短') && result === '短')),
          );
          const sure = textWidth(shown.text.replace(/\s+/g, ' ')) >= 12 && doubt !== 'cut';
          return found || !sure ? [] : [{ item: id, side, kind: 'text' }];
        }),
      );
      expect(marks).toEqual(expected as typeof marks);
      seen.pictures += marks.filter(({ kind }) => kind === 'image').length;
      seen.texts += marks.filter(({ kind }) => kind === 'text').length;
      if (page.items.length && !marks.length) seen.clear++;
    };
    fc.assert(fc.property(story, check), { numRuns: 400 });
    expect(Math.min(...Object.values(seen))).toBeGreaterThan(10);
  });
});
