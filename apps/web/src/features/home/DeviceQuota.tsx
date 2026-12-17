import { cn } from 'cn';
import { Plus } from 'lucide-react';
import { Link } from 'react-router';
import { v1 } from '@/app/paths.ts';
import { useClaudeApiCredentials } from '@/app/queries.ts';
import { Lamp, Plate } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
import { ReadinessPlate } from '@/features/devices/device-parts.tsx';
import { QuotaBars } from '@/features/devices/QuotaBars.tsx';
import type { Device } from '@/lib/api/types.ts';
import { formatWhen } from '@/lib/format.ts';
import { quotaAgents } from '@/lib/devices.ts';
import { deviceRole } from '@/lib/home.ts';
import { EmptyBox, HEADING_LINK, HomeBlock } from './parts.tsx';

/**
 * 设备与额度 in the right column: a card a device, which opens the device's page. Its lamp, name,
 * master or sub-device (`deviceRole`: neither before any project) and, at the right, its readiness
 * as the devices page says it (离线, faint, when it is offline); then each agent signed in with its
 * windows, a bar each, said as the devices page says them. No device yet: the way to add one.
 */
export function DevicesBlock({ devices, now }: { devices: Device[]; now: number }) {
  return (
    <HomeBlock
      title="设备与额度"
      action={
        <Link to={v1.devices()} className={HEADING_LINK}>
          管理
        </Link>
      }
    >
      {devices.length === 0 ? (
        <EmptyBox
          action={
            <Button asChild variant="secondary" size="sm">
              <Link to={v1.devices()}>
                <Plus />
                添加设备
              </Link>
            </Button>
          }
        >
          还没有设备
        </EmptyBox>
      ) : (
        <ul className="space-y-2.5">
          {devices.map((device) => (
            <li key={device.id}>
              <DeviceQuotaCard device={device} role={deviceRole(device, devices)} now={now} />
            </li>
          ))}
        </ul>
      )}
    </HomeBlock>
  );
}

function DeviceQuotaCard({ device, role, now }: { device: Device; role: string | undefined; now: number }) {
  const credentials = useClaudeApiCredentials().data;
  const today = new Date(now);
  const agents = quotaAgents(device, credentials?.configured);
  return (
    <Link
      to={v1.device(device.id)}
      aria-label={device.name}
      data-device-id={device.id}
      className="block overflow-hidden rounded-lg border border-panel-edge bg-card transition-colors hover:bg-secondary"
    >
      <div className="flex items-center gap-2.5 px-3.5 py-3">
        <Lamp tone={device.online ? 'done' : 'off'} label={device.online ? '在线' : '离线'} />
        <span className="min-w-0 flex-1 truncate font-bold">{device.name}</span>
        {role && <span className="shrink-0 text-xs text-muted-foreground">{role}</span>}
        {device.online ? <ReadinessPlate device={device} /> : <Plate tone="faint">离线</Plate>}
      </div>
      {(agents.length > 0 || !device.online) && (
        <QuotaBars
          device={device}
          now={now}
          credentials={credentials}
          className="border-t border-rule px-3.5 pt-2.5 pb-3"
        >
          {!device.online && device.lastDisconnectedAt && (
            <p className={cn('col-span-full text-xs text-muted-foreground', agents.length > 0 && 'mt-1')}>
              <time className="font-mono tabular" dateTime={device.lastDisconnectedAt}>
                {formatWhen(device.lastDisconnectedAt, today)}
              </time>{' '}
              断开
            </p>
          )}
        </QuotaBars>
      )}
    </Link>
  );
}
