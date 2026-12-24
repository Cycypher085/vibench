import { matchPath, useLocation } from 'react-router';
import { sync } from '@/app/runtime.ts';
import { deckCoordinatorLink } from '@/features/deck/coordinator-link.ts';
import type { NarrowList } from '@/features/deck/sections.ts';
import { middleLink } from '@/features/coordinator/window.ts';
import { listLink } from '@/lib/coordinator-list.ts';
import { deckEntry } from '@/lib/deck-shell.ts';
import { deckOrigin } from '@/lib/deck-work.ts';

/** Where the user is as the command bar and 新建 Coordinator open: what is 「当前」, and where Home leads from the next page. */
export interface Place {
  /** The Coordinator whose work page is open. */
  coordinatorId: string | null;
  /** The project the user is in, if any; undefined also while its Coordinator has not been read. */
  projectId: string | undefined;
  /** The Deck open, null for 「全部」; undefined on any other page. */
  deck: string | null | undefined;
  link: NarrowList['link'];
}

const projectOf = (id: string) =>
  sync.coordinators.detail(id)?.detail.summary.projectId ??
  sync.coordinators.list()?.find((row) => row.id === id)?.projectId;

/** What stands over the work page by its address: a jump leaves them, as it leaves the dialogs. */
const OVER = ['artifact', 'request', 'issue'] as const;

export function usePlace(): Place {
  const { pathname, search, state, key } = useLocation();
  const coordinatorId = matchPath('/coordinators/:id', pathname)?.params.id ?? null;
  const under = matchPath('/coordinators/:id/*', pathname)?.params.id;
  const projectId = matchPath('/projects/:id/*', pathname)?.params.id ?? (under && projectOf(under));
  const scope = matchPath('/', pathname) ? null : matchPath('/projects/:id', pathname)?.params.id;
  const deck = deckEntry(false, search) === 'deck' ? scope : undefined;
  return {
    coordinatorId,
    projectId,
    deck,
    // On a work page as its list of every Coordinator leads, elsewhere as the home page does.
    link: (id, target) => {
      if (coordinatorId === null)
        return deckCoordinatorLink(id, deck === undefined ? deckOrigin(state, projectId ?? null) : deck, target);
      const kept = new URLSearchParams(search);
      for (const name of OVER) kept.delete(name);
      const from = { id: coordinatorId, search: kept, state, key, projectId };
      return { ...listLink(id, target, from), onAuxClick: middleLink };
    },
  };
}
