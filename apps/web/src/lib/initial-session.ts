import type {
  AgentEntry,
  AgentId,
  InitialKind,
  Issue,
  IssueInput,
  IssueRun,
  IssuePreview,
  IssuePreviewInput,
  PromptKey,
} from './api/types.ts';
import { agentLine } from './agent-picker.ts';
import { directoryEntry } from './claude-provider.ts';

// 初始会话 (session-kinds spec A「初始会话」「三种初始会话发什么」「Issue 上怎么显示」): the first
// session an issue starts, one of three kinds, with its own configuration, fixed once the issue
// started. 规划 plans, in plan mode or by the 规划 prompt (spec B), and the plan goes to review; 设计
// makes a few designs to pick from by the 设计 prompt, with Claude's design skills or without; 默认 sends the
// description as it stands. What
// each card and the configuration card say, what the first message is, how an issue names its
// initial session, and what the form's preview asks for. The server composes the message
// (kb/docs/server-api.md); the web only says which way it goes. kb/docs/glossary.md lists the kinds
// and their names: a change goes there in the same commit.

/** The three cards, in a row, left to right. */
export const INITIAL_KINDS = ['planning', 'design', 'default'] as const satisfies readonly InitialKind[];

/** A kind's name, on its card and wherever the issue names its initial session. */
export const INITIAL_KIND_NAMES: Record<InitialKind, string> = { planning: '规划', design: '设计', default: '默认' };

/** The short line on a card. */
export const INITIAL_KIND_TAGLINES: Record<InitialKind, string> = {
  planning: '先出 plan 再执行',
  design: '出几版设计稿',
  default: '原样交给 Agent',
};

/** What the kind chosen does, under the cards. */
export const INITIAL_KIND_NOTES: Record<InitialKind, string> = {
  planning: 'Agent 先写 plan、不改代码；你在审阅页批注、发回，满意了点「执行」另开一条执行会话。',
  design: '按描述出几版设计稿，交成产物给你挑，不改项目代码。',
  default: '不加提示词和配置，把 Issue 的描述原样交给 Agent，由它自己决定怎么做：直接开发、先和你讨论都行。',
};

/** The model row's label in the configuration card, whatever the kind. */
export const MODEL_LABEL = '模型配置';

/** Under the plan mode switch of 规划: what on and off each do. */
export const PLAN_MODE_NOTE =
  '开：Agent 自己的 plan mode，交出 plan 后等你审阅。关：用「规划」提示词，写好的 plan 由 Reporter 交上来，一样能批注、执行。';

/** Under the design skill switch of 设计 with Claude: the 设计 prompt goes either way, naming the skill or giving the page format. */
export const DESIGN_SKILLS_NOTE =
  '开：这条会话带上 artifact-design、artifact-diagramming，按 skill 写页面。关：按「设计」提示词里写明的页面规范写。';

/** In place of the design skill switch of 设计 with Codex. */
export const designNote = (agent: AgentId) =>
  `${agent === 'agy' ? 'Antigravity' : 'Codex'} 没有设计 skill，按「设计」提示词里写明的页面规范写`;

/** Beside the plan mode switch, off and held, while the agent chosen has no plan mode on the device. */
export const PLAN_MODE_LACKING_NOTE = '这个 Agent 不支持 plan mode，用「规划」提示词';

/**
 * The agent chosen cannot run in plan mode on the device: its directory says so. Until the
 * directory is read, or for an agent it does not list, it can as far as the form knows.
 */
export function lacksPlanMode(
  entries: AgentEntry[] | undefined,
  agent: AgentId,
  provider?: AgentEntry['provider'],
): boolean {
  return directoryEntry(entries, { agent, provider })?.capabilities.planMode === false;
}

/**
 * Plan mode as it goes out (spec B「在哪关 plan mode」): the switch as the user left it, off while the
 * agent lacks it. The form keeps the user's value, so another agent that has it gets it back: the
 * switch was off only because this one could not.
 */
export function planModeSent(planMode: boolean, lacking: boolean): boolean {
  return planMode && !lacking;
}

/** The configuration card's title: 规划会话的配置. */
export function configTitle(kind: InitialKind): string {
  return `${INITIAL_KIND_NAMES[kind]}会话的配置`;
}

/** The line under the title: what the card decides, or, once the issue started, that it is fixed. */
export function configNote(started: boolean): string {
  return started
    ? '第一条会话已按这里开出，启动后不能再改'
    : '启动时按这里开第一条会话：用哪个模型、怎么开、首条消息发什么';
}

/** The initial session as the form edits it: the kind, the agent chosen and the two switches each kept. */
export type InitialSetting = Pick<IssueRun, 'initialKind' | 'agent' | 'planMode' | 'designSkills'>;

/**
 * The form's initial session group from what the form holds and the agent its 模型配置 chose; what
 * it does not say yet is a new issue's (规划, the design skills on), as the server's defaults.
 */
export function initialSetting(
  input: Pick<IssueInput, 'initialKind' | 'planMode' | 'designSkills'>,
  agent: AgentId,
): InitialSetting {
  return {
    initialKind: input.initialKind ?? 'planning',
    agent,
    planMode: input.planMode,
    designSkills: input.designSkills ?? true,
  };
}

/** Another kind chosen: plan mode and the design skills keep their own values, the same when switched back. */
export function withKind<T extends { initialKind?: InitialKind; planMode: boolean }>(held: T, kind: InitialKind): T {
  return { ...held, initialKind: kind };
}

/** The design session carries the design skills: with Claude and the switch on. Codex has none. */
export function usesDesignSkills(setting: Pick<InitialSetting, 'initialKind' | 'agent' | 'designSkills'>): boolean {
  return setting.initialKind === 'design' && setting.agent === 'claude' && setting.designSkills;
}

/**
 * The 首条消息 line: what the first message is, and the prompt it is rendered from, when it is (a
 * link to it, opened in a new tab): the planning session without plan mode, every design session.
 * `setting.planMode` is as it goes out (`planModeSent`).
 */
export function firstMessageLine(setting: InitialSetting): { text: string; prompt: PromptKey | null } {
  if (setting.initialKind === 'planning')
    return setting.planMode
      ? { text: '描述原文，以 plan mode 启动', prompt: null }
      : { text: '按「规划」提示词生成，描述原样代入', prompt: 'planning' };
  if (setting.initialKind === 'design') return { text: '按「设计」提示词生成，描述原样代入', prompt: 'design' };
  return { text: '描述原文', prompt: null };
}

/**
 * How an issue names its initial session (Issue 信息, the cards on the board): 规划 · plan mode,
 * 设计 · 设计 skill, 设计, 默认. A kind the web does not know is said as it is.
 */
export function initialSessionLabel(issue: InitialSetting): string {
  const name = Object.hasOwn(INITIAL_KIND_NAMES, issue.initialKind)
    ? INITIAL_KIND_NAMES[issue.initialKind]
    : issue.initialKind;
  const how = startedHow(issue);
  return how ? `${name} · ${how}` : name;
}

/** How the initial session was opened, beyond its configuration: plan mode, the design skills, or nothing. */
function startedHow(issue: InitialSetting): string | undefined {
  if (issue.initialKind === 'planning' && issue.planMode) return 'plan mode';
  if (usesDesignSkills(issue)) return '设计 skill';
  return undefined;
}

/** A started issue's read-only configuration: Claude Code · claude-opus-5-5 · xhigh · plan mode. */
export function startedConfigLine(
  issue: InitialSetting & Pick<IssueRun, 'model' | 'effort'> & Partial<Pick<IssueRun, 'provider'>>,
): string {
  const how = startedHow(issue);
  const line = agentLine(issue.agent, issue.model, issue.effort, issue.provider);
  return how ? `${line} · ${how}` : line;
}

/**
 * What the form's preview asks for (发给 Agent 的内容): the description exactly as written, and what
 * decides the first message, the kind, plan mode (as it goes out), the design skills and the agent,
 * with the title and the additional requirements a prompt may use (an empty one is none). A draft
 * names itself, the server takes the rest of its values from it.
 */
export function issuePreviewInput(
  input: Pick<IssueInput, 'title' | 'description' | 'extraRequirements' | 'initialKind' | 'planMode' | 'designSkills'>,
  agent: AgentId,
  issueId?: string,
): IssuePreviewInput {
  return {
    description: input.description,
    ...(input.initialKind !== undefined && { initialKind: input.initialKind }),
    ...(input.planMode !== undefined && { planMode: input.planMode }),
    ...(input.designSkills !== undefined && { designSkills: input.designSkills }),
    agent,
    title: input.title,
    extraRequirements: input.extraRequirements === '' ? null : input.extraRequirements,
    ...(issueId !== undefined && { issueId }),
  };
}

/** What the preview says of where its text came from: from the design or the planning prompt, or nothing (the description). */
export function previewOriginNote(preview: IssuePreview): string | undefined {
  return preview.origin === undefined ? undefined : PREVIEW_ORIGINS[preview.origin];
}

const PREVIEW_ORIGINS: Record<string, string> = { design: '按设计提示词生成', planning: '按规划提示词生成' };
