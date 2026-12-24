import { PAGE_KINDS, PAGE_LIMITS, type PageKind, pageKind } from '@vibench/prompts';
import type { AcceptancePage, PageItem, PageShown } from '../../src/index.ts';
import { textWidth } from '../../src/files/acceptance-page.ts';
import { fc } from './property.ts';
import { CWD, type ReviewWorld } from './reviews.ts';

// Acceptance pages for the tests of kb/plans/2026-12-21-worker-questions-and-artifact-loop/verification-evidence.md,
// and plan pages for those of kb/plans/2026-12-22-plan-page/index.md.

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
/** A picture as far as the checks look: another label, another picture. */
export const png = (label: string) => new Uint8Array([...PNG, ...new TextEncoder().encode(label)]);

export const item = (id: string, result: PageItem['result'], more: Partial<PageItem> = {}): PageItem => ({
  id,
  title: `Title of ${id}`,
  result,
  ...(result === 'needs_user' && { note: `Why ${id}` }),
  ...more,
});

/** The page's main result, then these. */
export const pageOf = (...items: PageItem[]): AcceptancePage => ({
  format: 1,
  summary: '现在能看出有没有新版本。还没有发布。',
  items: [item('C1', 'done', { now: { image: 'c1-now.png' } }), ...items],
});

/** Where the plan of a plan page is, unless it says otherwise. */
export const PLAN = CWD + 'kb/plans/new.md';

/** The same for a plan: its main result, then these. */
export const planPageOf = (...items: PageItem[]): AcceptancePage => ({
  format: 1,
  plan: PLAN,
  summary: '现在看不出有没有新版本。以后版本旁边直接写着。',
  items: [item('C1', 'planned', { after: { image: 'c1-after.png' } }), ...items],
});

export const pictureNames = (page: AcceptancePage) =>
  page.items.flatMap(({ before, now, after }) =>
    [before, now, after].flatMap((shown) => (shown && 'image' in shown ? [shown.image] : [])),
  );

/** Puts the page, its pictures and its plan on the device and submits it as builder, or in the session given. */
export async function submitPage(
  t: ReviewWorld,
  page: unknown,
  {
    path = 'result' + PAGE_KINDS[pageKind(page as AcceptancePage)].suffix,
    title = '能看到新版本',
    pictures = pictureNames(page as AcceptancePage),
    plan = '# The plan',
    sessionId = t.session(),
    ...more
  }: {
    path?: string;
    title?: string;
    for_user?: string;
    pictures?: string[];
    /** The plan's words; null: whatever is there already. */
    plan?: string | null;
    sessionId?: string;
  } = {},
) {
  t.device.write(CWD + path, typeof page === 'string' ? page : JSON.stringify(page));
  const planned = (page as AcceptancePage).plan;
  if (typeof planned === 'string' && plan !== null) t.device.write(planned, plan);
  const directory = (CWD + path).slice(0, (CWD + path).lastIndexOf('/') + 1);
  for (const name of pictures) t.device.disk.set(directory + name, png(name));
  return t.w.coordinators.callToolAsync({ coordinatorId: t.id, sessionId }, 'submit_artifact', {
    path,
    title,
    ...more,
  });
}

const CHARACTERS = [
  '模',
  '型',
  '，',
  '。',
  '（',
  'a',
  'Z',
  '7',
  ' ',
  '-',
  '“',
  '😀',
  '\u0301',
  '{{x}}',
  '$&',
  '"',
  '\\',
];
/** Now and then as long as it may be: the limits are where a check goes wrong. */
const words = (most: number) =>
  fc
    .oneof(
      { weight: 5, arbitrary: fc.array(fc.constantFrom(...CHARACTERS), { minLength: 1, maxLength: most * 2 }) },
      { weight: 1, arbitrary: fc.constantFrom('模', 'a').map((c) => Array<string>(c === 'a' ? most * 2 : most).fill(c)) },
    )
    .map((parts) => {
      let text = '';
      for (const part of parts) if (textWidth(text + part) <= most) text += part;
      return text;
    })
    .filter((text) => text.trim() !== '');
const lines = fc.oneof(
  {
    weight: 5,
    arbitrary: fc
      .array(fc.oneof(words(30), fc.constant(''), fc.constant('  indented\t')), {
        minLength: 1,
        maxLength: PAGE_LIMITS.textLines,
      })
      .map((parts) => parts.join('\n'))
      .filter((text) => text.trim() !== '' && Array.from(text).length <= PAGE_LIMITS.textCharacters),
  },
  { weight: 1, arbitrary: words(5).map((text) => (text + '\n').repeat(PAGE_LIMITS.textLines)) },
  { weight: 1, arbitrary: fc.constantFrom('x', '😀').map((c) => c.repeat(PAGE_LIMITS.textCharacters)) },
);

export const pageTitle = words(PAGE_LIMITS.title);

type Side = 'image' | 'text';
interface Drawn {
  title: string;
  result: PageItem['result'];
  note?: string;
  /** What the page shows as new: now, or after. */
  shown?: Side;
  before?: Side;
  texts: [string, string];
}
const drawn = (result: fc.Arbitrary<PageItem['result']>, first: boolean): fc.Arbitrary<Drawn> => {
  const side = fc.constantFrom<Side>('image', 'text');
  return fc.record(
    {
      title: words(PAGE_LIMITS.itemTitle),
      result,
      note: words(PAGE_LIMITS.note),
      shown: side,
      before: side,
      texts: fc.tuple(lines, lines).filter(([a, b]) => a !== b),
    },
    { requiredKeys: ['title', 'result', 'texts', ...(first ? (['shown'] as const) : [])] },
  ) as fc.Arbitrary<Drawn>;
};

// Written out here, not read from the table the checks use: what a wrong table allows is then found.
const FORMATS = {
  acceptance: {
    first: ['done', 'needs_user'],
    results: ['done', 'not_done', 'not_checked', 'needs_user'],
    noted: ['needs_user'],
    most: { done: 5, needs_user: 3 },
    shows: 'now',
  },
  plan: {
    first: ['planned', 'needs_user'],
    results: ['planned', 'needs_user', 'unsure', 'left_out'],
    noted: ['needs_user', 'unsure'],
    most: { planned: 5, needs_user: 3, unsure: 3, left_out: 3 },
    shows: 'after',
  },
} satisfies Record<
  PageKind,
  {
    first: PageItem['result'][];
    results: PageItem['result'][];
    noted: PageItem['result'][];
    most: Partial<Record<PageItem['result'], number>>;
    shows: 'now' | 'after';
  }
>;

const plans = fc.constantFrom(PLAN, CWD + 'kb/plans/index.md', CWD + '规划 “一”.markdown', '/other/PLAN.MD');

/** Any page of this kind the format allows. */
export const anyPageOf = (kind: PageKind): fc.Arbitrary<AcceptancePage> => {
  const { first, results, noted, most, shows } = FORMATS[kind];
  return fc
    .record({
      summary: words(PAGE_LIMITS.summary),
      plan: plans,
      first: drawn(fc.constantFrom<PageItem['result']>(...first), true),
      rest: fc.array(drawn(fc.constantFrom<PageItem['result']>(...results), false), {
        maxLength: PAGE_LIMITS.items - 1,
      }),
      ids: fc.uniqueArray(fc.integer({ min: 1, max: 99 }), {
        minLength: PAGE_LIMITS.items,
        maxLength: PAGE_LIMITS.items,
      }),
    })
    .map(({ summary, plan, first, rest, ids }) => {
      const left: Partial<Record<PageItem['result'], number>> = { ...most };
      const kept = [first, ...rest].filter(({ result }) => left[result] === undefined || left[result]!-- > 0);
      const items = kept.map((each, i) => built(each, `C${ids[i]}`, shows, (noted as string[]).includes(each.result)));
      return { format: 1, ...(kind === 'plan' && { plan }), summary, items };
    });
};
export const anyPage = anyPageOf('acceptance');

function built(
  { title, result, note, shown, before, texts }: Drawn,
  id: string,
  shows: 'now' | 'after',
  noted: boolean,
): PageItem {
  const side = (side: Side, which: 0 | 1): PageShown =>
    side === 'image' ? { image: `${id.toLowerCase()}-${which}.png` } : { text: texts[which] };
  return {
    id,
    title,
    result,
    ...(note !== undefined ? { note } : noted ? { note: '我选的' } : {}),
    ...(shown && before && { before: side(before, 0) }),
    ...(shown && { [shows]: side(shown, 1) }),
  };
}
