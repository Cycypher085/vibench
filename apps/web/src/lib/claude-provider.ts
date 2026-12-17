import type { AgentEntry, AgentSelection, ClaudeApiCredentialsView, ClaudeProvider, DeviceAgent } from './api/types.ts';
import { formatClock } from './format.ts';

type Choice = Pick<AgentSelection, 'agent' | 'provider'>;

export function providerOf(choice: Choice): AgentSelection['provider'] {
  return choice.agent === 'claude' ? (choice.provider ?? 'subscription') : null;
}

export function providerLabel(provider: string | null | undefined): string {
  if (provider === 'subscription') return 'Claude 订阅';
  if (provider === 'api') return 'Claude API';
  return provider ? `Provider：${provider}` : 'Provider 未记录';
}

export function knownProvider(provider: AgentSelection['provider']): ClaudeProvider | null {
  if (provider === 'subscription') return 'subscription';
  return provider === 'api' ? 'api' : null;
}

/** Keep omitted values omitted. Codex selections never send a non-null Provider. */
export function selectionRequest(choice: AgentSelection) {
  const { agent, model, effort, provider } = choice;
  return {
    agent,
    model,
    effort: effort ?? null,
    ...(provider !== undefined && { provider: choice.agent === 'claude' ? knownProvider(provider) : null }),
  };
}

export function directoryEntry(entries: AgentEntry[] | undefined, selection: Choice): AgentEntry | undefined {
  return entries?.find((entry) => entry.agent === selection.agent && providerOf(entry) === providerOf(selection));
}

export const AUTH_MISMATCH = '实际认证来源与所选 Provider 不一致';

export function authSourceLabel(source: string): string {
  switch (source) {
    case 'apiKeyHelper':
      return 'API Key helper';
    case 'ANTHROPIC_API_KEY':
      return '环境变量中的 API Key';
    case '/login managed key':
      return 'Claude 登录';
    case 'oauth':
      return 'Claude OAuth';
    case 'user':
      return '用户配置的 API Key';
    case 'project':
      return '项目配置的 API Key';
    case 'org':
      return '组织配置的 API Key';
    case 'temporary':
      return '临时 API Key';
    case 'none':
      return '未报告 API Key';
    default:
      return '其他认证来源';
  }
}

/** The server decides whether the current Router session's authentication differs. */
export function routerAuthWarning(provider: string, source: string) {
  if (provider === 'subscription')
    return {
      title: 'Coordinator 没有用 Claude 订阅',
      detail: `实际用的是${authSourceLabel(source)}，可能按 API 计费`,
    };
  return {
    title: 'Coordinator 没有用你配置的 API Key',
    detail: source === 'none' ? 'Claude 没有报告用了哪个 API Key' : `实际用的是 ${authSourceLabel(source)}`,
  };
}

export function claudeApiAvailable(credentials: ClaudeApiCredentialsView | undefined): boolean {
  return Boolean(credentials?.configured && !credentials.unreadable);
}

export function subscriptionLimit(agent: DeviceAgent | undefined, now: number): string | null {
  const exhausted = agent?.quota.windows.filter(
    (window) => window.exhausted && (!window.resetsAt || Date.parse(window.resetsAt) > now),
  );
  if (!exhausted?.length) return null;
  const resets = exhausted.flatMap((window) => (window.resetsAt ? [window.resetsAt] : [])).sort();
  const reset = resets.at(-1);
  return reset ? `已达上限 · ${formatClock(reset)} 重置` : '已达上限';
}
