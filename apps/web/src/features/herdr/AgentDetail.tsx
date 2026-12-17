import { lazy, Suspense } from 'react';
import type { HerdrDeviceView } from '@vibench/http';
import { CautionBox } from '@/components/signals.tsx';
import { HERDR_STATUS, kindLabel, unavailableReason } from './labels.ts';
import type { AgentRowView } from './group.ts';

const TerminalPanel = lazy(() => import('./terminal/TerminalPanel.tsx'));

export function AgentDetail({ row, device, selected }: { row?: AgentRowView; device?: HerdrDeviceView; selected: boolean }) {
  if (!row) return <div className="p-5">{!selected ? <p className="text-sm text-muted-foreground">选择一个 Agent 查看详情</p> : <CautionBox>{device && !device.online ? `${device.deviceName} 离线` : device?.status?.state === 'unavailable' ? unavailableReason(device.status.reason) : '这个 Agent 已经退出'}</CautionBox>}</div>;
  return <section aria-label="Agent 详情" className="flex h-full min-h-0 flex-col">
    <div className="shrink-0 space-y-1 px-4 py-3">
      <h2 className="break-words text-[1.0625rem] font-bold">{row.name}</h2>
      <p className="break-words text-[0.8125rem] text-muted-foreground">{kindLabel(row.agent.kind)} · {HERDR_STATUS[row.agent.status]} · {row.device.deviceName} · {row.workspace} / {row.tab}</p>
    </div>
    <Suspense fallback={<p role="status" className="p-4 text-sm text-muted-foreground">正在加载终端…</p>}>
      <TerminalPanel key={`${row.device.deviceId}/${row.agent.paneId}`} device={row.device.deviceId} pane={row.agent.paneId} kind={row.agent.kind} serverStale={row.device.status?.serverStale} />
    </Suspense>
  </section>;
}
