import { useMutation } from '@tanstack/react-query';
import { disconnectHere, hosted } from '@/app/runtime.ts';
import { ApiFault, CautionBox } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';

/**
 * 断开这台主机 on the hosted page (kb/plans/2026-10-29-hosted-pwa-relay/index.md PRD 功能 5; runtime's
 * disconnectHere): what it clears, the Mac's login of this device ended with it when the Mac can hear
 * (security review 10), and that the Mac may be offline, its login then valid until it expires. Once done the connection is
 * unpaired and the page becomes 连接你的 Mac (ConnectionGate), the sheet going with the app; a clearing
 * IndexedDB refused shows the connection's own page (断开没有完成). Never red: nothing on the Mac goes.
 */
export function DisconnectSheet({
  onClose,
  disconnect: run = disconnectHere,
}: {
  onClose: () => void;
  /** The whole disconnect; ConnectionGate hands down its own. */
  disconnect?: () => Promise<unknown>;
}) {
  const hostName = hosted.connection?.state.hostName ?? '这台主机';
  const disconnect = useMutation({ mutationFn: run, retry: false });
  return (
    <Sheet open onOpenChange={(open) => !open && !disconnect.isPending && onClose()}>
      <SheetContent>
        <SheetHeader>
          <SheetTitle className="min-w-0 break-words">断开「{hostName}」？</SheetTitle>
        </SheetHeader>
        <div className="space-y-4 overflow-y-auto px-4 pb-4">
          <SheetDescription className="text-[0.8125rem] leading-relaxed text-muted-foreground">
            这台设备上的配对资料、登录、缓存的数据和没发出的草稿全部清除，这个浏览器里开着的其他标签页一起断开；Mac 在线时，它上面这台设备的登录一并结束；这台设备不再收到这台主机的通知。之后回到「连接你的
            Mac」，要再用得在 Mac 上生成新的配对链接。
          </SheetDescription>
          <CautionBox>
            Mac 不在线时也能断开：这里照样全部清掉，但 Mac 上这台设备的登录仍有效，要到期才失效；通知记录等它上线后才能清理，在那之前它发来的通知只说「来自之前的主机」，不带内容。Mac 上的数据不受影响。
          </CautionBox>
          {disconnect.error && <ApiFault error={disconnect.error} title="没有断开" />}
          <div className="grid grid-cols-[1fr_1.4fr] gap-2">
            <Button type="button" variant="secondary" size="lg" disabled={disconnect.isPending} onClick={onClose}>
              取消
            </Button>
            <Button type="button" size="lg" disabled={disconnect.isPending} onClick={() => disconnect.mutate()}>
              {disconnect.isPending ? '断开中…' : '确认断开'}
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
