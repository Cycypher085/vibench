import { useMutation } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { v1 } from '@/app/paths.ts';
import type { DraftHandle } from '@/features/form-dock/draft-handle.ts';
import { refreshRejectedProject, refreshIssueViews, saveIssueEdit, startState } from '@/lib/issue-edit.ts';
import { editableDraft } from '@/lib/workflow-state.ts';
import { api, queryClient, sync } from '@/app/runtime.ts';
import { useBack } from '@/components/panel.tsx';
import type { Issue, IssueInput, IssueRun, StartResult } from '@/lib/api/types.ts';
import { issueRequest } from '@/lib/forms.ts';

/** An issue the one on the form can depend on, as the form lists it. */
export type DependencyOption = Pick<Issue, 'id' | 'number' | 'title' | 'state'> & { run: Pick<IssueRun, 'status'> };

export interface IssueSubmission {
  /**
   * Saves the form as it is, and starts the issue if asked, unless a submit is already on its way.
   */
  submit: (input: IssueInput, start: boolean) => void;
  pending: boolean;
  /** What is on its way includes a start. */
  starting: boolean;
  error: Error | null;
  reset: () => void;
  /** The issues it can depend on: while a submit is on its way, as they were when it was taken. */
  dependencies: DependencyOption[];
  /** A submit is on its way: the dependencies cannot be changed. */
  frozen: boolean;
  /** A submit was taken, even in this JS turn, before React shows it. */
  isSubmitting: () => boolean;
}

/**
 * Submitting the issue form: a new issue is created under its project, a draft is saved and then
 * started. Saving goes back to where the form was opened from. A start replaces the form with the
 * issue's page, or, when it did not happen and the issue is still a draft, with the draft's form,
 * which shows why (useReturnedStartError).
 */
export function useIssueSubmission({
  projectId,
  draft,
  handle,
  dependencies,
  outcome,
}: {
  projectId: string;
  outcome?: (result: StartResult, start: boolean) => void;
  draft?: Issue;
  handle: DraftHandle;
  /** The issues it can depend on now, without the draft itself. */
  dependencies: DependencyOption[];
}): IssueSubmission {
  const navigate = useNavigate();
  const backToProject = useBack(v1.project(projectId));
  const [dependencySnapshot, setDependencySnapshot] = useState<DependencyOption[] | null>(null);
  const submitting = useRef(false);

  const save = useMutation({
    mutationFn: async ({
      start,
      request,
    }: {
      start: boolean;
      request: IssueInput;
    }): Promise<StartResult> => {
      if (!draft) return api.createIssue(projectId, request, { start });
      return saveIssueEdit(api, sync, handle, draft, request, start);
    },
    onError: (error) => {
      refreshRejectedProject(queryClient, projectId, error);
      if (draft) return refreshIssueViews(queryClient, draft);
    },
    onSuccess: ({ issue, startError }, { start }) => {
      refreshRejectedProject(queryClient, projectId, startError);
      if (!draft || start) sync.storeIssue(issue);
      if (outcome) return outcome({ issue, startError }, start);
      // Saving leads back to the list. A start that did not happen leaves a draft, which stays here.
      if (!start) return backToProject();
      const to = editableDraft(sync.currentIssue(issue)) ? v1.editIssue(issue.id) : v1.issue(issue.id);
      void navigate(to, { replace: true, state: startState(issue, startError) });
    },
    onSettled: () => {
      submitting.current = false;
      setDependencySnapshot(null);
    },
  });

  const submit = (input: IssueInput, start: boolean) => {
    if (submitting.current || save.isPending) return;
    // Freeze at verification, before a creation push can overtake its HTTP response. The ref
    // also rejects a second submit in this JS turn, before React renders the pending buttons.
    submitting.current = true;
    setDependencySnapshot(dependencies.map(({ id, number, title, state, run }) => ({ id, number, title, state, run: { status: run.status } })));
    const request = issueRequest({ ...input, dependsOn: [...input.dependsOn] });
    save.mutate({ start, request });
  };

  return {
    submit,
    pending: save.isPending,
    starting: save.isPending && save.variables?.start === true,
    error: save.error,
    reset: save.reset,
    dependencies: dependencySnapshot ?? dependencies,
    frozen: dependencySnapshot !== null,
    isSubmitting: () => submitting.current,
  };
}

/** Why the start that opened this form did not happen, if one did. */
export function useReturnedStartError(issue?: Issue) {
  const { pathname, search, hash, state } = useLocation();
  const navigate = useNavigate();
  const { startError, ...rest } = (state as ReturnType<typeof startState> | null) ?? {};
  const matches = issue && startError && startError.issueId === issue.id &&
    startError.revision === issue.revision;
  const dismiss = () => {
    if (startError) return navigate({ pathname, search, hash }, { replace: true, state: rest, preventScrollReset: true });
  };
  return { error: matches ? startError : null, dismiss };
}
