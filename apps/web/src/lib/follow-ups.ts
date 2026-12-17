import type {
  AgentDefaultKind,
  AgentEntry,
  AgentSelection,
  FollowUpAgentSettings,
  FollowUpKind,
  IssueInput,
  IssueRun,
} from './api/types.ts';
import { agentLine, modelOf, newIssueEffort } from './agent-picker.ts';
import { knownProvider, providerOf } from './claude-provider.ts';

// 后续会话 (session-kinds spec A「后续会话」「执行的配置」, kb/docs/server-api.md「Agent、Model 与
// Effort」「接力与 Agent 验证」): the issue's four rows, none before another. 执行, always on, is what
// executing a plan and adding a session start with; Code Review and verification, each ticked or not,
// start once the work is done; the merge (To Merge plan), which a worktree issue has once accepted.
// Each row runs on its own choice or follows the prompts page: 执行 the default saved there, then the
// built-in default; the others the default saved there, then what 执行 runs on. None of them is the
// initial session's configuration (issue.agent/model/effort). The request a session makes for its
// next follow-up, as the session list and its card show it. The rules are the server's; the web only
// shows them.

/** The follow-ups in the order they run. */
export const FOLLOW_UPS = ['review', 'verification'] as const satisfies readonly FollowUpKind[];

/** The rows of 后续会话, top to bottom. */
export const FOLLOW_UP_ROWS = [
  'execute',
  'review',
  'verification',
  'merge',
] as const satisfies readonly AgentDefaultKind[];

/**
 * A row's name on the page, the follow-up session's too. kb/docs/glossary.md lists these and MARK:
 * a change goes there in the same commit.
 */
export const FOLLOW_UP_NAMES: Record<AgentDefaultKind, string> = {
  execute: '执行',
  review: 'Code Review',
  verification: '验证',
  merge: '合并',
};

/** A follow-up row of the form: ticked or not, and its own choice; null, it follows the prompts page. */
interface FollowUpChoice {
  own: AgentSelection | null;
  /** The issue's partial override, kept until the user chooses a configuration for this row. */
  stored?: ReturnType<typeof fields>;
}

interface FollowUpRow extends FollowUpChoice {
  on: boolean;
}

/**
 * The merge row: ticked by the workspace (worktree, ticked), not by the user, so only its own choice
 * is kept; null, it follows the prompts page.
 */
interface MergeRow extends FollowUpChoice {
  /**
   * 进 To Merge 后自动合并 (a worktree issue's): entering To Merge it queues its merge at once. Left out
   * when off, as in drafts kept from before it.
   */
  autoMerge?: boolean;
}

/** The execute row: always on, so only its own choice is kept; null, it follows the prompts page. */
export type FollowUpForm = Record<FollowUpKind, FollowUpRow> & { merge: MergeRow; execute: FollowUpChoice };

/** The initial session's configuration as the start check names it (不能启动：初始会话：…). */
const INITIAL_ROW_NAME = '初始会话';

/**
 * What the execute row runs when neither it nor the prompts page chooses (执行的配置「内置默认」):
 * Claude Code · claude-opus-5-5 · xhigh, the effort as the device has it (`builtInExecution`).
 */
export const BUILT_IN_EXECUTION = {
  agent: 'claude',
  model: 'claude-opus-5-5',
  effort: 'xhigh',
} as const satisfies AgentSelection;

/**
 * The built-in default on the device (`entries`), as the server adjusts it: xhigh, or the model's
 * highest effort without it (`newIssueEffort`), none for a model without efforts. Until the device's
 * models are read, xhigh.
 */
export function builtInExecution(entries?: AgentEntry[]): AgentSelection {
  const model = modelOf(entries, BUILT_IN_EXECUTION);
  return { ...BUILT_IN_EXECUTION, effort: model ? newIssueEffort(model.efforts) : BUILT_IN_EXECUTION.effort };
}

type Settings = Pick<
  IssueRun,
  | 'agent'
  | 'model'
  | 'effort'
  | 'executeAgent'
  | 'executeModel'
  | 'executeEffort'
  | 'autoReview'
  | 'reviewAgent'
  | 'reviewModel'
  | 'reviewEffort'
  | 'verificationMode'
  | 'verificationAgent'
  | 'verificationModel'
  | 'verificationEffort'
  | 'mergeAgent'
  | 'mergeModel'
  | 'mergeEffort'
> &
  Partial<Pick<IssueRun, 'autoMerge' | 'executeProvider' | 'reviewProvider' | 'verificationProvider' | 'mergeProvider'>>;

/**
 * The form's rows of a new issue (执行 following, verification ticked, Code Review not) or of an issue as
 * saved; `defaults`, the prompts page's, fill in a row saved only in part (`ownSelection`).
 */
export function followUpForm(issue?: Settings, defaults?: FollowUpAgentSettings): FollowUpForm {
  if (!issue)
    return {
      execute: { own: null },
      review: { on: false, own: null },
      verification: { on: true, own: null },
      merge: { own: null },
    };
  return {
    execute: { own: ownSelection(issue, 'execute') },
    review: { on: issue.autoReview, own: ownSelection(issue, 'review', defaults) },
    verification: { on: issue.verificationMode === 'auto', own: ownSelection(issue, 'verification', defaults) },
    merge: { own: ownSelection(issue, 'merge', defaults), ...(issue.autoMerge && { autoMerge: true }) },
  };
}

/** The row's three fields as the issue holds them. */
function fields(issue: Settings, kind: AgentDefaultKind) {
  return {
    agent: issue[`${kind}Agent`],
    model: issue[`${kind}Model`],
    effort: issue[`${kind}Effort`],
    provider: issue[`${kind}Provider`] ?? null,
  };
}

/** Seed a draft with the original fields of each saved row that inherits part of its choice. */
export function draftFollowUpForm(issue?: Settings): FollowUpForm {
  const form = followUpForm(issue);
  if (!issue) return form;
  for (const kind of FOLLOW_UP_ROWS) {
    const row = form[kind];
    if (!row.own) continue;
    const stored = fields(issue, kind);
    if (!stored.agent || !stored.model || !stored.effort || (stored.agent === 'claude' && !stored.provider)) {
      row.stored = stored;
    }
  }
  return form;
}

/** Read a draft's choice against the current defaults without changing the original override. */
export function ownFollowUp(row: FollowUpChoice, execution: AgentSelection | null): AgentSelection | null {
  return row.stored ? resolveOwn(row.stored, execution ?? BUILT_IN_EXECUTION) : row.own;
}

/**
 * What a row's agent or model left null falls back to, as the server merges (its `followUpSelection`):
 * for the execute row the built-in default, for the others what the execute row runs on (its own
 * choice, else the prompts page's `defaults`, else the built-in default; the prompts page not read,
 * the built-in default). Never the initial session's.
 */
function baseOf(issue: Settings, kind: AgentDefaultKind, defaults?: FollowUpAgentSettings): AgentSelection {
  if (kind === 'execute') return BUILT_IN_EXECUTION;
  return executeSelection(issue, defaults) ?? BUILT_IN_EXECUTION;
}

/**
 * The row's own choice as the form edits it, each one left null filled in from `baseOf` as the server
 * merges: another agent without a model has none (''), the effort is the row's own, null its model's
 * default. None chosen: null.
 */
function ownSelection(
  issue: Settings,
  kind: AgentDefaultKind,
  defaults?: FollowUpAgentSettings,
): AgentSelection | null {
  const own = fields(issue, kind);
  if (own.agent === null && own.model === null && own.effort === null && own.provider == null) return null;
  return resolveOwn(own, baseOf(issue, kind, defaults));
}

function resolveOwn(own: ReturnType<typeof fields>, base: AgentSelection): AgentSelection {
  const agent = own.agent ?? base.agent;
  const provider = agent === 'claude' ? (own.provider ?? (agent === base.agent ? base.provider : undefined)) : null;
  return {
    agent,
    model: own.model ?? (agent === base.agent ? base.model : ''),
    effort: own.effort,
    ...(provider != null && { provider }),
  };
}

type FollowUpBody = Required<
  Pick<
    IssueInput,
    | 'executeAgent'
    | 'executeModel'
    | 'executeEffort'
    | 'autoReview'
    | 'reviewAgent'
    | 'reviewModel'
    | 'reviewEffort'
    | 'verificationMode'
    | 'verificationAgent'
    | 'verificationModel'
    | 'verificationEffort'
    | 'mergeAgent'
    | 'mergeModel'
    | 'mergeEffort'
    | 'autoMerge'
  >
>;

type FollowUpProviders = Pick<
  IssueInput,
  'executeProvider' | 'reviewProvider' | 'verificationProvider' | 'mergeProvider'
>;

/**
 * What the form sends of the four rows; the initial session's configuration goes with the form's
 * initial session group. Keep a stored partial choice as it was read. For a new selection, record
 * an effort left on the model's default as that default (`entries`, the device's directory). A row
 * not ticked still sends its choice, there again once it is ticked; so does the merge row of a
 * main-workspace issue.
 */
export function followUpRequestBody(form: FollowUpForm, entries?: AgentEntry[]): FollowUpBody & FollowUpProviders {
  const row = (kind: AgentDefaultKind) => {
    const { own, stored } = form[kind];
    if (stored) return { ...stored, provider: knownProvider(stored.provider) };
    return {
      agent: own?.agent ?? null,
      model: own?.model ?? null,
      effort: own ? (own.effort ?? defaultEffort(entries, own)) : null,
      provider: knownProvider(own && providerOf(own)),
    };
  };
  const execute = row('execute');
  const review = row('review');
  const verification = row('verification');
  const merge = row('merge');
  return {
    executeAgent: execute.agent,
    executeModel: execute.model,
    executeEffort: execute.effort,
    executeProvider: execute.provider,
    autoReview: form.review.on,
    reviewAgent: review.agent,
    reviewModel: review.model,
    reviewEffort: review.effort,
    reviewProvider: review.provider,
    verificationMode: form.verification.on ? 'auto' : 'off',
    verificationAgent: verification.agent,
    verificationModel: verification.model,
    verificationEffort: verification.effort,
    verificationProvider: verification.provider,
    mergeAgent: merge.agent,
    mergeModel: merge.model,
    mergeEffort: merge.effort,
    mergeProvider: merge.provider,
    autoMerge: form.merge.autoMerge === true,
  };
}

function defaultEffort(entries: AgentEntry[] | undefined, selection: AgentSelection): string | null {
  return modelOf(entries, selection)?.defaultEffort ?? null;
}

/**
 * What a row that follows the prompts page runs on now: the default saved there; with none, for the
 * execute row the built-in default (its effort as `entries` has it), for the others what the execute
 * row runs on (`execution`, 与执行相同). null until the prompts page's defaults are read.
 */
export function followCurrent(
  kind: AgentDefaultKind,
  execution: AgentSelection | null,
  defaults: FollowUpAgentSettings | undefined,
  entries?: AgentEntry[],
): AgentSelection | null {
  if (!defaults) return null;
  const saved = defaults[kind];
  if (saved) return { ...saved, effort: saved.effort ?? null };
  return kind === 'execute' ? builtInExecution(entries) : execution;
}

/** What the execute row runs on: its own choice, or what it follows. null while that is not known. */
export function executeCurrent(
  own: AgentSelection | null,
  defaults: FollowUpAgentSettings | undefined,
  entries?: AgentEntry[],
): AgentSelection | null {
  return own ?? followCurrent('execute', null, defaults, entries);
}

/**
 * What a session executing a plan or added to the issue starts with before the user changes it: the
 * issue's execute row as it runs now, not the initial session's configuration.
 */
export function executeSelection(
  issue: Settings,
  defaults: FollowUpAgentSettings | undefined,
  entries?: AgentEntry[],
): AgentSelection | null {
  return executeCurrent(ownSelection(issue, 'execute'), defaults, entries);
}

/** A configuration a start checks against the device, by the row it names. */
export interface RowToCheck {
  row: string;
  selection: AgentSelection;
  /** Checked as starting in plan mode: the initial session that plans. */
  planMode: boolean;
}

/**
 * The configurations a start checks against the device, each with what it runs on: the initial
 * session's (`initial`; a started issue's is fixed and left out), in plan mode when it plans; the
 * execute row always; a follow-up row only when ticked (not ticked, it is not checked); the merge
 * row only for a worktree issue (`worktree`, the workspace chosen). A row that follows is checked
 * once the prompts page's defaults are read.
 */
export function rowsToCheck(
  form: FollowUpForm,
  defaults: FollowUpAgentSettings | undefined,
  {
    worktree,
    initial,
    entries,
  }: { worktree: boolean; initial?: { selection: AgentSelection; planMode: boolean }; entries?: AgentEntry[] },
): RowToCheck[] {
  const rows: RowToCheck[] = [];
  if (initial) rows.push({ row: INITIAL_ROW_NAME, ...initial });
  const execution = executeCurrent(ownFollowUp(form.execute, null), defaults, entries);
  const push = (kind: AgentDefaultKind, selection: AgentSelection | null) => {
    if (selection) rows.push({ row: FOLLOW_UP_NAMES[kind], selection, planMode: false });
  };
  push('execute', execution);
  for (const kind of FOLLOW_UPS) {
    if (form[kind].on) push(kind, ownFollowUp(form[kind], execution) ?? followCurrent(kind, execution, defaults));
  }
  if (worktree) push('merge', ownFollowUp(form.merge, execution) ?? followCurrent('merge', execution, defaults));
  return rows;
}

/** What a row says under its name when not ticked: what not starting it means. */
const OFF_SUMMARY: Record<Exclude<AgentDefaultKind, 'execute'>, string> = {
  review: '不开。勾上后做完先审查改动，交一份报告',
  verification: '不验证。开发完成后等你自己看',
  merge: '主分支的 Issue 不用合并',
};

/**
 * The line under a row's name: not ticked (for the merge row, a main-workspace issue), what that
 * means; ticked, its own choice, or 跟随提示词页 with what that is now (`current`, null while it is
 * read).
 */
export function rowSummary(
  kind: AgentDefaultKind,
  { on, own, current }: { on: boolean; own: AgentSelection | null; current: AgentSelection | null },
): string {
  if (!on && kind !== 'execute') return OFF_SUMMARY[kind];
  if (own) return agentLine(own.agent, own.model, own.effort, own.provider);
  return `跟随提示词页 · ${current ? agentLine(current.agent, current.model, current.effort, current.provider) : '读取中…'}`;
}

/**
 * The issue's rows as its details say them: the execute row, always on, with its own choice or
 * following the prompts page (`own` null); each follow-up not ticked (null), or ticked, with its own
 * choice merged as the server merges it (`ownSelection`: what it left null from what the execute row
 * runs on, its effort its own), or following.
 */
export function followUpSetting(
  issue: Settings,
  defaults?: FollowUpAgentSettings,
): Record<FollowUpKind, { own: AgentSelection | null } | null> & {
  execute: { own: AgentSelection | null };
  merge: { own: AgentSelection | null };
} {
  const setting = (kind: FollowUpKind) => {
    if (!(kind === 'review' ? issue.autoReview : issue.verificationMode === 'auto')) return null;
    return { own: ownSelection(issue, kind, defaults) };
  };
  return {
    execute: { own: ownSelection(issue, 'execute') },
    merge: { own: ownSelection(issue, 'merge', defaults) },
    review: setting('review'),
    verification: setting('verification'),
  };
}

/** A default of the prompts page differs from what is saved; null is following, a missing effort none. */
export function followUpEdited(saved: FollowUpAgentSettings[AgentDefaultKind], draft: AgentSelection | null): boolean {
  if (saved === null || draft === null) return saved !== draft;
  return (
    saved.agent !== draft.agent ||
    providerOf(saved) !== providerOf(draft) ||
    saved.model !== draft.model ||
    (saved.effort ?? null) !== draft.effort
  );
}

/**
 * A row's default agent as the prompts list says it: none saved, 内置默认 for the execute row and
 * 与执行相同 for the others; or the agent, the model and the effort as AgentPicker writes them
 * (`agentLine`).
 */
export function followUpDefaultText(saved: FollowUpAgentSettings[AgentDefaultKind], kind: AgentDefaultKind): string {
  if (!saved) return kind === 'execute' ? '内置默认' : '与执行相同';
  return agentLine(saved.agent, saved.model, saved.effort, saved.provider);
}
