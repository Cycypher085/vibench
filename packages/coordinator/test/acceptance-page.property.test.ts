import { describe, expect, it } from '@vibench/test-kit';
import { PAGE_LIMITS, type PageKind, pageRefused, type PageProblem } from '@vibench/prompts';
import type { AcceptancePage, PageItem } from '../src/index.ts';
import { checkPage, checkPictures } from '../src/files/acceptance-page.ts';
import { anyPageOf, item, pageTitle, pictureNames, png, submitPage } from './support/pages.ts';
import { fc, runs } from './support/property.ts';
import { reviewWorld } from './support/reviews.ts';

// Any page the format allows is taken and read back as written; whatever is broken in one, it is refused and the
// refusal names the item and what is wrong with it (verification-evidence.md「测试与验证」, criterion 10). The same
// for both kinds of page (kb/plans/2026-12-22-plan-page/index.md「测试与验证」, criteria 8 and 10).

const encoded = (page: unknown) => new TextEncoder().encode(JSON.stringify(page));

/** What the checks say of a page whose pictures are all there, but for those `missing`. */
function problemsOf(
  kind: PageKind,
  page: AcceptancePage,
  title: string,
  missing: string[] = [],
  same: string[] = [],
): PageProblem[] {
  const checked = checkPage(encoded(page), kind, title);
  const names = [...new Set(checked.pictures.map((picture) => picture.name))].filter((name) => !missing.includes(name));
  const files = names.map((path) => {
    const bytes = png(same.includes(path) ? 'the same' : path);
    return { path, bytes, sha256: same.includes(path) ? 'same' : path };
  });
  const skipped = missing.map((path) => ({ path, reason: 'path_not_found' as const }));
  return [...checked.problems, ...checkPictures(checked.pictures, files, skipped)];
}

interface Break {
  name: string;
  /** The kind of problem it makes on that item, and in which field. */
  makes: PageProblem['kind'];
  field?: string;
  /** Changes the item; false: this one cannot be broken so. */
  apply(item: Record<string, unknown> & PageItem, page: AcceptancePage, n: number): boolean | void;
  missing?: (item: PageItem) => string[];
}

const long = '长'.repeat(PAGE_LIMITS.note + 1);

/** `shows` is where a page of this kind has the new state, `other` where the other kind has it. */
const breaksOf = (shows: 'now' | 'after', other: 'now' | 'after', kind: PageKind): Break[] => {
  const imageOf = (item: PageItem) => {
    const shown = item[shows];
    return shown && 'image' in shown ? shown.image : undefined;
  };
  return [
    { name: 'no title', makes: 'missing', field: 'title', apply: (i) => delete (i as Partial<PageItem>).title },
    { name: 'blank title', makes: 'blank', field: 'title', apply: (i) => void (i.title = ' \n') },
    { name: 'title too long', makes: 'too_long', field: 'title', apply: (i) => void (i.title = long) },
    { name: 'note too long', makes: 'too_long', field: 'note', apply: (i) => void (i.note = long) },
    { name: 'note null', makes: 'blank', field: 'note', apply: (i) => void ((i as { note: unknown }).note = null) },
    {
      name: 'flagged without a note',
      makes: 'note_missing',
      field: 'note',
      apply: (i) => i.result === 'needs_user' && delete i.note,
    },
    {
      name: 'unknown result',
      makes: 'result',
      field: 'result',
      apply: (i) => void ((i as { result: string }).result = 'ok'),
    },
    {
      name: 'result of the other kind',
      makes: 'result',
      field: 'result',
      apply: (i) => void (i.result = kind === 'plan' ? 'done' : 'planned'),
    },
    { name: 'unknown field', makes: 'unknown_fields', apply: (i) => void (i.command = 'pnpm test') },
    {
      name: 'the new state as the other kind has it',
      makes: 'unknown_fields',
      apply: (i) => i[shows] !== undefined && ((i[other] = i[shows]), delete i[shows]),
    },
    {
      name: 'both kinds at once',
      makes: 'side',
      field: shows,
      apply: (i) => void (i[shows] = { image: 'x.png', text: 'x' }),
    },
    {
      name: 'before alone',
      makes: 'shown_missing',
      field: shows,
      apply: (i, _page, n) => n > 0 && (delete i[shows], (i.before = { text: 'then' }), true),
    },
    {
      name: 'before like the new state',
      makes: 'same_sides',
      apply: (i) => void ((i.before = { text: 'same' }), (i[shows] = { text: 'same' })),
    },
    {
      name: 'text of too many lines',
      makes: 'text_too_long',
      field: shows,
      apply: (i) => void (i[shows] = { text: 'x\n'.repeat(PAGE_LIMITS.textLines) + 'x' }),
    },
    {
      name: 'text of too many characters',
      makes: 'text_too_long',
      field: shows,
      apply: (i) => void (i[shows] = { text: 'x'.repeat(PAGE_LIMITS.textCharacters + 1) }),
    },
    {
      name: 'not a picture type',
      makes: 'picture_type',
      field: shows,
      apply: (i) => void (i[shows] = { image: 'run.log' }),
    },
    {
      name: 'picture in another directory',
      makes: 'picture_elsewhere',
      field: shows,
      apply: (i) => void (i[shows] = { image: '../run.png' }),
    },
    {
      name: 'picture not there',
      makes: 'picture_unread',
      field: shows,
      apply: (i) => imageOf(i) !== undefined,
      missing: (i) => [imageOf(i)!],
    },
    {
      name: 'first item shows nothing',
      makes: 'first_shown',
      field: shows,
      apply: (i, _page, n) => n === 0 && (delete i[shows], delete i.before, true),
    },
  ];
};

const RESULT_BREAKS: Break[] = [
  ...breaksOf('now', 'after', 'acceptance'),
  {
    name: 'first item not checked',
    makes: 'first_result',
    field: 'result',
    apply: (i, _page, n) => n === 0 && ((i.result = 'not_checked'), true),
  },
];
const PLAN_BREAKS: Break[] = [
  ...breaksOf('after', 'now', 'plan'),
  {
    name: 'first item unsure',
    makes: 'first_result',
    field: 'result',
    apply: (i, _page, n) => n === 0 && ((i.result = 'unsure'), true),
  },
  {
    name: 'first item left out',
    makes: 'first_result',
    field: 'result',
    apply: (i, _page, n) => n === 0 && ((i.result = 'left_out'), true),
  },
  {
    name: 'unsure without a note',
    makes: 'note_missing',
    field: 'note',
    apply: (i) => i.result === 'unsure' && delete i.note,
  },
];

const KINDS = [
  { kind: 'acceptance', breaks: RESULT_BREAKS, most: { done: 5, needs_user: 3 }, suffix: '.acceptance.json' },
  {
    kind: 'plan',
    breaks: PLAN_BREAKS,
    most: { planned: 5, needs_user: 3, unsure: 3, left_out: 3 },
    suffix: '.plan.json',
  },
] as const;

for (const { kind, breaks, most, suffix } of KINDS)
  describe(kind === 'plan' ? 'a plan page' : 'an acceptance page', () => {
    const anyPage = anyPageOf(kind);

    it('that keeps to the format is taken, whole and as written', () => {
      fc.assert(
        fc.property(anyPage, pageTitle, (page, title) => {
          const checked = checkPage(encoded(page), kind, title);
          expect(problemsOf(kind, page, title)).toEqual([]);
          expect(checked.page).toEqual(page);
          expect(checked.pictures.map((picture) => picture.name)).toEqual(pictureNames(page));
        }),
      );
    });

    it('submitted and read back is the same page, with its pictures and the titles the user is to judge', async () => {
      const t = await reviewWorld();
      let n = 0;
      await fc.assert(
        fc.asyncProperty(anyPage, pageTitle, async (page, title) => {
          const result = await submitPage(t, page, { path: `page-${++n}${suffix}`, title });
          expect(result).toMatchObject({ ok: true });
          const key = `A${n}-1`;
          expect(t.w.coordinators.artifactPage(t.id, key)?.page).toEqual(page);
          const artifact = t.w.coordinators.artifacts(t.id).at(-1)!;
          const plan = page.plan === undefined ? [] : ['plan/' + page.plan.slice(page.plan.lastIndexOf('/') + 1)];
          expect(artifact.files.map((file) => file.path).sort()).toEqual([...pictureNames(page), ...plan].sort());
          const flagged = page.items.filter((each) => each.result === 'needs_user');
          for (const each of flagged) expect(artifact.forUser).toContain(each.title.replace(/\s+/gu, ' ').trim());
          if (!flagged.length) expect(artifact.forUser).toBeNull();
        }),
        { numRuns: runs(20) },
      );
    });

    it('broken in any one place is refused, naming the item and what is wrong', () => {
      const met = new Set<string>();
      fc.assert(
        fc.property(anyPage, pageTitle, fc.nat(), fc.constantFrom(...breaks), (page, title, at, how) => {
          const broken = structuredClone(page);
          const n = at % broken.items.length;
          const item = broken.items[n] as Record<string, unknown> & PageItem;
          fc.pre(how.apply(item, broken, n) !== false);
          met.add(how.name);
          const problems = problemsOf(kind, broken, title, how.missing?.(item));
          expect(problems).toContainEqual(
            expect.objectContaining({ kind: how.makes, at: { item: item.id, ...(how.field && { field: how.field }) } }),
          );
          const text = pageRefused(problems, kind);
          expect(text).toMatch(new RegExp(`^- ${[item.id, how.field].filter(Boolean).join(' ')} `, 'm'));
        }),
        { numRuns: runs(600) },
      );
      expect([...met].sort()).toEqual(breaks.map((each) => each.name).sort());
    });

    it('with one item too many of a result is refused, naming them; with as many as there may be, it is taken', () => {
      const limited = Object.entries(most) as [PageItem['result'], number][];
      fc.assert(
        fc.property(
          anyPage,
          pageTitle,
          fc.constantFrom(...limited),
          fc.boolean(),
          (page, title, [result, at], over) => {
            const count = at + (over ? 1 : 0);
            const others = page.items.slice(0, 1).filter((each) => each.result !== result);
            const same = Array.from({ length: count }, (_, i) => item(`C${i + 100}`, result, { note: '说明' }));
            const main = kind === 'plan' ? 'planned' : 'done';
            const first = others[0] ?? {
              ...page.items[0]!,
              result: result === main ? 'needs_user' : main,
              note: '说明',
            };
            const problems = problemsOf(kind, { ...page, items: [first, ...same] }, title);
            expect(problems).toEqual(
              over
                ? [{ at: { field: 'items' }, kind: 'too_many', result, ids: same.map((each) => each.id), most: at }]
                : [],
            );
            if (over) expect(pageRefused(problems, kind)).toContain(`- items has ${count} ${result} (C100, `);
          },
        ),
      );
    });

    it('with the same picture in two places is refused, whether by its name or by its bytes', () => {
      let met = 0;
      fc.assert(
        fc.property(anyPage, pageTitle, fc.boolean(), (page, title, byName) => {
          const names = pictureNames(page);
          fc.pre(names.length > 1);
          met++;
          const [first, second] = [names[0]!, names[1]!];
          const text = JSON.stringify(page);
          const broken = byName ? (JSON.parse(text.replace(second, first)) as AcceptancePage) : page;
          const problems = problemsOf(kind, broken, title, [], byName ? [] : [first, second]);
          expect(problems.map((problem) => problem.kind)).toContain(
            byName && sidesAlike(broken) ? 'same_sides' : 'repeated_picture',
          );
        }),
      );
      expect(met).toBeGreaterThan(20);
    });
  });

describe('the plan of a plan page', () => {
  const wrong: [string, unknown, PageProblem['kind']][] = [
    ['not there', undefined, 'missing'],
    ['blank', ' ', 'blank'],
    ['no text', 3, 'blank'],
    ['a picture', '/work/app/plan.png', 'plan_type'],
    ['a page of its own', '/work/app/plan.html', 'plan_type'],
    ['a directory', '/work/app/plan/', 'plan_type'],
  ];
  it('is named in the refusal when the field is wrong, whatever else is on the page', () => {
    fc.assert(
      fc.property(anyPageOf('plan'), pageTitle, fc.constantFrom(...wrong), (page, title, [, plan, makes]) => {
        const problems = problemsOf('plan', { ...page, plan: plan as string }, title);
        expect(problems).toEqual([expect.objectContaining({ at: { field: 'plan' }, kind: makes })]);
        expect(pageRefused(problems, 'plan')).toMatch(/^- plan /m);
      }),
    );
  });

  it('is an unknown field on an acceptance page', () => {
    fc.assert(
      fc.property(anyPageOf('acceptance'), pageTitle, (page, title) => {
        expect(problemsOf('acceptance', { ...page, plan: '/work/app/plan.md' }, title)).toEqual([
          { at: {}, kind: 'unknown_fields', fields: ['plan'] },
        ]);
      }),
    );
  });
});

const sidesAlike = (page: AcceptancePage) =>
  page.items.some(({ before, now, after }) => before && JSON.stringify(before) === JSON.stringify(now ?? after));
