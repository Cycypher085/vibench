import { createHash } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { OpenOptions } from '../interface.ts';
import { MCP_AGENT_TIMEOUT_MS } from '../mcp-relay.ts';

export const AGENT_NAME = 'vibench-session';

export function agentDirectory(root: string, id: string) {
  return join(root, createHash('sha256').update(id).digest('hex'));
}

export function writeAgent(root: string, options: OpenOptions, names: string[][]) {
  const dir = agentDirectory(root, options.sessionId!);
  const path = join(dir, '.agents', 'agents', AGENT_NAME + '.md');
  const read = options.builtinTools === 'read_bash';
  const header = Bun.YAML.stringify(
    {
      name: AGENT_NAME,
      description: 'Vibench session',
      mainAgent: true,
      excludeDefaultComponents: true,
      tools: read ? ['read_file', 'run_command'] : [],
      mcpServers: options.mcpServers!.map(({ name, url }, i) => ({
        name,
        serverUrl: url,
        timeoutSeconds: MCP_AGENT_TIMEOUT_MS / 1000,
        tools: Object.fromEntries(names[i]!.map((tool) => [tool, { eager: true }])),
      })),
    },
    null,
    2,
  );
  const suffix = read ? '\n\nFirst read AGENTS.md in the working directory if it exists.' : '';
  mkdirSync(join(dir, '.agents', 'agents'), { recursive: true, mode: 0o700 });
  writeFileSync(path, `---\n${header.trimEnd()}\n---\n\n${options.systemPrompt}${suffix}`, { mode: 0o600, flag: 'wx' });
  return { dir, path, remove: () => rmSync(dir, { recursive: true, force: true }) };
}
