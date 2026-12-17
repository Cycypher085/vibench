// The API the command line uses in a session or as an approved client (/agent/v1).
// A session reads its own project and a client selects a project with X-Vibench-Project.
// Only sessions may write comments or submit a Reporter report here in API 59.
//
// Sessions are numbered from 1, oldest first, over the issue's sessions as the session note numbers
// them; side agents' sessions are not among them.

import type { VerificationVerdict } from './verification.ts';
import type { Open } from './common.ts';
import type { AttentionReason, IssueStatus, Workspace } from './issues.ts';
import type { PlanDecision, VersionState } from './items.ts';
import type { MessageOrigin, SessionSource, SessionStatus, SessionSummary } from './sessions.ts';

/** GET /agent/v1/issue answers with `{ issue: AgentIssue }` (`vibench issue`). */
export interface AgentIssue {
  number: number;
  dependsOn: { number: number; title: string; status: Open<IssueStatus> }[];
  id: string;
  title: string;
  /** The prompt, exactly as written. */
  description: string;
  /** null when there is none. */
  extraRequirements: string | null;
  status: Open<IssueStatus>;
  workspace: Open<Workspace>;
  /** A worktree issue's, once it has started; null for a main-branch issue and before the first start. */
  worktree: AgentWorktree | null;
  /** The description's files, oldest first. Optional: a server from before attachments does not send it. */
  attachments?: AgentAttachment[];
  /** How many comments the issue has (`vibench comments`). Optional: a server from before comments does not send it. */
  comments?: number;
}

/** An attachment as the session's device has it: delivered there when the session asks. */
export interface AgentAttachment {
  name: string;
  mime: string;
  size: number;
  /** Where the copy is on the session's device; null when it could not be delivered. */
  path: string | null;
  /** Why it could not be delivered (the device is offline, the write failed); null when it was. */
  error: string | null;
}

export interface AgentWorktree {
  /** The actual task branch. */
  branch: string;
  /** The branch the work merges into. */
  target: string;
  /** The issue's working directory. */
  path: string;
}

/** GET /agent/v1/sessions answers with `{ sessions: AgentSessionSummary[] }`, oldest first (`vibench sessions`). */
export interface AgentSessionSummary {
  /** From 1, oldest first: what `vibench session <index>` takes. */
  index: number;
  id: string;
  name: string;
  /**
   * The title; for a session without one its Goal (the first 100 characters, as one line), else the
   * first non-blank line of its first message: as the session note shows it (shownTitle in @vibench/prompts).
   */
  title: string;
  status: Open<SessionStatus>;
  /** The first sentence of its summary; null while none has been read. */
  summaryFirstSentence: string | null;
  /** Absolute path of the agent's own record of the session; null until the agent reported one. */
  transcriptPath: string | null;
  /** The issue's main session: the newest one. */
  main: boolean;
  /** The session the command runs in. */
  current: boolean;
}

/** GET /agent/v1/sessions/:index answers with `{ session: AgentSessionDetail }` (`vibench session <index>`). */
export interface AgentSessionDetail extends AgentSessionSummary {
  /** Latest applied report; absent when talking to a server from before Reporter. */
  report?: {
    conclusion: string;
    at: string;
    /** Optional for older servers; null when development does not apply. */
    development?: 'done' | 'unfinished' | 'none' | null;
    verification?: 'done' | 'none';
    verdict?: VerificationVerdict | null;
  } | null;
  /** The first message, exactly as it was sent. */
  prompt: string;
  /** How many turns it has: how many messages were sent to the agent. Optional: a server from before the turns does not send it. */
  turns?: number;
  /**
   * The last turn: the message sent to the agent that began it, and the last text the agent wrote in it
   * (null while there is none). null when nothing was sent. Optional like `turns`.
   */
  lastTurn?: { index: number; message: AgentUserMessage; reply: { text: string; at: string } | null } | null;
  /** Its summary in full, as the web shows it; null while nobody has looked for one. */
  summary: SessionSummary | null;
  /** Where it runs: the summary's path is relative to it. */
  cwd: string;
  createdAt: string;
  /** When the agent first got ready; null if it never did. */
  startedAt: string | null;
  endedAt: string | null;
}

/**
 * GET /agent/v1/sessions/:index/messages?last=N (N up to 200) answers with
 * `{ messages: AgentMessage[] }`, the last N of the session oldest first
 * (`vibench session <index> --messages N`): the messages sent to the agent, the first one included,
 * with `origin` when the server put one together; the agent's text; and each tool call folded into
 * its name and key parameter, e.g. the file path or the command.
 */
export type AgentMessage =
  | { kind: 'user_message'; text: string; origin?: Open<MessageOrigin>; at: string }
  | { kind: 'assistant_text'; text: string; at: string }
  | { kind: 'tool_call'; name: string; summary: string; at: string };

/** A message sent to the agent: one begins every turn. */
export type AgentUserMessage = Extract<AgentMessage, { kind: 'user_message' }>;

/**
 * GET /agent/v1/sessions/:index/transcript answers with `{ turns: AgentTurn[] }`, the whole conversation
 * of the session oldest first (`vibench session <index> --transcript`). Every message sent to the agent
 * begins a turn; what comes before the first one (normally nothing) is part of turn 1. The same rule
 * gives AgentSessionDetail's `turns` and `lastTurn`.
 */
export interface AgentTurn {
  /** From 1. */
  index: number;
  /** In order: the message that began the turn, then the agent's text and tool calls. */
  messages: AgentMessage[];
}

/**
 * GET /agent/v1/plan?version=N answers with `{ plan: AgentPlan }` (`vibench plan [--version N]`):
 * the text of that version, the latest (the highest number) when none is asked for, and every version.
 */
export interface AgentPlan {
  version: number;
  /** Exactly as the agent wrote it. */
  content: string;
  /** Destination on the calling session’s device. Null for clients and for sessions without a device home. */
  downloadPath: string | null;
  /** Oldest first, the shown one included. */
  versions: AgentPlanVersion[];
}

/** A version of the issue's plan and what the user made of it, without its text. */
export interface AgentPlanVersion {
  version: number;
  /** SHA-256 of this version's exact UTF-8 content. */
  sha256: string;
  state: Open<VersionState>;
  /** The session that brought it, by its index. */
  sessionIndex: number | null;
  /** What the user selected and wrote on it: sent with a revise, the draft while pending. */
  annotations: Array<{ quote: string; comment: string }>;
  /** The comment on the plan as a whole; null when there is none. */
  comment: string | null;
  decision: Open<PlanDecision> | null;
  decidedAt: string | null;
  createdAt: string;
}

/** A file of a report the command line sends (POST /agent/v1/reports): where it is, its name, size and hash. */
export interface AgentFileEntry {
  path: string;
  name: string;
  size: number;
  sha256: string;
  modifiedAt: string | null;
}

/** GET /agent/v1/issues: issues of the credential’s project, in number order. */
export interface AgentIssueListItem {
  /** Both fields are present for every caller from API 60. Older servers may omit them. */
  attention?: AttentionReason | null;
  updatedAt?: string;
  number: number;
  title: string;
  status: Open<IssueStatus>;
  current: boolean;
}

/** POST /agent/v1/reports: manifest JSON plus content parts named by their absolute path. */
export interface AgentReportManifest {
  development?: 'done' | 'unfinished' | 'none';
  verification: 'done' | 'none';
  verdict?: 'pass' | 'fail' | 'needs_user';
  confirmItems?: string[];
  conclusion: string;
  title?: string;
  sessionTitle?: string;
  summary?: string;
  report?: AgentFileEntry;
  reviewReport?: AgentFileEntry;
  plan?: AgentFileEntry;
  evidence?: AgentFileEntry[];
  artifacts?: AgentFileEntry[];
}
export interface AgentReportResult {
  report: { id: string; staged: true };
  message: string;
}

/** A file of a submission or an artifact on the requesting session's device, or why it is unavailable. */
export interface AgentFile {
  name: string;
  mime: string;
  size: number;
  path: string | null;
  unavailable: string | null;
}

/**
 * GET /agent/v1/submissions/:kind?number=N answers with `{ submission: AgentSubmission | null }`
 * (`vibench submission verification|review [--number N]`): that verification or Code Review of the
 * issue, the latest when no number is asked for; null when there is none.
 */
export interface AgentSubmission {
  kind: 'verification' | 'review';
  /** Its "第 N 次". */
  number: number;
  /** Whether this is the newest of its kind, voided ones included. */
  latest: boolean;
  /** Code Review has no verdict. */
  verdict: Open<VerificationVerdict> | null;
  conclusion: string | null;
  confirmItems: string[];
  sessionIndex: number | null;
  sessionName: string | null;
  sessionSource: Open<SessionSource> | null;
  submittedAt: string;
  invalidatedAt: string | null;
  /** content: the report's text, when the server keeps its bytes. */
  report: (AgentFile & { content: string | null }) | null;
  /**
   * The verification plan file: only verifications from before Reporter have one, null otherwise.
   * Absent from a server before API 72.
   */
  verificationPlan?: AgentFile | null;
  /** The evidence. */
  files: AgentFile[];
  /** Every submission of the kind, oldest first, voided ones included. */
  submissions: {
    number: number;
    verdict: Open<VerificationVerdict> | null;
    sessionIndex: number | null;
    submittedAt: string;
    invalidatedAt: string | null;
    conclusion: string | null;
  }[];
}

/** The kinds of material `vibench tree --type` takes, in the order the tree lists them. */
export type AgentTreeType = 'attachment' | 'plan' | 'artifact' | 'verification' | 'review';

/**
 * GET /agent/v1/tree?full=1&type=T answers with `{ tree: AgentIssueTree }` (`vibench tree [--full]
 * [--type T]`): what the issue has, as it is now, read at once. The session note lists the same for
 * every kind, without full, as it was when the session was created. Only the metadata: no text, no
 * file is delivered. A kind is null when another one was asked for; each lists oldest first.
 */
export interface AgentIssueTree {
  number: number;
  /** Whether the file groups list their files; without it they only count them. */
  full: boolean;
  /** The one kind asked for; null for every kind. */
  type: AgentTreeType | null;
  /** The description's attachments, by name, in the order they were added (`vibench issue`). */
  attachments: string[] | null;
  /** Every version of the plan, without its text or file (`vibench plan show --version N`). */
  plan: { version: number; state: Open<VersionState> }[] | null;
  artifacts: AgentTreeArtifacts | null;
  /** By number (`vibench submission verification --number N`). */
  verifications: AgentTreeCheck[] | null;
  /** By number (`vibench submission review --number N`). */
  reviews: AgentTreeCheck[] | null;
}

/**
 * Every artifacts submission by number, each with the files it brought, even when a later one brought
 * the same name again; and the artifacts' versions no submission brought (a verification's files from
 * before Reporter).
 */
export interface AgentTreeArtifacts {
  submissions: { number: number; title: string; files: AgentTreeFiles<AgentTreeArtifactFile> }[];
  unsubmitted: AgentTreeFiles<AgentTreeArtifactFile>;
}

/**
 * A file an artifacts submission brought, or an artifact's version none brought. name: the file's
 * name as it was submitted. artifact: the artifact it is a version of, named and numbered as `vibench
 * artifact <name> --version N` takes them; its name differs from the file's where a migration renamed
 * the artifact afterwards. null for a file that is no version of one.
 */
export interface AgentTreeArtifactFile {
  name: string;
  artifact: { name: string; version: number } | null;
}

/** A verification or a Code Review, with how many files it has in each role. */
export interface AgentTreeCheck {
  number: number;
  /** A verification's; null for a Code Review. */
  verdict: Open<VerificationVerdict> | null;
  /** A verification that never applied: only old ones. */
  invalidated: boolean;
  report: AgentTreeFiles;
  /** Only verifications from before Reporter have one. */
  verificationPlan: AgentTreeFiles;
  evidence: AgentTreeFiles;
}

/** The files of one group: how many, and with full each in its place in the submission; null without full. */
export interface AgentTreeFiles<Entry = string> {
  count: number;
  listed: Entry[] | null;
}

export interface AgentArtifact {
  name: string;
  version: number;
  /**
   * Oldest first. submissionTitle: the title of the artifacts submission that brought the version;
   * null for a version none brought (a verification's file from before Reporter).
   */
  versions: { version: number; submissionTitle: string | null; sessionIndex: number | null; createdAt: string }[];
  file: AgentFile;
}

/** Raw activity snapshot; display wording belongs to the web. */
export interface AgentActivity {
  at: string;
  kind: string;
  sessionIndex: number | null;
  data: Record<string, unknown>;
}

/**
 * GET /agent/v1/comments answers with `{ comments: AgentComment[] }`, oldest first (`vibench comments`);
 * POST /agent/v1/comments with AgentCommentInput answers with `{ comment: AgentComment }`.
 */
export interface AgentComment {
  at: string;
  /** Exactly as written. */
  text: string;
  /**
   * user: written in Vibench. agent: written with `vibench comment` by a session of issueNumber, as it
   * was named then; sessionIndex is its number there (`vibench session <n> --issue <N>`), null once it
   * has been deleted. Coordinator title and Worker name are snapshots. A null worker denotes the Router.
   */
  author: { type: 'user' } | { type: 'client'; name: string }
    | { type: 'coordinator'; title: string | null; worker: string | null }
    | { type: 'agent'; issueNumber: number; sessionName: string; sessionIndex: number | null };
  /** The operation it was written with. Absent: written on its own. */
  action?: 'cancelled' | 'shelved';
}

/** POST /agent/v1/comments (`vibench comment`): not blank, at most 8192 characters, kept exactly as written. */
export interface AgentCommentInput {
  text: string;
}
