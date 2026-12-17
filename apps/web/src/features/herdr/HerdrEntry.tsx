import { useDevices, useHerdr } from '@/app/queries.ts';
import { groupAgents } from './group.ts';
export function useHerdrEntry() {
  const devices = useDevices();
  const herdr = useHerdr();
  return { visible: devices.data?.some(device => device.herdr !== null) ?? false, count: groupAgents(herdr.data ?? []).blockedCount };
}
export function HerdrCount({ count }: { count: number }) {
  return count > 0 ? <span aria-label={`${count} 个 Agent 在等你`} className="inline-flex min-w-5 items-center justify-center sig-ask rounded-sm border border-s-edge bg-s-ground px-1 text-xs font-bold text-s-ink tabular">{count}</span> : null;
}
