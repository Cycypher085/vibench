import type { JsonObject } from '@vibench/protocol';
import type { ClaudeAuthLaunch } from './auth.ts';

type FieldFilter = (value: unknown, auth: ClaudeAuthLaunch, source: Record<string, unknown>) => unknown;
type Fields = Record<string, true | FieldFilter>;

function literals(...values: string[]): FieldFilter {
  return (value, auth) => (typeof value === 'string' && values.includes(value) ? value : auth.redact(value));
}

export function redactNativeId(id: string, auth: ClaudeAuthLaunch): string {
  // Correlation IDs can contain a short Key by coincidence. An ID that is the entire Key still gets redacted.
  const native = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id) || /^toolu_[a-zA-Z0-9]+$/.test(id);
  const redacted = auth.redactText(id);
  return native && redacted !== '[redacted]' ? id : redacted;
}

function nativeId(value: unknown, auth: ClaudeAuthLaunch): unknown {
  return typeof value === 'string' ? redactNativeId(value, auth) : auth.redact(value);
}

function record(value: unknown, fields: Fields, auth: ClaudeAuthLaunch): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return auth.redact(value);
  const source = value as Record<string, unknown>;
  return Object.fromEntries(
    Object.entries(source).map(([key, item]) => {
      const filter = Object.hasOwn(fields, key) ? fields[key] : undefined;
      return [
        filter ? key : auth.redactText(key),
        typeof filter === 'function' ? filter(item, auth, source) : auth.redact(item),
      ];
    }),
  );
}

function arrayOfRecords(fields: Fields): FieldFilter {
  return (value, auth) => (Array.isArray(value) ? value.map((item) => record(item, fields, auth)) : auth.redact(value));
}

// Only keep the native parameters read by the Claude request parser, tool summaries or file traces.
const filePath: Fields = { file_path: true };
const toolInputs: Record<string, Fields> = {
  AskUserQuestion: {
    questions: arrayOfRecords({
      question: true,
      header: true,
      multiSelect: true,
      kind: true, // The parser checks its presence to distinguish the extended format.
      options: arrayOfRecords({ label: true, description: true }),
    }),
  },
  ExitPlanMode: { plan: true, planFilePath: true },
  Bash: { command: true },
  Read: filePath,
  Write: filePath,
  Edit: filePath,
  MultiEdit: filePath,
  NotebookEdit: { notebook_path: true },
  Grep: { pattern: true },
  Glob: { pattern: true },
  WebFetch: { url: true },
  WebSearch: { query: true },
  Task: { description: true },
  Agent: { description: true },
  Skill: { skill: true },
};

function fieldsForTool(name: unknown): Fields | undefined {
  return typeof name === 'string' && Object.hasOwn(toolInputs, name) ? toolInputs[name] : undefined;
}

export function redactToolName(name: string, auth: ClaudeAuthLaunch): string {
  return fieldsForTool(name) ? name : auth.redactText(name);
}

export function redactToolInput<T>(name: unknown, input: T, auth: ClaudeAuthLaunch): T {
  if (!auth.apiKey) return input;
  const fields = fieldsForTool(name);
  return fields ? (record(input, fields, auth) as T) : auth.redact(input);
}

const blockFields: Fields = {
  type: literals(
    'text',
    'thinking',
    'redacted_thinking',
    'tool_use',
    'tool_result',
    'image',
    'document',
    'server_tool_use',
    'web_search_tool_result',
  ),
  id: nativeId,
  tool_use_id: nativeId,
  text: true,
  thinking: true,
  signature: true,
  name: (value, auth, block) =>
    block.type === 'tool_use' && typeof value === 'string' ? redactToolName(value, auth) : auth.redact(value),
  input: (value, auth, block) =>
    block.type === 'tool_use' ? redactToolInput(block.name, value, auth) : auth.redact(value),
  is_error: true,
  source: true,
  content: contentBlocks,
};

function contentBlocks(value: unknown, auth: ClaudeAuthLaunch): unknown {
  return Array.isArray(value) ? value.map((block) => record(block, blockFields, auth)) : auth.redact(value);
}

const usageFields: Fields = {
  input_tokens: true,
  output_tokens: true,
  cache_read_input_tokens: true,
  cache_creation_input_tokens: true,
  cache_creation: (value, auth) =>
    record(value, { ephemeral_1h_input_tokens: true, ephemeral_5m_input_tokens: true }, auth),
};

function recordsByName(value: unknown, fields: Fields, auth: ClaudeAuthLaunch): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return auth.redact(value);
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [auth.redactText(key), record(item, fields, auth)]),
  );
}

const rateLimitTypes = [
  'five_hour',
  'seven_day',
  'seven_day_opus',
  'seven_day_sonnet',
  'seven_day_overage_included',
  'overage',
];
const rateLimitWindow: FieldFilter = (value, auth) => record(value, { utilization: true, resetsAt: true }, auth);
const rateLimitWindows = Object.fromEntries(rateLimitTypes.map((name) => [name, rateLimitWindow]));

// Keep structural fields only at the SDK paths that own them. Tool arguments and result data can
// contain user-defined keys, even ones with the same names as known fields.
const messageFields: Fields = {
  type: literals(
    'assistant',
    'user',
    'system',
    'result',
    'stream_event',
    'tool_progress',
    'tool_use_summary',
    'auth_status',
    'rate_limit_event',
    'conversation_reset',
    'command_lifecycle',
    'prompt_suggestion',
    'active_goal',
  ),
  subtype: literals(
    'init',
    'success',
    'error_during_execution',
    'error_max_turns',
    'error_max_budget_usd',
    'error_max_structured_output_retries',
    'status',
    'compact_boundary',
    'local_command_output',
    'api_retry',
    'control_request_progress',
    'model_refusal_fallback',
    'model_refusal_no_fallback',
    'hook_started',
    'hook_progress',
    'hook_response',
    'plugin_install',
    'task_notification',
    'task_started',
    'task_updated',
    'task_progress',
    'background_tasks_changed',
    'thinking_tokens',
    'session_state_changed',
    'worker_shutting_down',
    'commands_changed',
    'notification',
    'files_persisted',
    'memory_recall',
    'elicitation_complete',
    'permission_denied',
    'mirror_error',
    'informational',
  ),
  apiKeySource: literals(
    'none',
    'apiKeyHelper',
    'ANTHROPIC_API_KEY',
    '/login managed key',
    'user',
    'project',
    'org',
    'temporary',
    'oauth',
  ),
  uuid: nativeId,
  session_id: nativeId,
  user_message_uuid: nativeId,
  command_uuid: nativeId,
  parent_tool_use_id: nativeId,
  tool_use_id: nativeId,
  task_id: nativeId,
  user_message_uuids: (value, auth) =>
    Array.isArray(value) ? value.map((id) => nativeId(id, auth)) : auth.redact(value),
  state: literals('queued', 'started', 'completed'),
  status: literals('compacting', 'requesting', 'completed', 'failed', 'stopped', 'running'),
  compact_result: literals('success', 'failed'),
  permissionMode: literals('default', 'acceptEdits', 'bypassPermissions', 'plan', 'dontAsk', 'auto'),
  error: literals(
    'authentication_failed',
    'oauth_org_not_allowed',
    'account_on_hold',
    'verification_required',
    'billing_error',
    'rate_limit',
    'overloaded',
    'invalid_request',
    'model_not_found',
    'server_error',
    'unknown',
    'max_output_tokens',
    'cloud_credential_error',
  ),
  api_error: literals('usage_limit_reached'),
  model: true,
  result: true,
  errors: true,
  is_error: true,
  duration_ms: true,
  num_turns: true,
  isReplay: true,
  isSynthetic: true,
  compact_error: true,
  compact_metadata: (value, auth) =>
    record(
      value,
      { trigger: literals('manual', 'auto'), pre_tokens: true, post_tokens: true, duration_ms: true },
      auth,
    ),
  modelUsage: (value, auth) => recordsByName(value, { contextWindow: true, canonicalModel: true }, auth),
  rate_limit_info: (value, auth) =>
    record(
      value,
      {
        status: literals('allowed', 'allowed_warning', 'rejected'),
        rateLimitType: literals(...rateLimitTypes),
        utilization: true,
        resetsAt: true,
        unifiedWindows: (windows, auth) => record(windows, rateLimitWindows, auth),
      },
      auth,
    ),
  tasks: (value, auth) =>
    Array.isArray(value) ? value.map((task) => record(task, { ambient: true }, auth)) : auth.redact(value),
  message: (value, auth) =>
    record(
      value,
      {
        id: nativeId,
        role: literals('user', 'assistant'),
        type: literals('message'),
        model: literals('<synthetic>'),
        content: contentBlocks,
        usage: (usage, auth) => record(usage, usageFields, auth),
      },
      auth,
    ),
};

export function redactClaudeMessage(message: JsonObject, auth: ClaudeAuthLaunch): JsonObject {
  return auth.apiKey ? (record(message, messageFields, auth) as JsonObject) : message;
}
