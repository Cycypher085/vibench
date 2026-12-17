// Claude runtime (session.start claudeRuntime, protocol v11) into Claude Code's launch options.
// Only a translation: the server decides how a session runs. What each setting does in a real
// claude is measured by scripts/claude-runtime-probe.ts, see kb/docs/claude-code-behavior.md A11–A17
// and kb/docs/dispatcher-protocol.md「协议 v11」.
import type { ClaudeRuntime } from '@vibench/protocol';

/**
 * The Artifact tools. The probe's `system/init` lists Artifact, ArtifactComments and ArtifactData
 * (claude 2.1.311); ArtifactCheck shows up in other Claude Code sessions. A name claude does not
 * have is harmless in disallowedTools.
 */
export const ARTIFACT_TOOLS = ['Artifact', 'ArtifactCheck', 'ArtifactComments', 'ArtifactData'];

/** Loads only for the published pages of the Artifact tools, which the design-skills mode leaves out. */
const ARTIFACT_CAPABILITIES_SKILL = 'artifact-capabilities';

export interface ClaudeRuntimeOptions {
  /** Flag settings (`--settings`). Only the last one counts, so the driver adds its proxy env to this object. */
  settings: Record<string, unknown>;
  /** Process environment only: in the settings env, CLAUDE_CODE_DISABLE_ARTIFACT alone turns Artifact off. */
  setEnv: Record<string, string>;
  /** Deleted from the process environment, never set to undefined. */
  unsetEnv: string[];
  disallowedTools: string[];
}

export function claudeRuntimeOptions(runtime: ClaudeRuntime): ClaudeRuntimeOptions {
  const settings: Record<string, unknown> = {};
  // claude only knows false; true is its default, and a user setting of false still wins.
  if (!runtime.claudeAiSkills) settings.syncClaudeAiSkills = false;
  if (!runtime.claudeAiPlugins) settings.syncClaudeAiPlugins = false;
  // Always written: the flag layer wins over the user settings both ways.
  settings.includeGitInstructions = runtime.gitInstructions;
  const manualOnly = [...runtime.manualOnlySkills];
  if (runtime.artifact === 'design_skills') manualOnly.push(ARTIFACT_CAPABILITIES_SKILL);
  if (manualOnly.length > 0)
    settings.skillOverrides = Object.fromEntries(manualOnly.map((name) => [name, 'user-invocable-only']));
  // Both ways explicitly: SDK sessions default to off, but an inherited CLAUDE_CODE_DISABLE_ARTIFACT=1
  // would turn it off, and the default may change.
  const artifact = runtime.artifact !== 'off';
  return {
    settings,
    setEnv: artifact ? { CLAUDE_CODE_ARTIFACT: '1' } : { CLAUDE_CODE_DISABLE_ARTIFACT: '1' },
    unsetEnv: artifact ? ['CLAUDE_CODE_DISABLE_ARTIFACT'] : ['CLAUDE_CODE_ARTIFACT'],
    // The skills stay without the tools; the design skills are what this mode is for.
    disallowedTools: runtime.artifact === 'design_skills' ? [...ARTIFACT_TOOLS] : [],
  };
}

/** The process environment with the runtime's variables set and unset. */
export function withRuntimeEnv(
  env: Record<string, string | undefined>,
  runtime: ClaudeRuntimeOptions,
): Record<string, string | undefined> {
  const result = { ...env, ...runtime.setEnv };
  for (const name of runtime.unsetEnv) delete result[name];
  return result;
}
