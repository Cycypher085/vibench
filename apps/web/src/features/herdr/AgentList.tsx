import type { HerdrDeviceView } from '@vibench/http';
import { v1 } from '@/app/paths.ts';
import { CautionBox } from '@/components/signals.tsx';
import { useTick } from '@/features/devices/device-parts.tsx';
import { AgentRow } from './AgentRow.tsx';
import { groupAgents, type AgentGroup } from './group.ts';
import { unavailableReason } from './labels.ts';
export function AgentList({ devices, beside, selection }: { devices: HerdrDeviceView[]; beside: boolean; selection?: { device: string; pane: string } }) {
  const now = useTick(30_000);
  const grouped = groupAgents(devices);
  const waiting: AgentGroup = { key: 'waiting', title: '在等你', rows: grouped.waiting };
  return <div className="space-y-5 p-4">
    {devices.map(device => !device.online ? <CautionBox key={device.deviceId}>{device.deviceName} 离线</CautionBox> : device.status?.state === 'unavailable' ? <CautionBox key={device.deviceId}>{device.deviceName} · {unavailableReason(device.status.reason)}</CautionBox> : device.agents.length === 0 ? <p key={device.deviceId} className="rounded-lg border border-dashed border-input px-4 py-5 text-sm text-muted-foreground">{devices.length > 1 && `${device.deviceName} · `}herdr 里还没有 Agent</p> : null)}
    {[...(grouped.blockedCount ? [waiting] : []), ...grouped.groups].map(group => <section key={group.key} aria-label={group.title} className={group.key === 'waiting' ? 'sig-ask rounded-lg border border-s-edge bg-s-ground' : undefined}>
      <h2 className="flex items-center gap-2 px-3 py-2 text-sm font-bold text-muted-foreground">{group.title}<span className="text-xs tabular">{group.rows.length}</span></h2>
      <ul className="overflow-hidden rounded-lg border border-panel-edge bg-card">{group.rows.map(row => <AgentRow key={`${row.device.deviceId}/${row.agent.paneId}`} row={row} now={now} selected={selection?.device === row.device.deviceId && selection.pane === row.agent.paneId} to={beside ? v1.herdr({ device: row.device.deviceId, pane: row.agent.paneId }) : v1.herdrAgent(row.device.deviceId, row.agent.paneId)} />)}</ul>
    </section>)}
    {devices.length === 0 && <p className="py-5 text-sm text-muted-foreground">还没有设备接 herdr</p>}
  </div>;
}
