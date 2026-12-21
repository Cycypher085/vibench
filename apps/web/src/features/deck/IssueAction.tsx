import { useIsMutating, useMutation } from '@tanstack/react-query';
import { sync } from '@/app/runtime.ts';
import { useDeckDraft } from '@/app/queries.ts';
import { OutcomeUnknownError } from '@/lib/api/client.ts';
import type { DeckIssueRow, IssueState } from '@/lib/api/types.ts';
import { type IssueEdit, writeProblem } from '@/lib/deck-issue-edit.ts';

export const issueActionKey = (id: string) => ['deck-issue-action', sync.deck.identity, id];

export function useIssueAction({ id, planned, updatedAt }: Pick<DeckIssueRow, 'id' | 'planned' | 'updatedAt'>) {
  const key = issueActionKey(id);
  const [edit] = useDeckDraft<IssueEdit>('issue', id);
  const changing = useIsMutating({ mutationKey: key });
  const mutation = useMutation({
    mutationKey: key,
    networkMode: 'always',
    retry: false,
    mutationFn: (state: IssueState | 'planned') =>
      state === 'planned'
        ? sync.deck.planned(id, { planned: !planned, expectedUpdatedAt: updatedAt })
        : sync.deck.state(id, { state, expectedUpdatedAt: updatedAt }),
  });
  const busy = !!changing || !!edit?.pending || mutation.error instanceof OutcomeUnknownError;
  return { busy, change: mutation.mutate, error: mutation.error, reset: mutation.reset };
}

export function IssueWriteNotice({ action }: { action: ReturnType<typeof useIssueAction> }) {
  if (!action.error) return null;
  return (
    <p role="alert" className="dk-issue-error">
      {writeProblem(action.error)}{' '}
      <button onClick={action.reset}>{action.error instanceof OutcomeUnknownError ? '已核对' : '知道了'}</button>
    </p>
  );
}

interface PageQuery {
  hasNextPage: boolean;
  isFetching: boolean;
  isFetchingNextPage: boolean;
  isPaused: boolean;
  fetchNextPage: () => Promise<unknown>;
}
export function MoreIssues({ query, earlier = false }: { query: PageQuery; earlier?: boolean }) {
  if (!query.hasNextPage) return null;
  return (
    <button
      className="dk-issue-more"
      disabled={query.isFetching || query.isPaused}
      onClick={() => void query.fetchNextPage()}
    >
      {query.isFetchingNextPage ? '正在读取…' : earlier ? '查看更早的动态' : '加载更多 Issue'}
    </button>
  );
}
