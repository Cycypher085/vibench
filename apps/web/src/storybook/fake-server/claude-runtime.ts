import type { ApiClient } from '@/lib/api/client.ts';
import type {
  ClaudeRuntime,
  ClaudeRuntimeOverride,
  ClaudeRuntimeSettings,
  Issue,
  SaveClaudeRuntimeSettingsInput,
} from '@/lib/api/types.ts';
import { diffOverride, listProblem, resolveRuntime } from '@/lib/claude-runtime.ts';
import { apiError, type Stage } from './stage.ts';

// How Vibench's Claude sessions run (kb/docs/server-api.md「Claude 运行方式」): one per user on the
// Agents page, the server's built-in default until the user saves their own
// (world.claudeRuntimeSettings); an issue's override, kept as the items that differ from the account
// when it is saved; and the snapshot each new Claude session keeps (Codex sessions have none).
// Checked as the server's body: all five items, nothing else, skill names as the server takes
// them, at most 100, none twice; 400 invalid_request in zod's words.

/** The server's BUILT_IN_CLAUDE_RUNTIME (apps/server/src/domain/claude-runtime.ts): as lean as the terminal. */
const CLAUDE_RUNTIME_BUILT_IN: Readonly<ClaudeRuntime> = Object.freeze({
  artifact: 'off',
  claudeAiSkills: false,
  claudeAiPlugins: false,
  gitInstructions: false,
  manualOnlySkills: [
    'code-review',
    'simplify',
    'security-review',
    'init',
    'fewer-permission-prompts',
    'loop',
    'schedule',
    'keybindings-help',
    'run',
    'plugin-authoring',
    'herdr',
    'herdr-coordinator',
  ],
});

/** A copy of the built-in default, to hand out or keep. */
export function builtInRuntime(): ClaudeRuntime {
  return structuredClone(CLAUDE_RUNTIME_BUILT_IN) as ClaudeRuntime;
}

export function claudeRuntimeCalls(
  stage: Stage,
): Pick<ApiClient, 'getClaudeRuntimeSettings' | 'saveClaudeRuntimeSettings'> {
  return {
    getClaudeRuntimeSettings: () => stage.answer('getClaudeRuntimeSettings', () => settingsOf(stage)),
    saveClaudeRuntimeSettings: (input) => {
      stage.claudeRuntimeWrites.push(structuredClone(input));
      return stage.answer('saveClaudeRuntimeSettings', () => {
        check(input);
        stage.world.claudeRuntimeSettings = input.settings
          ? { settings: structuredClone(input.settings), updatedAt: stage.now() }
          : undefined;
        return settingsOf(stage);
      });
    },
  };
}

function settingsOf(stage: Stage): ClaudeRuntimeSettings {
  const own = stage.world.claudeRuntimeSettings;
  return {
    settings: own ? structuredClone(own.settings) : builtInRuntime(),
    builtIn: builtInRuntime(),
    customized: own !== undefined,
    updatedAt: own?.updatedAt ?? null,
  };
}

/** What new Claude sessions run with before an issue's override. */
function accountRuntime(stage: Stage): ClaudeRuntime {
  return structuredClone(stage.world.claudeRuntimeSettings?.settings) ?? builtInRuntime();
}

/** The snapshot a new session of the issue keeps, as the account and the issue are now; none for Codex. */
export function sessionRuntime(stage: Stage, issue: Issue, agent: string | undefined): ClaudeRuntime | null {
  return agent === 'claude' ? resolveRuntime(accountRuntime(stage), issue.run.claudeRuntimeOverride) : null;
}

/** The server's designSkillsOn: a design session carries the design skills with Claude and the issue's switch on. Codex has none. */
export function designSkillsOn(agent: string | undefined, designSkills: boolean): boolean {
  return agent === 'claude' && designSkills;
}

/**
 * The snapshot of a design session with the design skills (the server's withDesignSkills): Artifact
 * raised to 只要设计 skill, 全开 kept. None for Codex.
 */
export function withDesignSkills(runtime: ClaudeRuntime | null): ClaudeRuntime | null {
  return runtime && { ...runtime, artifact: runtime.artifact === 'on' ? 'on' : 'design_skills' };
}

/**
 * An issue's override as the server saves it: refused when its list is anything but [] (the list is
 * the Agents page's), else the items equal to the account's runtime dropped, null when none is left.
 */
export function savedOverride(stage: Stage, override: ClaudeRuntimeOverride | null): ClaudeRuntimeOverride | null {
  const list: unknown = override?.manualOnlySkills;
  if (list !== undefined && !(Array.isArray(list) && list.length === 0)) {
    throw apiError({
      status: 400,
      code: 'invalid_request',
      message:
        '✖ Issue 上只能关掉 skill 清单（[]），清单本身在 Agents 页修改\n  → at claudeRuntimeOverride.manualOnlySkills',
    });
  }
  return diffOverride(accountRuntime(stage), override);
}

const ITEMS = ['artifact', 'claudeAiSkills', 'claudeAiPlugins', 'gitInstructions', 'manualOnlySkills'];

/** The server's saveClaudeRuntimeSettingsBody, its first complaint in zod's words. */
function check(input: SaveClaudeRuntimeSettingsInput): void {
  const settings = input.settings;
  if (settings === null) return;
  const extra = Object.keys(settings).find((key) => !ITEMS.includes(key));
  const problem = !['off', 'design_skills', 'on'].includes(settings.artifact)
    ? ['Invalid option: expected one of "off"|"design_skills"|"on"', 'settings.artifact']
    : extra
      ? [`Unrecognized key: "${extra}"`, 'settings']
      : listProblem(settings.manualOnlySkills)
        ? [`skill 清单：${listProblem(settings.manualOnlySkills)}`, 'settings.manualOnlySkills']
        : undefined;
  if (!problem) return;
  const [message, path] = problem;
  throw apiError({ status: 400, code: 'invalid_request', message: `✖ ${message}\n  → at ${path}` });
}
