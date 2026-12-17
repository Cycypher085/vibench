import { useLocation, useSearchParams } from 'react-router';
import { useDevices, useHerdr } from '@/app/queries.ts';
import { TopBar } from '@/components/panel.tsx';
import { CautionBox } from '@/components/signals.tsx';
import { SESSION_BESIDE, useMediaQuery } from '@/components/use-media-query.ts';
import { AgentList } from '@/features/herdr/AgentList.tsx';
import { AgentDetail } from '@/features/herdr/AgentDetail.tsx';
import { HerdrLoading } from '@/features/herdr/HerdrLoading.tsx';
import { findAgent } from '@/features/herdr/group.ts';
export function HerdrPage() {
  const beside = useMediaQuery(SESSION_BESIDE);
  const [query] = useSearchParams();
  const { state } = useLocation();
  const herdr = useHerdr();
  const devices = useDevices();
  const device = query.get('device');
  const pane = query.get('pane');
  const selection = device && pane ? { device, pane } : undefined;
  const available = herdr.data ?? [];
  const row = selection ? findAgent(available, selection.device, selection.pane) : undefined;
  const noHerdr = devices.data && !devices.data.some(device => device.herdr !== null);
  return <div className="flex h-[calc(100dvh-var(--top-banners-height,0px))] flex-col overflow-hidden">
    <TopBar crumbs={[{ label: 'herdr' }]} full />
    {(state as { exited?: boolean } | null)?.exited && <div role="status" className="px-4 pt-3"><CautionBox>这个 Agent 已经退出</CautionBox></div>}
    {!herdr.data && !noHerdr ? <HerdrLoading error={herdr.error ?? devices.error} retry={() => { void devices.refetch(); void herdr.refetch(); }} /> : <div className="flex min-h-0 flex-1">
      <div aria-label="herdr Agent 列表" role="region" className="min-w-0 flex-1 overflow-y-auto lg:w-[26rem] lg:max-w-[42%] lg:flex-none lg:border-r lg:border-panel-edge"><AgentList devices={available} beside={beside} selection={selection} /></div>
      {beside && <div className="min-h-0 min-w-0 flex-1 overflow-hidden"><AgentDetail row={row} device={available.find(item => item.deviceId === device)} selected={!!selection} /></div>}
    </div>}
    {herdr.error && herdr.data && <HerdrLoading error={herdr.error} retry={() => void herdr.refetch()} />}
  </div>;
}
