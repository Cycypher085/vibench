import { Link } from 'react-router';
import { useInterfacePaths } from '@/app/interface.ts';
import { useClaudeApiCredentials, useDevices } from '@/app/queries.ts';
import { useNow } from '@/features/workbench/use-now.ts';
import { claudeApiAvailable, subscriptionLimit } from '@/lib/claude-provider.ts';
import { quotaView } from '@/lib/devices.ts';
import { resetWhen } from '@/lib/home.ts';
import { SIGNAL_BOX_AGENTS } from '@/lib/device-error.ts';

export function useProviderStatus(deviceId?: string) {
  const credentials = useClaudeApiCredentials();
  const devices = useDevices();
  const now = useNow();
  const agents = devices.data?.find((device) => device.id === deviceId)?.agents;
  const claude = agents?.find((agent) => agent.agent === 'claude');
  const agy = agents?.find((agent) => agent.agent === 'agy' && agent.authenticated);
  return {
    gemini: agy && quotaView(agy, now),
    apiAvailable: claudeApiAvailable(credentials.data),
    apiBalanceLow: Boolean(credentials.data?.balanceLowAt),
    apiNeedsKey: Boolean(credentials.data && !claudeApiAvailable(credentials.data)),
    apiUnreadable: credentials.data?.unreadable,
    subscriptionLimit: subscriptionLimit(claude, now),
  };
}

export function GeminiQuota({ status }: { status: ReturnType<typeof useProviderStatus> }) {
  const now = new Date(useNow());
  const view = status.gemini;
  if (!view?.windows.length) return null;
  return (
    <div className="space-y-1 text-xs text-muted-foreground">
      {view.offline && <p>设备离线，以下为最近一次已知额度</p>}
      {view.windows.map((w) => (
        <p key={w.key}>
          Gemini · {w.label}
          {w.left !== null ? '剩余 ' + w.left + '%' : ''}
          {w.note && ' · ' + w.note}
          {w.resetsAt && w.left !== null && ' · ' + resetWhen(w.resetsAt, now) + ' 重置'}
        </p>
      ))}
    </div>
  );
}

export function ProviderStatus({
  status,
  showMissing,
  providerLocked = false,
}: {
  status: ReturnType<typeof useProviderStatus>;
  showMissing: boolean;
  /** The Provider is not chosen here: only the limit on the plan in use is said. */
  providerLocked?: boolean;
}) {
  const links = useInterfacePaths();
  return (
    <div className="space-y-1 text-[0.8125rem] text-caution-ink">
      {status.subscriptionLimit && (
        <p>
          {providerLocked ? 'Claude' : 'Claude 订阅'} · {status.subscriptionLimit}
        </p>
      )}
      {!providerLocked && status.apiBalanceLow && <p>Claude API · 最近余额不足</p>}
      {!providerLocked && showMissing && status.apiNeedsKey && (
        <p>
          Claude API · {status.apiUnreadable ? 'API Key 无法读取' : '未配置 API Key'}。请到{' '}
          {'agents' in links ? (
            <Link className="font-semibold underline underline-offset-2" to={links.agents()}>
              Agents 页
            </Link>
          ) : (
            SIGNAL_BOX_AGENTS
          )}
          {status.apiUnreadable ? '替换。' : '配置。'}
        </p>
      )}
    </div>
  );
}
