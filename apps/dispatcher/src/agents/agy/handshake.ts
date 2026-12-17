// The native exchanges before a session can take input: initialize, opening the session, its model and its mode.
import type { JsonObject, McpServer } from '@vibench/protocol';
import { CommandError } from '../../errors.ts';
import { VERSION } from '../../version.ts';
import type { OpenOptions } from '../interface.ts';
import { RpcError, type RpcConnection } from '../stdio-rpc.ts';
import { chooseModel, type ModelChoice } from './models.ts';

/** session/new has taken 47 s once; 2.4–5 s is usual. */
const OPEN_MS = 60_000;

/** agy's own codes (ACP). */
const NOT_AUTHENTICATED = -32000;
const INTERNAL = -32603;

export interface OpenedSession {
  sessionId: string;
  model: ModelChoice;
}

interface NativeSession {
  sessionId: string;
  /** Absent when agy could not get its model directory. */
  models?: { available: string[]; current?: string };
}

export async function initialize(rpc: RpcConnection, signal?: AbortSignal, interactive = false): Promise<void> {
  await request(
    rpc,
    'initialize',
    {
      protocolVersion: 1,
      clientCapabilities: {
        fs: { readTextFile: false, writeTextFile: false },
        terminal: false,
        ...(interactive && { elicitation: { form: {} } }),
      },
      clientInfo: { name: 'vibench', version: VERSION },
    },
    { signal },
  );
}

/**
 * Opens the session, then sets its model and mode: agy starts on the account's default model and in `default`
 * mode, after a resume too. A failed resume never falls back to a new session.
 */
export async function openSession(rpc: RpcConnection, options: OpenOptions, resumeId?: string): Promise<OpenedSession> {
  const { signal } = options;
  const open = () => openNative(rpc, options, resumeId);
  let opened = await open();
  // agy now and then answers without its directory. That says nothing about the model: ask once more.
  if (!opened.models) opened = await open();
  // agent_timeout: a resume that fails with it can be tried again later (lane.ts RETRYABLE_RESUME).
  if (!opened.models) throw new CommandError('agent_timeout', 'agy 没有返回模型目录');
  const { sessionId, models } = opened;
  if (resumeId !== undefined && sessionId !== resumeId)
    throw new CommandError('agent_protocol_error', 'agy resumed a different session');
  const model = chooseModel(models.available, models.current, options);
  await request(rpc, 'session/set_model', { sessionId, modelId: model.id }, { signal });
  await request(rpc, 'session/set_mode', { sessionId, modeId: options.planMode ? 'plan' : 'accept-edits' }, { signal });
  return { sessionId, model };
}

async function openNative(rpc: RpcConnection, options: OpenOptions, resumeId?: string): Promise<NativeSession> {
  const { cwd, systemAppend, signal } = options;
  const method = resumeId === undefined ? 'session/new' : 'session/resume';
  const append = resumeId === undefined && systemAppend !== undefined;
  const result = await request(
    rpc,
    method,
    {
      ...(resumeId !== undefined && { sessionId: resumeId }),
      cwd,
      // Required, also when there are none.
      mcpServers: (options.mcpServers ?? []).map((server) => mcpServer(server, options.env)),
      // Kept in the session: a resume does not need it again.
      ...(append && { _meta: { antigravity: { systemPrompt: { append: systemAppend } } } }),
    },
    { signal, timeoutMs: OPEN_MS },
  );
  return nativeSession(result, method, resumeId);
}

/** The credential itself, not its variable: agy takes headers only as they are sent. It goes over stdin, never in argv. */
function mcpServer({ name, url, bearerTokenEnv }: McpServer, env: Record<string, string> = {}): JsonObject {
  const token = bearerTokenEnv === undefined ? undefined : env[bearerTokenEnv];
  return {
    type: 'http',
    name,
    url,
    headers: token === undefined ? [] : [{ name: 'Authorization', value: `Bearer ${token}` }],
  };
}

function nativeSession(result: unknown, method: string, resumeId?: string): NativeSession {
  const { sessionId = resumeId, models } = (result ?? {}) as JsonObject;
  if (typeof sessionId !== 'string' || !sessionId)
    throw new CommandError('agent_protocol_error', `agy ${method}: incompatible sessionId`);
  const { availableModels, currentModelId } = (models ?? {}) as JsonObject;
  if (!Array.isArray(availableModels) || !availableModels.length) return { sessionId };
  return {
    sessionId,
    models: {
      available: availableModels.flatMap((entry) => (typeof entry?.modelId === 'string' ? [entry.modelId] : [])),
      ...(typeof currentModelId === 'string' && { current: currentModelId }),
    },
  };
}

async function request(
  rpc: RpcConnection,
  method: string,
  params: JsonObject,
  options: { signal?: AbortSignal; timeoutMs?: number },
): Promise<unknown> {
  return rpc.request(method, params, options).catch((error) => {
    throw rpcFailure(error, method);
  });
}

/** A native rejection is definite: its reason is kept, the params (they can hold a credential) never are. */
export function rpcFailure(error: unknown, method: string): unknown {
  if (!(error instanceof RpcError)) return error;
  const { code, message } = error;
  if (code === NOT_AUTHENTICATED) return new CommandError('agent_not_authenticated', 'Run agy login on the device');
  if (code === -32602 && message.startsWith('Unknown model ID'))
    return new CommandError('model_unavailable', `agy ${method}: ${message}`);
  if (code === INTERNAL && message.startsWith('Failed to read session'))
    return new CommandError('invalid_command', `agy has no record of this session: ${message}`);
  const incompatible = code === -32601 || code === -32602;
  return new CommandError(
    incompatible ? 'agent_protocol_error' : 'internal_error',
    `agy ${method} rejected (${code}): ${message}`,
  );
}
