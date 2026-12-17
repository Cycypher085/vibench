import { Pin } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { useNavigate } from 'react-router';
import { startState } from '@/lib/issue-edit.ts';
import { editableDraft } from '@/lib/workflow-state.ts';
import { dock, sync } from '@/app/runtime.ts';
import { v1 } from '@/app/paths.ts';
import { Button } from '@/components/ui/button';
import { useBack, useInPlace } from '@/components/panel.tsx';
import { SESSION_BESIDE, useMediaQuery } from '@/components/use-media-query.ts';
import type { StartResult } from '@/lib/api/types.ts';
import type { DraftHandle } from './draft-handle.ts';

export function PinIssueButton({
  projectId,
  issueId,
  handle,
  disabled,
}: {
  projectId: string;
  issueId?: string;
  handle: DraftHandle;
  disabled: boolean;
}) {
  const wide = useMediaQuery(SESSION_BESIDE);
  const state = useSyncExternalStore(dock.watch, dock.get);
  const inPlace = useInPlace();
  const back = useBack(issueId ? v1.issue(issueId) : v1.project(projectId), inPlace);
  if (!wide) return null;
  const held = state.entries.find((item) => dock.handle(item.id) === handle);
  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      disabled={disabled || state.busy}
      onClick={() => {
        dock.pin({ projectId, issueId, handle });
        back();
      }}
    >
      <Pin />
      {held ? '已钉住' : '钉住'}
    </Button>
  );
}

/**
 * Pages retain their navigation; a window only changes the docked issue's view. `drop`: the entry is
 * a note the ＋ started, carried to the page's form: saved, it is an issue and leaves the dock (a
 * start turned down shows on the draft's own form, as without the dock).
 */
export function useDockSubmission(handle: DraftHandle, place: 'page' | 'window', drop = false) {
  const state = useSyncExternalStore(dock.watch, dock.get);
  const entry = state.entries.find((item) => dock.handle(item.id) === handle);
  const navigate = useNavigate();
  const back = useBack(v1.project(entry?.projectId ?? ''));
  const inPlace = useInPlace();
  if (!entry) return undefined;
  return ({ issue, startError }: StartResult, start: boolean) => {
    const edit = editableDraft(sync.currentIssue(issue));
    if (drop) dock.drop(entry.id);
    else if (start && edit) {
      if (entry.issueId) handle.set(current => current.base === issue.revision ? { ...current, startError } : current);
      else dock.toForm(entry.id, issue, startError);
    }
    else dock.toDetail(entry.id, issue.id);
    if (place === 'window') return;
    if (!start) back();
    else
      void navigate(edit ? v1.editIssue(issue.id) : v1.issue(issue.id), {
        ...inPlace,
        // A quick note leaves the dock. A pinned draft keeps its single receipt on the handle.
        state: drop ? { ...inPlace.state, ...startState(issue, startError) } : inPlace.state,
      });
  };
}
