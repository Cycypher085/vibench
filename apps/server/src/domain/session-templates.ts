import { runOf } from './issue-sessions/runs.ts';
import type { RenderedTemplate, SaveSessionTemplateInput, SessionTemplate, SessionTemplateList } from '@vibench/http';
import { and, asc, eq, ne, sql } from 'drizzle-orm';
import type { Db, Tx } from '../db/client.ts';
import { type SessionTemplateRow, sessionTemplates } from '../db/schema.ts';
import { AppError, notFound } from '../errors.ts';
import { newId } from '../ids.ts';
import type { CliLocator } from './agent-access.ts';
import { followUpSelection } from './issue-sessions/follow-ups.ts';
import { assertPrompt, promptView } from './prompts.ts';
import { verificationInput, reviewInput, templateFacts } from './prompt-inputs.ts';
import { designSkillsOn } from './claude-runtime.ts';
import { NAME_BASES } from './session-names.ts';
import { TEMPLATE_VARIABLES, composeDraft } from '@vibench/prompts';
import { findSessionOfIssue, nextUpdatedAt } from './queries.ts';

// Session templates (kb/docs/server-api.md "会话模板"): drafts of the first message of a new session,
// rendered for an issue in the new-session form. Built-ins use their corresponding prompt and
// variables; the user's own templates are rows of session_templates with the rework variables.

export const VERIFICATION_SESSION_TITLE = '按需求和 plan 验证';

const BUILTIN_IDS = ['planning', 'design', 'rework', 'verification', 'review'] as const;
type BuiltinId = typeof BUILTIN_IDS[number];
function isBuiltin(id: string): id is BuiltinId {
  return BUILTIN_IDS.some((builtin) => builtin === id);
}

export class SessionTemplateService {
  private readonly db: Db;
  private readonly now: () => Date;
  private readonly cli: CliLocator;

  constructor(db: Db, now: () => Date, cli: CliLocator) {
    this.db = db;
    this.now = now;
    this.cli = cli;
  }

  /** Built-ins in their fixed order, then the user's own in the order they were made. */
  list(userId: string): SessionTemplateList {
    const own = this.db
      .select()
      .from(sessionTemplates)
      .where(eq(sessionTemplates.userId, userId))
      .orderBy(asc(sessionTemplates.createdAt), asc(sql`rowid`))
      .all();
    return { templates: [...BUILTIN_IDS.map((id) => builtinTemplate(this.db, userId, id)), ...own.map(toTemplate)] };
  }

  /** Saved exactly as written. Blank content, unknown variables and a title another template has are refused. */
  create(userId: string, input: SaveSessionTemplateInput): SessionTemplate {
    return this.db.transaction((tx) => {
      checkTemplate(tx, userId, input);
      const timestamp = this.now().toISOString();
      const row = tx
        .insert(sessionTemplates)
        .values({ id: newId('stp'), userId, ...input, createdAt: timestamp, updatedAt: timestamp })
        .returning()
        .get();
      return toTemplate(row);
    });
  }

  update(userId: string, id: string, input: SaveSessionTemplateInput): SessionTemplate {
    if (isBuiltin(id)) {
      const { title } = builtinTemplate(this.db, userId, id);
      throw builtinRefused(`内置的「${title}」模板在提示词页的「${title}」里修改`);
    }
    return this.db.transaction((tx) => {
      const existing = requireOwn(tx, userId, id);
      checkTemplate(tx, userId, input, existing.id);
      const row = tx
        .update(sessionTemplates)
        .set({ ...input, updatedAt: nextUpdatedAt(existing.updatedAt, this.now().toISOString()) })
        .where(eq(sessionTemplates.id, existing.id))
        .returning()
        .get();
      return toTemplate(row!);
    });
  }

  delete(userId: string, id: string): void {
    if (isBuiltin(id)) {
      const { title } = builtinTemplate(this.db, userId, id);
      throw builtinRefused(`内置的「${title}」模板不能删除，内容在提示词页的「${title}」里修改`);
    }
    this.db.transaction((tx) => {
      requireOwn(tx, userId, id);
      tx.delete(sessionTemplates).where(eq(sessionTemplates.id, id)).run();
    });
  }

  /**
   * The template filled in with the issue's values as they are now, in pieces for the form's editor
   * with the template's variables, and the name it gives a session.
   */
  render(userId: string, id: string, issueId: string): RenderedTemplate {
    const template = isBuiltin(id) ? builtinTemplate(this.db, userId, id) : toTemplate(requireOwn(this.db, userId, id));
    const content = template.content;
    const { variables } = template;
    if (id === 'planning') {
      const issue = runOf(this.db, issueId);
      const draft = composeDraft({ kind: 'planning', facts: templateFacts(this.db, issueId), template: content });
      return { name: 'planning', text: draft.text, segments: draft.segments, variables,
        purpose: 'planning', planMode: true, selection: { agent: issue.agent, model: issue.model ?? '', effort: issue.effort } };
    }
    if (id === 'design') {
      const issue = runOf(this.db, issueId);
      const draft = composeDraft({ kind: 'design', facts: templateFacts(this.db, issueId), skills: designSkillsOn(issue.agent, issue.designSkills), template: content });
      return { name: 'design', text: draft.text, segments: draft.segments, variables,
        purpose: 'design', planMode: false, designSkills: issue.designSkills, designTexts: draft.designTexts!, designSegments: draft.designSegments!,
        selection: { agent: issue.agent, model: issue.model ?? '', effort: issue.effort } };
    }
    if (id === 'verification' || id === 'review') {
      const issue = runOf(this.db, issueId);
      const main = findSessionOfIssue(this.db, issueId);
      if (!main) throw new AppError(409, 'nothing_to_check', 'Issue 还没有会话，没有可以验证的工作');
      // As if the main session asked now.
      const asked = id === 'verification' ? verificationInput(this.db, userId, issueId, main, this.cli) : reviewInput(this.db, userId, issueId, main, this.cli);
      const selected = followUpSelection(this.db, userId, issue, id);
      const draft = composeDraft({ ...asked, template: content });
      return {
        name: template.sessionName,
        text: draft.text,
        segments: draft.segments,
        variables,
        kind: id,
        title: id === 'verification' ? VERIFICATION_SESSION_TITLE : 'Code Review',
        // An unknown historical model stays unselected in the form; do not guess a default.
        selection: { ...selected, model: selected.model ?? '' },
      };
    }
    const facts = templateFacts(this.db, issueId);
    const draft = id === 'rework' ? composeDraft({ kind: 'rework', facts, template: content }) : composeDraft({ kind: 'own', facts, template: content });
    return { name: template.sessionName, text: draft.text, segments: draft.segments, variables };
  }
}

/** Each built-in is its prompt, including the account's saved text and that prompt's variables. */
function builtinTemplate(tx: Tx, userId: string, id: BuiltinId): SessionTemplate {
  const prompt = promptView(tx, userId, id);
  return {
    id,
    builtin: true,
    title: prompt.title,
    sessionName: NAME_BASES[id],
    content: prompt.content,
    variables: prompt.variables,
    updatedAt: prompt.updatedAt,
  };
}

function toTemplate(row: SessionTemplateRow): SessionTemplate {
  return {
    id: row.id,
    builtin: false,
    title: row.title,
    sessionName: row.sessionName,
    content: row.content,
    variables: TEMPLATE_VARIABLES,
    updatedAt: row.updatedAt,
  };
}

/** One of the user's own templates. Another user's is not found, like one that does not exist. */
function requireOwn(tx: Tx, userId: string, id: string): SessionTemplateRow {
  const row = tx
    .select()
    .from(sessionTemplates)
    .where(and(eq(sessionTemplates.id, id), eq(sessionTemplates.userId, userId)))
    .get();
  if (!row) throw notFound('会话模板');
  return row;
}

/** The content is checked like a prompt's; the title is unique among the user's templates, the built-in one's included. */
function checkTemplate(tx: Tx, userId: string, input: SaveSessionTemplateInput, self?: string): void {
  assertPrompt(input.content, TEMPLATE_VARIABLES);
  const taken =
    BUILTIN_IDS.some((id) => input.title === builtinTemplate(tx, userId, id).title) ||
    tx
      .select({ id: sessionTemplates.id })
      .from(sessionTemplates)
      .where(
        and(
          eq(sessionTemplates.userId, userId),
          eq(sessionTemplates.title, input.title),
          self === undefined ? undefined : ne(sessionTemplates.id, self),
        ),
      )
      .get() !== undefined;
  if (taken) throw new AppError(409, 'template_title_taken', `已经有叫「${input.title}」的模板了，换一个名字`);
}

function builtinRefused(message: string): AppError {
  return new AppError(409, 'template_builtin', message);
}
