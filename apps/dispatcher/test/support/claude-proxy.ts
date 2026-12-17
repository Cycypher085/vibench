// The Claude proxy of the real-claude tests and probe scripts (P1, plan D6). The Dispatcher's default is
// `none`, so they pick the configured proxy explicitly: the outer
// VIBENCH_CLAUDE_PROXY, else claude_proxy in the dev Dispatcher's config ~/.vibench.dev/dispatcher.toml
// (only read), else `none`. apps/e2e has its own copy (src/claude-proxy.ts); the packages do not import
// each other.
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { validateClaudeProxy } from '../../src/agents/claude/proxy.ts';

export function claudeProxy(
  env: Readonly<Record<string, string | undefined>> = process.env,
  devConfig = join(homedir(), '.vibench.dev', 'dispatcher.toml'),
): string {
  const outer = env.VIBENCH_CLAUDE_PROXY;
  if (outer !== undefined) return validateClaudeProxy(outer);
  if (existsSync(devConfig)) {
    const value = (Bun.TOML.parse(readFileSync(devConfig, 'utf8')) as Record<string, unknown>).claude_proxy;
    if (value !== undefined) {
      if (typeof value !== 'string') throw new Error(`claude_proxy in ${devConfig} must be a string`);
      return validateClaudeProxy(value);
    }
  }
  return 'none';
}
