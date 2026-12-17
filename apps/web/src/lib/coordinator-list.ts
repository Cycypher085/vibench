import { paths } from '../app/paths.ts';
import { deckOrigin, workSearch } from './deck-work.ts';

// The list of every Coordinator over the work page's left column (kb/docs/coordinator/ui/02-work.md「所有
// Coordinator」): whether it is open, when it makes way for the left column, and where its rows lead.

export const COORDINATOR_LIST_KEY = 'vibench.coordinator.list.v1';

/** `window`: only reaching for `localStorage` already throws where the browser forbids it. */
type Page = { readonly localStorage: Pick<Storage, 'getItem' | 'setItem'> };

export function readListOpen(page: Page): boolean {
  try {
    return page.localStorage.getItem(COORDINATOR_LIST_KEY) === 'true';
  } catch {
    return false;
  }
}

export function keepListOpen(page: Page, open: boolean): void {
  try {
    page.localStorage.setItem(COORDINATOR_LIST_KEY, String(open));
  } catch {
    // Without storage the choice holds on this page only.
  }
}

const LEFT = ['flag', 'task'] as const;

/** What the address points at in the left column, which the list would cover. */
export function leftTarget(search: URLSearchParams): string | null {
  const kind = LEFT.find((each) => Number(search.get(each)) > 0);
  return kind ? `${kind} ${search.get(kind)}` : null;
}

export function withoutLeftTarget(search: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(search);
  for (const kind of LEFT) next.delete(kind);
  return next;
}

/** The work page a row is pressed on. */
export interface ListPlace {
  id: string;
  search: URLSearchParams;
  /** The history entry's state and key. */
  state: unknown;
  key: string;
  /** The open Coordinator's project, undefined until it is read. */
  projectId: string | undefined;
}

type Target = NonNullable<NonNullable<Parameters<typeof paths.coordinator>[1]>['target']>;

/**
 * Where a row leads. Home keeps going to where the user first came from. Something of the open Coordinator
 * itself only moves the focus: the Worker open beside it stays. `focus` differs for each entry pressed on, so
 * the same thing pressed again is told from the page merely drawn again.
 */
export function listLink(id: string, target: Target | undefined, from: ListPlace) {
  const state = { deck: { projectId: deckOrigin(from.state, from.projectId) }, focus: from.key };
  const to = paths.coordinator(id, { target });
  if (id !== from.id) return { to, state, replace: false };
  const [path, query] = to.split('?');
  const next = withoutLeftTarget(workSearch(from.search, null, {})[0]);
  for (const [key, value] of new URLSearchParams(query)) next.set(key, value);
  return { to: `${path}?${next}`, state, replace: true };
}

export function focusToken(state: unknown): string | undefined {
  const token = (state as { focus?: unknown } | null)?.focus;
  return typeof token === 'string' ? token : undefined;
}
