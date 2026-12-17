import type { ClaudeProvider } from '@vibench/http';
import type { AgentId, ProtocolError } from '@vibench/protocol';
import { BUILT_IN_EXECUTION } from './issue-sessions/follow-ups.ts';
import type { AgentDirectory } from './agent-directory.ts';
import { errorText } from '../errors.ts';
import { failureDelivery } from './issue-sessions/writes.ts';

export interface AgentSelection {
  agent: AgentId;
  model: string | null;
  effort: string | null;
  provider?: ClaudeProvider | null;
}
export type SelectionOverride = Partial<AgentSelection>;

/** Switching provider/model never inherits an incompatible value from the previous selection. */
export function executionSelection(planning: AgentSelection, override: SelectionOverride): AgentSelection {
  const changedAgent = override.agent !== undefined && override.agent !== planning.agent;
  const changedModel = override.model !== undefined && override.model !== planning.model;
  const agent = override.agent ?? planning.agent;
  const provider =
    agent === 'claude' ? (override.provider ?? (changedAgent ? null : planning.provider) ?? 'subscription') : null;
  const changedProvider = provider !== (planning.agent === 'claude' ? (planning.provider ?? 'subscription') : null);
  return {
    agent,
    provider,
    model: override.model === undefined ? (changedAgent ? null : planning.model) : override.model,
    effort:
      override.effort === undefined
        ? changedAgent || changedModel || changedProvider
          ? null
          : planning.effort
        : override.effort,
  };
}

/** The built-in default alone adapts to the device's effort list. Explicit choices stay strict. */
function builtInEffort(entry: Awaited<ReturnType<AgentDirectory['list']>>['agents'][number] | undefined, model: string | null): string | null {
  const efforts = entry?.inspection?.models.find(item => item.id === model)?.efforts ?? [];
  return efforts.includes('xhigh') ? 'xhigh' : efforts.at(-1) ?? null;
}

/**
 * A check that got no answer (timed out, or failed on the device) is not a "no": the last answer decides (KI-119).
 * privacy_pending / privacy_denied are answers: the Agent does not start until someone acts on the device.
 */
const UNANSWERED = new Set(['command_timeout', 'agent_timeout', 'internal_error']);

/**
 * A check that got no answer, with no last answer to fall back on, refuses the start before anything
 * goes out. A code that reads as a delivery whose outcome is unknown (command_timeout,
 * dispatcher_disconnected: issue-sessions/writes.ts failureDelivery) would have the user wait for an answer
 * that cannot come; the refusal says so with a code of its own, the raw text in detail (KI-122).
 */
function refusedUnanswered(error: ProtocolError): ProtocolError {
  if (failureDelivery(error) !== 'unknown') return error;
  return { code: 'agent_check_unanswered', message: '检查设备上的 Agent 时没有得到答复，什么都没有发出去', detail: errorText(error) };
}

/** The device's entry for the agent a start uses: only that agent is checked. */
async function entryOf(
  directory: AgentDirectory,
  deviceId: string,
  projectId: string,
  agent: AgentId,
  provider?: ClaudeProvider | null,
  userId?: string,
) {
  const entry = (await directory.list(deviceId, false, projectId, agent, { provider, userId })).agents.find(
    (entry) => entry.agent === agent,
  );
  const last =
    provider !== 'api' && entry?.error && UNANSWERED.has(entry.error.code)
      ? directory.lastAnswer(deviceId, agent)
      : undefined;
  return entry && last ? { ...entry, inspection: last, stale: false } : entry;
}

export async function deviceDefaultSelection(directory: AgentDirectory, deviceId: string, projectId: string, selection: AgentSelection): Promise<AgentSelection> {
  if (selection !== BUILT_IN_EXECUTION) return selection;
  return { ...selection, effort: builtInEffort(await entryOf(directory, deviceId, projectId, selection.agent), selection.model) };
}

type Resolution = { selection: AgentSelection; error?: never } | { error: ProtocolError; selection?: never };
export async function resolveSelection(
  directory: AgentDirectory,
  deviceId: string,
  projectId: string,
  selection: AgentSelection,
  planMode: boolean,
  snapshot = false,
  userId?: string,
): Promise<Resolution> {
  const entry = await entryOf(directory, deviceId, projectId, selection.agent, selection.provider, userId);
  const fail = (code: string, message: string): Resolution => ({ error: { code, message } });
  if (!entry) return fail('agent_not_found', '所选 Agent 没有安装或不受支持');
  if (entry.stale) return {error:entry.error ? refusedUnanswered(entry.error) : {code:'capability_unavailable',message:'能力目录已过期，请刷新后重试'}};
  const inspection = entry.inspection;
  if (!inspection) return fail('capability_unavailable', '无法读取设备能力目录');
  if (
    selection.agent === 'agy' &&
    (!inspection.error || ['agent_not_found', 'agent_not_authenticated'].includes(inspection.error.code))
  ) {
    if (!inspection.installed)
      return fail('agent_not_found', '设备上未安装 Antigravity。安装后请在终端运行 agy login。');
    if (!inspection.authenticated)
      return fail('agent_not_authenticated', 'Antigravity 未登录。请在设备的终端运行 agy login。');
  }
  if (inspection.error) return {error:inspection.error};
  if (!inspection.installed) return fail('agent_not_found', '设备上未安装所选 Agent');
  if (!inspection.authenticated) return fail('agent_not_authenticated', '请先在设备上登录所选 Agent');
  if (planMode && !entry.capabilities.planMode) return fail('capability_unavailable', '所选 Agent 不支持规划模式');
  // Historical snapshots with unknown settings must remain unknown on retry/resume.
  if (snapshot && !selection.model) return {selection};
  const model = inspection.models.find(model => model.id === selection.model);
  if (!model) return fail('model_unavailable', selection.model ? `模型不可用：${selection.model}` : '请选择明确的模型');
  const effort = snapshot ? selection.effort : selection.effort ?? model.defaultEffort ?? null;
  if (effort && !model.efforts.includes(effort)) return fail('effort_unsupported', `模型 ${model.id} 不支持 effort：${effort}`);
  if (!snapshot && model.efforts.length && !effort) return fail('effort_unsupported', '无法确定默认 effort，请明确选择');
  return {selection:{...selection,model:model.id,effort}};
}
