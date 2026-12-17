// worktree issues: the worktree an issue works in, merging it back, and recycling it once the issue
// ends. kb/docs/server-api.md describes the rules; kb/plans/2026-10-22-worktree-issues.md the design.
// kb/docs/glossary.md lists the values of the types here: a change goes there in the same commit.

import type { ClaudeProvider } from './claude-api.ts';
import type { AgentSelection } from './follow-ups.ts';
import type { AgentId, Open } from './common.ts';
import type { PromptSegment, PromptVariable } from './prompts.ts';

/**
 * Worked out by the server from the issue and its worktree, never stored. active: in use (or not
 * looked at yet). missing: the directory is gone while the issue is still open, deleted in a
 * terminal or not rebuilt after reopening; it can be rebuilt. recycling: the issue ended and the
 * directory is being removed. recycled: removed after the issue ended. recycle_failed: removing it
 * failed, see `problem`.
 */
export type WorktreeState = 'active' | 'missing' | 'recycling' | 'recycled' | 'recycle_failed';

/** The step that failed: looking at the worktree, removing it, or making it again. */
export type WorktreeProblemAction = 'observe' | 'recycle' | 'rebuild';

/**
 * The worktree of an issue that runs in one: what vibench decided (where, which branches, whether
 * it removed it) next to what git said the last time the server looked. Made at the issue's first
 * start; its path is the working directory of every session of the issue from then on.
 */
export interface IssueWorktree {
  /** The issue's working directory. Never changes, a rebuild makes it again at the same path. */
  path: string;
  /** The actual task branch, matching Issue.run.taskBranch when created. */
  branch: string;
  /** The branch the project directory was on when the worktree was made; the work merges into it. */
  target: string;
  /**
   * The commit the branch's own work starts from: where the worktree started or was rebuilt from,
   * moved on when the branch is fast-forwarded or rebased onto the target. Tells "no commits yet"
   * from "merged", and is where a Code Review's diff starts.
   */
  baseCommit: string;
  /** The project's master device, where the worktree is. */
  deviceId: string;
  createdAt: string;
  /** When vibench removed the directory; null again once rebuilt. */
  recycledAt: string | null;
  /** Whether recycling deleted the branch as well, which it does only when it was merged. null until recycled. */
  branchDeleted: boolean | null;
  /** Where recycling copied the worktree's tmp/ to; null when there was none or it was not recycled. */
  preservedPath: string | null;
  /** The last look, which may be old: the device can be offline. null before the first one. */
  observation: WorktreeObservation | null;
  /** The last failure of looking, recycling or rebuilding; cleared once that succeeds. */
  problem: WorktreeProblem | null;
  state: Open<WorktreeState>;
}

/**
 * What git said about the worktree at `checkedAt` (the dispatcher's worktree.status plus the time
 * the server asked). The values about the branch are null when the branch is gone, `dirty` when the
 * directory is.
 */
export interface WorktreeObservation {
  checkedAt: string;
  /** The directory is there and is the root of a worktree. */
  exists: boolean;
  branchExists: boolean;
  /** The branch's last commit. */
  head: { commit: string; subject: string; committedAt: string } | null;
  /** Commits on the branch that the target does not have. */
  ahead: number | null;
  /** Commits on the target that the branch does not have. */
  behind: number | null;
  /** git merge-base of the target and the branch; null when either is gone, or looked at before it was reported. */
  mergeBase: string | null;
  /** Uncommitted changes in the worktree (entries of git status), ignored files left out. */
  dirty: number | null;
  /** Merging the branch into the target would conflict. */
  wouldConflict: boolean | null;
  /** The branch's head is an ancestor of the target: merged, or no commits of its own yet. */
  integrated: boolean | null;
}

/** `detail` is the raw error text, e.g. git's stderr, to be shown as is. */
export interface WorktreeProblem {
  action: Open<WorktreeProblemAction>;
  code: string;
  message: string;
  detail?: string;
  at: string;
}

/** GET /api/issues/:id/merge/preview: the first message of a merge session, exactly as it would be sent now. */
export interface MergePreview {
  selection: AgentSelection;
  text: string;
  /** `text` in pieces: the prompt's own text and what each variable was filled in with. */
  segments: PromptSegment[];
  /** The variables of the merge prompt, with what each one is: the editor's hints. */
  variables: PromptVariable[];
  target: string;
}

/**
 * POST /api/issues/:id/merge, which answers with a StartResult. The agent selection of the merge
 * session, chosen like for executing a plan. interrupt: the current session is at work and the
 * user agreed to stop it.
 */
export interface MergeIssueInput {
  agent: AgentId;
  provider?: ClaudeProvider | null;
  model: string;
  effort?: string | null;
  interrupt?: boolean;
  /** Others hold the project directory: wait for it (see ExecutePlanInput). */
  queue?: boolean;
  /** Merge although others hold the project directory. */
  acknowledgeMainBusy?: boolean;
  /**
   * The first message as the user changed it in the merge dialog, sent exactly as written for this
   * merge only (a queued merge keeps it). Left out when the user changed nothing: the server renders
   * the merge prompt when the session starts. Not blank.
   */
  prompt?: string;
}

/** GET /api/issues/:id/rebase/preview: the first message of a rebase session, exactly as it would be sent now. */
export interface RebasePreview {
  selection: AgentSelection;
  text: string;
  /** `text` in pieces: the prompt's own text and what each variable was filled in with. */
  segments: PromptSegment[];
  /** The variables of the rebase prompt, with what each one is: the editor's hints. */
  variables: PromptVariable[];
  target: string;
}

/**
 * POST /api/issues/:id/rebase, which answers with a StartResult. The rebase session works in the
 * worktree only, so it neither holds nor waits for the project directory. interrupt: the current
 * session is at work and the user agreed to stop it.
 */
export interface RebaseIssueInput {
  agent: AgentId;
  provider?: ClaudeProvider | null;
  model: string;
  effort?: string | null;
  interrupt?: boolean;
  /** The first message as the user changed it in the rebase dialog, sent exactly as written; see MergeIssueInput. */
  prompt?: string;
}

/** POST /api/issues/:id/worktree/recycle, for an ended issue. force: remove it with its uncommitted changes, which are lost. */
export interface RecycleWorktreeInput {
  force?: boolean;
}
