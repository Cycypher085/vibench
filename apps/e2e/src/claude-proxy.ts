// The Claude proxy of the Dispatchers that pnpm e2e and pnpm stack start (P1, plan D6). The Dispatcher's default is
// `none`, so the configured proxy is picked explicitly:
// the outer VIBENCH_CLAUDE_PROXY, else claude_proxy in the dev Dispatcher's config
// ~/.vibench.dev/dispatcher.toml (only read), else `none`. The same rule as
// apps/dispatcher/test/support/claude-proxy.ts; the packages do not import each other, and this one runs
// on Node, which has no TOML parser: only a top-level string is read, any other mention of the key fails.
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export function claudeProxy(
  env: Readonly<Record<string, string | undefined>> = process.env,
  devConfig = join(homedir(), '.vibench.dev', 'dispatcher.toml'),
): string {
  const outer = env.VIBENCH_CLAUDE_PROXY;
  if (outer !== undefined) return validateClaudeProxy(outer);
  if (!existsSync(devConfig)) return 'none';
  const value = configuredProxy(readFileSync(devConfig, 'utf8'), devConfig);
  return value === undefined ? 'none' : validateClaudeProxy(value);
}

/** As the Dispatcher's validateClaudeProxy (apps/dispatcher/src/agents/claude/proxy.ts). */
function validateClaudeProxy(value: string): string {
  if (value === 'none') return value;
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || !url.hostname)
    throw new Error('claude_proxy must be an HTTP or HTTPS proxy URL; SOCKS is not supported');
  return value;
}

/** `claude_proxy = "…"` or `'…'` before any table, a comment after it allowed. */
const TOP_LEVEL = /^claude_proxy\s*=\s*(?:"((?:[^"\\]|\\.)*)"|'([^']*)')\s*(?:#.*)?$/;

/** claude_proxy of a Dispatcher config, undefined when the key is not there; a form not read here throws. */
function configuredProxy(text: string, file: string): string | undefined {
  const lines = text.split('\n').map((line) => line.trim());
  const firstTable = lines.findIndex((line) => line.startsWith('['));
  for (const line of firstTable === -1 ? lines : lines.slice(0, firstTable)) {
    const match = TOP_LEVEL.exec(line);
    if (match) return match[1] === undefined ? match[2] : (JSON.parse(`"${match[1]}"`) as string);
  }
  if (lines.some((line) => !line.startsWith('#') && line.includes('claude_proxy')))
    throw new Error(`cannot read claude_proxy in ${file}: write it as a top-level string, claude_proxy = "http://…"`);
  return undefined;
}
