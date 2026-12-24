import { useMutation, useQuery } from '@tanstack/react-query';
import { type FormEvent, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { useInterfacePaths } from '@/app/interface.ts';
import { api } from '@/app/runtime.ts';
import { ApiFault, Lamp } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { NotVerified, usePasskeyVerification } from '@/features/account/PasskeyVerifySheet.tsx';
import { ApiError } from '@/lib/api/client.ts';
import type { PairingCode } from '@/lib/api/types.ts';
import { pairedDevice, pairingRemaining } from '@/lib/devices.ts';
import { queryKeys } from '@/lib/query-keys.ts';
import { PasskeyVerificationDeclined, withPasskeyVerification } from '@/lib/passkey-verification.ts';
import { CommandBlock, useTick } from './device-parts.tsx';

/** How often the codes' status and the list are read while waiting for the new device. */
const WAIT_POLL_MS = 5000;
/** How long 已连接 stays before the page moves on to the new device. */
const CONNECTED_PAUSE_MS = 1200;

interface Pairing {
  /** Every code made in this sheet, the newest last (the one shown): a machine may still use an older one. */
  codes: PairingCode[];
  name: string | undefined;
}

/**
 * 添加设备: an optional name, then the command to paste on the new machine with its one-time code, the
 * time left, and a new code on request. The code's status says which device used it; once that one
 * is online it says 已连接 and opens it.
 */
export function AddDeviceSheet({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState('');
  const [pairing, setPairing] = useState<Pairing>();
  // A code lets a new machine get Dispatcher credentials: a passkey login proves its user first (security review B-O1).
  const verification = usePasskeyVerification('生成安装命令');
  const create = useMutation({
    mutationFn: (given: string | undefined) => withPasskeyVerification(() => api.createPairing(given), verification.confirm),
    retry: false,
    onSuccess: (code, given) => {
      // A new code keeps the old ones: a machine that used one of them is still the new device.
      setPairing((held) => ({ codes: [...(held?.codes ?? []), code], name: given }));
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (create.isPending) return;
    // The name as written; empty means the new machine's host name.
    create.mutate(name === '' ? undefined : name);
  }

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>添加设备</SheetTitle>
          <Button type="button" variant="ghost" size="sm" onClick={onClose}>
            关闭
          </Button>
        </SheetHeader>
        <div className="space-y-4 overflow-y-auto px-4 pb-4">
          {!pairing ? (
            <form onSubmit={submit} className="space-y-4">
              <SheetDescription className="text-[0.8125rem] leading-relaxed text-muted-foreground">
                生成一条安装命令，在新设备的终端里执行。它会下载
                Dispatcher、写好配置、换取这台设备自己的凭据、设为开机后台运行，然后连上 Server。
                支持 Mac（macOS 15 起）和 Linux。Intel 芯片的 Mac 和 Linux 目前是试用。
              </SheetDescription>
              <div className="space-y-1.5">
                <Label htmlFor="device-name">显示名</Label>
                <Input
                  id="device-name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="可不填，默认用对方的主机名"
                  autoComplete="off"
                />
              </div>
              {create.error && <PairingFault error={create.error} />}
              <Button type="submit" size="lg" className="w-full" disabled={create.isPending}>
                {create.isPending ? '生成中…' : '生成安装命令'}
              </Button>
            </form>
          ) : (
            <PairingView
              pairing={pairing}
              regenerating={create.isPending}
              error={create.error}
              onRegenerate={() => create.mutate(pairing.name)}
            />
          )}
        </div>
        {verification.sheet}
      </SheetContent>
    </Sheet>
  );
}

function PairingFault({ error }: { error: unknown }) {
  if (error instanceof PasskeyVerificationDeclined) return <NotVerified what="没有生成安装命令" />;
  if (error instanceof ApiError && error.code === 'public_url_missing') {
    return (
      <ApiFault error={error} title="还不能添加设备">
        <p className="w-full text-[0.8125rem] leading-relaxed">
          新设备要通过一个地址访问 Server。在 Server 上配置 VIBENCH_PUBLIC_URL（设备能访问到的 Server 地址），重启
          Server 后再试。
        </p>
      </ApiFault>
    );
  }
  return <ApiFault error={error} title="没有生成安装命令" />;
}

function PairingView({
  pairing,
  regenerating,
  error,
  onRegenerate,
}: {
  pairing: Pairing;
  regenerating: boolean;
  error: unknown;
  onRegenerate: () => void;
}) {
  const navigate = useNavigate();
  const here = useInterfacePaths();
  const now = useTick(1000);
  const shown = pairing.codes.at(-1)!;
  const remaining = pairingRemaining(shown.expiresAt, now);
  // A second reader of the list, polling while the dialog waits; pushes update it too.
  const list = useQuery({ queryKey: queryKeys.devices, queryFn: api.listDevices, refetchInterval: WAIT_POLL_MS });
  // Which device used a code is the server's to say; it is read again whenever the list changes,
  // which is when a new device shows up or comes online.
  const ids = pairing.codes.map((code) => code.id);
  const statuses = useQuery({
    queryKey: queryKeys.pairings(ids),
    queryFn: () => Promise.all(ids.map((id) => api.getPairing(id))),
    refetchInterval: WAIT_POLL_MS,
  });
  const { refetch } = statuses;
  useEffect(() => {
    void refetch();
  }, [list.dataUpdatedAt, refetch]);
  const found = pairedDevice(statuses.data ?? [], list.data ?? []);
  const connected = list.data?.find((device) => device.id === found.connected);

  useEffect(() => {
    if (!found.connected) return;
    const timer = setTimeout(() => void navigate(here.device(found.connected!)), CONNECTED_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [found.connected, navigate, here]);

  return (
    <div className="space-y-4">
      <SheetDescription className="text-[0.8125rem] leading-relaxed text-muted-foreground">
        在新设备的终端里粘贴执行这条命令。Linux 上请用普通用户登录后执行，不要用 root。中途失败可以重跑同一条命令，已经配对过的设备不会重复登记。
      </SheetDescription>
      <CommandBlock command={shown.installCommand} label="安装命令" />
      <div className="flex items-center justify-between gap-3 text-sm">
        <span>
          配对码 <span className="font-mono font-bold tabular">{shown.code}</span>
        </span>
        {remaining ? (
          <span className="text-muted-foreground">
            剩余 <span className="font-mono tabular">{remaining}</span>
          </span>
        ) : (
          <span className="font-semibold text-caution-ink">已过期</span>
        )}
      </div>
      <p className="text-[0.8125rem] leading-relaxed text-muted-foreground">
        配对码只能用一次，15 分钟内有效。过期或用过之后，命令会失败并说明原因，在这里重新生成即可。
      </p>
      <div
        role="status"
        className="flex items-center gap-2 rounded-md border border-panel-edge bg-desk px-3 py-2.5 text-sm"
      >
        {connected ? (
          <>
            <Lamp tone="done" />
            <span className="font-bold">已连接</span>
            <span className="truncate text-muted-foreground">{connected.name}，正在打开它的详情…</span>
          </>
        ) : found.paired ? (
          <>
            <Lamp tone="off" />
            <span>已配对，等它连上 Server…</span>
          </>
        ) : (
          <>
            <Lamp tone="off" />
            <span>{remaining ? '等新设备连上…' : '配对码已过期，重新生成后再执行'}</span>
          </>
        )}
      </div>
      {Boolean(error) && <PairingFault error={error} />}
      <Button
        type="button"
        size="lg"
        variant={remaining ? 'secondary' : 'default'}
        className="w-full"
        disabled={regenerating || Boolean(connected)}
        onClick={onRegenerate}
      >
        {regenerating ? '生成中…' : '重新生成'}
      </Button>
    </div>
  );
}
