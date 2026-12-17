import type { PromptVariable, PromptView, SaveSessionTemplateInput, SessionTemplate, WorkbenchList } from './api/types.ts';
import { dayLabel, formatClock } from './format.ts';
import { isBlank, LINE_BREAK, SESSION_NAME_MAX } from './forms.ts';

// The prompts page (worktree PRD「提示词页」): the prompts the user can change, one copy per
// account. The rules are the server's (kb/docs/server-api.md「提示词」); the page says what stops
// a prompt before the server does, and the server still refuses what slips past. The text is saved
// exactly as written, never trimmed.

/** {{name}}, spaces allowed inside the braces. Anything else in braces is plain text. */
const VARIABLE = /\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g;

export interface PromptCheck {
  /** The prompt can be saved: the save button follows this. */
  ok: boolean;
  /** Nothing but whitespace, or nothing at all. */
  blank: boolean;
  /** The {{names}} the prompt has no variable for, each once, in the order they first appear. */
  unknown: string[];
  /** The variables the prompt must have and does not, in the order they are required. */
  missing: string[];
  /** What stops it, in the server's words, or undefined. */
  hint: string | undefined;
}

/**
 * The variables a prompt cannot do without (session-kinds spec A「提示词页」): without the
 * description the initial session never sees it, without the plan the execution has nothing to do.
 */
export const REQUIRED_VARIABLES: Partial<Record<string, readonly string[]>> = {
  planning: ['issueDescription'],
  design: ['issueDescription'],
  execute: ['plan'],
};

/**
 * Whether `content` can be saved with these variables: not blank, every one of `required`
 * (`REQUIRED_VARIABLES` of its key) there, and no {{name}} it does not know.
 */
export function checkPrompt(content: string, variables: PromptVariable[], required: readonly string[] = []): PromptCheck {
  if (isBlank(content)) return { ok: false, blank: true, unknown: [], missing: [], hint: '提示词不能为空或只有空白' };
  const known = new Set(variables.map((variable) => variable.name));
  const named = new Set([...content.matchAll(VARIABLE)].map((match) => match[1]!));
  const unknown = [...named].filter((name) => !known.has(name));
  const missing = required.filter((name) => !named.has(name));
  // In the server's order: the first variable missing, then the ones it does not know.
  const hint =
    missing.length > 0
      ? `提示词里必须有 {{${missing[0]}}}`
      : unknown.length > 0
        ? `提示词里有不存在的变量：${braced(unknown)}`
        : undefined;
  return { ok: hint === undefined, blank: false, unknown, missing, hint };
}

function braced(names: readonly string[]): string {
  return names.map((name) => `{{${name}}}`).join('、');
}

/**
 * {{name}} put in where the caret is, in place of the selection when there is one. `caret` is
 * where the caret goes after it: right behind what was put in.
 */
export function insertVariable(
  content: string,
  start: number,
  end: number,
  name: string,
): { content: string; caret: number } {
  const from = Math.min(Math.max(0, Math.min(start, end)), content.length);
  const to = Math.min(Math.max(start, end), content.length);
  const variable = `{{${name}}}`;
  return { content: content.slice(0, from) + variable + content.slice(to), caret: from + variable.length };
}

/** An issue the preview can take its values from. */
export interface PreviewIssue {
  number: number;
  id: string;
  title: string;
  project: string;
  /** Its task branch when it has a worktree. */
  branch: string | null;
}

/**
 * The issues the preview of `key` can be rendered for, in the order of their projects, the most
 * recently changed first in each. The merge and rebase prompts need a worktree (the server refuses
 * the others, 409 no_worktree); the execute prompt a plan, its latest version rendered; the other prompts and
 * the session templates take any issue.
 */
export function previewIssues(list: WorkbenchList | undefined, key: string): PreviewIssue[] {
  if (!list) return [];
  const offered = (card: WorkbenchList['cards'][number]) =>
    key === 'merge' || key === 'rebase'
      ? Boolean(card.issue.run.worktree)
      : key === 'execute'
        ? Boolean(card.glance.plan)
        : true;
  return list.projects.flatMap((project) =>
    list.cards
      .filter((card) => card.issue.projectId === project.id && offered(card))
      .map((card) => card.issue)
      .sort((a, b) => b.revision.localeCompare(a.revision))
      .map((issue) => ({ id: issue.id, number: issue.number, title: issue.title, project: project.name, branch: issue.run.worktree?.branch ?? null })),
  );
}

/** The longest name a template can have, as the server counts it. */
const TEMPLATE_TITLE_MAX = 100;

/**
 * Whether a session template of the user's own can be saved, by the server's rules
 * (kb/docs/server-api.md「会话模板」): a title of one line, at most 100 characters, that no other
 * template has (the built-in 返工 included, compared exactly as written); a default session name
 * that passes as a new session's name; content like a prompt's. `selfId`: the template being changed,
 * which keeps its own title. Templates not read yet are not compared: the server still says so.
 */
export function checkTemplate(
  input: SaveSessionTemplateInput,
  templates: SessionTemplate[] | undefined,
  variables: PromptVariable[],
  selfId?: string,
): { ok: boolean; invalid: Array<'title' | 'sessionName' | 'content'>; hint: string | undefined } {
  const problems: Array<['title' | 'sessionName' | 'content', string]> = [];
  const titleProblem = lineProblem('模板名', input.title, TEMPLATE_TITLE_MAX);
  if (titleProblem) problems.push(['title', titleProblem]);
  else if (templates?.some((held) => held.id !== selfId && held.title === input.title))
    problems.push(['title', `已经有叫「${input.title}」的模板了，换一个名字。`]);
  const nameProblem = lineProblem('默认的会话 name', input.sessionName, SESSION_NAME_MAX);
  if (nameProblem) problems.push(['sessionName', nameProblem]);
  const content = checkPrompt(input.content, variables);
  if (input.content !== '' && !content.ok) problems.push(['content', content.hint!]);
  if (problems.length > 0) return { ok: false, invalid: problems.map(([field]) => field), hint: problems[0]![1] };
  if (input.title === '' || input.sessionName === '' || input.content === '')
    return { ok: false, invalid: [], hint: '填好模板名、默认的会话 name 和正文才能保存。' };
  return { ok: true, invalid: [], hint: undefined };
}

/** What is wrong with text that has to be one line of at most `max` characters, if anything. Empty is not wrong yet. */
function lineProblem(label: string, text: string, max: number): string | undefined {
  if (text === '') return undefined;
  // A space between a Latin word and the Chinese after it: 默认的会话 name 不能….
  const named = /[A-Za-z]$/.test(label) ? `${label} ` : label;
  if (isBlank(text)) return `${named}不能只有空白。`;
  if (LINE_BREAK.test(text)) return `${named}只能是一行。`;
  const length = [...text].length;
  if (length > max) return `${named}不能超过 ${max} 个字符，现在有 ${length} 个。`;
  return undefined;
}

/**
 * Who a saved prompt reaches, as the page's notes say it: `later`, what a saved change reaches;
 * `received`, who gets the text the preview shows (…收到的就是这样); `role`, for the prompts of an
 * initial session or an execution, which first message it is. The summary locator is the first
 * message of the side agent that looks for a session's summary, not of a session the user sees; the
 * Code Review and verification prompts, of the session the server starts once a session asked for one.
 * The planning prompt is the first message of a planning session without plan mode (spec B), the
 * design prompt of every design session, the draft of the new-session 设计 template included.
 */
export function promptAudience(key: string): { later: string; received: string; role?: string } {
  if (key === 'planning')
    return {
      later: '之后关掉 plan mode 的规划会话',
      received: 'plan mode 关闭时，规划会话收到的',
      role: 'plan mode 关闭时规划会话的第一条消息',
    };
  if (key === 'design')
    return { later: '之后的设计会话', received: '设计会话收到的', role: '设计会话的第一条消息，也是新建会话「设计」模板的草稿' };
  if (key === 'execute')
    return { later: '之后执行 plan 的会话', received: '执行 plan 的会话收到的', role: '执行 plan 的会话的第一条消息' };
  if (key === 'reporter') return { later: '之后的回报', received: 'Reporter 收到的' };
  if (key === 'review') return { later: '之后开始的 Code Review', received: 'Code Review 会话收到的' };
  if (key === 'verification') return { later: '之后开始的验证', received: '验证会话收到的' };
  if (key === 'rebase') return { later: '之后开始的 rebase', received: 'rebase 会话收到的' };
  return { later: '之后新开的会话', received: '新开的会话收到的' };
}

/** `text` before Chinese that follows it: a space after a Latin word at its end (之后开始的 Code Review 才会用它). */
export function spaced(text: string): string {
  return /[A-Za-z0-9]$/.test(text) ? `${text} ` : text;
}

/** Whether the user changed the default, and when (`changedWhen`). */
export function customizedNote(prompt: PromptView, now: Date = new Date()): string {
  if (!prompt.customized) return '用的是默认内容';
  return prompt.updatedAt ? `修改于 ${changedWhen(prompt.updatedAt, now)}` : '已修改';
}

/**
 * When a prompt or a template was changed, short enough for a row: 刚刚, 50 分钟前, 2 小时前 today,
 * 昨天, 2 天前 within the week, the day before that (10月15日, 2025年12月31日 in another year).
 */
export function changedWhen(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  const seconds = Math.round((now.getTime() - date.getTime()) / 1000);
  if (seconds < 45) return '刚刚';
  if (seconds < 3600) return `${Math.max(1, Math.round(seconds / 60))} 分钟前`;
  const days = calendarDays(date, now);
  if (days <= 0) return `${Math.floor(seconds / 3600)} 小时前`;
  if (days === 1) return '昨天';
  if (days < 7) return `${days} 天前`;
  return dayLabel(date, now);
}

/**
 * When it was changed, as a prompt's or a template's page says it: how long ago, with the moment in
 * brackets (2 天前（10月20日 16:02）); the day said already, its clock after it (10月15日 16:02).
 */
export function changedAt(iso: string, now: Date = new Date()): { when: string; moment?: string } {
  const date = new Date(iso);
  const when = changedWhen(iso, now);
  const moment = `${dayLabel(date, now)} ${formatClock(iso)}`;
  return calendarDays(date, now) < 7 ? { when, moment } : { when: moment };
}

/** How many days back `date` is from `now` on the calendar: 0 today, 1 yesterday. */
function calendarDays(date: Date, now: Date): number {
  const midnight = (day: Date) => new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime();
  return Math.round((midnight(now) - midnight(date)) / 86_400_000);
}

/** The first line of a template's text that has something on it, as its row shows it. */
export function firstLine(content: string): string {
  return content.split(/\r?\n/).find((line) => line.trim() !== '') ?? '';
}

/**
 * The groups of the prompts list (session-kinds spec A「提示词页」), by which session each prompt is
 * for, in this order; within a group, the prompts in this order whatever the server's.
 */
export const PROMPT_GROUPS: ReadonlyArray<{ title: string; keys: readonly string[] }> = [
  { title: '初始会话', keys: ['planning', 'design'] },
  { title: '后续会话', keys: ['execute', 'review', 'verification', 'merge'] },
  { title: 'worktree', keys: ['rebase'] },
  { title: '新建会话', keys: ['rework'] },
  { title: '每条会话都带', keys: ['session_note'] },
  { title: 'Reporter', keys: ['reporter'] },
];

/** The group of the prompts the list does not know yet: a prompt the server adds is never lost. */
const OTHER_GROUP = '其他';

/**
 * The prompts as the list groups them: the groups of `PROMPT_GROUPS`, each with the prompts it has
 * in its own order, then 其他 with the prompts no group names, in the server's order. A group with
 * none of its prompts is left out.
 */
export function groupPrompts(prompts: PromptView[]): Array<{ title: string; prompts: PromptView[] }> {
  const byKey = new Map(prompts.map((prompt) => [prompt.key, prompt]));
  const grouped = PROMPT_GROUPS.map((group) => ({
    title: group.title,
    prompts: group.keys.flatMap((key) => byKey.get(key) ?? []),
  }));
  const named = new Set(PROMPT_GROUPS.flatMap((group) => group.keys));
  grouped.push({ title: OTHER_GROUP, prompts: prompts.filter((prompt) => !named.has(prompt.key)) });
  return grouped.filter((group) => group.prompts.length > 0);
}
