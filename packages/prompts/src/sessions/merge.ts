import { type IssueFacts, issueNumber } from '../blocks/facts.ts';
import { MERGE_PROMPT_DEFAULT } from '../defaults/merge.ts';
import { joinSegments, renderSegments } from '../render.ts';
import type { Message } from './message.ts';

// The first message of a merge session (PRD「合并」): the merge prompt with the issue, its worktree
// and the transcript of the session it takes over from. The merge dialog previews the same text.

export interface MergeInput {
  kind: 'merge';
  issue: IssueFacts;
  worktree: { path: string; branch: string; target: string };
  projectPath: string;
  /** The transcript of the session the merge session takes over from; null without one. */
  previousTranscript: string | null;
  /** The user's merge prompt; the default without one. */
  template?: string;
  /** The first message as the user changed it in the merge dialog: sent exactly as written instead of the rendered prompt. */
  edit?: string;
}

export function composeMerge(input: MergeInput): Message {
  const { issue, worktree } = input;
  const segments = renderSegments(input.template ?? MERGE_PROMPT_DEFAULT, {
    issueId: issue.id,
    issueNumber: issueNumber(issue),
    phase: 'merge',
    issueTitle: issue.title,
    issueDescription: issue.description,
    extraRequirements: issue.extraRequirements,
    branch: worktree.branch,
    target: worktree.target,
    workdir: worktree.path,
    projectPath: input.projectPath,
    previousTranscript: input.previousTranscript,
  });
  const text = joinSegments(segments);
  if (input.edit === undefined) return { text, images: [], origin: 'merge', segments };
  return { text: input.edit, images: [], origin: 'merge', edited: input.edit !== text };
}
