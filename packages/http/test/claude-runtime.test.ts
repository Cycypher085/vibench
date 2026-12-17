import { describe, expectTypeOf, it } from '@vibench/test-kit';
import type {
  ClaudeArtifactMode,
  ClaudeRuntime,
  ClaudeRuntimeOverride,
  ClaudeRuntimeSettings,
  Issue,
  IssueInput,
  Open,
  SaveClaudeRuntimeSettingsInput,
  Session,
} from '../src/index.ts';

// The contract of the Claude runtime (kb/plans/2026-11-03-claude-runtime-settings.md): the account's
// default on the Agents page, an issue's override, and the snapshot on each session. The server and
// the web build against it in parallel, so its shapes are pinned here.

describe('the Claude runtime', () => {
  it('has five items; the artifact modes may grow', () => {
    expectTypeOf<ClaudeArtifactMode>().toEqualTypeOf<'off' | 'design_skills' | 'on'>();
    expectTypeOf<ClaudeRuntime>().toEqualTypeOf<{
      artifact: Open<ClaudeArtifactMode>;
      claudeAiSkills: boolean;
      claudeAiPlugins: boolean;
      gitInstructions: boolean;
      manualOnlySkills: string[];
    }>();
  });

  it('is read and saved per account, with the built-in default beside it', () => {
    expectTypeOf<ClaudeRuntimeSettings>().toEqualTypeOf<{
      settings: ClaudeRuntime;
      builtIn: ClaudeRuntime;
      customized: boolean;
      updatedAt: string | null;
    }>();
    expectTypeOf<SaveClaudeRuntimeSettingsInput>().toEqualTypeOf<{ settings: ClaudeRuntime | null }>();
  });
});

describe('an issue override', () => {
  it('holds only the items it changes; the skill list can only be turned off', () => {
    expectTypeOf<ClaudeRuntimeOverride['artifact']>().toEqualTypeOf<Open<ClaudeArtifactMode> | undefined>();
    expectTypeOf<ClaudeRuntimeOverride['gitInstructions']>().toEqualTypeOf<boolean | undefined>();
    expectTypeOf<ClaudeRuntimeOverride['manualOnlySkills']>().toEqualTypeOf<[] | undefined>();
    expectTypeOf<{ manualOnlySkills: ['loop'] }>().not.toExtend<ClaudeRuntimeOverride>();
    expectTypeOf<{}>().toExtend<ClaudeRuntimeOverride>();
  });

  it('is on the issue and taken when an issue is created or changed; null follows the account', () => {
    expectTypeOf<Issue['run']['claudeRuntimeOverride']>().toEqualTypeOf<ClaudeRuntimeOverride | null>();
    expectTypeOf<IssueInput['claudeRuntimeOverride']>().toEqualTypeOf<ClaudeRuntimeOverride | null | undefined>();
  });
});

describe('a session', () => {
  it('carries its own snapshot; null for Codex sessions and sessions from before it', () => {
    expectTypeOf<Session['claudeRuntime']>().toEqualTypeOf<ClaudeRuntime | null>();
  });
});
