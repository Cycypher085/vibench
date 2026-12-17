import { useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import { useDevices } from './queries.ts';
import type { Device } from '@/lib/api/types.ts';

/** Each device whose Claude is paused, and one just cleared until dismissed; in the page's TopBanners. */
export function ClaudeGuardBanner() {
  const devices = useDevices();
  const [seen, setSeen] = useState<string[]>([]);
  const blocked = devices.data?.filter(device => device.claudeGuard && device.claudeGuard.state !== 'clear') ?? [];
  const newlyBlocked = blocked.filter(device => !seen.includes(device.id));
  if (newlyBlocked.length) setSeen([...seen, ...newlyBlocked.map(device => device.id)]);
  const shown = devices.data?.filter(device => blocked.includes(device) || seen.includes(device.id)) ?? [];
  return <>
    {shown.map(device => <Protection key={device.id} device={device} onDismiss={() => setSeen(seen.filter(id => id !== device.id))} />)}
  </>;
}

function Protection({ device, onDismiss }: { device: Device; onDismiss: () => void }) {
  const guard = device.claudeGuard!;
  const clear = guard.state === 'clear' && device.online;
  return <section role={clear ? 'status' : 'alert'} aria-label={`${device.name} Claude 保护`} className="border-b border-panel-edge bg-caution-ground px-4 py-3 text-caution-ink">
    <div className="mx-auto flex max-w-screen-2xl items-start gap-3">
      <TriangleAlert className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-semibold">{device.name} · {clear ? '保护已解除，受影响会话需手动恢复' : guard.state === 'stopping' ? '正在停止 Claude' : 'Claude 已暂停'}</p>
        {!clear && <p className="mt-1">等待保护解除后手动恢复。Codex 不受影响。{!device.online && '设备离线，以上为最后已知状态。'}</p>}
        {!clear && <details className="mt-1"><summary className="cursor-pointer underline underline-offset-4">查看暂停原因</summary><pre className="mt-2 max-h-36 overflow-auto whitespace-pre-wrap break-all font-sans">{guard.reason || '内容为空'}</pre></details>}
      </div>
      {clear && <button type="button" onClick={onDismiss} className="min-h-11 shrink-0 px-2 underline underline-offset-4">知道了</button>}
    </div>
  </section>;
}
