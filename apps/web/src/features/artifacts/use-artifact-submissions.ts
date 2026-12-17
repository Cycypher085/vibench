import { useActivities, useSubmissions } from '@/app/queries.ts';
import type { Issue } from '@/lib/api/types.ts';
import { artifactSubmissions, artifactsSubmittedAny } from '@/lib/artifact-submissions.ts';

/**
 * Every artifacts submission of the issue, newest first (`artifactSubmissions`), out of the issue's
 * submissions, read only once its activity says one was submitted. The verification and Code Review
 * records read the same list: until an artifacts submission came, its reading and its failure are theirs,
 * not this block's. `loading` while it is read for the first time; `error` when that failed, `retry`
 * reads it again.
 */
export function useArtifactSubmissions(issue: Issue) {
  const activities = useActivities(issue.id).data;
  const any = artifactsSubmittedAny(activities);
  const list = useSubmissions(issue.id, any);
  return {
    submissions: artifactSubmissions(list.data),
    loading: any && list.isLoading,
    error: any ? (list.error ?? undefined) : undefined,
    retry: () => void list.refetch(),
  };
}
