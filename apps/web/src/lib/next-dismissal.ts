// The phone work page's line above the input that points at another Coordinator's next item (or back
// home) can be closed. Closed, it stays away on that Coordinator for an hour, kept in this browser only
// (kb/plans/2026-12-21-next-item/index.md).

export const NEXT_DISMISSED_KEY = 'vibench.next-dismissed.v1';
export const NEXT_DISMISS_MS = 60 * 60 * 1000;
/** How long the line saying it was closed stands, with 撤销 on it. */
export const NEXT_UNDO_MS = 4000;

/** `window`: only reaching for `localStorage` already throws where the browser forbids it. */
type Page = { readonly localStorage: Pick<Storage, 'getItem' | 'setItem'> };
type Held = Record<string, number>;

function read(page: Page): Held {
  try {
    const value: unknown = JSON.parse(page.localStorage.getItem(NEXT_DISMISSED_KEY) ?? '{}');
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return {};
    return Object.fromEntries(
      Object.entries(value).filter((entry): entry is [string, number] => Number.isFinite(entry[1])),
    );
  } catch {
    return {};
  }
}

function write(page: Page, held: Held): void {
  try {
    page.localStorage.setItem(NEXT_DISMISSED_KEY, JSON.stringify(held));
  } catch {
    // Without storage nothing is kept: the line shows again as before.
  }
}

/** Until an hour from `now`; what has run out by then goes. */
export function dismissNext(page: Page, coordinatorId: string, now: Date): void {
  const held = Object.fromEntries(Object.entries(read(page)).filter(([, until]) => until > +now));
  write(page, { ...held, [coordinatorId]: +now + NEXT_DISMISS_MS });
}

export function undoDismiss(page: Page, coordinatorId: string): void {
  const held = read(page);
  if (!(coordinatorId in held)) return;
  delete held[coordinatorId];
  write(page, held);
}

export function nextDismissed(page: Page, coordinatorId: string, now: Date): boolean {
  const until = read(page)[coordinatorId];
  return until !== undefined && +now < until;
}

/** The line that stands for a few seconds after closing, its span from NEXT_DISMISS_MS. */
export function dismissedWords(): string {
  return `已关闭，${NEXT_DISMISS_MS / 3_600_000} 小时内本页不再提示下一件`;
}
