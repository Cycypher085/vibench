import type { AgentEntry, ClaudeProvider } from '@vibench/http';
import type { AgentId, ProtocolError } from '@vibench/protocol';
import { BUILT_IN_EXECUTION } from './issue-sessions/follow-ups.ts';
import { canBeUsed, canGoBy, UNANSWERED, type AgentCheck, type AgentDirectory } from './agent-directory.ts';
import { latestModel } from './latest-model.ts';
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

/**
 * The model a selection names among the device's: by its id, else, for a name without a version, the newest of that
 * name (latestModel). The only place a name becomes a model: what is kept is the name, and the session has the model.
 */
function modelOf<M extends { id: string; efforts: string[] }>(selection: AgentSelection, models: readonly M[]) {
  const { agent, model: name } = selection;
  if (!name) return undefined;
  return models.find(({ id }) => id === name) ?? latestModel(agent, name, models);
}

/**
 * The built-in default alone adapts to the model's efforts: its highest without xhigh, none without any. It is told by
 * its value, so a draft that follows it adapts too. Explicit choices stay strict.
 */
function adaptedEffort({ agent, model, effort }: AgentSelection, efforts: string[]): string | null | undefined {
  const builtIn = BUILT_IN_EXECUTION;
  if (agent !== builtIn.agent || model !== builtIn.model || effort !== builtIn.effort) return undefined;
  return efforts.includes('xhigh') ? 'xhigh' : (efforts.at(-1) ?? null);
}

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

interface Place {
  directory: AgentDirectory;
  deviceId: string;
  projectId: string;
  userId?: string;
}

/** The device's entry for the agent a start uses: only that agent is checked. */
async function entryOf(place: Place, { agent, provider }: AgentSelection, check: AgentCheck) {
  const { directory, deviceId, projectId, userId } = place;
  const entry = (await directory.list(deviceId, check, projectId, agent, { provider, userId })).agents.find(
    (entry) => entry.agent === agent,
  );
  const last =
    provider !== 'api' && entry?.error && UNANSWERED.has(entry.error.code)
      ? directory.lastAnswer(deviceId, agent)
      : undefined;
  return entry && last ? { ...entry, inspection: last, stale: false } : entry;
}

/**
 * The entry a start goes by. An older "yes" of the device, or one that may be short of models, is enough to start on
 * and not to refuse on: where it does not have what is asked for, the device is waited for.
 */
async function entryWith(place: Place, selection: AgentSelection, has: (entry: AgentEntry) => boolean) {
  const { directory, deviceId, userId } = place;
  const known = await entryOf(place, selection, 'known');
  if (!known || !canBeUsed(known) || has(known) || !directory.mayHaveMore(deviceId, known, userId)) return known;
  return entryOf(place, selection, 'live');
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
  const decide = (entry?: AgentEntry) => resolveOn(entry, selection, planMode, snapshot);
  return decide(await entryWith({ directory, deviceId, projectId, userId }, selection, (known) => !decide(known).error));
}

function resolveOn(entry: AgentEntry | undefined, selection: AgentSelection, planMode: boolean, snapshot: boolean): Resolution {
  const fail = (code: string, message: string): Resolution => ({ error: { code, message } });
  if (!entry) return fail('agent_not_found', '所选 Agent 没有安装或不受支持');
  if (!canGoBy(entry)) return {error:entry.error ? refusedUnanswered(entry.error) : {code:'capability_unavailable',message:'能力目录已过期，请刷新后重试'}};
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
  const model = modelOf(selection, inspection.models);
  if (!model) return fail('model_unavailable', selection.model ? `模型不可用：${selection.model}` : '请选择明确的模型');
  const adapted = adaptedEffort(selection, model.efforts);
  const effort =
    adapted !== undefined ? adapted : snapshot ? selection.effort : (selection.effort ?? model.defaultEffort ?? null);
  if (effort && !model.efforts.includes(effort)) return fail('effort_unsupported', `模型 ${model.id} 不支持 effort：${effort}`);
  if (!snapshot && model.efforts.length && !effort) return fail('effort_unsupported', '无法确定默认 effort，请明确选择');
  return {selection:{...selection,model:model.id,effort}};
}

/**
 * For a session that opens though its check was refused (a follow-up): the selection by the models the device last
 * answered with. Without any answer it goes as it is: claude knows opus and sonnet itself.
 */
export function lastKnownSelection(
  directory: AgentDirectory,
  deviceId: string,
  userId: string,
  selection: AgentSelection,
): AgentSelection {
  const known = directory.agentCatalog(deviceId, userId, selection.provider)[selection.agent];
  if (!known) return selection;
  const model = modelOf(
    selection,
    Object.entries(known).map(([id, efforts]) => ({ id, efforts: [...efforts] })),
  );
  if (!model) return selection;
  const adapted = adaptedEffort(selection, model.efforts);
  return { ...selection, model: model.id, ...(adapted !== undefined && { effort: adapted }) };
}
