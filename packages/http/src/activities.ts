// The issue's activity history, across sessions. Tool calls stay in the session timeline.
// kb/docs/glossary.md lists the values of the types here: a change goes there in the same commit.

import type { VerificationVerdict } from './verification.ts';
import type { AgentId, Open } from './common.ts';
import type { AttentionReason, IssueState, QueueKind, Workspace } from './issues.ts';
import type { VersionState } from './items.ts';
import type { Question } from './requests.ts';
import type { Delivery, PausedBy, RequestState, UsageLimitView } from './sessions.ts';

export type AttentionOutcome = 'handled' | 'shelved';
/**
 * Why the server did not resume a session interrupted with its dispatcher (resume_needed's note,
 * and the session_interrupted activity's notResumed): one of the three, or the code of the
 * startError that refused the server's resume in its preflight, whose raw text is then the issue's
 * errorText (kb/docs/server-api.md「需要关注」).
 */
export type ResumeNeededNote = Open<'recently_resumed' | 'auto_resume_off' | 'session_lost'>;

export type ActivityKind = keyof ActivityDataByKind;

/** Draft edits and started-issue workspace switches keep the values as written; dependency titles are captured at the time of the edit. */
export type IssueEditChange = {
  [Field in keyof IssueEditValues]: { field: Field; before: IssueEditValues[Field]; after: IssueEditValues[Field] };
}[keyof IssueEditValues];

interface IssueEditValues {
  title: string;
  description: string;
  extraRequirements: string | null;
  agent: Open<AgentId>;
  model: string;
  effort: string | null;
  initialKind: Open<'planning' | 'design' | 'default'>;
  designSkills: boolean;
  planMode: boolean;
  workspace: Open<Workspace>;
  dependsOn: { number?: number; id: string; title: string }[];
  /** The attachments' names, oldest first. */
  attachments: string[];
}

/**
 * Immutable snapshots. Only a failed interrupt is later supplemented with its error, and a request
 * for verification with what cancelled it.
 */
export interface ActivityDataByKind {
  usage_limit: Pick<UsageLimitView, 'resetsAt' | 'window' | 'continueAt' | 'manualReason'> & { text: string };
  usage_limit_continued: { by: 'auto' | 'manual'; resumed: boolean };
  usage_limit_auto_cancelled: Record<string, never>;
  created: { title: string; description: string; extraRequirements: string | null; by?: IssueCreator };
  /** Coordinator titles are snapshots. Reopening keeps the same relationship. */
  coordinator_started: { coordinatorId: string; title: string | null; reopened: boolean };
  coordinator_ended: { coordinatorId: string; title: string | null };
  /** An actual change from Deck or a Coordinator tool, independent of execution. */
  state_changed: { from: IssueState; to: IssueState; by: IssueStateActor };
  /** In the source issue when its session creates a draft. Names and title are snapshots. */
  issue_created: { issueId: string; issueNumber: number; title: string; sessionId: string; sessionName: string };
  edited: { changes: IssueEditChange[] };
  session_started: {
    /** Client snapshot when a command-line request started the session. */
    by?: ClientActor;
    /** The session's name. Activities recorded before sessions had names carry `phase` instead. */
    name?: string;
    /** Only on activities recorded before sessions had names: a client shows `name ?? phase`. */
    phase?: Open<'planning' | 'execution' | 'merge'>;
    trigger: 'start' | 'retry' | 'resume' | 'auto_resume';
    agent: Open<AgentId>;
    /** null for historical sessions with an unknown configuration. */
    model: string | null;
    effort: string | null;
    continued?: true;
    /** The beginning of a message sent while resuming. */
    text?: string;
  };
  question: { requestId: string; count: number };
  plan_version: { versionId: string; itemId: string; version: number; title: string | null };
  /** The user deleted the whole plan: versions, how many it had. Its plan_version and plan_executed went with it. */
  plan_deleted: { itemId: string; versions: number };
  /**
   * The user deleted one version of the plan, the others stay: version is its number. Its plan_version
   * and plan_executed went with it. The ids are as they were then; nothing rewrites them later.
   */
  plan_version_deleted: { itemId: string; versionId: string; version: number };
  plan_executed: {
    versionId: string;
    itemId: string;
    version: number;
    agent: Open<AgentId>;
    model: string | null;
    effort: string | null;
  };
  agent_reply: { excerpt: string; length: number };
  user_message: { excerpt: string; length: number };
  interrupt: { error?: string };
  error: { text: string };
  /**
   * paused: the agent was not at work, the server keeps the session paused until the user acts.
   * pausedBy, idleMinutes: as on the session_interrupted item, the server released the process.
   */
  session_interrupted: { notResumed?: ResumeNeededNote; paused?: true; pausedBy?: PausedBy; idleMinutes?: number };
  /**
   * direct: ended without a verification verdict (完成), from any state but pending_acceptance, a
   * draft too. Absent when the user confirmed the verdict (确认通过), on the merge (stage merged)
   * and on activities recorded before the distinction, which stay 确认通过.
   */
  accepted: { stage?: 'to_merge' | 'merged'; direct?: true };
  cancelled: Record<string, never>;
  reopened: Record<string, never>;
  shelved: { reason: Open<AttentionReason> };
  /**
   * A session asked for verification (its sessionId). cancelled, once the request is gone without an
   * verification: the user cancelled it, or the session's turn did not end normally (an error, an
   * interrupt, the usage limit, or the session ended or failed). Starting the verification is a
   * session_started of the verification session.
   */
  verification_requested: { cancelled?: 'user' | 'turn_failed' | 'settings_changed' };
  review_requested: { cancelled?: 'user' | 'turn_failed' | 'settings_changed' };
  /** A session submitted a Code Review (its sessionId): number is the submission's "第 N 次". */
  review_submitted: { number: number };
  /** A session submitted a verification verdict (its sessionId): number is the submission's "第 N 次". */
  verification_submitted: { number: number; verdict: Open<VerificationVerdict> };
  /** Before Reporter, a verification session submitted its plan first. Nothing records it any more. */
  verification_plan_uploaded: Record<string, never>;
  /** A session made an artifacts submission (its sessionId): count is the number of its files. */
  artifacts_submitted: { submissionId: string; title: string; count: number };
  /**
   * The user deleted an artifacts submission: its title and how many files it had, as they were. Its
   * artifacts_submitted went with it; the files on the device stay.
   */
  artifacts_deleted: { submissionId: string; title: string; count: number };
  /** The issue queued for the main branch. version: the plan's; auto: 确认通过后自动合并. */
  queued: { kind: Open<QueueKind>; version?: number; auto?: true; by?: ClientActor };
  /**
   * Its queue entry is gone: started (bypass: 立即开始), failed to start (code, message), cancelled by
   * the user, or dropped as the issue left waiting.
   */
  dequeued: {
    kind: Open<QueueKind>;
    outcome: Open<'started' | 'failed' | 'cancelled' | 'dropped'>;
    bypass?: true;
    code?: string;
    message?: string;
  };
  /** The issue let its place on the main branch go: a verification passed, or the user released it. */
  main_released: { by: Open<'verification' | 'user'> };
  /** A session of the issue that writes code worked again after it was released (its sessionId). */
  main_reclaimed: Record<string, never>;
  /**
   * The task branch, without commits of its own, was fast-forwarded to the target (快进): from and
   * to are its head before and after, commits how many it moved by.
   */
  worktree_fast_forwarded: { target: string; from: string; to: string; commits: number };
  /** Words kept exactly as written. Its sessionId is always null: an agent's session may be another issue's. */
  comment: {
    text: string;
    /** A snapshot of the user, coding session or command-line client that wrote the comment. */
    author: CommentAuthor;
    /** The operation it was written with, in the same transaction. Absent: written on its own. */
    action?: { activityId: string; kind: 'cancelled' | 'shelved' };
  };
}

/** The client name at the time of its action. */
export type ClientActor = { type: 'client'; clientId: string; name: string };

export type IssueCreator =
  | { type: 'coordinator'; coordinatorId: string; title: string | null; worker: string | null; sessionId: string }
  | ClientActor
  | { type: 'agent'; issueId: string; issueNumber: number; sessionId: string; sessionName: string };

export type CommentAuthor = { type: 'user' } | IssueCreator;

export type IssueStateActor = Extract<CommentAuthor, { type: 'user' | 'coordinator' }>;

/** Live state read from the request, plan version or message, rather than copied into its snapshot. */
export interface ActivitySubjectByKind {
  question: {
    state: Open<RequestState>;
    questions: { question: Question; answer?: { labels: string[]; custom?: string } }[];
    comment?: string;
    reply?: { itemId: number; excerpt: string; length: number };
    viaMessage: boolean;
  };
  plan_version: { state: Open<VersionState>; annotationCount: number; comment?: string };
  user_message: { delivery: Open<Delivery> };
}

export interface IssueActivityBase {
  /** act_… */
  id: string;
  issueId: string;
  sessionId: string | null;
  /** The session timeline item to scroll to, when there is one. */
  sessionItemId: number | null;
  attention: { since: string; until: string | null; outcome: Open<AttentionOutcome> | null } | null;
  createdAt: string;
  updatedAt: string;
}

/** Closed kinds for the server; kind, snapshot and live subject agree. */
export type KnownIssueActivity = {
  [Kind in ActivityKind]: IssueActivityBase & {
    kind: Kind;
    data: ActivityDataByKind[Kind];
  } & (Kind extends keyof ActivitySubjectByKind ? { subject: ActivitySubjectByKind[Kind] } : { subject?: never });
}[ActivityKind];

/** A later server may send a kind the client does not yet know. */
export type UnknownIssueActivity = IssueActivityBase & {
  kind: string;
  data: Record<string, unknown>;
  subject?: Record<string, unknown>;
};

export type IssueActivity = KnownIssueActivity | UnknownIssueActivity;

/** POST /api/issues/:issueId/comments. The server supplies the author. */
export interface IssueCommentInput {
  text: string;
}

export interface IssueCommentResponse {
  activity: IssueActivity;
}
