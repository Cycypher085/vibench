import { type PageMark, pageKind } from '@vibench/prompts';
import type { Look, Seen } from '@vibench/sessions';
import type { AcceptancePage, PageShown } from '../types.ts';
import { textWidth } from './acceptance-page.ts';

// What an acceptance page shows against the records of the sessions that made it (PRD point 11 of kb/plans/
// 2026-12-21-worker-questions-and-artifact-loop/verification-evidence.md): a picture nobody opened after it last
// changed, a text no tool ever put out. The mark stands before the user beside the Worker's work, so whatever is not
// sure gets none. It says nothing of whether the page is right. Of a plan page only the pictures: its texts are of what
// is not made yet, so no tool can have put them out (kb/plans/2026-12-22-plan-page/index.md, risk 7).

/** A page as it was submitted. */
export interface SubmittedPage {
  page: AcceptancePage;
  /** Where its file was on the device; the pictures are beside it. */
  path: string;
  /** When each picture last changed on the device, by its name (ISO 8601). */
  changedAt: Record<string, string>;
}

/** A shorter text (textWidth) says too little of itself to be looked for. */
const SHORTEST_TEXT = 12;

type Place = Pick<PageMark, 'item' | 'side'>;
const shownOn = ({ items }: AcceptancePage) =>
  items.flatMap(({ id, before, now, after }) => {
    const sides: { side: PageMark['side']; shown?: PageShown }[] = [
      { side: 'before', shown: before },
      { side: 'now', shown: now },
      { side: 'after', shown: after },
    ];
    return sides.flatMap(({ side, shown }) => (shown ? [{ item: id, side, shown }] : []));
  });

function pictures({ page, path, changedAt }: SubmittedPage): (Place & { path: string; changedAt: string })[] {
  const directory = path.slice(0, path.lastIndexOf('/') + 1);
  return shownOn(page).flatMap(({ item, side, shown }) => {
    const at = 'image' in shown ? changedAt[shown.image] : undefined;
    return 'image' in shown && at !== undefined ? [{ item, side, path: directory + shown.image, changedAt: at }] : [];
  });
}

function texts({ page }: SubmittedPage): (Place & { lines: string[] })[] {
  if (pageKind(page) === 'plan') return [];
  return shownOn(page).flatMap(({ item, side, shown }) =>
    'text' in shown && textWidth(shown.text.replace(/\s+/gu, ' ').trim()) >= SHORTEST_TEXT
      ? [{ item, side, lines: linesOf(shown.text) }]
      : [],
  );
}

/** Its lines, those shortened with an ellipsis in their parts, without the quotes, bullets and prompts around them. */
const linesOf = (text: string) =>
  text
    .split(/[\r\n]+|…+|\.{3,}/u)
    .map((line) => line.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''))
    .filter((line) => line !== '');

/** What to look for in the sessions. A call on the page's own file shows a text because the page has it. */
export function pageLook(submitted: SubmittedPage): Look {
  return {
    changed: pictures(submitted).map(({ changedAt }) => changedAt),
    texts: texts(submitted).map(({ lines }) => lines),
    except: [submitted.path.slice(submitted.path.lastIndexOf('/') + 1)],
  };
}

/**
 * What the page shows that the sessions do not bear out, in its order. seen: what pageLook found; undefined: it could
 * not be told. A picture also counts as looked at once another one was that may have shown it: after it changed, any
 * but the page's others, which show only themselves (a contact sheet, a screenshot of the page); before, when it was
 * copied or cropped then, any at all: it may be what this one was made from. That is how most Workers of 2026-12-22
 * looked at theirs, and cropped them into place right before they submitted.
 */
export function unmatched(submitted: SubmittedPage, seen: Seen | undefined): PageMark[] {
  if (!seen) return [];
  const own = pictures(submitted);
  const paths = new Set(own.map(({ path }) => path));
  const looked = (picture: (typeof own)[number], n: number) =>
    seen.pictures.some(({ path, at }) =>
      at < picture.changedAt
        ? seen.copied.includes(n)
        : path === undefined || path === picture.path || !paths.has(path),
    );
  const marks = [
    ...own
      .filter((picture, n) => !looked(picture, n))
      .map(({ item, side }): PageMark => ({ item, side, kind: 'image' })),
    ...texts(submitted)
      .filter((_, at) => seen.missing.includes(at))
      .map(({ item, side }): PageMark => ({ item, side, kind: 'text' })),
  ];
  const order = shownOn(submitted.page);
  const at = (mark: PageMark) => order.findIndex(({ item, side }) => item === mark.item && side === mark.side);
  return marks.sort((a, b) => at(a) - at(b));
}
