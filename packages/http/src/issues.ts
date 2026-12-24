// Issues, and what starting one returns.
// kb/docs/glossary.md lists the values of the types here: a change goes there in the same commit.

import type { ClaudeProvider } from './claude-api.ts';
import type { ClaudeRuntimeOverride } from './claude-runtime.ts';
import type { AgentId, Open, ProtocolError } from './common.ts';
import type { IssueAttachment } from './attachments.ts';
import type { IssueItemVersion } from './items.ts';
import type { BranchDelivery, Session } from './sessions.ts';
import type { IssueWorktree } from './worktrees.ts';

export type InitialKind = 'planning' | 'design' | 'default';

export type Workspace = 'main' | 'worktree';

/**
 * Why a started issue needs its user's attention; independent of its lifecycle status. The three
 * verification reasons come when a verification session's turn ends: it submitted a pass (the issue is
 * pending_acceptance, the user confirms by ending it), a fail (the user can add a rework session),
 * or nothing (the user can tell it to submit). The server stopping a session's background tasks is
 * no reason of its own: the session says so (Session.backgroundStop), the turn settles as any other.
 */
export type AttentionReason =
  | 'question'
  | 'plan'
  | 'error'
  | 'usage_limit'
  | 'turn_end'
  | 'interrupted'
  | 'resume_needed'
  | 'reopened'
  | 'verification_passed'
  | 'verification_failed'
  | 'verification_needs_user'
  | 'development_done'
  | 'verification_missing'
  | 'review_missing'
  | 'merge_ready'
  | 'merge_incomplete'
  | 'merge_verification_failed'
  | 'merge_needs_user'
  | 'queue_failed';

/**
 * Execution status: draft, waiting (排队中: a queue entry waits for the main branch, Issue.run.queue), running,
 * error, usage_limited, pending_acceptance (an Agent verification passed the work; the user ends the
 * execution), pending_merge, done and cancelled. needs_attention is a name taken for a later stage.
 */
export type IssueStatus =
  | 'draft'
  | 'waiting'
  | 'running'
  | 'needs_attention'
  | 'pending_acceptance'
  | 'pending_merge'
  | 'done'
  | 'cancelled'
  | 'usage_limited'
  | 'error';

export type IssueState = 'open' | 'done' | 'dropped';

export interface IssueCore {
  id: string;
  projectId: string;
  /** Immutable project-local number, allocated from 1. */
  number: number;
  title: string;
  /** The prompt, exactly as written. */
  description: string;
  /**
   * The files of the description, oldest first. `![[name]]` in it refers to the one of that name.
   * Changed only by saving a draft, like the description.
   */
  attachments: IssueAttachment[];
  dependsOn: string[];
  state: Open<IssueState>;
  planned: boolean;
  createdAt: string;
  /** Last change to the issue itself. Compare revision for the full view. */
  updatedAt: string;
  endedAt: string | null;
}

export interface IssueRun {
  /** Delivery from the newest session that has a recorded branch. */
  delivery: BranchDelivery | null;
  /**
   * The worktree of a worktree issue, made at its first start. null for main-branch issues and for
   * worktree issues that have not started.
   */
  worktree: IssueWorktree | null;
  deviceId: string | null;
  /** Persisted task branch, including any collision suffix. */
  taskBranch: string;
  /** Initial session configuration; immutable after the issue starts. */
  agent: AgentId;
  provider: Open<ClaudeProvider> | null;
  model: string;
  effort: string | null;
  initialKind: InitialKind;
  designSkills: boolean;
  /** null: follow the prompts page execution default, then the built-in default. */
  executeAgent: AgentId | null;
  executeProvider: Open<ClaudeProvider> | null;
  executeModel: string | null;
  executeEffort: string | null;
  planMode: boolean;
  workspace: Open<Workspace>;
  /** null when there is none. */
  extraRequirements: string | null;
  /** Whether to automatically start verification after completed development. */
  verificationMode: 'auto' | 'off';
  /**
   * What verification sessions run on; all null: follow the prompts page default.
   * Changes apply only to sessions started later.
   */
  verificationAgent: AgentId | null;
  verificationProvider: Open<ClaudeProvider> | null;
  verificationModel: string | null;
  verificationEffort: string | null;
  autoReview: boolean;
  reviewAgent: AgentId | null;
  reviewProvider: Open<ClaudeProvider> | null;
  reviewModel: string | null;
  reviewEffort: string | null;
  /** Set after verification while waiting for merge; retained while a merge session runs. */
  toMergeAt: string | null;
  /** All null: follow the prompts page merge default. */
  mergeAgent: AgentId | null;
  mergeProvider: Open<ClaudeProvider> | null;
  mergeModel: string | null;
  mergeEffort: string | null;
  /**
   * A worktree issue entering To Merge queues its merge at once (确认通过后自动合并). Editable after
   * starting; it counts only at the moment the issue enters To Merge. Stored on main-branch issues too.
   */
  autoMerge: boolean;
  /**
   * The issue's queue entry (排队): the one that waits (status waiting), or the one that failed to
   * start while the attention is queue_failed. null otherwise.
   */
  queue: IssueQueue | null;
  /** While the issue holds a place on the main branch (持有主分支). */
  mainHold: MainHold | null;
  /** When the issue last let its place go (释放主分支); null when it has not, or took it again since. */
  mainReleasedAt: string | null;
  /**
   * The issue's changes to the account's Claude runtime, for every Claude session it starts from
   * now on (Codex sessions ignore it); null when it follows the account in everything. Changes apply
   * only to sessions started later.
   */
  claudeRuntimeOverride: ClaudeRuntimeOverride | null;
  status: Open<IssueStatus>;
  /**
   * Raw error text of the last failure, to be shown as is. Also while the issue is running, when
   * the server's resume after a dispatcher restart was refused in its preflight (attention
   * resume_needed, its note the startError's code): that refusal's text.
   */
  errorText: string | null;
  /**
   * null means no attention, no shelf, or not ended. reportId: the Reporter report that raised the
   * attention (session_reports id), compare it with `session.report.id` before showing that
   * report's contents; null when no report raised it (a turn that called no tool, a failed
   * Reporter, an error, a question). note: for resume_needed a ResumeNeededNote; null otherwise.
   */
  attention: { reason: Open<AttentionReason>; since: string; note: string | null; reportId: string | null } | null;
  shelf: { reason: Open<AttentionReason>; at: string } | null;
  endedAt: string | null;
  /**
   * The issue's main session (主会话): the newest of its sessions. The issue's status, attention,
   * retry and automatic resumes follow it alone.
   */
  session: Session | null;
  /**
   * Every session of the issue, oldest first: executing a plan, merging or the user adding a
   * session appends one.
   */
  sessions: Session[];
}

/** The issue with its execution and board placement. */
export interface Issue extends IssueCore {
  run: IssueRun;
  board: { categoryId: string };
  /** Version of the entire view, including execution and board placement. */
  revision: string;
}

/**
 * What a reference to an Issue shows: a card or `#N` in a Thread, a row to choose a dependency from.
 * Made by issueRef in @vibench/connection/issue-ref, on the Server and in the Web alike.
 */
export interface IssueRef {
  id: string;
  number: number;
  title: string;
  /** The start of the description, at most 200 UTF-16 code units, never cut inside a character. */
  summary: string;
  state: Open<IssueState>;
  /** IssueCore.updatedAt: tells which of a read and a push is newer. */
  updatedAt: string;
}

/** GET /api/projects/:projectId/issues/refs: every Issue of the project, closed ones too, the highest number first. */
export interface IssueRefsResponse {
  issues: IssueRef[];
}

/** The fields of a new issue, and of the changes to a draft. Text is sent exactly as the user typed it. */
export interface IssueInput {
  /** Legacy input. A device other than the project’s main device is rejected. */
  deviceId?: string | null;
  agent?: AgentId;
  provider?: ClaudeProvider | null;
  model?: string;
  effort?: string | null;
  title: string;
  /** The prompt. Saved and sent exactly as written. */
  description: string;
  /**
   * The complete list of the issue's attachments: ids of ones it has (ii_…) and of uploads to add
   * (upl_…). Those it has and this leaves out are deleted. Left out: unchanged. Only for a draft;
   * a started issue refuses it like the description (409 issue_not_editable).
   */
  attachments?: string[];
  workspace: Workspace;
  initialKind?: InitialKind;
  designSkills?: boolean;
  /** null: follow the prompts page execution default, then the built-in default. */
  executeAgent?: AgentId | null;
  executeProvider?: ClaudeProvider | null;
  executeModel?: string | null;
  executeEffort?: string | null;
  planMode: boolean;
  /** null when not set. Never blank: the server refuses that. */
  extraRequirements: string | null;
  /**
   * Follow-up settings remain editable after starting. New issues default to verification on,
   * review off; null selections follow the prompts page defaults.
   */
  autoReview?: boolean;
  reviewAgent?: AgentId | null;
  reviewProvider?: ClaudeProvider | null;
  reviewModel?: string | null;
  reviewEffort?: string | null;
  mergeAgent?: AgentId | null;
  mergeProvider?: ClaudeProvider | null;
  mergeModel?: string | null;
  mergeEffort?: string | null;
  /** Left out when creating: false. */
  autoMerge?: boolean;
  verificationMode?: 'auto' | 'off';
  verificationAgent?: AgentId | null;
  verificationProvider?: ClaudeProvider | null;
  verificationModel?: string | null;
  verificationEffort?: string | null;
  /**
   * Editable after starting too. Items equal to the account's runtime at the time are dropped as
   * saved, and an empty override is saved as null. Creating an issue without it: null.
   */
  claudeRuntimeOverride?: ClaudeRuntimeOverride | null;
  dependsOn: string[];
}

/**
 * 上次新建 Issue 的选择: the initial session and the four follow-up rows as the account's last new
 * issue was saved with them, one for the whole account. Creating an issue records them, and so does
 * saving a draft whose values here changed; a started issue's settings do not. A new issue's form
 * starts from them. Stored as the issue was, so `planMode` is as it went out.
 */
export type IssueChoices = Pick<
  IssueRun,
  | 'initialKind'
  | 'planMode'
  | 'designSkills'
  | 'agent'
  | 'provider'
  | 'model'
  | 'effort'
  | 'executeAgent'
  | 'executeProvider'
  | 'executeModel'
  | 'executeEffort'
  | 'autoReview'
  | 'reviewAgent'
  | 'reviewProvider'
  | 'reviewModel'
  | 'reviewEffort'
  | 'verificationMode'
  | 'verificationAgent'
  | 'verificationProvider'
  | 'verificationModel'
  | 'verificationEffort'
  | 'mergeAgent'
  | 'mergeProvider'
  | 'mergeModel'
  | 'mergeEffort'
>;

/** GET /api/issue-choices: null and null until the account saves its first issue. */
export interface IssueChoicesView {
  choices: IssueChoices | null;
  updatedAt: string | null;
}

/** What creating and starting an issue, starting a draft or resuming a session returns. */
export interface StartResult {
  issue: Issue;
  /** A 2xx response does not mean the start worked: null means the dispatcher accepted it. */
  startError: ProtocolError | null;
}

/** Executing a plan starts a session like starting an issue does; `version` is the one executed, as it stands now. */
export interface ExecuteResult extends StartResult {
  version: IssueItemVersion;
}

/**
 * Overrides only the execution session, never the issue defaults. queue: when other issues hold the
 * place it would run in, wait for it (status waiting) instead of 409 main_branch_busy; cannot be
 * combined with acknowledgeMainBusy (400). switchToWorktree wins over queue.
 */
export interface ExecutePlanInput {
  switchToWorktree?: boolean;
  acknowledgeMainBusy?: boolean;
  queue?: boolean;
  agent?: AgentId;
  provider?: ClaudeProvider | null;
  model?: string;
  effort?: string | null;
  /** Legacy input. A device other than the project’s main device is rejected. */
  deviceId?: string;
}

/**
 * Ending a busy issue requires the user to confirm interrupting its agent first; ending a worktree
 * issue whose branch is not merged or has uncommitted changes, to confirm leaving that work.
 */
export interface EndIssueInput {
  interrupt?: boolean;
  acknowledgeUnmerged?: boolean;
}

/**
 * POST /api/issues/:id/cancel. comment: kept exactly as written as a comment activity right after
 * the cancelled one; not blank, at most 8192 characters. Nothing is recorded when the cancel fails.
 */
export interface CancelIssueInput extends EndIssueInput {
  comment?: string;
}

/** POST /api/issues/:id/shelve; comment as on CancelIssueInput. */
export interface ShelveIssueInput {
  comment?: string;
}

/** PATCH /api/issues/:id compares the revision from when editing began, including run settings. */
export type UpdateIssueInput = Partial<IssueInput> & { expectedRevision: string };

export interface StartIssueInput {
  /** When starting after a save, require the revision returned by that save. */
  expectedRevision?: string;
}

export interface MoveIssueInput {
  categoryId: string;
}

/** POST /api/issues/preview; omitted context uses the initial-session defaults. */
export interface IssuePreviewInput {
  description: string;
  initialKind?: InitialKind;
  planMode?: boolean;
  designSkills?: boolean;
  agent?: AgentId;
  title?: string;
  extraRequirements?: string | null;
  issueId?: string;
}

/** The first message preview, including whether it was generated from the planning or design prompt. */
export interface IssuePreview {
  text: string;
  origin?: 'design' | 'planning';
}

export interface SwitchToWorktreeInput {
  acknowledgeDirty?: boolean;
}
/** 409 main_branch_busy: what is in the way, the holders first, then the queue entries before it. */
export interface MainBranchBusyError {
  code: 'main_branch_busy';
  message: string;
  issues: BranchHolder[];
}

/**
 * An issue in the way of a place on the main branch: one that holds it (queued false), or one whose
 * queue entry waits for it (queued true), in the order it queued.
 */
export interface BranchHolder {
  id: string;
  number: number;
  title: string;
  status: Open<IssueStatus>;
  queued: boolean;
}

/** What a queue entry does once admitted. */
export type QueueKind = 'execute' | 'start' | 'session' | 'merge';

/** Issue.run.queue. */
export interface IssueQueue {
  kind: Open<QueueKind>;
  /** The project device for new entries. Older entries retain their original device. */
  deviceId: string;
  /** The directory of the place it waits for, on `deviceId`. */
  cwd: string;
  /** When it queued. */
  since: string;
  /** Queued by 确认通过后自动合并. */
  auto: boolean;
  /** execute: the version of the plan. */
  version: number | null;
  /**
   * session: the name of the session to add; for a name left to the server, the one it would get now
   * (taken names are checked again when it is admitted).
   */
  sessionName: string | null;
  /** Its place in its queue, from 1, while it waits; null once it failed. */
  position: number | null;
  /** What it waits for now: the holders, then the entries before it. */
  blockers: BranchHolder[];
  failure: { code: string; message: string; detail?: string; at: string } | null;
}

/** Issue.run.mainHold. */
export interface MainHold {
  /** When this hold began: the last time it took the place again, else when its holding session started. */
  since: string;
  /** How many queue entries wait for the place it holds. */
  queuedBehind: number;
  /** The place it holds: the device and the directory. */
  deviceId: string;
  cwd: string;
}
