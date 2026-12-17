import type { AgentEntry } from '@/lib/api/types.ts';
import { providerOf } from '@/lib/claude-provider.ts';
import { apiReadiness } from './claude-api.ts';
import type { Stage } from './stage.ts';

/** The same directory serves the picker and the Coordinator's role checks. */
export function directoryEntries(stage: Stage, deviceId: string): AgentEntry[] {
  const entries = [...(stage.world.directories?.[deviceId] ?? stage.world.agents)];
  const subscription = entries.find((entry) => entry.agent === 'claude' && providerOf(entry) === 'subscription');
  if (subscription && !entries.some((entry) => providerOf(entry) === 'api')) {
    entries.push({
      ...subscription,
      provider: 'api',
      inspection: subscription.inspection && {
        ...subscription.inspection,
        authenticated: subscription.inspection.installed,
        error: undefined,
      },
    });
  }
  const device = stage.world.devices.find((device) => device.id === deviceId);
  return entries.map((entry) => {
    const provider = providerOf(entry) ?? null;
    const guard = entry.agent === 'claude' ? device?.claudeGuard : undefined;
    if (guard && guard.state !== 'clear') {
      const error = { code: 'claude_halted', message: 'Claude 已暂停，等待保护解除后手动恢复', detail: guard.reason };
      return { ...entry, provider, stale: true, error };
    }
    const unavailable = provider === 'api' ? apiReadiness(stage, deviceId) : undefined;
    if (unavailable) {
      return { ...entry, provider, inspection: null, checkedAt: null, stale: true, error: unavailable };
    }
    const error = device?.online ? entry.error : { code: 'dispatcher_offline', message: 'Dispatcher 不在线' };
    return { ...entry, provider, stale: Boolean(entry.stale || error), error };
  });
}
