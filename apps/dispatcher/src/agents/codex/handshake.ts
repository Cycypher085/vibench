import type { AgentModel, JsonObject } from '@vibench/protocol';
import { CommandError } from '../../errors.ts';
import type { OpenOptions } from '../interface.ts';
import { RpcError, type RpcTransport } from './transport.ts';
import {
  accountAuthenticated,
  accountLabel,
  activeLogin,
  authStatusSignedIn,
  collaborationModes,
  modelPage,
  openedThread,
  object,
  requireField,
  userAgent,
  type OpenedThread,
} from './contracts.ts';

// The native exchanges before a session can take input: initialize, account, model directory,
// collaboration modes, config and opening the thread. Inspection uses the first three.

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

/** From the login stored on this device, in milliseconds: account/read also waits for Codex to fetch the workspace routing. */
export async function signedIn(rpc: RpcTransport, signal?: AbortSignal): Promise<boolean> {
  return authStatusSignedIn(await request(rpc, 'getAuthStatus', { includeToken: false, refreshToken: false }, signal));
}

/** Whose login is stored on this device, without the plan. undefined: this Codex does not say, or not in a known way. */
export async function storedAccount(rpc: RpcTransport, signal?: AbortSignal): Promise<{ label: string } | null | undefined> {
  const answer = rpc.request('accountSession/list', {}, signal).then(activeLogin);
  return answer.catch((error) => {
    if (error instanceof RpcError || error.code === 'agent_protocol_error') return undefined;
    throw error;
  });
}

export interface AccountAnswer {
  authenticated: boolean;
  account: { label: string; plan?: string } | null;
}

/** The login as ChatGPT sees it. One it no longer takes is first refused with these words, then not there. */
export function readAccount(rpc: RpcTransport, signal?: AbortSignal): Promise<AccountAnswer> {
  return request(rpc, 'account/read', { refreshToken: false }, signal).then(
    (value) => ({ authenticated: accountAuthenticated(value), account: accountLabel(value) }),
    (error) => {
      if (String(error).includes('access token could not be refreshed')) return { authenticated: false, account: null };
      throw error;
    },
  );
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
 * A question sent now and awaited later. When an earlier one is refused nobody awaits this one any more:
 * its own failure (the process is closed) is then not an unhandled rejection. Awaiting it still throws.
 */
export function asked<T>(answer: Promise<T>): Promise<T> {
  answer.catch(() => {});
  return answer;
}

/**
 * The PATH of the app-server, to be that of the commands in its thread. Their shell reads the user's startup files, and
 * these put /usr/bin before `dir` again (path_helper on macOS); a PATH set in the config comes after them. It has to be
 * the app-server's own: Codex adds a directory with apply_patch to it. undefined when it does not say, or when `dir` is
 * not in it, as with a PATH in the user's own config.
 */
export async function commandPath(rpc: RpcTransport, dir: string, signal?: AbortSignal): Promise<string | undefined> {
  const command = { command: ['/usr/bin/printenv', 'PATH'], sandboxPolicy: { type: 'dangerFullAccess' }, timeoutMs: 5000 };
  const answer = await rpc.request('command/exec', command, signal).catch(() => undefined);
  if (!object(answer) || answer.exitCode !== 0 || typeof answer.stdout !== 'string') return undefined;
  const path = answer.stdout.trimEnd();
  return path.split(':').includes(dir) ? path : undefined;
}

/**
 * Everything is checked before thread/start or thread/resume, so a refused configuration creates
 * no thread. A failed resume never falls back to a new thread. options.signal (the open's deadline)
 * cancels each request on the way.
 *
 * The questions need nothing of each other and may take over a second each, so they go out together. They
 * are awaited in a fixed order: of several failures the same one is reported whichever answer came first.
 *
 * path: what commandPath() answers, asked before this.
 */
export async function openThread(
  rpc: RpcTransport,
  options: OpenOptions,
  resumeId?: string,
  path?: Promise<string | undefined>,
): Promise<OpenedThread> {
  const { signal } = options;
  const isSignedIn = asked(signedIn(rpc, signal));
  const models = options.model ? asked(modelDirectory(rpc, signal)) : undefined;
  // The mode directory is optional in Codex: only a session that selected plan mode depends on it.
  const modes = options.planMode ? asked(request(rpc, 'collaborationMode/list', {}, signal)) : undefined;
  const configured = options.mcpStrict ? asked(configuredServers(rpc, options.cwd, signal)) : undefined;

  if (!(await isSignedIn)) throw new CommandError('agent_not_authenticated', 'Run codex login on the device');
  if (models) checkModel(await models, options);
  if (modes && !collaborationModes(await modes).includes('plan'))
    throw new CommandError('capability_unavailable', 'Codex collaborationMode/list does not offer plan mode');
  const config = threadConfig(options, (await configured) ?? []);
  const commands = await path;
  const method = resumeId ? 'thread/resume' : 'thread/start';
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
          ...(commands !== undefined && { 'shell_environment_policy.set.PATH': commands }),
          ...config,
        },
      },
      signal,
    ),
    method,
  );
}

function checkModel(models: AgentModel[], options: OpenOptions): void {
  const model = models.find((entry) => entry.id === options.model);
  if (!model) throw new CommandError('model_unavailable', `Codex model is unavailable: ${options.model}`);
  if (options.effort && !model.efforts.includes(options.effort))
    throw new CommandError('effort_unsupported', `Codex ${model.id} does not support effort ${options.effort}`);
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

/** The names of the MCP servers in the user's and the project's config. */
async function configuredServers(rpc: RpcTransport, cwd: string, signal?: AbortSignal): Promise<string[]> {
  const result = await request(rpc, 'config/read', { includeLayers: false, cwd }, signal);
  requireField(object(result) && object(result.config), 'config/read', 'config');
  const servers = result.config.mcp_servers ?? {};
  requireField(object(servers), 'config/read', 'mcp_servers');
  return Object.keys(servers);
}

/** configured: the servers a strict session turns off, except its own. */
function threadConfig(options: OpenOptions, configured: string[]): JsonObject {
  const config: JsonObject = {};
  const names = options.mcpServers?.map((s) => s.name) ?? [];
  for (const name of configured) if (!names.includes(name)) config[`mcp_servers.${name}.enabled`] = false;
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
