import { api, dock, queryClient } from '@/app/runtime.ts';
import type { IssueChoicesView } from '@/lib/api/types.ts';
import { queryKeys } from '@/lib/query-keys.ts';
import { quickEntry, type QuickPlace } from '@/lib/quick-issue.ts';

// The notes the ＋ in the top bar writes in: pinned entries of new issues (dock-store.ts), so that
// what is written outlives a refresh and a closed sheet, one store for the window and the sheet.

/** What 完整表单 tells the new issue page: the pinned entry of the note it goes on with. */
export interface QuickNoteState {
  quickNote: string;
}

/** The project's note the ＋ writes in: the one it goes on with (`quickEntry`), or a new one. */
export function quickNote(projectId: string, place: QuickPlace): string {
  return quickEntry(dock.get().entries, projectId, place)?.id ?? freshNote(projectId);
}

/**
 * A new note, at once from the last new issue's choices as they were last read, then from them as
 * they are read now: a new issue's form starts from them read afresh (IssueForm). Unread, the
 * defaults stay, as on the form.
 */
export function freshNote(projectId: string): string {
  const read = queryClient.getQueryData<IssueChoicesView>(queryKeys.issueChoices)?.choices ?? null;
  const id = dock.compose(projectId, read);
  queryClient
    .fetchQuery({ queryKey: queryKeys.issueChoices, queryFn: api.getIssueChoices, staleTime: 0, retry: false })
    .then(
      ({ choices }) => dock.reseed(id, choices),
      () => undefined,
    );
  return id;
}
