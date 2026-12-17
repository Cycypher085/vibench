import { cn } from 'cn';
import { Check, Minus, TriangleAlert } from 'lucide-react';
import { Lamp } from '@/components/panel.tsx';
import type { Device, DeviceCheck } from '@/lib/api/types.ts';
import { checksTime, checkStatusText, fixIsCommand, masterCheckTarget, ownCheckTime } from '@/lib/devices.ts';
import { formatWhen } from '@/lib/format.ts';
import { CommandBlock } from './device-parts.tsx';

/**
 * The checklist (PRD 检查清单): each item passed, missing, failed or not applicable, with why, a fix
 * to copy, and when it was checked. Checks against a master name the master and the repository.
 */
export function CheckList({ checks, devices }: { checks: DeviceCheck[]; devices: Device[] | undefined }) {
  if (checks.length === 0) {
    return (
      <p className="rounded-lg border border-dashed border-input p-3 text-sm text-muted-foreground">
        还没有检查结果。设备连上 Server 时会自动检查一遍。
      </p>
    );
  }
  const common = checksTime(checks);
  return (
    <div className="space-y-2">
      {common.checkedAt && (
        <p className="text-xs text-muted-foreground">
          检查于 <When at={common.checkedAt} />
          {common.stale && '（旧结果）'}
          ，时间不同的项单独注明
        </p>
      )}
      <ul className="overflow-hidden rounded-lg border border-panel-edge bg-card">
        {checks.map((check) => (
          <CheckRow key={check.id} check={check} devices={devices} common={common} />
        ))}
      </ul>
    </div>
  );
}

function When({ at }: { at: string }) {
  return (
    <time className="font-mono tabular" dateTime={at}>
      {formatWhen(at)}
    </time>
  );
}

function CheckRow({
  check,
  devices,
  common,
}: {
  check: DeviceCheck;
  devices: Device[] | undefined;
  common: ReturnType<typeof checksTime>;
}) {
  const target = masterCheckTarget(check.id);
  const master = target && (devices?.find((device) => device.id === target.masterId)?.name ?? target.masterId);
  const problem = check.status === 'missing' || check.status === 'fail';
  return (
    <li
      data-check={check.id}
      data-status={check.status}
      className="flex gap-3 border-b border-rule px-3 py-3 last:border-b-0"
    >
      <span className="mt-0.5 grid size-5 shrink-0 place-items-center">
        <StatusMark status={check.status} />
      </span>
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex items-baseline gap-2">
          <span className={cn('min-w-0 flex-1 text-[0.9375rem]', problem && 'font-bold')}>
            {target ? (target.repo === null ? `连通主设备 ${master}` : `读取 ${master} 上的仓库`) : check.title}
          </span>
          <span
            className={cn(
              'shrink-0 text-xs font-bold',
              check.status === 'fail'
                ? 'text-danger-ink'
                : check.status === 'missing'
                  ? 'text-caution-ink'
                  : 'text-muted-foreground',
            )}
          >
            {checkStatusText(check)}
          </span>
        </div>
        {target?.repo && <p className="font-mono text-xs break-all text-muted-foreground">{target.repo}</p>}
        {check.detail &&
          (problem ? (
            // What went wrong, raw and whole; a long output scrolls in its own box.
            <p
              data-check-detail
              className="max-h-40 overflow-auto text-[0.8125rem] leading-relaxed break-words whitespace-pre-wrap text-muted-foreground"
            >
              {check.detail}
            </p>
          ) : (
            // What passed only needs its first line (a version, say), not the tool's whole output.
            <p data-check-detail className="truncate text-[0.8125rem] text-muted-foreground" title={check.detail}>
              {check.detail.split('\n', 1)[0]}
            </p>
          ))}
        {check.fix &&
          (fixIsCommand(check.fix) ? (
            <CommandBlock command={check.fix} label={`${check.title}的处理办法`} />
          ) : (
            <p className="text-[0.8125rem] leading-relaxed break-words whitespace-pre-wrap">
              <span className="font-bold">处理办法：</span>
              {check.fix}
            </p>
          ))}
        {ownCheckTime(check, common) && (
          <p className="text-xs text-muted-foreground">
            {check.checkedAt ? (
              <>
                检查于 <When at={check.checkedAt} />
                {check.stale && '（旧结果）'}
              </>
            ) : (
              '还没检查过'
            )}
          </p>
        )}
      </div>
    </li>
  );
}

/** A failed check is a fault and gets the red lamp; the rest are marks, not lamps. */
function StatusMark({ status }: { status: DeviceCheck['status'] }) {
  if (status === 'pass') return <Check aria-label="通过" className="size-4" />;
  if (status === 'fail') return <Lamp tone="fault" size="sm" label="失败" />;
  if (status === 'missing') return <TriangleAlert aria-label="缺失" className="size-4 text-caution-ink" />;
  return <Minus aria-label="不适用" className="size-4 text-muted-foreground" />;
}
