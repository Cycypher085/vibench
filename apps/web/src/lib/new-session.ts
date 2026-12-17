import { selectionRequest } from './claude-provider.ts';
import type {
  AgentEntry,
  AgentSelection,
  CreateSessionInput,
  FollowUpAgentSettings,
  Issue,
  IssueRun,
  PromptVariable,
  RenderedTemplate,
} from './api/types.ts';
import { executeSelection } from './follow-ups.ts';
import {
  type PromptDraft,
  type PromptTag,
  boundDraft,
  EMPTY_DRAFT,
  draftFromSegments,
  keptPromptTags,
  tagText,
} from './prompt-draft.ts';

// The new-session form (M1「新建会话」, kb/docs/server-api.md「新建会话」): which agent it starts
// with, what a template fills in, whether the user changed it, and the request it sends. A template
// is rendered by the server for the issue; what goes out is what the user left in the form, exactly.
// The 规划 template (session-kinds spec A「新建会话的「规划」模板」) opens a planning session, in plan
// mode or, with it off, by the 规划 prompt the server rendered (spec B「在哪关 plan mode」). The 设计
// template (kb/plans/2026-11-10-new-session-design-template.md) opens a design session: no plan mode,
// with the design skills when the switch is on and the agent is Claude; the server rendered both
// drafts, so the switch and the agent change the draft here without asking again. A draft keeps the
// stretches each variable filled in (prompt-draft.ts) for the editor to show as tags; what goes out
// is the text alone. Every template asks for a Goal (kb/plans/2026-11-21-session-goals-and-issue-materials.md
// 「新建 session 与快捷返工」): its paragraph ends the first message, the session keeps it apart; the
// name may be left to the server, which numbers it by the template; no title is written here.

/** 空白 in the template choice and in the request: no template, only the Goal paragraph. */
export const BLANK_TEMPLATE = 'blank';

/** What the server takes as a template's id (its createSessionBody): a request with another is refused. */
const TEMPLATE_ID = /^(?:blank|planning|design|rework|verification|review|stp_[0-9A-HJKMNP-TV-Z]{26})$/;

/** The 设计 template's Goal before the user writes one. */
export const DESIGN_GOAL = '请根据 Issue 的描述来进行设计';

/** 返工 opened from 待你处理: its Goal before the user writes one. */
export const REWORK_GOAL = '按本次验证结果返工';

/**
 * The Goal a template puts in before the user writes one: the 设计 template's, and 返工's when it is
 * opened from 待你处理 (`fromVerdict`); empty for the others, 返工 picked in the template choice too.
 */
export function templateGoal(templateId: string, fromVerdict = false): string {
  if (templateId === 'design') return DESIGN_GOAL;
  if (templateId === REWORK_TEMPLATE && fromVerdict) return REWORK_GOAL;
  return '';
}

/**
 * What another template (`templateId`, rendered) fills the form in with: its own Goal (`goal`,
 * templateGoal), unless the user wrote one (`goalWritten`, cleared too), which stays and stays theirs.
 */
export function refilledForm(
  rendered: RenderedTemplate,
  templateId: string,
  current: Pick<NewSessionForm, 'goal' | 'goalWritten'>,
  goal: string,
): NewSessionForm {
  if (!current.goalWritten) return templateDraft(rendered, templateId, goal);
  return { ...templateDraft(rendered, templateId, current.goal ?? ''), goalWritten: true };
}

/** What the user writes in the form, and what a template decided: a checking session's kind, or planning or design. */
export interface NewSessionForm {
  /** Left empty, the server names the session after its template (design, design-1…). */
  name: string;
  prompt: string;
  /** The variables' stretches of `prompt`, for the editor; none for a blank draft or one kept from before tags. */
  tags?: PromptTag[];
  /** The template the form was filled from, as the server takes it: BLANK_TEMPLATE, a built-in's id or the user's own (stp_…). */
  templateId?: string;
  kind?: CreateSessionInput['kind'];
  purpose?: CreateSessionInput['purpose'];
  /** The 设计 template's switch; only with purpose design. */
  designSkills?: boolean;
  /** The session's Goal, which the Goal's tag at the end of `prompt` (goalDraft) says while it is there. */
  goal?: string;
  /**
   * The user wrote the Goal, in its box or in its tag (cleared counts): another template keeps it, and
   * picking one asks first. A template's own Goal, and the tag following the box, are not written.
   */
  goalWritten?: boolean;
}

/**
 * What the last template filled in, which the form is judged by (draftEdited, the 规划 and 设计
 * switches): handed over with the form on a reload, so that the switches go on as before it.
 */
export interface TemplateBase {
  /** The form as the template filled it in, its Goal the template's own. */
  filled: NewSessionForm;
  /** The 规划 template's first message without plan mode, as rendered for the issue. */
  planning?: PromptDraft;
  /** The 设计 template's two drafts. */
  design?: DesignDrafts;
  /** What the template's variables are, for the editor's hints. */
  variables: PromptVariable[];
  /** Its title as the template list had it: what the choice shows once it is deleted. */
  title?: string;
}

/** The 设计 template's two drafts: with the design skills, and with the page format itself. */
export interface DesignDrafts {
  skills: PromptDraft;
  plain: PromptDraft;
}

/** The first message as the editor holds it; the same empty list for a form without tags, so the editor sees nothing new. */
export function formDraft(form: Pick<NewSessionForm, 'prompt' | 'tags'>): PromptDraft {
  return { text: form.prompt, tags: form.tags ?? EMPTY_DRAFT.tags };
}

/** What the server rendered as a draft: the text and its tags; the text alone from a server without the pieces. */
export function renderedDraft(rendered: RenderedTemplate): PromptDraft {
  const draft = draftFromSegments(rendered.segments ?? []);
  return draft.text === rendered.text ? draft : { text: rendered.text, tags: [] };
}

/** The 设计 template's two drafts as the server rendered them, with their tags; undefined for another template. */
export function designDrafts(rendered: RenderedTemplate): DesignDrafts | undefined {
  if (rendered.purpose !== 'design' || !rendered.designTexts) return undefined;
  const pieces = rendered.designSegments;
  // A server from before the pieces: the texts alone, no tags.
  if (!pieces)
    return {
      skills: { text: rendered.designTexts.skills, tags: [] },
      plain: { text: rendered.designTexts.plain, tags: [] },
    };
  return { skills: draftFromSegments(pieces.skills), plain: draftFromSegments(pieces.plain) };
}

// The Goal paragraph (kb/plans/2026-11-21-session-goals-and-issue-materials.md「表单、模板与逐字发送」): the
// form puts it after the template's text, a blank line, `Goal: ` and a tag bound to the form's Goal
// (PromptTag.bound); only `Goal: ` and the tag for an empty template. It is the web's, not a template
// variable. Whether the user changed what a template filled in is judged on the template's text before
// it (splitGoal), so the 规划 and 设计 drafts still follow their switches once a Goal is written; with
// the paragraph changed or gone (the whole message cleared too) the message is the user's.

/** The Goal's tag: its name, which its hint is found by too. */
export const GOAL_TAG = 'goal';

/** The Goal's hint: the web's words, the templates' variables do not have it. */
export const GOAL_VARIABLE: PromptVariable = {
  name: GOAL_TAG,
  description:
    '这条会话的 Goal，和上面的 Goal 输入框是同一个值，改哪边另一边都跟着变。删掉这个标签只是消息里不再引用它，Goal 照样留给这条会话。',
};

/** Plain text before the Goal's tag. */
const GOAL_PREFIX = 'Goal: ';

/** Between the template's text and `Goal: `: a blank line. */
const GOAL_BREAK = '\n\n';

/**
 * The first message of a template's text and a Goal: the text with its tags, a blank line, `Goal: ` and
 * the Goal's tag; only `Goal: ` and the tag for an empty text. The Goal goes in exactly as written.
 */
export function goalDraft(body: PromptDraft, goal: string, expanded = false): PromptDraft {
  const head = body.text === '' ? GOAL_PREFIX : `${body.text}${GOAL_BREAK}${GOAL_PREFIX}`;
  const tag: PromptTag = {
    from: head.length,
    to: head.length + goal.length,
    name: GOAL_TAG,
    value: goal,
    expanded,
    bound: true,
  };
  return { text: head + goal, tags: [...body.tags, tag] };
}

/** A first message split at its Goal paragraph. */
export interface GoalSplit {
  /** The template's text as the message has it now, with its tags. */
  body: PromptDraft;
  /** The Goal's tag, where it is in the whole message. */
  goal: PromptTag;
}

/**
 * The template's text and the Goal paragraph goalDraft put after it: they split while the Goal's tag is
 * there with nothing after it, and before it `Goal: ` and the blank line just as they were put in.
 * undefined: the user changed the paragraph (removed the tag, wrote after it, changed `Goal: ` or the
 * blank line), and the whole message is theirs. A `Goal:` written in the text is text like any other.
 */
export function splitGoal(draft: PromptDraft): GoalSplit | undefined {
  const goal = draft.tags.find((tag) => tag.bound && tag.name === GOAL_TAG);
  if (!goal || goal.to !== draft.text.length) return undefined;
  const head = draft.text.slice(0, goal.from);
  if (!head.endsWith(GOAL_PREFIX)) return undefined;
  const before = head.slice(0, -GOAL_PREFIX.length);
  const intact = before === '' || (before.length > GOAL_BREAK.length && before.endsWith(GOAL_BREAK));
  if (!intact) return undefined;
  const text = before.slice(0, Math.max(0, before.length - GOAL_BREAK.length));
  const tags = draft.tags.filter((tag) => tag !== goal);
  if (tags.some((tag) => tag.to > text.length)) return undefined;
  return { body: { text, tags }, goal };
}

/** What the Goal's tag says now, wherever it is; undefined once the user removed it. */
export function draftGoal(draft: PromptDraft): string | undefined {
  const goal = draft.tags.find((tag) => tag.bound && tag.name === GOAL_TAG);
  return goal && tagText(draft, goal);
}

/**
 * A first message just as `was` filled it in follows to `next`; one the user changed stays as written.
 * Only the template's text before the Goal paragraph counts and is replaced, the paragraph put back
 * after it as it is (its Goal, expanded or not). Without the paragraph as goalDraft put it (its tag
 * removed, the paragraph changed, the whole message cleared) the message is the user's.
 */
function followedTemplate(current: PromptDraft, was: PromptDraft, next: PromptDraft): PromptDraft {
  const split = splitGoal(current);
  if (!split || split.body.text !== was.text) return current;
  return goalDraft(next, tagText(current, split.goal), split.goal.expanded);
}

/** What picks the 设计 template's draft: the skills are carried by Claude with the switch on. */
export interface DesignChoice {
  agent: AgentSelection['agent'];
  designSkills: boolean;
}

/** The 规划 template's empty draft says what to write there. */
export const PLANNING_PLACEHOLDER = '写要规划什么，比如：按 #1 会话的讨论结论写 plan';

/**
 * The agent, model and effort before the user changes them, as the execute dialog picks them too:
 * the issue's execute row (执行的配置), not its initial session's; following, the prompts page's
 * default for it, then the built-in default (its effort as the device `entries` has it). null until
 * the prompts page's defaults are read. A template may pick another (the 规划 template, the initial
 * session's).
 */
export function defaultSessionSelection(
  issue: Issue,
  defaults: FollowUpAgentSettings | undefined,
  entries?: AgentEntry[],
): AgentSelection | null {
  return executeSelection(issue.run, defaults, entries);
}

/**
 * What a template the server rendered (`templateId`, BLANK_TEMPLATE with nothing rendered) puts in the
 * form: its first message with the Goal paragraph after it saying `goal`, a checking session's kind,
 * the 规划 or 设计 template's purpose. The name is left to the server, the title the server no longer
 * takes is not filled. The 规划 template's draft is as its plan mode has it (`planningDraft`), on
 * unless the server says otherwise.
 */
export function templateDraft(rendered: RenderedTemplate, templateId: string, goal: string): NewSessionForm {
  const filled = renderedDraft(rendered);
  const fields = { name: '', templateId, goal };
  if (rendered.purpose === 'design')
    return {
      ...fields,
      ...withPrompt(goalDraft(filled, goal)),
      purpose: 'design',
      designSkills: rendered.designSkills ?? true,
    };
  if (rendered.purpose === 'planning')
    return {
      ...fields,
      ...withPrompt(goalDraft(planningDraft(filled, rendered.planMode !== false), goal)),
      purpose: 'planning',
    };
  return { ...fields, ...withPrompt(goalDraft(filled, goal)), ...(rendered.kind && { kind: rendered.kind }) };
}

/**
 * The first message as it goes out: the editor's, the Goal's tag saying the form's Goal. While the
 * editor holds the draft they are the same; before it loads, and in 返工's folded form, which has no
 * editor, a Goal changed is put into the tag here. A removed tag is not put back.
 */
export function sentDraft(form: Pick<NewSessionForm, 'prompt' | 'tags' | 'goal'>): PromptDraft {
  return boundDraft(formDraft(form), { name: GOAL_TAG, value: form.goal ?? '' });
}

/**
 * The editor's draft into the form: the first message, and the Goal its tag says while it is there,
 * written by the user when it is not the form's (`goal`), which the tag only follows otherwise.
 */
export function promptEdited(
  draft: PromptDraft,
  goal: string | undefined,
): Pick<NewSessionForm, 'prompt' | 'tags' | 'goal' | 'goalWritten'> {
  const said = draftGoal(draft);
  if (said === undefined) return withPrompt(draft);
  return { ...withPrompt(draft), goal: said, ...(said !== goal && { goalWritten: true }) };
}

/** The form's first message and its tags from a draft. */
export function withPrompt(draft: PromptDraft): Pick<NewSessionForm, 'prompt' | 'tags'> {
  return { prompt: draft.text, tags: draft.tags };
}

/**
 * The 规划 template's first message as plan mode has it: with plan mode on, empty for the user to
 * say what to plan; off, the 规划 prompt the server rendered for the issue (`rendered`).
 */
export function planningDraft(rendered: PromptDraft, planMode: boolean): PromptDraft {
  return planMode ? EMPTY_DRAFT : rendered;
}

/**
 * Plan mode switched under the 规划 template: a first message just as the switch had filled it in
 * follows it, between empty and the rendered 规划 prompt, tags and all; one the user changed stays as
 * written. Expanding a tag is no change; a Goal written stays at the end (followedTemplate).
 */
export function switchedPlanningDraft(current: PromptDraft, rendered: PromptDraft, planMode: boolean): PromptDraft {
  return followedTemplate(current, planningDraft(rendered, !planMode), planningDraft(rendered, planMode));
}

/**
 * The 设计 template's first message for this agent and switch: the draft with the design skills for
 * Claude with the switch on, the one with the page format for Claude with it off and for Codex.
 */
export function designDraft(drafts: DesignDrafts, agent: AgentSelection['agent'], designSkills: boolean): PromptDraft {
  return agent === 'claude' && designSkills ? drafts.skills : drafts.plain;
}

/**
 * The switch or the agent changed under the 设计 template: a first message just as the choice had
 * filled it in follows to the draft of the new choice; one the user changed stays as written. A change
 * that leaves the draft the same (the model, Codex with the switch on or off) moves nothing. A Goal
 * written stays at the end (followedTemplate).
 */
export function switchedDesignDraft(
  current: PromptDraft,
  drafts: DesignDrafts,
  before: DesignChoice,
  after: DesignChoice,
): PromptDraft {
  const was = designDraft(drafts, before.agent, before.designSkills);
  const next = designDraft(drafts, after.agent, after.designSkills);
  return next === was ? current : followedTemplate(current, was, next);
}

/**
 * Plan mode once a template filled the form in: off for a checking session and the 设计 template;
 * the 规划 template's, on unless the server says otherwise; leaving the 规划 or 设计 template, off, as a new session starts.
 * Any other pick leaves it as the user chose (`planMode`). `previous`: the form before.
 */
export function templatePlanMode(
  rendered: RenderedTemplate,
  previous: Pick<NewSessionForm, 'kind' | 'purpose'>,
  planMode: boolean,
): boolean {
  if (rendered.kind || rendered.purpose === 'design') return false;
  if (rendered.purpose === 'planning') return rendered.planMode !== false;
  if (previous.purpose === 'planning' || previous.purpose === 'design') return false;
  return planMode;
}

/**
 * Plan mode as the form's template fixes it, its switch then not to be changed: off for a checking
 * session and for a design session; undefined, the user's to choose (the 规划 template's too: it can
 * be off, spec B).
 */
export function planModeFixed(form: Pick<NewSessionForm, 'kind' | 'purpose'>): boolean | undefined {
  if (form.kind || form.purpose === 'design') return false;
  return undefined;
}

/** What draftEdited compares; a form's Goal may come along, only whether the user wrote it is compared. */
type FilledFields = Pick<NewSessionForm, 'name' | 'prompt'> &
  Partial<Pick<NewSessionForm, 'tags' | 'goal' | 'goalWritten'>>;

/**
 * The user changed the name or the first message a template filled in (both empty for 空白), or wrote
 * the Goal: picking another template asks first (templateSwitchNote says what goes and what stays).
 * The first message counts by the template's text before the Goal paragraph; the paragraph changed
 * (its tag removed, text after it) is a change. A Goal the template put in is not.
 */
export function draftEdited(form: FilledFields, filled: FilledFields): boolean {
  if (form.goalWritten || form.name !== filled.name) return true;
  const template = splitGoal(formDraft(filled));
  if (!template) return form.prompt !== filled.prompt;
  return splitGoal(formDraft(form))?.body.text !== template.body.text;
}

/**
 * The request (kb/docs/server-api.md「新建会话」): the Goal and the whole first message exactly as
 * written (sentDraft), the template it was filled from, a name only when one was written, the agent
 * chosen, plan mode (as the template fixes it, else as chosen), the template's kind or purpose (the 设计
 * template's switch with it), and `interrupt` once the user agreed to stop the main session at work.
 * The template, kind and purpose agree as the server asks: kind and purpose come from the template.
 */
export function newSessionRequest(
  form: NewSessionForm,
  selection: AgentSelection,
  planMode: boolean,
  interrupt: boolean,
  /** 改代码 as the switch has it (only when it is shown, writesCodeSwitch), and how a busy main branch was answered. */
  extra: Pick<CreateSessionInput, 'writesCode' | 'queue' | 'acknowledgeMainBusy'> = {},
): CreateSessionInput {
  return {
    ...(form.name !== '' && { name: form.name }),
    goal: form.goal ?? '',
    templateId: form.templateId ?? BLANK_TEMPLATE,
    prompt: sentDraft(form).text,
    ...selectionRequest(selection),
    planMode: planModeFixed(form) ?? planMode,
    ...(form.kind && { kind: form.kind }),
    ...(form.purpose && { purpose: form.purpose }),
    ...(form.purpose === 'design' && form.designSkills !== undefined && { designSkills: form.designSkills }),
    ...(interrupt && { interrupt: true }),
    ...extra,
  };
}

/** The longest Goal the template choice's question quotes. */
const QUOTED_GOAL_MAX = 40;

/**
 * What picking `target` does to the form, as asked before it goes (draftEdited): the name and the
 * first message go; the Goal the user wrote stays (refilledForm), one the last template put in gives way
 * to the new one's, or is cleared.
 */
export function templateSwitchNote(target: string, form: Pick<NewSessionForm, 'goal' | 'goalWritten'>): string {
  const head =
    target === BLANK_TEMPLATE
      ? '会清空 Name 和第一条消息，你改过的内容会丢掉。'
      : '会清空 Name、换掉第一条消息；验证、Code Review、规划和设计还会替换 Agent 配置。你改过的内容会丢掉。';
  return head + goalNote(target, form);
}

function goalNote(target: string, form: Pick<NewSessionForm, 'goal' | 'goalWritten'>): string {
  const goal = form.goal ?? '';
  if (form.goalWritten) return goal === '' ? 'Goal 留着你写的（空的）。' : `Goal 留着你写的「${quoted(goal)}」。`;
  const next = templateGoal(target);
  if (next !== '') return `Goal 换成「${next}」。`;
  return goal === '' ? '' : '上个模板填的 Goal 会清空。';
}

/** A Goal in one line, cut short with `…`. */
function quoted(goal: string): string {
  const chars = [...goal.replace(/\s+/g, ' ').trim()];
  return chars.length > QUOTED_GOAL_MAX ? `${chars.slice(0, QUOTED_GOAL_MAX).join('')}…` : chars.join('');
}

/**
 * The template the form was filled from when the choice has no option for it, so that it shows what
 * goes out: the user's own deleted since (the server still takes its id), titled as it was; or any
 * while the list is not read yet. undefined: 空白, or listed.
 */
export function unlistedTemplate(
  templateId: string,
  list: { id: string; title: string }[] | undefined,
  title: string | undefined,
): { value: string; label: string } | undefined {
  if (templateId === BLANK_TEMPLATE || list?.some((held) => held.id === templateId)) return undefined;
  if (!list) return { value: templateId, label: title ?? templateId };
  return { value: templateId, label: `${title ?? '自建模板'}（已删除）` };
}

/** The built-in session template 返工 (the rework prompt), by its id. */
export const REWORK_TEMPLATE = 'rework';

/**
 * 改代码（占用主分支）(kb/docs/web/workbench.md「主分支」): a session that changes code holds the main
 * branch, and waits for it when another issue holds it. The switch is there only for a main-branch
 * issue: on and fixed for a verification, which always does; not there for a Code Review, a planning
 * or design session, or plan mode, which never do. Elsewhere (blank, 返工, the user's templates) the
 * user's, on at first: a new session more likely changes code, and leaving it on when it does not
 * only holds the branch until released.
 */
export function writesCodeSwitch(
  issue: { run: Pick<IssueRun, 'workspace' | 'worktree'> },
  form: Pick<NewSessionForm, 'kind' | 'purpose'>,
  planMode: boolean,
): 'hidden' | 'fixed' | 'open' {
  if (issue.run.workspace !== 'main' || issue.run.worktree) return 'hidden';
  if (form.kind === 'verification') return 'fixed';
  if (form.kind || form.purpose || planMode) return 'hidden';
  return 'open';
}

/**
 * Whether the form holds anything to keep over a reload: not as 空白 opens it, only `Goal: ` and its
 * empty tag, collapsed. A Goal, the Goal written by the user (cleared too: the next template must not
 * fill its own in), a name, words before the Goal paragraph or the paragraph changed, a tag expanded,
 * another template.
 */
export function formWritten(form: NewSessionForm): boolean {
  if (form.goalWritten || form.name !== '' || (form.goal ?? '') !== '') return true;
  if ((form.templateId ?? BLANK_TEMPLATE) !== BLANK_TEMPLATE) return true;
  const draft = formDraft(form);
  return splitGoal(draft)?.body.text !== '' || draft.tags.some((tag) => tag.expanded);
}

/** A new session's form as a reload handed it over (keptNewSession). */
export interface KeptNewSession {
  form: NewSessionForm;
  /** A planning session's plan mode. */
  planMode: boolean;
  /** From before Goals: the Goal is still to be written. */
  goalMissing: boolean;
  /** What the last template filled in; undefined from before it was handed over, or when it does not fit. */
  base?: TemplateBase;
  /** The agent configuration chosen; undefined from before it was handed over, or when it does not fit. */
  selection?: AgentSelection;
}

/**
 * What a new session's form hands over on a reload, for keptNewSession: the form, saying either way
 * whether the user wrote the Goal; a planning session's plan mode; what the last template filled in
 * (`base`); and the agent configuration chosen, which the 设计 template's first message was filled for.
 */
export function newSessionHandover(
  form: NewSessionForm,
  held: { planMode: boolean; base: TemplateBase | undefined; selection: AgentSelection | null },
): object {
  return {
    ...form,
    goalWritten: form.goalWritten === true,
    ...(form.purpose === 'planning' && { planMode: held.planMode }),
    base: held.base,
    ...(held.selection && { selection: held.selection }),
  };
}

/**
 * A new session's form a reload handed over, if it has that shape, with a planning session's plan
 * mode: on when it does not say, as every planning session was before it could be off. The template
 * it was filled from, the Goal, the whole first message and its tags as they were (expanded, edited,
 * the Goal's), when they fit the first message: a draft whose Goal tag was removed comes back so; and
 * whether the user wrote the Goal, as it says (newSessionHandover says it either way; a form from
 * before it said so: a Goal other than its template's own). A design session's form must say whether
 * its design skill switch was on. What the last template filled in (`base`) comes back when it fits,
 * so that the 规划 and 设计 switches and the template choice go on judging the form as before; without
 * it they take the form as the user's. The agent configuration chosen comes back when it fits. A form
 * from before Goals (`goalMissing`) keeps its first message as written, without a Goal paragraph, and
 * an empty Goal for the user to fill in; its template from its kind or purpose.
 */
export function keptNewSession(kept: unknown): KeptNewSession | undefined {
  const held = keptForm(kept);
  if (!held) return undefined;
  const { planMode, base, selection } = kept as Record<string, unknown>;
  return {
    form: held.form,
    planMode: held.form.purpose === 'planning' && planMode !== false,
    goalMissing: held.goalMissing,
    base: keptBase(base, held.form.templateId),
    selection: keptSelection(selection),
  };
}

/** An agent configuration as handed over; undefined when it does not have that shape. */
function keptSelection(kept: unknown): AgentSelection | undefined {
  if (typeof kept !== 'object' || kept === null) return undefined;
  const { agent, model, effort, provider } = kept as Record<string, unknown>;
  if ((agent !== 'claude' && agent !== 'codex' && agent !== 'agy') || typeof model !== 'string') return undefined;
  if (effort !== null && typeof effort !== 'string') return undefined;
  return {
    agent,
    model,
    effort,
    ...(agent === 'claude' && (provider === 'api' || provider === 'subscription') && { provider }),
  };
}

/** A form as it was handed over; undefined when it does not have that shape. */
function keptForm(kept: unknown): { form: NewSessionForm; goalMissing: boolean } | undefined {
  if (typeof kept !== 'object' || kept === null) return undefined;
  const { name, prompt, goal, goalWritten, templateId, kind, purpose, designSkills, tags } = kept as Record<
    string,
    unknown
  >;
  if (typeof name !== 'string' || typeof prompt !== 'string') return undefined;
  if (goal !== undefined && typeof goal !== 'string') return undefined;
  if (goalWritten !== undefined && typeof goalWritten !== 'boolean') return undefined;
  if (kind !== undefined && kind !== 'verification' && kind !== 'review') return undefined;
  if (purpose !== undefined && purpose !== 'planning' && purpose !== 'design') return undefined;
  if (purpose === 'design' && typeof designSkills !== 'boolean') return undefined;
  const template =
    typeof templateId === 'string' && TEMPLATE_ID.test(templateId) ? templateId : (kind ?? purpose ?? BLANK_TEMPLATE);
  const written = goalWritten ?? (goal !== undefined && goal !== templateGoal(template));
  return {
    form: {
      name,
      templateId: template,
      goal: goal ?? '',
      prompt,
      // Tags that do not fit the text are dropped, the text kept: before tags, a draft had none.
      tags: keptPromptTags(tags, prompt) ?? [],
      kind,
      ...(purpose && { purpose }),
      ...(purpose === 'design' && { designSkills: designSkills as boolean }),
      ...(written && { goalWritten: true }),
    },
    goalMissing: goal === undefined,
  };
}

/** What the last template filled in, as handed over: for the form's template (`templateId`), every part of its shape. */
function keptBase(kept: unknown, templateId: string | undefined): TemplateBase | undefined {
  if (typeof kept !== 'object' || kept === null) return undefined;
  const { filled, planning, design, variables, title } = kept as Record<string, unknown>;
  const form = keptForm(filled)?.form;
  if (!form || form.templateId !== templateId) return undefined;
  const planningDraft = planning === undefined ? undefined : keptDraft(planning);
  if (planning !== undefined && !planningDraft) return undefined;
  const drafts = design === undefined ? undefined : keptDesign(design);
  if (design !== undefined && !drafts) return undefined;
  if (!Array.isArray(variables) || !variables.every(isVariable)) return undefined;
  if (title !== undefined && typeof title !== 'string') return undefined;
  return {
    filled: form,
    ...(planningDraft && { planning: planningDraft }),
    ...(drafts && { design: drafts }),
    variables: variables.map(({ name, description }) => ({ name, description })),
    ...(title !== undefined && { title }),
  };
}

function keptDraft(kept: unknown): PromptDraft | undefined {
  if (typeof kept !== 'object' || kept === null) return undefined;
  const { text, tags } = kept as Record<string, unknown>;
  if (typeof text !== 'string') return undefined;
  const held = keptPromptTags(tags, text);
  return held && { text, tags: held };
}

function keptDesign(kept: unknown): DesignDrafts | undefined {
  if (typeof kept !== 'object' || kept === null) return undefined;
  const { skills, plain } = kept as Record<string, unknown>;
  const both = { skills: keptDraft(skills), plain: keptDraft(plain) };
  return both.skills && both.plain ? { skills: both.skills, plain: both.plain } : undefined;
}

function isVariable(kept: unknown): kept is PromptVariable {
  if (typeof kept !== 'object' || kept === null) return false;
  const { name, description } = kept as Record<string, unknown>;
  return typeof name === 'string' && typeof description === 'string';
}
