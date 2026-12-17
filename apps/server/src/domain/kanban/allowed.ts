import type { CategoryType, IssueState, IssueStatus } from '../../db/schema.ts';

export function typesAllowedFor(state: IssueState, status: IssueStatus, toMerge: boolean): readonly CategoryType[] {
  if (status === 'draft' || status === 'done' || status === 'cancelled')
    return state === 'open' ? ['backlog', 'todo'] : ['done'];
  if (toMerge || status === 'pending_merge') return ['to_merge'];
  return status === 'pending_acceptance' ? ['in_review'] : ['in_progress'];
}
