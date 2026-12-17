// How Vibench's Claude sessions run (Claude 运行方式): one copy per account, shared by every
// project, which an issue can override item by item. Every new Claude session keeps the result as
// its own snapshot; changing either later does not touch it. The built-in default lives in the
// server. kb/docs/server-api.md "Claude 运行方式" has the rules.

import type { Open } from './common.ts';

/**
 * off: no Artifact tools, no artifact skills. design_skills: the artifact-design and
 * artifact-diagramming skills without the Artifact tools. on: the Artifact tools and all three
 * artifact skills.
 */
export type ClaudeArtifactMode = 'off' | 'design_skills' | 'on';

export interface ClaudeRuntime {
  artifact: Open<ClaudeArtifactMode>;
  /** Skills the user enabled on claude.ai and synced to the device (`anthropic-skills:*`). */
  claudeAiSkills: boolean;
  /** Plugins synced from claude.ai, with their skills, agents and commands. */
  claudeAiPlugins: boolean;
  /** Claude Code's own git rules, its attribution reminder and the git status snapshot. */
  gitInstructions: boolean;
  /**
   * Skills hidden from the model, still runnable as `/name`; in the order the user gave, without
   * repeats. A name may carry a plugin prefix (`plugin:skill`).
   */
  manualOnlySkills: string[];
}

/**
 * An issue's changes to the account's runtime: only the items that differed from it when the
 * issue was saved. An absent item follows the account, also after the account changes.
 */
export interface ClaudeRuntimeOverride {
  artifact?: Open<ClaudeArtifactMode>;
  claudeAiSkills?: boolean;
  claudeAiPlugins?: boolean;
  gitInstructions?: boolean;
  /**
   * Only ever empty: the issue's sessions hide no skill. Absent: they hide the account's list. The
   * list itself is edited on the Agents page, never on an issue.
   */
  manualOnlySkills?: [];
}

/**
 * GET /api/claude-runtime-settings, and PUT with the same answer. settings: what new Claude
 * sessions run with before an issue's override, the user's own or else the built-in default.
 * builtIn: that default, for 恢复内置默认 and 恢复内置清单.
 */
export interface ClaudeRuntimeSettings {
  settings: ClaudeRuntime;
  builtIn: ClaudeRuntime;
  /** The user has saved their own. */
  customized: boolean;
  /** When the user last saved their own; null while it is the built-in default. */
  updatedAt: string | null;
}

/**
 * PUT /api/claude-runtime-settings. null drops the user's own: back to the built-in default.
 * Invalid skill names, more than 100 of them and repeats are refused.
 */
export interface SaveClaudeRuntimeSettingsInput {
  settings: ClaudeRuntime | null;
}
