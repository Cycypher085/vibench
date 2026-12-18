import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useInterfacePaths } from '@/app/interface.ts';
import { api, sync } from '@/app/runtime.ts';
import { ApiFault, CautionBox } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import type { Device } from '@/lib/api/types.ts';
import { removalBlock } from '@/lib/devices.ts';
import { Section } from './device-parts.tsx';

/**
 * 移除设备 (PRD 移除设备, A17): what removing does, a warning when sessions still run on it, and
 * why a master cannot be removed. A removed device's sessions stay readable.
 */
export function RemoveDevice({ device }: { device: Device }) {
  const [open, setOpen] = useState(false);
  const blocked = removalBlock(device);
  return (
    <Section title="移除设备">
      <div className="space-y-3 rounded-lg border border-panel-edge bg-card p-4">
        <p className="text-[0.8125rem] leading-relaxed text-muted-foreground">
          移除后这台设备的凭据作废，它不能再连上 Server；它对主设备的授权一并撤销。它的历史会话仍然可以查看。
        </p>
        {blocked && <p className="text-[0.8125rem] leading-relaxed font-semibold">{blocked}</p>}
        <Button type="button" variant="secondary" disabled={blocked !== null} onClick={() => setOpen(true)}>
          移除设备
        </Button>
      </div>
      {open && <RemoveSheet device={device} onClose={() => setOpen(false)} />}
    </Section>
  );
}

function RemoveSheet({ device, onClose }: { device: Device; onClose: () => void }) {
  const navigate = useNavigate();
  const here = useInterfacePaths();
  const remove = useMutation({
    mutationFn: () => api.removeDevice(device.id),
    retry: false,
    onSuccess: async () => {
      sync.storeDevice({ ...device, removed: true, online: false });
      await navigate(here.devices(), { replace: true });
    },
  });
  return (
    <Sheet open onOpenChange={(open) => !open && !remove.isPending && onClose()}>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>移除 {device.name}？</SheetTitle>
        </SheetHeader>
        <div className="space-y-4 overflow-y-auto px-4 pb-4">
          <SheetDescription className="text-[0.8125rem] leading-relaxed text-muted-foreground">
            凭据立即作废，这台设备不能再连上
            Server。它对主设备的授权一并撤销；主设备离线时，等它上线后再撤销。历史会话仍然可以查看。
          </SheetDescription>
          {device.runningSessions > 0 && (
            <CautionBox>
              <p className="font-semibold">这台设备上有 {device.runningSessions} 个正在运行的会话。</p>
              <p>移除后这些会话不再上报，设备上的 Agent 不会因此停止。</p>
            </CautionBox>
          )}
          {remove.error && <ApiFault error={remove.error} title="没有移除" />}
          <div className="grid grid-cols-[1fr_1.4fr] gap-2">
            <Button type="button" variant="secondary" size="lg" disabled={remove.isPending} onClick={onClose}>
              取消
            </Button>
            <Button
              type="button"
              variant="default"
              size="lg"
              disabled={remove.isPending}
              onClick={() => remove.mutate()}
            >
              {remove.isPending ? '移除中…' : '确认移除'}
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
