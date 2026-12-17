import type { AgentModel, JsonObject } from '@vibench/protocol';
import { CommandError } from '../../errors.ts';
import type { OpenOptions } from '../interface.ts';
import { RpcError, type RpcTransport } from './transport.ts';
import {
  accountAuthenticated,
  accountLabel,
  collaborationModes,
  modelPage,
  openedThread,
  object,
  requireField,
  userAgent,
  type OpenedThread,
} from './contracts.ts';

// The native exchanges before a session can take input: initialize, account, model directory,
// collaboration modes and opening the thread. Inspection uses the first three.

const CODEX_DISABLED_SKILLS = ['herdr', 'herdr-coordinator'];

const OPT_OUT = [
  'item/agentMessage/delta',
  'item/plan/delta',
  'item/reasoning/textDelta',
  'item/reasoning/summaryTextDelta',
  'item/commandExecution/outputDelta',
  'item/fileChange/outputDelta',
];

/** RPC boundary: a native rejection is definite and keeps its method and code for diagnosis. */
async function request(
  rpc: RpcTransport,
  method: string,
  params: JsonObject,
  signal?: AbortSignal,
): Promise<unknown> {
  return rpc.request(method, params, signal).catch((error) => {
    throw rpcFailure(error, method);
  });
}

export function rpcFailure(error: unknown, method: string): unknown {
  if (!(error instanceof RpcError)) return error;
  if (
    (method === 'thread/start' || method === 'thread/resume') &&
    error.message.includes('required MCP servers failed to initialize:')
  )
    return new CommandError('mcp_not_connected', 'Codex required MCP servers failed to initialize');
  const incompatible =
    error.code === -32601 ||
    error.code === -32602 ||
    (error.code === -32600 && /^(Invalid request: unknown variant|Invalid request: missing field)/.test(error.message));
  // Preserve the native reason (routing/authentication/etc.), but never attach params or error.data.
  return new CommandError(
    incompatible ? 'agent_protocol_error' : error.code === -32600 ? 'invalid_command' : 'internal_error',
    `Codex ${method} rejected (${error.code}): ${error.message}`,
  );
}

/** Returns the Codex version for diagnosis only: no version is refused. */
export async function initialize(rpc: RpcTransport, signal?: AbortSignal): Promise<string | undefined> {
  const agent = userAgent(
    await request(
      rpc,
      'initialize',
      {
        clientInfo: { name: 'vibench_dispatcher', version: '0.1.0' },
        capabilities: { experimentalApi: true, optOutNotificationMethods: OPT_OUT },
      },
      signal,
    ),
  );
  rpc.notification('initialized');
  return /\/(\d+\.\d+\.\d+(?:[-+][^\s)]+)?)/.exec(agent ?? '')?.[1] ?? agent;
}

async function authenticated(rpc: RpcTransport, signal?: AbortSignal): Promise<boolean> {
  return accountAuthenticated(await request(rpc, 'account/read', { refreshToken: false }, signal));
}

export async function inspectAccount(rpc: RpcTransport, signal?: AbortSignal) {
  const value = await request(rpc, 'account/read', { refreshToken: false }, signal);
  return { authenticated: accountAuthenticated(value), account: accountLabel(value) };
}

/** Pages are bounded and a repeated cursor fails, so a misbehaving directory cannot hang an inspection or an open. */
export async function modelDirectory(rpc: RpcTransport, signal?: AbortSignal): Promise<AgentModel[]> {
  const models: AgentModel[] = [];
  const cursors = new Set<string>();
  let cursor: string | null = null;
  let pages = 0;
  do {
    requireField(++pages <= 100, 'model/list', 'pagination limit (100 pages)');
    const page = modelPage(await request(rpc, 'model/list', { cursor, limit: 100, includeHidden: false }, signal));
    models.push(...page.models);
    cursor = page.nextCursor;
    if (cursor) {
      requireField(!cursors.has(cursor), 'model/list', 'nextCursor (repeated)');
      cursors.add(cursor);
    }
  } while (cursor);
  return models;
}

/**
 * Everything is checked before thread/start or thread/resume, so a refused configuration creates
 * no thread. A failed resume never falls back to a new thread. options.signal (the open's deadline)
 * cancels each request on the way.
 */
export async function openThread(rpc: RpcTransport, options: OpenOptions, resumeId?: string): Promise<OpenedThread> {
  const { signal } = options;
  if (!(await authenticated(rpc, signal))) throw new CommandError('agent_not_authenticated', 'Run codex login on the device');
  if (options.model) {
    const model = (await modelDirectory(rpc, signal)).find((entry) => entry.id === options.model);
    if (!model) throw new CommandError('model_unavailable', `Codex model is unavailable: ${options.model}`);
    if (options.effort && !model.efforts.includes(options.effort))
      throw new CommandError('effort_unsupported', `Codex ${model.id} does not support effort ${options.effort}`);
  }
  // The mode directory is optional in Codex: only a session that selected plan mode depends on it.
  if (options.planMode && !collaborationModes(await request(rpc, 'collaborationMode/list', {}, signal)).includes('plan'))
    throw new CommandError('capability_unavailable', 'Codex collaborationMode/list does not offer plan mode');
  const method = resumeId ? 'thread/resume' : 'thread/start';
  const config = await threadConfig(rpc, options);
  return openedThread(
    await request(
      rpc,
      method,
      {
        ...(resumeId ? { threadId: resumeId } : { ephemeral: false }),
        // Task R: resume ignores new developerInstructions; the original thread retains its start instructions.
        ...(!resumeId && options.systemAppend !== undefined ? { developerInstructions: options.systemAppend } : {}),
        ...(options.systemPrompt !== undefined
          ? { baseInstructions: options.systemPrompt, developerInstructions: '' }
          : {}),
        ...(options.builtinTools === 'none' ? { environments: [] } : {}),
        cwd: options.cwd,
        model: options.model,
        approvalPolicy: 'never',
        sandbox: 'danger-full-access',
        allowProviderModelFallback: false,
        // Native resume does not retain this override across app-server processes (codex-real --skills).
        config: {
          ...(options.effort ? { model_reasoning_effort: options.effort } : {}),
          'skills.config': CODEX_DISABLED_SKILLS.map((name) => ({ name, enabled: false })),
          ...config,
        },
      },
      signal,
    ),
    method,
  );
}

// Codex 0.178.0. Recheck scripts/codex-surface.ts after changing these switches or upgrading.
const DISABLED = [
  'apps',
  'plugins',
  'remote_plugin',
  'browser_use',
  'browser_use_external',
  'in_app_browser',
  'computer_use',
  'image_generation',
  'multi_agent',
  'multi_agent_v2',
  'goals',
  'hooks',
  'code_mode_host',
  'sleep_tool',
  'view_image',
  'tool_suggest',
  'default_mode_request_user_input',
  'workspace_dependencies',
  'skill_mcp_dependency_install',
  'model_catalog_lookup',
  'model_catalog_in_context',
];

async function threadConfig(rpc: RpcTransport, options: OpenOptions): Promise<JsonObject> {
  const config: JsonObject = {};
  const names = options.mcpServers?.map((s) => s.name) ?? [];
  if (options.mcpStrict) {
    const result = await request(rpc, 'config/read', { includeLayers: false, cwd: options.cwd }, options.signal);
    requireField(object(result) && object(result.config), 'config/read', 'config');
    const servers = result.config.mcp_servers ?? {};
    requireField(object(servers), 'config/read', 'mcp_servers');
    for (const name of Object.keys(servers)) if (!names.includes(name)) config[`mcp_servers.${name}.enabled`] = false;
  }
  if (options.loadSettings === false || options.builtinTools === 'read_bash') {
    Object.assign(config, {
      ...(options.builtinTools === 'read_bash' ? {} : { project_doc_max_bytes: 0 }),
      'skills.include_instructions': false,
      'cloud.skills.enabled': false,
      include_environment_context: false,
      include_permissions_instructions: false,
      include_apps_instructions: false,
      include_collaboration_mode_instructions: false,
    });
  }
  if (options.builtinTools === 'none' || options.builtinTools === 'read_bash') {
    for (const feature of DISABLED) config['features.' + feature] = false;
    if (options.builtinTools === 'none') {
      config['features.shell_tool'] = false;
      config['features.unified_exec'] = false;
    }
    Object.assign(config, {
      web_search: 'disabled',
      'agents.enabled': false,
      'tools.update_plan.enabled': false,
      'tools.experimental_request_user_input.enabled': false,
      'features.code_mode': { enabled: false, direct_only_tool_namespaces: names.map((n) => 'mcp__' + n) },
    });
  }
  return config;
}

/** The thread must run exactly the chosen model and effort, on the verified provider, and be the thread that was resumed. */
export function checkOpenedThread(opened: OpenedThread, options: OpenOptions, resumeId?: string): void {
  if (options.model && opened.model !== options.model)
    throw new CommandError('model_unavailable', `requested ${options.model}, Codex returned ${opened.model}`);
  if (options.effort && opened.reasoningEffort !== options.effort)
    throw new CommandError(
      'effort_unsupported',
      `requested ${options.effort}, Codex returned ${opened.reasoningEffort}`,
    );
  if (opened.modelProvider !== 'openai')
    throw new CommandError('capability_unavailable', `unverified Codex model provider: ${opened.modelProvider}`);
  if (resumeId && opened.thread.id !== resumeId)
    throw new CommandError('agent_protocol_error', 'Codex resumed a different thread');
}
