import { featureOn } from '../features.ts';
import type { ClaudeRuntime } from '@vibench/protocol';
import { routerSystemPrompt } from '@vibench/prompts';
import type { OpenOptions } from '@vibench/sessions';
import { OWNER } from '../host.ts';
import type { CoordinatorRow } from '../schema.ts';
import type { RouterMode } from '../types.ts';

// The Router's start (kb/plans/coordinator/coordinator-loop.md「Composer」), isolated: its own empty
// directory (made if missing), no built-in tools, no settings, only the coordinator's MCP server and it
// must connect, no questions or plan mode of the harness's own, no git, no input sent on its own.
// in-project (coordinator-interactions.md「`in-project` 的 Router」): the coordinator's directory as it is
// (not made: a project not there is a failed start), read-only tools and Bash, the settings loaded, the
// prompt's in-project section; the rest the same.

/** The name of the coordinator's MCP server in the Router's session. */
export const ROUTER_MCP = 'coordinator';

/** The path of the coordinator's MCP server for its Router, on the host's server (K21). */
const routerMcpPath = (coordinatorId: string) => `/mcp/${coordinatorId}/router`;

export function withBackground(prompt: string, background?: string) {
  return background ? prompt + '\n\n' + background : prompt;
}

export function routerLaunch(
  coordinator: CoordinatorRow,
  mode: RouterMode,
  /** Where it runs: its own directory (isolated), the coordinator's (in-project). */
  dir: string,
  runtime: ClaudeRuntime | undefined,
  background?: string,
): OpenOptions {
  const { agent, model, effort, provider } = coordinator.defaults.router;
  const inProject = mode === 'in-project';
  return {
    owner: OWNER,
    deviceId: coordinator.deviceId,
    cwd: dir,
    agent,
    ...(agent === 'claude'
      ? { provider, claudeCredentialUserId: provider === 'api' ? coordinator.createdBy : null }
      : {}),
    model,
    effort,
    launch: {
      systemPrompt: routerSystemPrompt(
        mode,
        coordinator.preference,
        background,
        featureOn(coordinator, 'worker_messages'),
      ),
      mcpServers: [{ name: ROUTER_MCP, path: routerMcpPath(coordinator.id), required: true }],
      mcpStrict: true,
      builtinTools: inProject ? 'read_bash' : 'none',
      loadSettings: inProject,
      interactive: false,
      ...(inProject ? {} : { ensureCwd: true }),
      ...(agent === 'claude' && runtime ? { claudeRuntime: runtime } : {}),
    },
    observeGit: false,
    autoInput: null,
  };
}
