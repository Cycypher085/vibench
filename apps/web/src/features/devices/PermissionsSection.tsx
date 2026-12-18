import '../coordinator/coordinator.css';
import '../setup-guide/setup-guide.css';
import { useDevicePermissions } from '@/app/queries.ts';
import { usePhone } from '@/features/coordinator/CoordinatorFrame.tsx';
import type { DeviceDetail } from '@/lib/api/types.ts';
import { formatWhen } from '@/lib/format.ts';
import { PERMISSIONS_TAIL_NOTICE } from '@/lib/permissions.ts';
import { PermissionPanel } from './PermissionRows.tsx';
import { Section } from './device-parts.tsx';

/**
 * The "系统授权" section on the device detail page: shares the exact same PermissionPanel and
 * useDevicePermissions hook as 设置向导 step 1 (kb/plans/2026-12-17-onboarding/permissions.md).
 */
export function PermissionsSection({ device }: { device: DeviceDetail }) {
  const phone = usePhone();
  const permissions = useDevicePermissions(device.id, device.online);
  const report = permissions.report ?? device.permissions;

  return (
    <Section title="系统授权">
      <div className="space-y-2 text-[0.8125rem] text-muted-foreground">
        {report ? (
          <p>
            授权记在「{report.holder.name || 'Vibench'}」名下
            {report.checkedAt && (
              <>
                ，检查于{' '}
                <time className="font-mono text-xs tabular" dateTime={report.checkedAt}>
                  {formatWhen(report.checkedAt)}
                </time>
              </>
            )}
            {report.stale && '（结果可能已过期）'}
            。
          </p>
        ) : (
          <p>{device.online ? '还没有查过系统授权。' : '还没有查过系统授权，设备上线后再检查。'}</p>
        )}
        {!device.online && <p>设备离线，上线后才能重新检查或打开授权。</p>}
      </div>
      <div className="rounded-lg border border-panel-edge bg-card p-4">
        <div className={phone ? 'crd sg-embed mobile' : 'crd sg-embed'}>
          <PermissionPanel
            device={device.name}
            report={report}
            asks={permissions.asks}
            disabled={!device.online}
            quiet
            checking={permissions.checking}
            checkError={permissions.checkError}
            onOpen={permissions.onOpen}
            onCheck={permissions.onCheck}
            onSettle={permissions.onSettle}
          />
          <p className="sg-tail">{PERMISSIONS_TAIL_NOTICE}</p>
        </div>
      </div>
    </Section>
  );
}
