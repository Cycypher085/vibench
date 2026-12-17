// Claude runtime (protocol v11): the dispatcher only translates the server's snapshot into Claude
// Code's flag settings, process environment and disallowed tools. What each knob does in a real
// claude is measured by scripts/claude-runtime-probe.ts (kb/docs/claude-code-behavior.md A11–A17).
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { query, type Options } from '@anthropic-ai/claude-agent-sdk';
import type { ClaudeRuntime } from '@vibench/protocol';
import { claudeAuthLaunch } from '../src/agents/claude/auth.ts';
import { ARTIFACT_TOOLS, claudeRuntimeOptions } from '../src/agents/claude/runtime.ts';
import { SdkDriver } from '../src/agents/claude/sdk-driver.ts';
import { claudeEnvironment } from '../src/agents/claude/proxy.ts';
import type { OpenOptions } from '../src/agents/interface.ts';
import { createLogger } from '../src/log.ts';
import { FakeSdk } from './support/fake-sdk.ts';

/** The server's built-in default (调优笔记 4.1 for the list). */
const BUILT_IN: ClaudeRuntime = {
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
  ],
};
const manualOnly = (names: string[]) => Object.fromEntries(names.map((name) => [name, 'user-invocable-only']));
const ARTIFACT_ENV = ['CLAUDE_CODE_ARTIFACT', 'CLAUDE_CODE_DISABLE_ARTIFACT'];
/** What a shell's `cl` passes on, and what anything started from inside a claude session inherits. */
const INHERITED = { CLAUDE_CODE_ENTRYPOINT: 'cli', CLAUDE_CODE_DISABLE_ARTIFACT: '1' };
const PROXY = 'http://127.0.0.1:7999';
const subscription = claudeAuthLaunch(undefined, undefined);
const authSettings = {
  apiKeyHelper: subscription.apiKeyHelper,
  env: claudeEnvironment(PROXY, subscription.settingsEnv),
};
const options: OpenOptions = { permissions: 'full', cwd: tmpdir(), planMode: false };

const dirs: string[] = [];
/**
 * Every test starts from a dispatcher that inherited none of these: the tests themselves usually
 * run inside a Claude Code session, which carries CLAUDE_CODE_DISABLE_ARTIFACT=1 and a cli entrypoint.
 */
const AMBIENT = [...ARTIFACT_ENV, 'CLAUDE_CODE_ENTRYPOINT'];
let ambient: (readonly [string, string | undefined])[] = [];
beforeEach(() => {
  ambient = AMBIENT.map((name) => [name, process.env[name]] as const);
  for (const name of AMBIENT) delete process.env[name];
});
afterEach(() => {
  for (const [name, value] of ambient)
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** Runs `body` with these variables in the dispatcher's own environment, as if it was started with them. */
async function inheriting<T>(variables: Record<string, string>, body: () => Promise<T>): Promise<T> {
  const saved = Object.keys(variables).map((name) => [name, process.env[name]] as const);
  Object.assign(process.env, variables);
  try {
    return await body();
  } finally {
    for (const [name, value] of saved)
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
  }
}

/** The SDK options a new (or resumed) claude session gets. */
async function sdkOptions(open: OpenOptions, resume = false): Promise<Options> {
  const sdk = new FakeSdk();
  const driver = new SdkDriver(() => process.execPath, createLogger('error'), 'test', sdk.factory, undefined, PROXY);
  const session = resume
    ? await driver.resume({ agent: 'claude', agentSessionId: 'saved' }, open, () => {})
    : await driver.create(open, () => {});
  await session.stop();
  return sdk.options!;
}

function artifactEnv(env: Options['env']) {
  return Object.fromEntries(ARTIFACT_ENV.filter((name) => env && name in env).map((name) => [name, env![name]]));
}

describe('claudeRuntimeOptions', () => {
  test('built-in default: sync off, git instructions off, the list manual-only, Artifact off both ways', () => {
    expect(claudeRuntimeOptions(BUILT_IN)).toEqual({
      settings: {
        syncClaudeAiSkills: false,
        syncClaudeAiPlugins: false,
        includeGitInstructions: false,
        skillOverrides: manualOnly(BUILT_IN.manualOnlySkills),
      },
      setEnv: { CLAUDE_CODE_DISABLE_ARTIFACT: '1' },
      unsetEnv: ['CLAUDE_CODE_ARTIFACT'],
      disallowedTools: [],
    });
  });

  test('Artifact on: the tools and all three skills', () => {
    const translated = claudeRuntimeOptions({ ...BUILT_IN, artifact: 'on' });
    expect(translated).toMatchObject({
      setEnv: { CLAUDE_CODE_ARTIFACT: '1' },
      unsetEnv: ['CLAUDE_CODE_DISABLE_ARTIFACT'],
      disallowedTools: [],
    });
    expect(translated.settings.skillOverrides).toEqual(manualOnly(BUILT_IN.manualOnlySkills));
  });

  test('design skills only: Artifact on, every Artifact tool disallowed, artifact-capabilities manual-only', () => {
    const translated = claudeRuntimeOptions({ ...BUILT_IN, artifact: 'design_skills' });
    expect(translated).toMatchObject({
      setEnv: { CLAUDE_CODE_ARTIFACT: '1' },
      unsetEnv: ['CLAUDE_CODE_DISABLE_ARTIFACT'],
      disallowedTools: ['Artifact', 'ArtifactCheck', 'ArtifactComments', 'ArtifactData'],
    });
    expect(translated.settings.skillOverrides).toEqual(
      manualOnly([...BUILT_IN.manualOnlySkills, 'artifact-capabilities']),
    );
  });

  test('design skills only hides artifact-capabilities even when the issue hides no skill', () => {
    expect(claudeRuntimeOptions({ ...BUILT_IN, artifact: 'design_skills', manualOnlySkills: [] }).settings).toEqual({
      syncClaudeAiSkills: false,
      syncClaudeAiPlugins: false,
      includeGitInstructions: false,
      skillOverrides: { 'artifact-capabilities': 'user-invocable-only' },
    });
  });

  test('no skillOverrides at all when nothing is hidden', () => {
    for (const artifact of ['off', 'on'] as const)
      expect(claudeRuntimeOptions({ ...BUILT_IN, artifact, manualOnlySkills: [] }).settings).not.toHaveProperty(
        'skillOverrides',
      );
  });

  test('sync on leaves the keys out: claude only knows false, and the user settings may say false', () => {
    const { settings } = claudeRuntimeOptions({ ...BUILT_IN, claudeAiSkills: true, claudeAiPlugins: true });
    expect(settings).not.toHaveProperty('syncClaudeAiSkills');
    expect(settings).not.toHaveProperty('syncClaudeAiPlugins');
    expect(claudeRuntimeOptions({ ...BUILT_IN, claudeAiSkills: true }).settings).toMatchObject({
      syncClaudeAiPlugins: false,
    });
  });

  test('git instructions on are written as true, to win over the user settings', () => {
    expect(claudeRuntimeOptions({ ...BUILT_IN, gitInstructions: true }).settings.includeGitInstructions).toBe(true);
  });

  test('keeps the names of the list as they are, including plugin prefixes', () => {
    const { settings } = claudeRuntimeOptions({ ...BUILT_IN, manualOnlySkills: ['dataviz', 'engineering:standup'] });
    expect(settings.skillOverrides).toEqual(manualOnly(['dataviz', 'engineering:standup']));
  });

  test('never touches the settings env or the proxy variables', () => {
    for (const artifact of ['off', 'design_skills', 'on'] as const) {
      const translated = claudeRuntimeOptions({ ...BUILT_IN, artifact, gitInstructions: true, claudeAiSkills: true });
      expect(translated.settings).not.toHaveProperty('env');
      for (const name of [...Object.keys(translated.setEnv), ...translated.unsetEnv])
        expect(ARTIFACT_ENV).toContain(name);
    }
  });

  test('lists the Artifact tools seen in the probe', () => {
    expect(ARTIFACT_TOOLS).toEqual(['Artifact', 'ArtifactCheck', 'ArtifactComments', 'ArtifactData']);
  });
});

describe('SdkDriver with a Claude runtime', () => {
  test('built-in default: the settings and the proxy env in one settings object, the proxy last', async () => {
    const sdk = await sdkOptions({ ...options, claudeRuntime: BUILT_IN });
    const settings = sdk.settings as Record<string, unknown>;
    expect(settings).toEqual({ ...claudeRuntimeOptions(BUILT_IN).settings, ...authSettings });
    expect(Object.keys(settings).at(-1)).toBe('env');
    expect(artifactEnv(sdk.env)).toStrictEqual({ CLAUDE_CODE_DISABLE_ARTIFACT: '1' });
    expect(sdk).not.toHaveProperty('disallowedTools');
    expect(sdk.env).toMatchObject({ HTTPS_PROXY: PROXY, https_proxy: PROXY, NO_PROXY: '', ALL_PROXY: '' });
  });

  test.each([
    ['off', { CLAUDE_CODE_DISABLE_ARTIFACT: '1' }, undefined],
    ['design_skills', { CLAUDE_CODE_ARTIFACT: '1' }, ARTIFACT_TOOLS],
    ['on', { CLAUDE_CODE_ARTIFACT: '1' }, undefined],
  ] as const)('Artifact %s: process env and disallowed tools', async (artifact, env, disallowed) => {
    const sdk = await sdkOptions({ ...options, claudeRuntime: { ...BUILT_IN, artifact } });
    expect(artifactEnv(sdk.env)).toStrictEqual(env);
    expect(sdk.disallowedTools).toEqual(disallowed as string[] | undefined);
    // Process env only: in the settings env, CLAUDE_CODE_DISABLE_ARTIFACT alone would turn Artifact off.
    expect(Object.keys((sdk.settings as { env: object }).env)).not.toContain('CLAUDE_CODE_DISABLE_ARTIFACT');
  });

  test.each(['off', 'design_skills', 'on'] as const)(
    'Artifact %s: an inherited cli entrypoint and CLAUDE_CODE_DISABLE_ARTIFACT=1 change nothing',
    async (artifact) => {
      const open = { ...options, claudeRuntime: { ...BUILT_IN, artifact } };
      const clean = await sdkOptions(open);
      const inherited = await inheriting({ ...INHERITED, CLAUDE_CODE_ARTIFACT: '0' }, () => sdkOptions(open));
      expect(artifactEnv(inherited.env)).toStrictEqual(artifactEnv(clean.env));
      expect(inherited.settings).toEqual(clean.settings);
      expect(inherited.disallowedTools).toEqual(clean.disallowedTools);
    },
  );

  test('the proxy wins over anything in the snapshot or the environment', async () => {
    const sdk = await inheriting({ HTTPS_PROXY: 'http://127.0.0.1:1', NO_PROXY: '*' }, () =>
      sdkOptions({ ...options, claudeRuntime: { ...BUILT_IN, artifact: 'on', gitInstructions: true } }),
    );
    expect((sdk.settings as { env: object }).env).toEqual(authSettings.env);
    expect(sdk.env).toMatchObject({ HTTPS_PROXY: PROXY, NO_PROXY: '' });
  });

  test('git instructions on reach the SDK as includeGitInstructions: true', async () => {
    const sdk = await sdkOptions({ ...options, claudeRuntime: { ...BUILT_IN, gitInstructions: true } });
    expect(sdk.settings).toMatchObject({ includeGitInstructions: true });
  });

  test('a resumed session runs with the snapshot it is given', async () => {
    const runtime: ClaudeRuntime = { ...BUILT_IN, artifact: 'design_skills', manualOnlySkills: [] };
    const sdk = await sdkOptions({ ...options, claudeRuntime: runtime }, true);
    expect(sdk.resume).toBe('saved');
    expect(sdk.settings as object).toEqual({
      ...claudeRuntimeOptions(runtime).settings,
      ...authSettings,
    });
    expect(sdk.disallowedTools).toEqual(ARTIFACT_TOOLS);
  });

  test('without a runtime only the authentication and proxy settings are supplied', async () => {
    for (const resume of [false, true]) {
      const sdk = await sdkOptions(options, resume);
      expect(sdk.settings as object).toEqual(authSettings);
      expect(sdk).not.toHaveProperty('disallowedTools');
      expect(artifactEnv(sdk.env)).toStrictEqual({});
      // Whatever the dispatcher inherited goes on as it did.
      const inherited = await inheriting(INHERITED, () => sdkOptions(options, resume));
      expect(artifactEnv(inherited.env)).toStrictEqual({ CLAUDE_CODE_DISABLE_ARTIFACT: '1' });
      expect(inherited.env?.CLAUDE_CODE_ENTRYPOINT).toBe('cli');
    }
  });
});

describe('the claude process environment, through the real SDK', () => {
  /**
   * A claude that writes the variables this test looks at, and no others, then exits: the SDK
   * builds the environment and spawns it through the driver, so this is what claude would get.
   */
  function recordingClaude() {
    const dir = mkdtempSync(join(tmpdir(), 'vibench-runtime-'));
    dirs.push(dir);
    const out = join(dir, 'env.json');
    const picked = `Object.fromEntries(Object.entries(process.env).filter(([k]) => k.startsWith("CLAUDE_CODE_") || k === "HTTPS_PROXY"))`;
    const claude = join(dir, 'claude');
    writeFileSync(
      claude,
      `#!/bin/sh\n'${process.execPath}' -e 'console.log(JSON.stringify(${picked}))' > '${out}'\nexit 3\n`,
    );
    chmodSync(claude, 0o755);
    return { claude, read: () => JSON.parse(readFileSync(out, 'utf8')) as Record<string, string> };
  }

  async function processEnvironment(runtime: ClaudeRuntime | undefined) {
    const { claude, read } = recordingClaude();
    const driver = new SdkDriver(() => claude, createLogger('error'), 'test', query, undefined, PROXY);
    const failed = await driver
      .create({ ...options, claudeRuntime: runtime }, () => {})
      .then(
        async (session) => {
          await session.stop();
          return undefined;
        },
        (error: Error) => error,
      );
    expect(failed?.message).toContain('claude failed to start');
    return read();
  }

  test('an unset variable is not added back from process.env, nor passed as the string "undefined"', async () => {
    const on = await inheriting(INHERITED, () => processEnvironment({ ...BUILT_IN, artifact: 'on' }));
    expect(on).toMatchObject({ CLAUDE_CODE_ARTIFACT: '1', HTTPS_PROXY: PROXY });
    expect(on).not.toHaveProperty('CLAUDE_CODE_DISABLE_ARTIFACT');
    const off = await inheriting({ CLAUDE_CODE_ARTIFACT: '1' }, () => processEnvironment(BUILT_IN));
    expect(off).toMatchObject({ CLAUDE_CODE_DISABLE_ARTIFACT: '1', HTTPS_PROXY: PROXY });
    expect(off).not.toHaveProperty('CLAUDE_CODE_ARTIFACT');
    for (const value of [...Object.values(on), ...Object.values(off)]) expect(value).not.toBe('undefined');
  });

  test('an inherited cli entrypoint is passed on: claude itself makes it sdk-cli (probe, inherited-on)', async () => {
    const seen = await inheriting(INHERITED, () => processEnvironment({ ...BUILT_IN, artifact: 'on' }));
    expect(seen.CLAUDE_CODE_ENTRYPOINT).toBe('cli');
  });
});
