import { useEffect, useState } from 'react';
import { Navigate, useLocation, useParams } from 'react-router';
import { v1 } from '@/app/paths.ts';
import { useDevices, useHerdr } from '@/app/queries.ts';
import { TopBar } from '@/components/panel.tsx';
import { SESSION_BESIDE, useMediaQuery } from '@/components/use-media-query.ts';
import { AgentDetail } from '@/features/herdr/AgentDetail.tsx';
import { HerdrLoading } from '@/features/herdr/HerdrLoading.tsx';
import { findAgent } from '@/features/herdr/group.ts';
export function HerdrAgentPage() {
  const { deviceId = '', paneId = '' } = useParams();
  return <SelectedAgent key={`${deviceId}/${paneId}`} deviceId={deviceId} paneId={paneId} />;
}
function SelectedAgent({ deviceId, paneId }: { deviceId: string; paneId: string }) {
  const { search, hash, state } = useLocation();
  const beside = useMediaQuery(SESSION_BESIDE);
  const herdr = useHerdr();
  const devices = useDevices();
  const [seen, setSeen] = useState(false);
  const row = findAgent(herdr.data ?? [], deviceId, paneId);
  const found = !!row;
  useEffect(() => { if (found) setSeen(true); }, [found]);
  const noHerdr = devices.data && !devices.data.some(device => device.herdr !== null);
  const device = herdr.data?.find(device => device.deviceId === deviceId);
  const unavailable = device && (!device.online || device.status?.state === 'unavailable');
  if ((herdr.data || noHerdr) && !row && !seen && !unavailable) return <Navigate to={{ pathname: v1.herdr(), search, hash }} state={{ ...state, exited: true }} replace />;
  if (beside) {
    const query = new URLSearchParams(search);
    query.set('device', deviceId);
    query.set('pane', paneId);
    return <Navigate to={{ pathname: v1.herdr(), search: query.toString(), hash }} state={state} replace />;
  }
  return <div className="flex h-[calc(100dvh-var(--top-banners-height,0px))] flex-col overflow-hidden"><TopBar crumbs={[{ label: 'herdr', to: v1.herdr() }, { label: row?.name ?? 'Agent' }]} />
    <main className="mx-auto min-h-0 w-full max-w-2xl flex-1">{!herdr.data && !noHerdr ? <HerdrLoading error={herdr.error ?? devices.error} retry={() => { void devices.refetch(); void herdr.refetch(); }} /> : <AgentDetail row={row} device={device} selected />}</main>
  </div>;
}
