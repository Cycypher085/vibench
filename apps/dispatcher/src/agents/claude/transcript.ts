// Where claude keeps its own record of a session (H1 in kb/docs/claude-code-behavior.md):
// <config dir>/projects/<working directory, every character but letters and digits turned into
// '-'>/<claude session id>.jsonl, the config dir being CLAUDE_CONFIG_DIR or ~/.claude. Worked out
// by that rule; the file is not looked at. The same rule is in apps/e2e/src/transcript.ts.
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';

/** undefined when the config dir is not an absolute path: where claude would put it is then unclear. */
export function transcriptPath(
  cwd: string,
  agentSessionId: string,
  env: Record<string, string | undefined>,
): string | undefined {
  const configDir = env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude');
  if (!isAbsolute(configDir)) return undefined;
  return join(configDir, 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'), `${agentSessionId}.jsonl`);
}
