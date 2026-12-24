import type { AgentModel } from '@vibench/protocol';
import { CommandError } from '../../errors.ts';
import type { NativeMessage } from '../stdio-rpc.ts';

// Only fields consumed by Vibench are checked. Extra fields remain on the original message,
// and each check returns just the consumed fields, already typed, for the code that acts on them.

export type { NativeMessage } from '../stdio-rpc.ts';

export function requireField(condition: unknown, method: string, field: string): asserts condition {
  if (!condition) throw new CommandError('agent_protocol_error', `Codex ${method}: incompatible ${field}`);
}
export function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function text(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

/** The userAgent of an initialize result; its version is only diagnostic. */
export function userAgent(value: unknown): string | undefined {
  requireField(object(value), 'initialize', 'result');
  requireField(value.userAgent === undefined || text(value.userAgent), 'initialize', 'userAgent');
  return value.userAgent;
}

export function accountAuthenticated(value: unknown): boolean {
  requireField(object(value), 'account/read', 'result');
  requireField(value.account === null || object(value.account), 'account/read', 'account');
  requireField(typeof value.requiresOpenaiAuth === 'boolean', 'account/read', 'requiresOpenaiAuth');
  return value.account !== null || value.requiresOpenaiAuth === false;
}

/** getAuthStatus: whether a login is stored, or none is needed. */
export function authStatusSignedIn(value: unknown): boolean {
  requireField(object(value), 'getAuthStatus', 'result');
  requireField(value.authMethod === null || text(value.authMethod), 'getAuthStatus', 'authMethod');
  requireField(
    value.requiresOpenaiAuth === null || typeof value.requiresOpenaiAuth === 'boolean',
    'getAuthStatus',
    'requiresOpenaiAuth',
  );
  return value.authMethod !== null || value.requiresOpenaiAuth === false;
}

export function accountLabel(value: unknown): { label: string; plan?: string } | null {
  requireField(object(value), 'account/read', 'result');
  const account = value.account;
  if (account === null) return null;
  requireField(object(account), 'account/read', 'account');
  requireField(account.email == null || typeof account.email === 'string', 'account/read', 'account.email');
  requireField(account.planType == null || typeof account.planType === 'string', 'account/read', 'account.planType');
  return account.email ? { label: account.email, ...(account.planType ? { plan: account.planType } : {}) } : null;
}

/** accountSession/list: the label of the login in use, or null when none is stored or it has no address (an API key). */
export function activeLogin(value: unknown): { label: string } | null {
  requireField(object(value) && Array.isArray(value.sessions), 'accountSession/list', 'sessions');
  const active: unknown = value.sessions.find((session) => object(session) && session.isActive === true);
  if (active === undefined) return null;
  requireField(
    object(active) && (active.email === null || typeof active.email === 'string'),
    'accountSession/list',
    'sessions[].email',
  );
  return active.email ? { label: active.email as string } : null;
}

/** One page of model/list: its visible models, and the cursor of the next page. */
export function modelPage(value: unknown): { models: AgentModel[]; nextCursor: string | null } {
  requireField(object(value) && Array.isArray(value.data), 'model/list', 'data');
  requireField(value.nextCursor === null || text(value.nextCursor), 'model/list', 'nextCursor');
  const models: AgentModel[] = [];
  for (const entry of value.data) {
    const model = visibleModel(entry);
    if (model) models.push(model);
  }
  return { models, nextCursor: value.nextCursor };
}

function visibleModel(model: unknown): AgentModel | undefined {
  requireField(object(model), 'model/list', 'data[]');
  requireField(model.hidden === undefined || typeof model.hidden === 'boolean', 'model/list', 'data[].hidden');
  if (model.hidden) return undefined;
  requireField(
    text(model.model) && typeof model.displayName === 'string' && typeof model.isDefault === 'boolean',
    'model/list',
    'data[].model/displayName/isDefault',
  );
  const efforts = model.supportedReasoningEfforts;
  requireField(Array.isArray(efforts) && efforts.every(isEffort), 'model/list', 'data[].supportedReasoningEfforts');
  const defaultEffort = model.defaultReasoningEffort;
  requireField(defaultEffort == null || text(defaultEffort), 'model/list', 'data[].defaultReasoningEffort');
  return {
    id: model.model,
    displayName: model.displayName,
    isDefault: model.isDefault,
    efforts: efforts.map((entry) => entry.reasoningEffort),
    ...(defaultEffort ? { defaultEffort } : {}),
  };
}

function isEffort(entry: unknown): entry is { reasoningEffort: string } {
  return object(entry) && text(entry.reasoningEffort);
}

/** The modes collaborationMode/list offers. */
export function collaborationModes(value: unknown): string[] {
  requireField(
    object(value) && Array.isArray(value.data) && value.data.every(isMode),
    'collaborationMode/list',
    'data[].mode',
  );
  return value.data.map((mode) => mode.mode);
}

function isMode(mode: unknown): mode is { mode: string } {
  return object(mode) && text(mode.mode);
}

export interface OpenedThread {
  thread: { id: string; path?: string | null };
  model: string;
  modelProvider: string;
  cwd: string;
  reasoningEffort: string | null;
}

/** The result of thread/start or thread/resume. */
export function openedThread(value: unknown, method: string): OpenedThread {
  requireField(object(value), method, 'result');
  const thread = value.thread;
  requireField(object(thread) && text(thread.id), method, 'thread.id');
  requireField(text(value.model), method, 'model');
  requireField(text(value.modelProvider), method, 'modelProvider');
  requireField(text(value.cwd), method, 'cwd');
  requireField(value.reasoningEffort === null || text(value.reasoningEffort), method, 'reasoningEffort');
  requireField(thread.path === undefined || thread.path === null || text(thread.path), method, 'thread.path');
  return {
    thread: { id: thread.id, path: thread.path },
    model: value.model,
    modelProvider: value.modelProvider,
    cwd: value.cwd,
    reasoningEffort: value.reasoningEffort,
  };
}

const TURN_STATUSES = ['inProgress', 'completed', 'interrupted', 'failed'];

/** The turn a turn/start receipt names; undefined when the receipt does not prove acceptance. */
export function startedTurn(value: unknown): string | undefined {
  if (!object(value) || !object(value.turn) || !text(value.turn.id)) return undefined;
  return TURN_STATUSES.includes(value.turn.status as string) ? value.turn.id : undefined;
}

/** The turn a turn/steer receipt names; undefined when the receipt does not prove acceptance. */
export function steeredTurn(value: unknown): string | undefined {
  return object(value) && text(value.turnId) ? value.turnId : undefined;
}

type EndedTurnStatus = 'completed' | 'interrupted' | 'failed';
export interface NativeQuestion {
  id: string;
  secret: boolean;
}

/** The notifications and requests a session acts on, with the fields it reads. */
export type Lifecycle =
  | { method: 'turn/started'; threadId: string; turnId: string }
  | { method: 'turn/completed'; threadId: string; turnId: string; status: EndedTurnStatus }
  | { method: 'serverRequest/resolved'; requestId: string | number }
  | { method: 'item/tool/requestUserInput'; questions: NativeQuestion[] };

const CHECKED = [
  'turn/started',
  'turn/completed',
  'item/started',
  'item/completed',
  'item/tool/requestUserInput',
  'serverRequest/resolved',
];

/**
 * Checks the critical lifecycle the Server interprets, before anything is forwarded. Returns the
 * parts the session acts on; item notifications are checked for the Server and return nothing.
 */
export function readLifecycle(message: NativeMessage): Lifecycle | undefined {
  const { method, params } = message;
  if (!CHECKED.includes(method)) return undefined;
  requireField(object(params), method, 'params');
  requireField(text(params.threadId), method, 'threadId');
  if (method === 'turn/started' || method === 'turn/completed') {
    const turn = params.turn;
    requireField(object(turn) && text(turn.id), method, 'turn.id');
    if (method === 'turn/started') return { method, threadId: params.threadId, turnId: turn.id };
    requireField(isEndedStatus(turn.status), method, 'turn.status');
    requireField(
      turn.error == null || (object(turn.error) && typeof turn.error.message === 'string'),
      method,
      'turn.error.message',
    );
    return { method, threadId: params.threadId, turnId: turn.id, status: turn.status };
  }
  if (method === 'serverRequest/resolved') {
    const requestId = params.requestId;
    requireField(text(requestId) || isSafeInteger(requestId), method, 'requestId');
    return { method, requestId };
  }
  requireField(text(params.turnId), method, 'turnId');
  if (method === 'item/tool/requestUserInput') {
    const questions = params.questions;
    requireField(Array.isArray(questions) && questions.every(isIdentified), method, 'questions[].id');
    return {
      method,
      questions: questions.map((question) => ({ id: question.id, secret: Boolean(question.isSecret) })),
    };
  }
  const item = params.item;
  requireField(object(item) && text(item.id) && text(item.type), method, 'item.id/type');
  if (method === 'item/completed' && ['agentMessage', 'plan'].includes(item.type))
    requireField(typeof item.text === 'string', method, 'item.text');
  if (
    method === 'item/completed' &&
    ['commandExecution', 'fileChange', 'mcpToolCall', 'dynamicToolCall', 'collabAgentToolCall'].includes(item.type)
  ) {
    requireField(
      ['completed', 'failed', 'declined', 'interrupted'].includes(item.status as string),
      method,
      'item.status',
    );
    requireField(item.exitCode == null || isSafeInteger(item.exitCode), method, 'item.exitCode');
  }
  return undefined;
}

function isEndedStatus(status: unknown): status is EndedTurnStatus {
  return status === 'completed' || status === 'interrupted' || status === 'failed';
}

function isIdentified(question: unknown): question is Record<string, unknown> & { id: string } {
  return object(question) && text(question.id);
}

function isSafeInteger(value: unknown): value is number {
  return Number.isSafeInteger(value);
}
