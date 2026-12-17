import type { ClaudeArtifactMode, ClaudeRuntime, ClaudeRuntimeOverride } from './api/types.ts';

// Claude 运行方式 (kb/plans/2026-11-03-claude-runtime-settings.md, kb/docs/server-api.md「Claude 运行方式」):
// how Vibench's Claude sessions run, one copy per account on the Agents page, which an issue can
// override item by item (the form's 运行方式, under Agents), and the snapshot each Claude session keeps. The
// built-in default is the server's alone (GET /api/claude-runtime-settings `builtIn`): not here.

/** The Artifact item's three settings, in the order the segmented strip shows them. */
export const ARTIFACT_MODES: ClaudeArtifactMode[] = ['off', 'design_skills', 'on'];

const ARTIFACT_LABELS: Record<ClaudeArtifactMode, string> = {
  off: '关',
  design_skills: '只要设计 skill',
  on: '全开',
};

/** What each Artifact setting brings, under the strip (probe: about 0.1k and 11k tokens a request). */
export const ARTIFACT_NOTES: Record<ClaudeArtifactMode, string> = {
  off: '不带 Artifact 工具，也不带 artifact 的 skill。',
  design_skills:
    '只带 artifact-design、artifact-diagramming 两个 skill，不带 Artifact 工具：Agent 按其中的设计规范写本地文件，每次请求约多 0.1k tokens。',
  on: '带 Artifact 工具（发布到 claude.ai 的页面），以及 artifact-design、artifact-diagramming、artifact-capabilities 三个 skill，每次请求约多 11k tokens。',
};

/** An Artifact setting's name; one the web does not know yet, as the server wrote it. */
export function artifactLabel(mode: string): string {
  return ARTIFACT_LABELS[mode as ClaudeArtifactMode] ?? mode;
}

/** The three yes/no items, in the order the page and the panel show them. */
export const SWITCHES = ['claudeAiSkills', 'claudeAiPlugins', 'gitInstructions'] as const;
export type RuntimeSwitch = (typeof SWITCHES)[number];

/** Each yes/no item: its title, its short name in a summary, and what it is. */
export const SWITCH_TEXT: Record<RuntimeSwitch, { title: string; short: string; note: string }> = {
  claudeAiSkills: {
    title: 'claude.ai 同步的 skill',
    short: '同步的 skill',
    note: '你在 claude.ai 上启用、同步到设备的 skill（anthropic-skills:*，例如 docx、pdf、pptx）。',
  },
  claudeAiPlugins: {
    title: 'claude.ai 同步的插件',
    short: '同步的插件',
    note: '你在 claude.ai 上启用、同步到设备的插件，包括其中的 skill、agent 和 command。',
  },
  gitInstructions: {
    title: '内置 git 指令',
    short: 'git 指令',
    note: '关掉会一起去掉 Claude Code 自带的 git 规则（视模型而定，可能包括不要 force push 等安全规则）、署名提醒和 git 快照。Vibench 的会话无人值守、跳过权限运行，关掉它的代价比在终端里大。',
  },
};

export const MANUAL_ONLY_NOTE =
  '清单里的 skill 不出现在模型可见的列表里，Agent 不会自己选用；在消息里输入 /名字 仍然可以执行。名字可以带插件前缀，例如 plugin:skill。';

/** The issue panel's yes/no for the list (the list itself is the Agents page's). */
export const HIDE_LIST_TITLE = '隐藏清单里的 skill';

// The server's rule for a skill name (the protocol's CLAUDE_SKILL_NAME_PATTERN and limits).
const SKILL_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*(:[A-Za-z0-9][A-Za-z0-9._-]*)?$/;
const SKILL_NAME_MAX = 128;
const LIST_MAX = 100;
const NAME_RULE = '只能用字母、数字、点、下划线和短横线，以字母或数字开头；可以带一个插件前缀，例如 plugin:skill';

/**
 * Why `name` cannot go into the list as it stands: too long, not a name the server takes, there
 * already, or the list full. undefined when it can, and for an empty box (nothing to add yet).
 */
export function skillNameProblem(name: string, list: string[]): string | undefined {
  if (name === '') return undefined;
  if (name.length > SKILL_NAME_MAX) return `名字不能超过 ${SKILL_NAME_MAX} 个字符`;
  if (!SKILL_NAME.test(name)) return NAME_RULE;
  if (list.includes(name)) return `清单里已经有 ${name}`;
  if (list.length >= LIST_MAX) return `清单最多 ${LIST_MAX} 个`;
  return undefined;
}

/** Why the whole list cannot be saved, naming the first name in the way; undefined when it can. */
export function listProblem(list: string[]): string | undefined {
  if (list.length > LIST_MAX) return `清单最多 ${LIST_MAX} 个`;
  for (const [index, name] of list.entries()) {
    if (name.length > SKILL_NAME_MAX) return `${name}：名字不能超过 ${SKILL_NAME_MAX} 个字符`;
    if (!SKILL_NAME.test(name)) return `${name}：${NAME_RULE}`;
    if (list.indexOf(name) !== index) return `${name} 重复了`;
  }
  return undefined;
}

/** The two runtimes are the same, the list in its order. */
export function sameRuntime(a: ClaudeRuntime, b: ClaudeRuntime): boolean {
  return (
    a.artifact === b.artifact &&
    SWITCHES.every((key) => a[key] === b[key]) &&
    a.manualOnlySkills.length === b.manualOnlySkills.length &&
    a.manualOnlySkills.every((name, index) => name === b.manualOnlySkills[index])
  );
}

/** What an issue's sessions run with: the account's runtime with the issue's items over it. */
export function resolveRuntime(account: ClaudeRuntime, override: ClaudeRuntimeOverride | null): ClaudeRuntime {
  return { ...account, ...override, manualOnlySkills: [...(override?.manualOnlySkills ?? account.manualOnlySkills)] };
}

/** Whether `override` changes `key` from the account: an overridden list ([]) only when the account's has names. */
function differs(account: ClaudeRuntime, override: ClaudeRuntimeOverride, key: keyof ClaudeRuntimeOverride): boolean {
  if (override[key] === undefined) return false;
  return key === 'manualOnlySkills' ? account.manualOnlySkills.length > 0 : override[key] !== account[key];
}

const ITEMS = ['artifact', ...SWITCHES, 'manualOnlySkills'] as const;

/**
 * The override as the server saves it (PRD 3, 只记差异): the items equal to the account's runtime
 * dropped, the rest in a fixed order; null when none is left.
 */
export function diffOverride(
  account: ClaudeRuntime,
  override: ClaudeRuntimeOverride | null,
): ClaudeRuntimeOverride | null {
  if (!override) return null;
  const kept = ITEMS.filter((key) => differs(account, override, key)).map((key) => [key, override[key]]);
  return kept.length ? (Object.fromEntries(kept) as ClaudeRuntimeOverride) : null;
}

/** The two overrides hold the same items (an empty one is none). */
export function sameOverride(a: ClaudeRuntimeOverride | null, b: ClaudeRuntimeOverride | null): boolean {
  return ITEMS.every((key) => JSON.stringify(a?.[key]) === JSON.stringify(b?.[key]));
}

const onOff = (on: boolean) => (on ? '开' : '关');

/**
 * What the issue changes from the account, item by item in the fixed order: Artifact 全开, git 指令 开,
 * 隐藏清单里的 skill 关. An item saved when it differed, equal to the account now, is no change.
 */
export function overrideItems(account: ClaudeRuntime, override: ClaudeRuntimeOverride | null): string[] {
  if (!override) return [];
  return ITEMS.filter((key) => differs(account, override, key)).map((key) =>
    key === 'artifact'
      ? `Artifact ${artifactLabel(override.artifact!)}`
      : key === 'manualOnlySkills'
        ? `${HIDE_LIST_TITLE} 关`
        : `${SWITCH_TEXT[key].short} ${onOff(override[key]!)}`,
  );
}

/**
 * A runtime in a line (the form's row while it follows, a session's configuration): the items on,
 * then how many skills only the user can run. 全部关闭，10 个 skill 只能手动调用;
 * 开着 Artifact（只要设计 skill）、git 指令，10 个 skill 只能手动调用.
 */
export function claudeRuntimeSummary(runtime: ClaudeRuntime): string {
  const on = [
    ...(runtime.artifact === 'off' ? [] : [`Artifact（${artifactLabel(runtime.artifact)}）`]),
    ...SWITCHES.filter((key) => runtime[key]).map((key) => SWITCH_TEXT[key].short),
  ];
  const skills = runtime.manualOnlySkills.length;
  return `${on.length ? `开着 ${on.join('、')}` : '全部关闭'}，${skills ? `${skills} 个 skill 只能手动调用` : '不隐藏 skill'}`;
}
