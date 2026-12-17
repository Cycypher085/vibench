import type { PromptVariable } from '@vibench/http';
import type { PromptValues } from '../render.ts';
import { MERGE_SAMPLE, MERGE_VARIABLES } from './merge.ts';

/**
 * The first message of a rebase session (Rebase on the worktree card), rendered with the issue's
 * values like the merge prompt. Not written by the user unless they change it: one of the texts the
 * server puts together, listed in AGENTS.md under 用户写的内容原样发送. The timeline marks the message
 * as the server's (origin rebase). Lines are not wrapped: the prompts page shows them in a text box.
 */
export const REBASE_PROMPT_DEFAULT = [
  'You are in the {{phase}} phase of Vibench issue {{issueId}}: {{issueTitle}}',
  'The work is in the git worktree `{{workdir}}`, on branch `{{branch}}`. Rebase it onto `{{target}}`, the branch it will be merged into later (checked out in the project directory `{{projectPath}}`), so that the work goes on from the latest {{target}}.',
  'Transcript of the session before this one: {{previousTranscript}}',
  'Stay in this worktree. Never `cd` into the project directory, and never modify it.',
  '',
  "1. Commit any uncommitted changes in this worktree, with messages you write yourself, following the repository's commit conventions.",
  '2. Rebase onto {{target}}: `git rebase {{target}}`. Resolve conflicts by keeping the intent of both sides; if you cannot tell what the right result is, ask the user.',
  '3. If rebase had conflicts, use `vibench issue`, `vibench plan show`, and `vibench submission verification` (exact CLI usage is in the session instructions) to understand the intended behavior, then verify only the features affected by the conflicted files. If conflicts only affect documentation, lockfiles or generated files without changing behavior, you may skip verification, but explain why.',
  "4. Run the checks the repository's instructions require for the parts the conflicts touched. Fix what the rebase broke in this worktree and commit the fixes.",
  '',
  'Do not merge into {{target}}. Never force-push, never delete branches, never touch other worktrees, and do not remove this worktree.',
  '5. Finish with a report: rebased or not, the new base (`git merge-base {{target}} {{branch}}`), whether rebase had conflicts and in which files, and the checks you ran with their results.',
  'After the rebase, this session goes on in this worktree: make any further changes you are asked for in `{{workdir}}` and commit them to `{{branch}}` (that is "the current branch"), never in the project directory or on {{target}}.',
].join('\n');

/** The merge prompt's variables: only what phase and target say differs. */
export const REBASE_VARIABLES: PromptVariable[] = MERGE_VARIABLES.map((variable) => {
  if (variable.name === 'phase') return { ...variable, description: '阶段名，rebase 时是 rebase' };
  if (variable.name === 'target') return { ...variable, description: '目标分支：建 worktree 时项目目录所在的分支，rebase 到它上面' };
  return variable;
});

/** What the preview shows when no issue is chosen. */
export const REBASE_SAMPLE: PromptValues = { ...MERGE_SAMPLE, phase: 'rebase' };
