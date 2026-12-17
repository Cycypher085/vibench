import { type IssueFacts, issueNumber } from '../blocks/facts.ts';
import { REBASE_PROMPT_DEFAULT } from '../defaults/rebase.ts';
import { joinSegments, renderSegments } from '../render.ts';
import type { Message } from './message.ts';

// The first message of a rebase session (Rebase on the worktree card): the rebase prompt with the
// issue, its worktree and the transcript of the session it takes over from. The rebase dialog
// previews the same text.

export interface RebaseInput {
  kind: 'rebase';
  issue: IssueFacts;
  worktree: { path: string; branch: string; target: string };
  projectPath: string;
  /** The transcript of the session the rebase session takes over from; null without one. */
  previousTranscript: string | null;
  /** The user's rebase prompt; the default without one. */
  template?: string;
  /** The first message as the user changed it in the rebase dialog: sent exactly as written instead of the rendered prompt. */
  edit?: string;
}

export function composeRebase(input: RebaseInput): Message {
  const { issue, worktree } = input;
  const segments = renderSegments(input.template ?? REBASE_PROMPT_DEFAULT, {
    issueId: issue.id,
    issueNumber: issueNumber(issue),
    phase: 'rebase',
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
  if (input.edit === undefined) return { text, images: [], origin: 'rebase', segments };
  return { text: input.edit, images: [], origin: 'rebase', edited: input.edit !== text };
}
