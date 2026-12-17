import type { ApiClient } from '@/lib/api/client.ts';
import type { SessionSource, VersionState } from '@vibench/http';
import type {
  AssistantTextItem,
  FileRef,
  Issue,
  IssueRun,
  PromptKey,
  PromptVariable,
  PromptView,
  Session,
  ToolCallItem,
  UserMessageItem,
} from '@/lib/api/types.ts';
import {
  type VerificationInput,
  CATALOG,
  type EarlierSession,
  type ExecuteInput,
  type FollowUpUsage,
  type InitialInput,
  type IssueFacts,
  LOCATOR_REPLIES,
  LOCATOR_TOOLS,
  type MessageInput,
  type ReporterInput,
  type Requester,
  type ReviewInput,
  type SessionFacts,
  type SystemInput,
  type TemplateFacts,
  checkPrompt as promptProblem,
  composeDraft,
  composeLaunch,
  composeSessionNote,
  renderPrompt,
} from '@vibench/prompts';
import { designSkillsOn } from './claude-runtime.ts';
import { issueTree } from './issue-tree.ts';
import { nameType } from './session-names.ts';
import { apiError, notFound, type Stage } from './stage.ts';
import { submissionsOf } from './submissions.ts';
import { mergeInput, transcriptPath } from './worktrees.ts';

// The prompts the user can change (kb/docs/server-api.md「提示词」): one copy per account, the
// default until the user saves their own, which is kept exactly as written; 恢复默认 drops it.
// Saving and previewing refuse blank text, a required variable missing and unknown variables alike.
// The preview renders the text it is sent, not the saved one, with sample values or an issue's.
// Everything an agent is sent is put together by @vibench/prompts, the server's own; what is here is
// reading what each text is filled in with out of the pretend world (the server's prompt-inputs.ts),
// with the server's judgements played here (canSubmitPlan, designSkillsOn). What the user saved is
// what the next initial session (sessions.ts start) and execution (plans.ts) send, what the next
// merge sends (worktrees.ts), what a new session's note says (new-session.ts), what the built-in
// session templates hold (session-templates.ts) and what the next Code Review or verification session
// is sent (submissions.ts); the Reporter's prompt is the server's to send, not played.

/**
 * Where the vibench command line is on every device of the pretend server: the server writes the
 * device's HOME/.vibench/bin/vibench, and every device here has it, so a session note always says
 * how to use it (the server says it cannot when the device has no address of the server to reach).
 */
export const CLI_PATH = '/Users/me/.vibench/bin/vibench';

export function agentOf(agent: string | undefined): 'claude' | 'codex' | 'agy' {
  return agent === 'codex' || agent === 'agy' ? agent : 'claude';
}

type Render = (stage: Stage, content: string, issue: Issue) => string;

/** Each prompt's preview for an issue, with content in place of the user's saved text. */
const RENDER: Record<PromptKey, Render> = {
  planning: (stage, content, issue) => composeDraft({ kind: 'planning', facts: templateFacts(stage, issue), template: content }).text,
  // The page format of its initial session, with the design skills or without.
  design: (stage, content, issue) =>
    composeDraft({ kind: 'design', facts: templateFacts(stage, issue), skills: designSkillsOn(issue.run.agent, issue.run.designSkills), template: content }).text,
  // Its plan's latest version, with the transcript of the session that wrote it.
  execute: (stage, content, issue) => launchText({ ...latestExecuteInput(stage, issue), template: content }),
  merge: (stage, content, issue) => launchText({ ...mergeInput(stage, issue), template: content }),
  rebase: (stage, content, issue) => launchText({ ...mergeInput(stage, issue), kind: 'rebase', template: content }),
  session_note: (stage, content, issue) => nextSessionNote(stage, issue, content),
  rework: (stage, content, issue) => composeDraft({ kind: 'rework', facts: templateFacts(stage, issue), template: content }).text,
  // As it would be for its main session.
  reporter: (stage, content, issue) => launchText({ ...reporterInput(stage, issue), template: content }),
  // As if its main session asked now.
  review: (stage, content, issue) => launchText({ ...reviewInput(stage, issue, issue.run.session ?? null), template: content }),
  verification: (stage, content, issue) => launchText({ ...verificationInput(stage, issue, issue.run.session ?? null), template: content }),
};

function launchText(message: MessageInput): string {
  return composeLaunch({ message }).text;
}

export function promptCalls(
  stage: Stage,
): Pick<ApiClient, 'listPrompts' | 'savePrompt' | 'resetPrompt' | 'promptPreview'> {
  return {
    listPrompts: () => stage.answer('listPrompts', () => Object.keys(CATALOG).map((key) => promptView(stage, key))),
    savePrompt: (key, content) => {
      stage.promptWrites.push({ call: 'save', key, content });
      return stage.answer('savePrompt', () => {
        const prompt = CATALOG[known(key)];
        checkPrompt(content, prompt.variables, prompt.required);
        (stage.world.prompts ??= {})[key] = { content, updatedAt: stage.now() };
        return promptView(stage, key);
      });
    },
    resetPrompt: (key) => {
      stage.promptWrites.push({ call: 'reset', key });
      return stage.answer('resetPrompt', () => {
        known(key);
        delete stage.world.prompts?.[key];
        return promptView(stage, key);
      });
    },
    promptPreview: (key, input) => {
      stage.promptPreviews.push({ key, ...structuredClone(input) });
      return stage.answer('promptPreview', () => {
        const prompt = known(key);
        checkPrompt(input.content, CATALOG[prompt].variables, CATALOG[prompt].required);
        return input.issueId === undefined
          ? renderPrompt(input.content, CATALOG[prompt].sample)
          : RENDER[prompt](stage, input.content, stage.issue(input.issueId));
      });
    },
  };
}

/** A prompt as the prompts page shows it: the user's own text where they saved one. */
export function promptView(stage: Stage, key: string): PromptView {
  const prompt = CATALOG[key as PromptKey];
  const saved = stage.world.prompts?.[key];
  return {
    key,
    title: prompt.title,
    purpose: prompt.purpose,
    content: saved?.content ?? prompt.content,
    defaultContent: prompt.content,
    customized: saved !== undefined,
    updatedAt: saved?.updatedAt ?? null,
    variables: prompt.variables,
  };
}

/** The text of a prompt the user saved; undefined for one they did not, which the package renders by default. */
function savedPrompt(stage: Stage, key: PromptKey): string | undefined {
  return stage.world.prompts?.[key]?.content;
}

function known(key: string): PromptKey {
  if (!Object.hasOwn(CATALOG, key)) throw notFound();
  return key as PromptKey;
}

/**
 * The server's check, of a prompt or a session template (checkPrompt of @vibench/prompts): not
 * blank, every one of `required` there (the first missing named), and every {{name}} a variable.
 */
export function checkPrompt(content: string, variables: PromptVariable[], required: string[] = []): void {
  const problem = promptProblem(content, variables, required);
  if (problem !== null) throw invalid(problem);
}

function invalid(message: string) {
  return apiError({ status: 400, code: 'invalid_request', message });
}

// ---- what each text is filled in with, read from the pretend world (the server's prompt-inputs.ts) ----

function issueFacts(issue: Issue): IssueFacts {
  return { id: issue.id, number: issue.number, title: issue.title, description: issue.description, extraRequirements: issue.run.extraRequirements };
}

function sessionFacts(stage: Stage, issue: Issue, session: Session): SessionFacts {
  return { name: session.name, title: session.title, goal: session.goal, prompt: firstText(stage, session), transcriptPath: transcriptOf(stage, issue, session), cwd: workdirOf(stage, issue) };
}

/** The values of a session template for the issue as it is now: the main session is the one a session added now takes over from. */
export function templateFacts(stage: Stage, issue: Issue): TemplateFacts {
  const main = issue.run.session;
  return {
    issue: issueFacts(issue),
    planVersion: latestPlanVersion(stage, issue),
    main: main ? sessionFacts(stage, issue, main) : null,
    projectPath: stage.project(issue.projectId).path,
    lastVerificationReport: latestVerificationReport(stage, issue),
    reworkNumber: stage.sessionsOf(issue).filter((session) => nameType(stage, session) === 'rework').length + 1,
  };
}

/** A new issue's form, before it is saved: nothing but what the form has. */
const UNSAVED: TemplateFacts = {
  issue: { id: '', number: null, title: '', description: '', extraRequirements: null },
  planVersion: null,
  main: null,
  projectPath: null,
  lastVerificationReport: null,
  reworkNumber: 1,
};

/**
 * The issue's first session as it would start (the server's initialInput): from the issue as saved
 * (a start), or as the new-issue form has it (the preview, without an issue for one not saved yet).
 * The pretend server has no attachments.
 */
export function initialInput(
  stage: Stage,
  fields: {
    issue: Issue | undefined;
    initialKind: IssueRun['initialKind'];
    planMode: boolean;
    agent: string;
    designSkills: boolean;
    description: string;
    title?: string;
    extraRequirements?: string | null;
  },
): InitialInput {
  const facts = fields.issue ? templateFacts(stage, fields.issue) : UNSAVED;
  return {
    kind: 'initial',
    initialKind: fields.initialKind,
    planMode: fields.planMode,
    facts: {
      ...facts,
      issue: {
        ...facts.issue,
        description: fields.description,
        ...(fields.title !== undefined && { title: fields.title }),
        ...(fields.extraRequirements !== undefined && { extraRequirements: fields.extraRequirements }),
      },
    },
    designSkills: designSkillsOn(fields.agent, fields.designSkills),
    templates: { planning: savedPrompt(stage, 'planning'), design: savedPrompt(stage, 'design') },
  };
}

/** Executing `plan`; transcript: the planning session's, when it can be read where the execution runs. */
export function executeInput(stage: Stage, issue: Issue, plan: string, transcript: string | null): ExecuteInput {
  return { kind: 'execute', issue: issueFacts(issue), plan, transcriptPath: transcript, template: savedPrompt(stage, 'execute') };
}

/** Executing the issue's latest plan now: empty without one. */
function latestExecuteInput(stage: Stage, issue: Issue): ExecuteInput {
  const plan = stage.world.issueItems.find((item) => item.issueId === issue.id && item.type === 'plan');
  const latest = plan?.versions.reduce<(typeof plan.versions)[number] | undefined>(
    (found, version) => (found && found.version > version.version ? found : version),
    undefined,
  );
  const planning = latest && stage.world.issues.flatMap((held) => held.run.sessions).find((held) => held.id === latest.sessionId);
  return executeInput(stage, issue, latest?.content ?? '', planning ? planningTranscript(planning) : null);
}

/** The planning session's transcript as the execution's first message points to it. */
export function planningTranscript(planning: Session): string {
  return `/Users/me/.claude/projects/-Users-me-Code-shop-api/${planning.agentSessionId}.jsonl`;
}

/** A Code Review of the issue asked for by `requester` (null: a preview for an issue without a session). */
export function reviewInput(stage: Stage, issue: Issue, requester: Session | null): ReviewInput {
  return {
    kind: 'review',
    issue: issueFacts(issue),
    baseCommit: issue.run.worktree?.baseCommit ?? null,
    number: stage.sessionsOf(issue).filter((session) => session.source === 'review').length + 1,
    requester: requester && requesterOf(stage, issue, requester),
    template: savedPrompt(stage, 'review'),
  };
}

/** A verification of the issue asked for by `requester` (null: a preview); its number counts the verifications so far, plus this one. */
export function verificationInput(stage: Stage, issue: Issue, requester: Session | null): VerificationInput {
  const review =
    requester?.source === 'review'
      ? submissionsOf(stage, issue, 'review').find((held) => held.sessionId === requester.id)
      : undefined;
  return {
    kind: 'verification',
    issue: issueFacts(issue),
    planVersion: latestPlanVersion(stage, issue),
    number: submissionsOf(stage, issue, 'verification').length + 1,
    reviewReport: review ? reportText(stage, review.report) : null,
    requester: requester && requesterOf(stage, issue, requester),
    template: savedPrompt(stage, 'verification'),
  };
}

/**
 * The session that asked. Its summary is mostly not found yet when the follow-up starts: the side
 * agent looks for it once the session is taken over, and the session's number says how to read it then.
 */
function requesterOf(stage: Stage, issue: Issue, requester: Session): Requester {
  const summary = requester.summary?.path;
  return {
    ...sessionFacts(stage, issue, requester),
    report: requester.report?.conclusion ?? null,
    summaryPath: summary != null ? `${workdirOf(stage, issue)}/${summary}` : null,
    index: stage.sessionsOf(issue).findIndex((session) => session.id === requester.id) + 1,
    cli: CLI_PATH,
  };
}

/** The Reporter's prompt for the issue's main session (a preview; without one, the sample's session). */
function reporterInput(stage: Stage, issue: Issue): ReporterInput {
  const main = issue.run.session;
  return {
    kind: 'reporter',
    changes: { commits: [], moreCommits: 0, uncommitted: [{ status: 'M', path: 'src/login.ts' }], moreUncommitted: 0 },
    issue: issueFacts(issue),
    planVersion: latestPlanVersion(stage, issue),
    session: main
      ? {
          ...sessionFacts(stage, issue, main),
          // The pretend world's sessions only have the server's sources.
          source: main.source as SessionSource,
          purpose: main.purpose === 'planning' || main.purpose === 'design' ? main.purpose : null,
          canSubmitPlan: canSubmitPlan(main),
          turn: completedTurn(stage, issue, main),
        }
      : null,
    projectPath: stage.project(issue.projectId).path,
    cli: CLI_PATH,
    template: savedPrompt(stage, 'reporter'),
  };
}

/** The session's completed turn: the user's messages, and its last replies and tool calls, oldest first. */
function completedTurn(stage: Stage, issue: Issue, session: Session): NonNullable<ReporterInput['session']>['turn'] {
  const allItems = stage.world.items[session.id] ?? [];
  const end = allItems.findLastIndex((item) => item.kind === 'turn_end');
  const beforeEnd = end < 0 ? allItems : allItems.slice(0, end);
  const start = beforeEnd.findLastIndex((item) => item.kind === 'turn_end' && !item.backgroundPending) + 1;
  const items = beforeEnd.slice(start);
  const earlierUsers = beforeEnd.slice(0, start).filter((item) => item.kind === 'user_message').length;
  const endItem = allItems[end];
  return {
    timeWindow: endItem
      ? {
          from: new Date(Math.floor(Date.parse((items[0] ?? endItem).createdAt) / 1000) * 1000)
            .toISOString()
            .replace('.000', ''),
          to: new Date(Math.ceil(Date.parse(endItem.createdAt) / 1000) * 1000).toISOString().replace('.000', ''),
        }
      : null,
    transcript: {
      session: stage.sessionsOf(issue).findIndex((row) => row.id === session.id) + 1,
      turn: Math.max(1, earlierUsers + Number(items.some((item) => item.kind === 'user_message'))),
    },
    toolCount: items.filter((item) => item.kind === 'tool_call').length,
    messages: items.filter((item): item is UserMessageItem => item.kind === 'user_message').map((item) => item.text),
    replies: items
      .filter((item): item is AssistantTextItem => item.kind === 'assistant_text')
      .slice(-LOCATOR_REPLIES)
      .map(({ text }) => text),
    tools: items
      .filter((item): item is ToolCallItem => item.kind === 'tool_call')
      .slice(-LOCATOR_TOOLS)
      .map(({ name, summary }) => ({ name, summary })),
  };
}

// ---- the session note ----

/** The session a note is for, before it is written down (the server's NoteSubject). */
export interface NoteSubject {
  name: string;
  title: string | null;
  /** Its Goal, which stands in for a missing title; null for a session without one. */
  goal: string | null;
  /** Where it runs: the transcripts of earlier sessions elsewhere cannot be read from there. */
  deviceId: string;
  /** Why it is made: only an initial session or one the user added may submit a plan. */
  source: Session['source'];
  /** It starts in plan mode: it plans, Vibench keeps the plan. */
  planMode: boolean;
}

/**
 * The system instructions of a session about to be added to the issue (the server's systemInput):
 * its placement note, and its session note with every session of the issue so far before it.
 */
export function systemInput(stage: Stage, issue: Issue, placement: string | null, subject: NoteSubject): SystemInput {
  return {
    placement,
    note: {
      issue: issueFacts(issue),
      project: { name: stage.project(issue.projectId).name },
      session: { name: subject.name, title: subject.title, goal: subject.goal, deviceId: subject.deviceId },
      earlier: stage.sessionsOf(issue).map((session) => earlierOf(stage, issue, session)),
      cli: CLI_PATH,
      usage: followUpUsage(stage, issue, subject),
      // As they are now: the note is kept with the session.
      materials: issueTree(stage, issue),
      template: savedPrompt(stage, 'session_note'),
    },
  };
}

function earlierOf(stage: Stage, issue: Issue, session: Session): EarlierSession {
  return { name: session.name, title: session.title, goal: session.goal, prompt: firstText(stage, session), transcriptPath: transcriptOf(stage, issue, session), deviceId: session.deviceId };
}

/** The session note of a session added to the issue now, where its main session runs, with the sample's name and title. */
function nextSessionNote(stage: Stage, issue: Issue, content: string): string {
  const { sessionName, sessionTitle } = CATALOG.session_note.sample;
  const deviceId = issue.run.session?.deviceId ?? stage.project(issue.projectId).deviceId;
  const { note } = systemInput(stage, issue, null, { name: sessionName!, title: sessionTitle!, goal: null, deviceId, source: 'manual', planMode: false });
  return composeSessionNote({ ...note, session: { ...note.session, prompt: '' }, template: content });
}

/** The server's canSubmitPlan: an initial session or one the user added, without plan mode. */
function canSubmitPlan(session: Pick<Session, 'source' | 'planMode'>): boolean {
  return (session.source === 'start' || session.source === 'manual') && !session.planMode;
}

/** The server's followUpUsage: plan mode's reminder, or the latest plan version to download. */
function followUpUsage(stage: Stage, issue: Issue, subject: Pick<Session, 'source' | 'planMode'>): FollowUpUsage {
  const comments = commentsOf(stage, issue);
  const usage: FollowUpUsage = subject.planMode ? { planMode: true } : planUsage(stage, issue, subject);
  return comments ? { ...usage, comments } : usage;
}

/** How many comments the issue has and when the latest was written; none when it has none. */
function commentsOf(stage: Stage, issue: Issue): FollowUpUsage['comments'] {
  const written = (stage.world.activities ?? []).filter((a) => a.issueId === issue.id && a.kind === 'comment');
  if (written.length === 0) return undefined;
  return { count: written.length, latestAt: written.map((a) => a.createdAt).sort().at(-1)! };
}

function planUsage(stage: Stage, issue: Issue, subject: Pick<Session, 'source' | 'planMode'>): FollowUpUsage {
  if (!canSubmitPlan(subject)) return {};
  const plan = stage.world.issueItems.find((item) => item.issueId === issue.id && item.type === 'plan');
  const latest = plan?.versions.toSorted((a, b) => b.version - a.version)[0];
  if (!latest) return {};
  // The HTTP view accepts future states; the fake server produces the same plan states as the server.
  const state = stage.stateOf(latest) as VersionState;
  if (state !== 'executed') return { latestPlan: { version: latest.version, state } };
  const index = stage.sessionsOf(issue).findIndex((session) => session.id === latest.executionSessionId);
  return { latestPlan: { version: latest.version, state, executedIn: index < 0 ? null : index + 1 } };
}

// ---- reading the pretend world ----

function latestPlanVersion(stage: Stage, issue: Issue): number | null {
  const plan = stage.world.issueItems.find((item) => item.issueId === issue.id && item.type === 'plan');
  const latest = plan?.versions.reduce<(typeof plan.versions)[number] | undefined>(
    (found, version) => (found && found.version > version.version ? found : version),
    undefined,
  );
  return latest?.version ?? null;
}

/** The text of a report as it was submitted. */
function reportText(stage: Stage, report: FileRef | null): string | null {
  if (!report) return null;
  return stage.world.files?.[report.id]?.text ?? null;
}

/** The report of the issue's latest verification as it was submitted (the server's latestVerificationReport); null without one. */
function latestVerificationReport(stage: Stage, issue: Issue): string | null {
  const latest = submissionsOf(stage, issue, 'verification').at(-1);
  return latest?.report ? reportText(stage, latest.report) : latest?.conclusion ?? null;
}

/** Where the issue's sessions run: its worktree, or the project directory. */
export function workdirOf(stage: Stage, issue: Issue): string {
  return issue.run.worktree?.path ?? stage.project(issue.projectId).path;
}

/** The session's transcript, once its agent said which session it is. */
function transcriptOf(stage: Stage, issue: Issue, session: Session): string | null {
  return session.agentSessionId ? transcriptPath(workdirOf(stage, issue), session.agentSessionId) : null;
}

/** The text of the session's first message, '' when it has none. */
function firstText(stage: Stage, session: Session): string {
  return (
    (stage.world.items[session.id] ?? []).find((item): item is UserMessageItem => item.kind === 'user_message')?.text ??
    ''
  );
}
