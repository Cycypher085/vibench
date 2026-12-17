import { useState, useSyncExternalStore } from 'react';
import { createDraftStore, type DraftStore } from '../../lib/coordinator-draft.ts';

/**
 * The Coordinators' drafts for whoever renders the work page: one store for as long as the owner
 * lives, re-rendering it when a draft changes. Put the owner above whatever unmounts as the user
 * goes between Coordinators and the home page.
 */
export function useDraftStore(shared?: DraftStore): DraftStore {
  const [store] = useState(() => shared ?? createDraftStore());
  useSyncExternalStore(store.subscribe, store.snapshot);
  return store;
}
