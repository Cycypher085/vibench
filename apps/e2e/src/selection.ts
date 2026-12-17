/** Cross-Agent scenarios require Claude even when only the Codex suite is opted in. */
export function e2eSelection(env: NodeJS.ProcessEnv = process.env) {
  const skipClaude = env.VIBENCH_SKIP_CLAUDE_E2E === '1';
  const codex = env.VIBENCH_CODEX_E2E === '1';
  return {
    claude: env.VIBENCH_E2E === '1' && !skipClaude,
    codex,
    crossAgent: codex && !skipClaude,
  };
}
