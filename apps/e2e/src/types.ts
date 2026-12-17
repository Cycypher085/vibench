// What the server's HTTP API returns, as far as the checks need it. kb/docs/server-api.md is the
// reference; these are written from it, not imported from the server.

export interface Device {
  id: string;
  name: string;
  claude: { path: string; version: string | null } | null;
  online: boolean;
  lastConnectedAt: string | null;
  lastDisconnectedAt: string | null;
}

export interface Project {
  id: string;
  deviceId: string;
  name: string;
  path: string;
}

export interface AgentSelection {
  agent: 'claude' | 'codex' | 'agy';
  model: string;
  effort: string | null;
}

export type ExecutionOverrides = Partial<AgentSelection>;

type IssueStatus =
  | 'draft'
  | 'waiting'
  | 'running'
  | 'needs_attention'
  | 'pending_acceptance'
  | 'done'
  | 'cancelled'
  | 'error';

type AttentionReason =
  | 'question'
  | 'plan'
  | 'error'
  | 'turn_end'
  | 'interrupted'
  | 'resume_needed'
  | 'reopened'
  | 'verification_passed'
  | 'verification_failed'
  | 'verification_missing'
  | 'review_missing'
  | 'verification_needs_user'
  | 'development_done';

export type InitialKind = 'planning' | 'design' | 'default';

export interface Issue {
  id: string;
  revision: string;
  number: number;
  taskBranch: string;
  projectId: string;
  categoryId: string;
  agent: AgentSelection['agent'];
  model: string;
  effort: string | null;
  title: string;
  description: string;
  initialKind: InitialKind;
  designSkills: boolean;
  executeAgent: AgentSelection['agent'] | null;
  executeModel: string | null;
  executeEffort: string | null;
  planMode: boolean;
  extraRequirements: string | null;
  /** Agent verification once the work is done (完成后自动验证). */
  verificationMode: 'auto' | 'off';
  autoReview: boolean;
  reviewAgent: AgentSelection['agent'] | null;
  reviewModel: string | null;
  reviewEffort: string | null;
  /** Verification configuration overrides; null follows the prompt-page settings. */
  verificationAgent: AgentSelection['agent'] | null;
  verificationModel: string | null;
  verificationEffort: string | null;
  status: IssueStatus;
  errorText: string | null;
  attention: { reason: AttentionReason; since: string; note: string | null } | null;
  shelf: { reason: AttentionReason; at: string } | null;
  endedAt: string | null;
  createdAt: string;
  /** The main session: the newest of sessions. */
  session: Session | null;
  /** Oldest first. */
  sessions: Session[];
  /** The files of its description, oldest first (kb/docs/server-api.md「附件」). */
  attachments: IssueAttachment[];
}

/** A file uploaded and held until an issue is saved with its id. */
export interface AttachmentUpload {
  /** upl_… */
  id: string;
  name: string;
  mime: string;
  size: number;
  width: number | null;
  height: number | null;
}

interface IssueAttachment {
  /** The attachment's id (ii_…). */
  id: string;
  /** What its placeholder `![[name]]` names. */
  name: string;
  mime: string;
  size: number;
  width: number | null;
  height: number | null;
  createdAt: string;
}

export interface Session {
  id: string;
  issueId: string;
  /** For the session that executes a plan: the planning session that brought it. For any other later session: the main session it took over from. */
  previousSessionId: string | null;
  /** Shown as it is; no rule of the server reads it. */
  name: string;
  /** null: the first line of the first message is shown instead. */
  title: string | null;
  /** Why the session was made. The server may send values not listed here. */
  source: SessionSource;
  purpose: InitialKind | null;
  /** The session note that went into its system instructions, as kept on the session. null before the notes existed. */
  sessionNote: string | null;
  report: { status: 'reporting' | 'reported' | 'failed'; turnItemId: number | null; error: string | null; conclusion: string | null; at: string | null } | null;
  /** The turn_end entries on its timeline. */
  turns: number;
  /** The summary the session wrote, as the server found and read it. null while nobody has looked for one. */
  summary: SessionSummary | null;
  /** A Code Review session's latest Code Review; null until submitted. */
  review: { number: number; submittedAt: string } | null;
  /** Latest verification verdict, independent of a review report. */
  verification: { number: number; verdict: 'pass' | 'fail' | 'needs_user'; submittedAt: string } | null;
  status: 'starting' | 'running' | 'interrupted' | 'ended' | 'failed';
  busy: boolean;
  waitingForUser: 'question' | 'plan' | 'other' | null;
  planMode: boolean;
  agentSessionId: string | null;
  agent: 'claude' | 'codex' | 'agy';
  model: string | null;
  effort: string | null;
  observedModel: string | null;
  lastSeq: number;
  endReason: string | null;
  canResume: boolean;
  /**
   * Interrupted with the dispatcher while claude was not at work, or its process released by the server
   * (idle past the time limit, or by the user): kept paused until the user acts.
   */
  paused?: boolean;
}

/**
 * start: the first session of the issue; execute: a plan; merge: a merge session; manual: added by the
 * user; summary: a side agent the server started to find a session's summary, never one of the issue's sessions;
 * verification: the session the server started to check the work once the main session asked for verification.
 */
type SessionSource =
  | 'start'
  | 'execute'
  | 'merge'
  | 'rebase'
  | 'manual'
  | 'summary'
  | 'report'
  | 'verification'
  | 'review';

/** kb/docs/server-api.md "会话的总结". */
interface SessionSummary {
  status: 'locating' | 'found' | 'not_found' | 'failed';
  /** Relative to the session's cwd. */
  path: string | null;
  /** The file as it was read. */
  text: string | null;
  firstSentence: string | null;
  truncated: boolean;
  readAt: string | null;
  error: string | null;
}

export interface StartResult {
  issue: Issue;
  startError: { code: string; message: string; detail?: string } | null;
}

interface ItemBase {
  id: number;
  sessionId: string;
  seq: number | null;
  /** For a request that carries a plan: the version of the issue's plan it brought. null for everything else. */
  issueItemVersionId: string | null;
}

export type Item = ItemBase &
  (
    | {
        kind: 'user_message';
        text: string;
        delivery: 'pending' | 'delivered' | 'failed' | 'unknown';
        error?: string;
        /** Only on a message the server put together itself, not the user. */
        origin?:
          | 'auto_resume'
          | 'question_answer'
          | 'plan_review'
          | 'merge'
          | 'rebase'
          | 'verification'
          | 'review'
          | 'planning'
          | 'design'
          | 'execute';
        /** Associates a server-composed answer with its request, including retries. */
        answerRequestId?: string;
      }
    | { kind: 'assistant_text'; text: string }
    | {
        kind: 'tool_call';
        toolUseId: string;
        name: string;
        summary: string;
        state: 'running' | 'done' | 'error' | 'unfinished';
      }
    | {
        kind: 'request';
        requestId: string;
        toolName: string;
        toolUseId?: import('../../../packages/http/src/sessions.ts').RequestItem['toolUseId'];
        request?: { kind: 'question' | 'plan' | 'other'; native: boolean; plan?: { plan: string; planFilePath?: string }; questions?: { id: string; question: string; multiSelect?: boolean; options: {label: string}[] }[] };
        state: 'pending' | 'answered' | 'cancelled';
        input: Record<string, unknown>;
        /** The process that asked went away with its dispatcher; the request still waits for the user. */
        detached?: boolean;
        /** What the user answered a question with. A plan has none: see IssueItemVersion. */
        answer?: QuestionSubmission;
      }
    | {
        kind: 'turn_end';
        outcome: 'completed' | 'interrupted' | 'error';
        subtype: string;
        errorText?: string;
      }
    | { kind: 'session_started'; resumed: boolean; model?: string; permissionMode?: string }
    | { kind: 'session_ended'; reason: string; exitCode?: number | null; errorText?: string }
    | Pick<import('../../../packages/http/src/sessions.ts').ContextClearedItem, 'kind'>
    | { kind: 'interrupt'; error?: string }
    | { kind: 'session_interrupted'; reason?: 'halted' | 'paused'; pausedBy?: 'idle' | 'manual'; idleMinutes?: number }
  );

/** What the user filled in on a question card: the body of the answer endpoint. */
export interface QuestionSubmission {
  /** The answered questions only. question is the index in input.questions. */
  answers: { question: string | number; labels: string[]; custom?: string }[];
  comment?: string;
}

interface Annotation {
  id: string;
  quote: string;
  start: number;
  end: number;
  comment: string;
  createdAt: string;
  updatedAt: string;
}

/** The annotations on a version of a plan and a comment on it as a whole: the body of review and revise. */
export interface PlanReview {
  annotations: Annotation[];
  comment?: string;
}

/**
 * A named, versioned document of an issue: its plan, of which every ExitPlanMode request is a version; an
 * artifact, one per name, of which every changed file of that name a session submitted is a version.
 * Description attachments belong to the issue. Evidence and reports are files of a submission.
 */
export interface IssueItem {
  id: string;
  issueId: string;
  type: 'plan' | 'artifact';
  /** An artifact's name; null for the plan. */
  name?: string | null;
  createdAt: string;
  updatedAt: string;
  /** Oldest first, without their content. */
  versions: IssueItemVersion[];
}

export interface IssueItemVersion {
  id: string;
  issueItemId: string;
  /** From 1, in the order the versions came. */
  version: number;
  /** Where the agent keeps the plan; null for every other item (a submitted file's path is file.path). */
  filePath: string | null;
  sessionId: string | null;
  requestId: string | null;
  /** An artifact's file; null for a version of the plan. */
  file?: { id: string; path: string | null; mime: string; size: number; sha256: string } | null;
  state: 'pending' | 'revised' | 'executed' | 'cancelled' | 'closed';
  /** The draft while the version waits; what was sent once it was sent. */
  annotations: Annotation[];
  comment?: string;
  decision: 'revise' | 'execute' | null;
  decidedAt: string | null;
  /** For an executed version: the session that carries it out. */
  executionSessionId: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * A stored file (kb/docs/server-api.md「文件」): GET /api/issues/:issueId/files/:id gives its bytes.
 * artifact: when the file is also a version of an artifact item; null for evidence and reports.
 */
export interface FileRef {
  id: string;
  name: string;
  mime: string;
  size: number;
  stored: boolean;
  deviceId: string | null;
  path: string | null;
  artifact: { itemId: string; version: number } | null;
}

/**
 * What one session handed in for one purpose in one turn (提交, kb/docs/server-api.md「提交」). number
 * counts the issue's submissions of a kind from 1: "第 N 次" on the page. files: a verification's or a
 * Code Review's evidence (not its report), or a batch's artifacts.
 */
interface SubmissionBase {
  id: string;
  number: number;
  sessionId: string;
  submittedAt: string;
  files: FileRef[];
}

interface VerificationSubmission extends SubmissionBase {
  kind: 'verification';
  verdict: 'pass' | 'fail' | 'needs_user';
  conclusion: string | null;
  confirmItems: string[];
  report: FileRef | null;
  verificationPlan: FileRef | null;
  invalidatedAt: string | null;
}

interface ReviewSubmission extends SubmissionBase {
  kind: 'review';
  conclusion: string | null;
  report: FileRef;
}

interface ArtifactSubmission extends SubmissionBase {
  kind: 'artifacts';
  title: string;
}

export type Submission = VerificationSubmission | ReviewSubmission | ArtifactSubmission;

/** An entry of the issue's activity (kb/docs/server-api.md "会话活动"), as far as the checks need it. */
export interface IssueActivity {
  id: string;
  kind: string;
  sessionId: string | null;
  data: Record<string, unknown>;
  /** The attention this entry drew, while it lasted and after: until and outcome once it is gone. */
  attention: { since: string; until: string | null; outcome: string | null } | null;
  createdAt: string;
}

/** A single version as it is read: with the full text. */
export type IssueItemVersionDetail = IssueItemVersion & { content: string };

export interface ExecuteResult extends StartResult {
  /** The version that was executed, without its content. */
  version: IssueItemVersion;
}

/** A question of an AskUserQuestion request, as far as the checks need it. */
export interface AskedQuestion {
  question: string;
  multiSelect?: boolean;
  options: { label: string }[];
}

export type ItemOf<K extends Item['kind']> = Extract<Item, { kind: K }>;

export interface SessionRecord {
  agentSessionId: string;
  transcriptPath: string | null;
  /** Native IDs from started notifications. A recovered notification does not carry an ID. */
  starts: (string | null)[];
  launch: { permissions?: string; mcpServers?: unknown[]; claudeRuntime?: unknown };
}

export interface ApiError {
  error: { code: string; message: string; detail?: string };
}

/** A prompt as GET /api/prompts lists it (kb/docs/server-api.md「提示词」); only what the checks read. */
export interface PromptView {
  key: string;
  /** What is used now: the user's own text, or the default. */
  content: string;
  customized: boolean;
  /** When the user last saved their own; null while it is the default. */
  updatedAt: string | null;
}
