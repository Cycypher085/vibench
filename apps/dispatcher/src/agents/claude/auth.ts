import type { ClaudeAuth } from '@vibench/protocol';
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CommandError } from '../../errors.ts';
import { claudeEnvironment } from './proxy.ts';

// Flag settings override env from the user, project and local settings. Strip the same keys
// before exec: some of them are read before Claude applies settings. Keep regular settings,
// CLAUDE_CONFIG_DIR (the user's OAuth login and transcripts), and the dispatcher's proxy.
const AUTH_VARIABLES = [
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_AUTH_TOKEN',
  'ANTHROPIC_BASE_URL',
  'ANTHROPIC_CUSTOM_HEADERS',
  'ANTHROPIC_PROFILE',
  'ANTHROPIC_FEDERATION_RULE_ID',
  'ANTHROPIC_ORGANIZATION_ID',
  'ANTHROPIC_IDENTITY_TOKEN_FILE',
  'ANTHROPIC_WORKSPACE_ID',
  'ANTHROPIC_AWS_API_KEY',
  'ANTHROPIC_AWS_BASE_URL',
  'ANTHROPIC_BEDROCK_BASE_URL',
  'ANTHROPIC_BEDROCK_MANTLE_BASE_URL',
  'ANTHROPIC_FOUNDRY_API_KEY',
  'ANTHROPIC_FOUNDRY_AUTH_TOKEN',
  'ANTHROPIC_FOUNDRY_BASE_URL',
  'ANTHROPIC_FOUNDRY_RESOURCE',
  'ANTHROPIC_GOOGLE_CLOUD_BASE_URL',
  'ANTHROPIC_VERTEX_BASE_URL',
  'ANTHROPIC_VERTEX_PROJECT_ID',
  'AWS_BEARER_TOKEN_BEDROCK',
  'CLAUDE_CODE_OAUTH_TOKEN',
  'CLAUDE_CODE_OAUTH_REFRESH_TOKEN',
  'CLAUDE_CODE_OAUTH_SCOPES',
  'CLAUDE_CODE_OAUTH_TOKEN_FILE_DESCRIPTOR',
  'CLAUDE_CODE_API_KEY_FILE_DESCRIPTOR',
  'CLAUDE_CODE_USE_BEDROCK',
  'CLAUDE_CODE_USE_VERTEX',
  'CLAUDE_CODE_USE_FOUNDRY',
  'CLAUDE_CODE_USE_MANTLE',
  'CLAUDE_CODE_USE_ANTHROPIC_AWS',
  'CLAUDE_CODE_USE_ANTHROPIC_GOOGLE_CLOUD',
  'CLAUDE_CODE_SIMPLE',
  'CLAUDE_CODE_REMOTE',
  'CLAUDE_CODE_ACCOUNT_UUID',
  'CLAUDE_CODE_CUSTOM_OAUTH_URL',
];
const SETTINGS_ENV = Object.fromEntries(AUTH_VARIABLES.map((name) => [name, '']));
const LAUNCH_PREFIX = 'launch-';
export const CLAUDE_AUTH_UNAVAILABLE = 'Claude auth directory is unavailable for API mode on this dispatcher';

export function withoutClaudeAuth(env: Record<string, string | undefined>): Record<string, string | undefined> {
  const clean = { ...env };
  for (const name of AUTH_VARIABLES) delete clean[name];
  return clean;
}

function authDirectory(stateDir: string): string {
  return join(stateDir, 'claude-auth');
}

function privateDirectory(path: string): boolean {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat) return false;
  if (!stat.isDirectory() || stat.uid !== process.getuid!() || (stat.mode & 0o777) !== 0o700)
    throw new Error('Claude auth directory must be owned by the dispatcher user with mode 0700');
  return true;
}

/** Run at startup before accepting commands. This state directory belongs to one dispatcher. */
export function reapClaudeAuthFiles(stateDir: string): void {
  const directory = authDirectory(stateDir);
  if (!privateDirectory(directory)) return;
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.isDirectory() && /^launch-[a-zA-Z0-9]{6}$/.test(entry.name))
      rmSync(join(directory, entry.name), { recursive: true, force: true });
  }
}

export interface ClaudeAuthLaunch {
  readonly apiKeyHelper: string;
  readonly apiKey: boolean;
  readonly settingsEnv: Record<string, string>;
  cleanup(): void;
  redactText(text: string): string;
  redact<T>(value: T): T;
}

export function claudeAuthLaunch(auth: ClaudeAuth | undefined, stateDir: string | undefined): ClaudeAuthLaunch {
  if (auth?.mode !== 'api_key')
    return {
      apiKeyHelper: '',
      apiKey: false,
      settingsEnv: SETTINGS_ENV,
      cleanup() {},
      redactText: (text) => text,
      redact: (value) => value,
    };
  if (!stateDir) throw new Error('Claude API authentication requires a dispatcher state directory');
  // Dispatcher creates state_dir before accepting commands. mkdtemp gives retries and concurrent
  // probes separate paths, independent of the session id and cwd supplied by the server.
  const root = authDirectory(realpathSync(stateDir));
  if (!privateDirectory(root)) mkdirSync(root, { mode: 0o700 });
  const directory = mkdtempSync(join(root, LAUNCH_PREFIX));
  const path = join(directory, 'key');
  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    rmSync(directory, { recursive: true, force: true });
    cleaned = true;
  };
  try {
    writeFileSync(path, auth.apiKey, { mode: 0o600, flag: 'wx' });
  } catch (error) {
    cleanup();
    throw error;
  }
  const redactText = claudeKeyRedactor(auth.apiKey);
  return {
    // The SDK puts settings in argv. Shell-quote the canonical absolute path and use /bin/cat,
    // so neither the cwd nor PATH or shell metacharacters can change what the helper executes.
    apiKeyHelper: `/bin/cat '${path.replaceAll("'", "'\\''")}'`,
    apiKey: true,
    settingsEnv: SETTINGS_ENV,
    cleanup,
    redactText,
    redact: (value) => redactValue(value, redactText) as typeof value,
  };
}

/** claudeAuthLaunch for a command: what went wrong with the directory is not the caller's to know. */
export function prepareClaudeAuth(auth: ClaudeAuth | undefined, stateDir: string | undefined): ClaudeAuthLaunch {
  try {
    return claudeAuthLaunch(auth, stateDir);
  } catch {
    throw new CommandError('capability_unavailable', CLAUDE_AUTH_UNAVAILABLE);
  }
}

/** The CLI flag settings of every claude: the only layer above the user's own settings. */
export function authSettings(auth: ClaudeAuthLaunch, proxy: string, direct?: string[]) {
  return {
    apiKeyHelper: auth.apiKeyHelper,
    env: claudeEnvironment(proxy, auth.settingsEnv, direct) as Record<string, string>,
  };
}

export function safeSdkError(error: unknown, auth: ClaudeAuthLaunch): unknown {
  if (!auth.apiKey) return error;
  if (error instanceof CommandError)
    return new CommandError(error.code, auth.redactText(error.message), error.detail && auth.redactText(error.detail));
  return new Error(auth.redactText(error instanceof Error ? error.message : String(error)));
}

export function claudeKeyRedactor(apiKey: string): (text: string) => string {
  // An SDK error may quote a JSON response with the key already escaped.
  const escaped = JSON.stringify(apiKey).slice(1, -1);
  const variants = [...new Set([apiKey, escaped])].filter(Boolean).sort((a, b) => b.length - a.length);
  return (text) => variants.reduce((clean, secret) => clean.replaceAll(secret, () => '[redacted]'), text);
}

function redactValue(value: unknown, redactText: (text: string) => string): unknown {
  if (typeof value === 'string') return redactText(value);
  if (Array.isArray(value)) return value.map((item) => redactValue(item, redactText));
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [redactText(key), redactValue(entry, redactText)]),
    );
  return value;
}
