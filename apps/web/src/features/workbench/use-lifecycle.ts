import { useMutation } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api, sync, queryClient } from '@/app/runtime.ts';
import { type Notice, noticeOf } from '@/components/desk-notice.tsx';
import { ApiError } from '@/lib/api/client.ts';
import type { Issue } from '@/lib/api/types.ts';
import { checkIssueComment } from '@/lib/forms.ts';
import { refreshIssueViews } from '@/lib/issue-edit.ts';
import { agentWorking } from '@/lib/session-state.ts';
import { type ConfirmAction, editableDraft, needsReopen, asksFirst, changeInput, refusedStep } from '@/lib/workflow-state.ts';

type EndOutcome = 'done' | 'cancelled';
interface StateChange {
  action: ConfirmAction;
  interrupt: boolean;
  acknowledgeUnmerged: boolean;
  /** Written with cancelling or shelving, as typed; kept across the steps of the sheet. */
  comment: string;
  unmerged?: string;
}
/** A write on its way: `direct` when it was sent without the sheet, so a failure is said under the buttons. */
type Write = StateChange & { direct?: boolean };
export interface Lifecycle {
  accept: () => void;
  cancel: () => void;
  reopen: () => void;
  shelve: () => void;
  request: (action: ConfirmAction | 'move_backlog' | 'move_todo', categoryId?: string) => void;
  setComment: (comment: string) => void;
  change: StateChange | undefined;
  confirm: () => void;
  dismiss: () => void;
  busy: boolean;
  error: Notice | undefined;
  dismissError: () => void;
  pending: { end: EndOutcome | undefined; reopen: boolean; shelve: boolean };
  notice: Notice | undefined;
  dismissNotice: () => void;
}

const CAUTIONS = new Set(['issue_lifecycle_busy', 'dispatcher_offline', 'issue_not_waiting']);

function lifecycleNotice(title: string, error: unknown): Notice {
  const notice = noticeOf(title, error);
  return error instanceof ApiError && CAUTIONS.has(error.code) ? { ...notice, tone: 'caution' } : notice;
}

/**
 * Workflow changes from every entry point. Starting, cancelling and shelving ask in the sheet first; ending as
 * done and reopening are sent at once (they can be taken back), unless the agent is known to be at
 * work. A refusal that needs a decision (issue_busy, worktree_unmerged) opens the sheet at that step,
 * the comment as it was. Moves apply directly.
 */
export function useLifecycle(issue: Issue, start?: { run: () => void; disabled: boolean }): Lifecycle {
  const [change, setChange] = useState<StateChange>();
  const [error, setError] = useState<Notice>();
  const [notice, setNotice] = useState<Notice>();
  const write = useMutation({
    mutationFn: (next: Write) => {
      if (next.action === 'reopen') return api.reopenIssue(issue.id);
      if (next.action === 'shelve') return api.shelveIssue(issue.id, changeInput(next));
      return (next.action === 'accept' ? api.acceptIssue : api.cancelIssue)(issue.id, changeInput(next));
    },
    onMutate: () => {
      setError(undefined);
      setNotice(undefined);
    },
    onSuccess: (updated) => {
      sync.storeIssue(updated);
      setChange(undefined);
    },
    onError: (failed, { direct, ...next }) => {
      const again = failed instanceof ApiError ? refusedStep(next, failed.code, failed.message) : undefined;
      if (again) setChange(again);
      else if (direct) setNotice(lifecycleNotice('状态没有修改', failed));
      else setError(lifecycleNotice(next.action === 'shelve' ? '没有搁置' : '状态没有修改', failed));
    },
  });
  const move = useMutation({
    mutationFn: (categoryId: string) => api.moveIssue(issue.id, categoryId),
    onMutate: () => setNotice(undefined),
    onSuccess: (result) => sync.storeIssue(result.issue),
    onError: (failed) => {
      setNotice(lifecycleNotice('没有换列', failed));
      void refreshIssueViews(queryClient, issue);
    },
  });
  const busy = write.isPending || move.isPending;
  // Do not resurrect an old start confirmation if the draft closes and later reopens.
  const valid = !change || (change.action === 'start'
    ? !!start && editableDraft(issue)
    : needsReopen(issue) === (change.action === 'reopen'));
  useEffect(() => {
    if (!valid) setChange(undefined);
  }, [valid]);
  const request = (action: ConfirmAction | 'move_backlog' | 'move_todo', categoryId?: string) => {
    if (busy || (action === 'start' && (!start || start.disabled))) return;
    const current = sync.freshIssue(issue);
    if (needsReopen(current) !== (action === 'reopen')) return;
    if ((action === 'start' || action === 'move_backlog' || action === 'move_todo') && !editableDraft(current)) return;
    if (action === 'move_backlog' || action === 'move_todo') {
      if (categoryId) move.mutate(categoryId);
      return;
    }
    setError(undefined);
    const next: StateChange = {
      action,
      interrupt: (action === 'accept' || action === 'cancel') && agentWorking(issue),
      acknowledgeUnmerged: false,
      comment: '',
    };
    if (asksFirst(next.action, next.interrupt)) setChange(next);
    else write.mutate({ ...next, direct: true });
  };
  return {
    accept: () => request('accept'),
    cancel: () => request('cancel'),
    reopen: () => request('reopen'),
    shelve: () => request('shelve'),
    request,
    setComment: (comment: string) => setChange((held) => held && { ...held, comment }),
    change: valid ? change : undefined,
    busy,
    error,
    confirm: () => {
      if (!change || busy || !checkIssueComment(change.comment).ok) return;
      const current = sync.freshIssue(issue);
      if (needsReopen(current) !== (change.action === 'reopen')) return;
      if (change.action === 'start') {
        if (start?.disabled || !editableDraft(current)) return;
        start?.run();
        setChange(undefined);
        return;
      }
      write.mutate({ ...change, acknowledgeUnmerged: change.acknowledgeUnmerged || Boolean(change.unmerged) });
    },
    dismiss: () => {
      if (!busy) {
        setChange(undefined);
        setError(undefined);
      }
    },
    pending: {
      end: write.isPending
        ? write.variables?.action === 'accept'
          ? 'done'
          : write.variables?.action === 'cancel'
            ? 'cancelled'
            : undefined
        : undefined,
      reopen: write.isPending && write.variables?.action === 'reopen',
      shelve: write.isPending && write.variables?.action === 'shelve',
    },
    notice,
    dismissError: () => setError(undefined),
    dismissNotice: () => setNotice(undefined),
  };
}
