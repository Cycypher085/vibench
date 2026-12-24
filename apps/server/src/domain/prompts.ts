import { runOf } from './issue-sessions/runs.ts';
import { followUpSelection } from './issue-sessions/follow-ups.ts';
import type {
  MergePreview,
  PromptKey,
  RebasePreview,
  PromptList,
  PromptSegment,
  PromptVariable,
  PromptView,
  SaveSideAgentSettingsInput,
  SideAgentSettings,
} from '@vibench/http';
import { CATALOG, type MessageInput, checkPrompt, composeDraft, composeLaunch, composeSessionNote, renderPrompt } from '@vibench/prompts';
import { and, desc, eq } from 'drizzle-orm';
import type { Db, Tx } from '../db/client.ts';
import { issueItemVersions, prompts, sessions, sideAgentSettings } from '../db/schema.ts';
import { invalidRequest, notFound } from '../errors.ts';
import { designSkillsOn } from './claude-runtime.ts';
import { findPlanItem } from './issue-sessions/issue-items.ts';
import { factsOf } from './issue-sessions/facts.ts';
import { verificationInput, executeInput, mergeInput, rebaseInput, reporterInput, reviewInput, systemInput, templateFacts } from './prompt-inputs.ts';
import { findSessionOfIssue, requireProject } from './queries.ts';
import type { CliLocator } from './agent-access.ts';

// Prompts the user can change (kb/docs/server-api.md, "提示词"). Their defaults, with titles,
// variables and samples, are the catalog of @vibench/prompts; a user's own text is a row of the
// prompts table, kept exactly as saved. Here is saving and reading them, the preview of each for an
// issue, the merge dialog's preview, and the model the Reporter runs on (ReporterSettingsService).
// What each prompt is filled in with is read in prompt-inputs.ts; the package puts the text together.

/**
 * What the preview of a prompt shows for an issue: what the next session of its kind would be sent,
 * with content in place of the user's saved text. cli: where a session on a device runs the command line.
 */
type IssuePreview = (tx: Tx, userId: string, issueId: string, cli: CliLocator, content: string) => string;

/** Each prompt's preview for an issue, by key; the rest of each prompt is in CATALOG. */
const ISSUE_PREVIEWS: Record<PromptKey, IssuePreview> = {
  planning: (tx, _userId, id, _cli, content) => composeDraft({ kind: 'planning', facts: templateFacts(tx, id), template: content }).text,
  // The page format of the issue's initial session, with the design skills or without.
  design: (tx, _userId, id, _cli, content) => {
    const issue = runOf(tx, id);
    return composeDraft({ kind: 'design', facts: templateFacts(tx, id), skills: designSkillsOn(issue.agent, issue.designSkills), template: content }).text;
  },
  // The plan's latest version, with the transcript of the session that submitted it.
  execute: (tx, userId, id, _cli, content) => {
    const item = findPlanItem(tx, id);
    const version = item ? tx.select().from(issueItemVersions).where(eq(issueItemVersions.issueItemId, item.id)).orderBy(desc(issueItemVersions.version)).get() : undefined;
    const planning = version?.sessionId ? tx.select().from(sessions).where(eq(sessions.id, version.sessionId)).get() : undefined;
    return launchText({ ...executeInput(tx, userId, runOf(tx, id), version?.content ?? '', planning ? factsOf(tx, planning).transcriptPath : null), template: content });
  },
  merge: (tx, userId, id, _cli, content) => launchText({ ...mergeInput(tx, userId, id), template: content }),
  rebase: (tx, userId, id, _cli, content) => launchText({ ...rebaseInput(tx, userId, id), template: content }),
  session_note: (tx, userId, id, cli, content) => nextSessionNote(tx, userId, id, cli, content),
  rework: (tx, _userId, id, _cli, content) => composeDraft({ kind: 'rework', facts: templateFacts(tx, id), template: content }).text,
  // As it would be for the issue's main session.
  reporter: (tx, userId, id, cli, content) => {
    const main = findSessionOfIssue(tx, id) ?? null;
    return launchText({ ...reporterInput(tx, userId, id, main, main && cli(tx, main.deviceId)), template: content });
  },
  // As if the issue's main session asked now.
  review: (tx, userId, id, cli, content) => launchText({ ...reviewInput(tx, userId, id, findSessionOfIssue(tx, id) ?? null, cli), template: content }),
  verification: (tx, userId, id, cli, content) => launchText({ ...verificationInput(tx, userId, id, findSessionOfIssue(tx, id) ?? null, cli), template: content }),
};

function launchText(message: MessageInput): string {
  return composeLaunch({ message }).text;
}

/** A dialog's preview of a first message: the text, and the same in pieces for its editor. */
function launchPreview(message: MessageInput): { text: string; segments: PromptSegment[] } {
  const { text, segments } = composeLaunch({ message });
  return { text, segments: segments ?? [] };
}

/**
 * The session note of a session added to the issue now, where its main session runs, with the
 * sample's name and title.
 */
function nextSessionNote(tx: Tx, userId: string, issueId: string, cli: CliLocator, content: string): string {
  const issue = runOf(tx, issueId);
  const main = findSessionOfIssue(tx, issueId);
  const deviceId = main?.deviceId ?? issue.deviceId ?? requireProject(tx, issue.projectId).deviceId;
  const cwd = main?.cwd ?? requireProject(tx, issue.projectId).path;
  const { sessionName, sessionTitle } = CATALOG.session_note.sample;
  const { note } = systemInput(tx, userId, issueId, null, { name: sessionName!, title: sessionTitle!, goal: null, deviceId, cli: cli(tx, deviceId), source: 'manual', planMode: false, cwd });
  return composeSessionNote({ ...note, session: { ...note.session, prompt: '' }, template: content });
}

/** The prompts of a user: their own text where they saved one, the default otherwise. */
export class PromptService {
  private readonly db: Db;
  private readonly now: () => Date;
  /** For the session note's preview: whether the session would get the command line, and where. */
  private readonly cli: CliLocator;

  constructor(db: Db, now: () => Date, cli: CliLocator) {
    this.db = db;
    this.now = now;
    this.cli = cli;
  }

  list(userId: string): PromptList {
    return { prompts: (Object.keys(CATALOG) as PromptKey[]).map((key) => promptView(this.db, userId, key)) };
  }

  /** Saved exactly as written. Blank text and unknown variables are refused. */
  save(userId: string, key: string, content: string): PromptView {
    const known = requireKey(key);
    assertPrompt(content, CATALOG[known].variables, CATALOG[known].required);
    const updatedAt = this.now().toISOString();
    this.db
      .insert(prompts)
      .values({ userId, key: known, content, updatedAt })
      .onConflictDoUpdate({ target: [prompts.userId, prompts.key], set: { content, updatedAt } })
      .run();
    return promptView(this.db, userId, known);
  }

  /** Back to the default: the user's own text is dropped. */
  reset(userId: string, key: string): PromptView {
    const known = requireKey(key);
    this.db
      .delete(prompts)
      .where(and(eq(prompts.userId, userId), eq(prompts.key, known)))
      .run();
    return promptView(this.db, userId, known);
  }

  /** content rendered for the issue, or with sample values; checked the way saving checks it. Nothing is saved. */
  preview(userId: string, key: string, content: string, issueId?: string): string {
    const known = requireKey(key);
    assertPrompt(content, CATALOG[known].variables, CATALOG[known].required);
    return issueId === undefined ? renderPrompt(content, CATALOG[known].sample) : ISSUE_PREVIEWS[known](this.db, userId, issueId, this.cli, content);
  }

  /**
   * The first message of a merge session of the issue, if it started now: the user's merge prompt
   * with the issue's values, in pieces for the dialog's editor. Merging without a change sends the
   * same text, rendered again when it starts; with one it sends what the user wrote.
   */
  merge(userId: string, issueId: string): MergePreview {
    const input = mergeInput(this.db, userId, issueId);
    const selected = followUpSelection(this.db, userId, runOf(this.db, issueId), 'merge');
    if (selected.model === null) throw invalidRequest('合并用的 Agent 需要明确选择模型');
    return { ...launchPreview(input), variables: CATALOG.merge.variables, target: input.worktree.target, selection: { ...selected, model: selected.model } };
  }

  /**
   * The first message of a rebase session of the issue, if it started now: the user's rebase prompt
   * with the issue's values. Its agent is chosen the way the merge session's is: the issue's merge
   * selection, then the account's merge default, then the execution's.
   */
  rebase(userId: string, issueId: string): RebasePreview {
    const input = rebaseInput(this.db, userId, issueId);
    const selected = followUpSelection(this.db, userId, runOf(this.db, issueId), 'merge');
    if (selected.model === null) throw invalidRequest('rebase 用的 Agent 需要明确选择模型');
    return { ...launchPreview(input), variables: CATALOG.rebase.variables, target: input.worktree.target, selection: { ...selected, model: selected.model } };
  }
}

/** A prompt of the user as the prompts page shows it. */
export function promptView(tx: Tx, userId: string, key: PromptKey): PromptView {
  const known = CATALOG[key];
  const row = promptRow(tx, userId, key);
  return {
    key,
    title: known.title,
    purpose: known.purpose,
    content: row?.content ?? known.content,
    defaultContent: known.content,
    customized: row !== undefined,
    updatedAt: row?.updatedAt ?? null,
    variables: known.variables,
  };
}

function promptRow(tx: Tx, userId: string, key: PromptKey) {
  return tx
    .select()
    .from(prompts)
    .where(and(eq(prompts.userId, userId), eq(prompts.key, key)))
    .get();
}

/** Reporter defaults to the newest Claude Sonnet of the device it runs on, with the model's own effort. */
export const REPORTER_DEFAULT: SideAgentSettings = { agent: 'claude', model: 'sonnet', effort: null };

/**
 * What the Reporter runs on, per user (side_agent_settings): shown under the
 * reporter prompt on the prompts page. Claude only: Codex has no read-only side sessions.
 * The model is checked against the device's agents when the side agent starts, not here.
 */
export class ReporterSettingsService {
  private readonly db: Db;

  constructor(db: Db) {
    this.db = db;
  }

  get(userId: string): SideAgentSettings {
    const row = this.db.select().from(sideAgentSettings).where(eq(sideAgentSettings.userId, userId)).get();
    return row
      ? { agent: row.agent, model: row.model, effort: row.effort, provider: row.provider ?? 'subscription' }
      : { ...REPORTER_DEFAULT, provider: 'subscription' };
  }

  /** Saved as given; no effort is null. */
  save(userId: string, input: SaveSideAgentSettingsInput): SideAgentSettings {
    const values = {
      agent: input.agent,
      model: input.model,
      effort: input.effort ?? null,
      provider: input.provider ?? 'subscription',
    };
    this.db
      .insert(sideAgentSettings)
      .values({ userId, ...values })
      .onConflictDoUpdate({ target: sideAgentSettings.userId, set: values })
      .run();
    return this.get(userId);
  }
}

function requireKey(key: string): PromptKey {
  if (!Object.hasOwn(CATALOG, key)) throw notFound('提示词');
  return key as PromptKey;
}

/** What saving checks a prompt or a session template for (checkPrompt of @vibench/prompts), refused as a bad request. */
export function assertPrompt(content: string, variables: PromptVariable[], required: string[] = []): void {
  const problem = checkPrompt(content, variables, required);
  if (problem !== null) throw invalidRequest(problem);
}
