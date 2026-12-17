import type { AgentEntry, CoordinatorModelChoice, CoordinatorPreferredModel } from './api/types.ts';

export const MISSING_WORDS = '这台设备上没有';

/** Why a model written in a config file is passed over. */
export const PROBLEM_WORDS: Record<NonNullable<CoordinatorPreferredModel['problem']>, string> = {
  unknown_model: MISSING_WORDS,
  ambiguous_model: '名称对应多个模型',
  unsupported_effort: '不支持这个 effort',
  agent_unavailable: 'Agent 不可用',
  catalog_unknown: '未取得模型列表',
  claude_only: '只能用 Claude',
  router_unsupported: '还不能运行 Coordinator',
};

/** The device is known not to have the choice. An Agent not read, not answered or not logged in is unknown. */
export function missing(choice: CoordinatorModelChoice, directory: AgentEntry[] | undefined): boolean {
  const inspection = directory?.find((entry) => entry.agent === choice.agent)?.inspection;
  if (!inspection || inspection.error) return false;
  if (!inspection.installed) return true;
  if (!inspection.authenticated) return false;
  const model = inspection.models.find(({ id }) => id === choice.model);
  return !model || (choice.effort !== null && !model.efforts.includes(choice.effort));
}
