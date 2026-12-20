import { useMutation } from '@tanstack/react-query';
import { KeyRound, QrCode as QrCodeIcon, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { usePasskeys, useRelayStatus } from '@/app/queries.ts';
import { api, hosted, queryClient } from '@/app/runtime.ts';
import { ApiFault, CautionBox, FaultBox, RowsSkeleton } from '@/components/panel.tsx';
import { QrCode } from '@/components/qr-code.tsx';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { CommandBlock, Section, useTick } from '@/features/devices/device-parts.tsx';
import { RelayJoin } from './RelayJoin.tsx';
import { EditableName } from './EditableName.tsx';
import { NotVerified, usePasskeyVerification } from './PasskeyVerifySheet.tsx';
import { OutcomeUnknownError } from '@/lib/api/client.ts';
import type { Passkey, PasskeyLink } from '@/lib/api/types.ts';
import { formatClock, formatWhen } from '@/lib/format.ts';
import { lastUsable, linkMaker, pairingReasonOf, pairingUnavailableText } from '@/lib/pairing/host-status.ts';
import { queryKeys } from '@/lib/query-keys.ts';
import { PasskeyVerificationDeclined, withPasskeyVerification } from '@/lib/passkey-verification.ts';

/**
 * 通行密钥 on the account page (kb/plans/2026-10-29-hosted-pwa-relay/pairing-login.md): the account's passkeys with
 * when each was added and last used, whether it can still log in (one made before the host's relay
 * identity or web address changed cannot), a name to change in place, deleting one (every device
 * using it loses access at once), and 连接新设备: the one-time pairing link, as a QR code and the whole
 * address, when the host's relay status says one can be made. Opened from either entrance, it is the
 * same list and the same link.
 */
export function PasskeySection() {
  const passkeys = usePasskeys();
  return (
    <Section title="通行密钥">
      <p className="text-[0.8125rem] leading-relaxed text-muted-foreground">
        托管网页（在 iPhone 等设备上经中转使用）只能用通行密钥登录。删除一把，所有用它的设备会立刻失去访问权。
      </p>
      {passkeys.isPending ? (
        <RowsSkeleton rows={2} />
      ) : passkeys.error ? (
        <ApiFault error={passkeys.error} title="读不到通行密钥">
          <Button variant="secondary" onClick={() => void passkeys.refetch()}>
            再试一次
          </Button>
        </ApiFault>
      ) : passkeys.data.length === 0 ? (
        <p className="rounded-lg border border-dashed border-input p-3 text-sm leading-relaxed text-muted-foreground">
          还没有通行密钥。新设备用下面「连接新设备」生成的配对链接添加。
        </p>
      ) : (
        <ul aria-label="通行密钥" className="overflow-hidden rounded-lg border border-panel-edge bg-card">
          {passkeys.data.map((passkey) => (
            <PasskeyRow key={passkey.id} passkey={passkey} last={lastUsable(passkeys.data, passkey.id)} />
          ))}
        </ul>
      )}
      <LinkMaker />
    </Section>
  );
}

/** Writes what the server answered into the list, in place. */
function storePasskeys(change: (held: Passkey[]) => Passkey[]): void {
  queryClient.setQueryData<Passkey[]>(queryKeys.passkeys, (held) => held && change(held));
}

function PasskeyRow({ passkey, last }: { passkey: Passkey; last: boolean }) {
  const [removing, setRemoving] = useState(false);
  const rename = useMutation({
    mutationFn: (name: string) => api.renamePasskey(passkey.id, name),
    retry: false,
    onSuccess: (saved) => storePasskeys((held) => held.map((one) => (one.id === saved.id ? saved : one))),
  });
  // The new name while it is saved; the old one again if it was refused.
  const shown = rename.isPending ? rename.variables : passkey.name;
  return (
    <li data-passkey-id={passkey.id} className="border-b border-rule px-3 py-3 last:border-b-0">
      <div className="flex items-start gap-3">
        <KeyRound aria-hidden className="mt-1 size-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1 space-y-0.5">
          <EditableName
            name={shown}
            fieldLabel="通行密钥的名字"
            saving={rename.isPending}
            onSave={(name) => {
              rename.reset();
              rename.mutate(name);
            }}
          />
          {!passkey.usable && (
            <p className="text-[0.8125rem] leading-relaxed font-semibold text-caution-ink">
              不能再用来登录：添加之后这台主机换了中转身份或托管网址。可以删掉它。
            </p>
          )}
          <p className="text-[0.8125rem] leading-relaxed text-muted-foreground">
            添加于 <span className="font-mono tabular">{formatWhen(passkey.createdAt)}</span>
            {' · '}
            {passkey.lastUsedAt ? (
              <>
                最近使用 <span className="font-mono tabular">{formatWhen(passkey.lastUsedAt)}</span>
              </>
            ) : (
              '还没用过'
            )}
          </p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={`删除 ${passkey.name}`}
          title="删除"
          onClick={() => setRemoving(true)}
        >
          <Trash2 />
        </Button>
      </div>
      {rename.isError && (
        <div className="mt-2">
          <ApiFault error={rename.error} title="名字没有改成" />
        </div>
      )}
      {removing && <DeleteSheet passkey={passkey} last={last} onClose={() => setRemoving(false)} />}
    </li>
  );
}

function DeleteSheet({ passkey, last, onClose }: { passkey: Passkey; last: boolean; onClose: () => void }) {
  // A passkey login on the hosted page proves its user again first (security review B-O1).
  const verification = usePasskeyVerification('删除这把通行密钥');
  const remove = useMutation({
    mutationFn: () => withPasskeyVerification(() => api.deletePasskey(passkey.id), verification.confirm),
    retry: false,
    onSuccess: () => storePasskeys((held) => held.filter((one) => one.id !== passkey.id)),
    // Deleting the passkey this device logged in with ends its own tunnel before the answer: read the list again.
    onError: (error) => {
      if (error instanceof OutcomeUnknownError) void queryClient.invalidateQueries({ queryKey: queryKeys.passkeys });
    },
  });
  return (
    <Sheet open onOpenChange={(open) => !open && !remove.isPending && onClose()}>
      <SheetContent>
        <SheetHeader>
          <SheetTitle className="min-w-0 break-words">删除「{passkey.name}」？</SheetTitle>
        </SheetHeader>
        <div className="space-y-4 overflow-y-auto px-4 pb-4">
          <SheetDescription className="text-[0.8125rem] leading-relaxed text-muted-foreground">
            所有使用这把通行密钥的设备都会失去访问权：开着的页面立刻断开，下一次操作回到登录页，用它开启的通知也不再发送。iCloud
            钥匙串会同步通行密钥，它可能同时在 iPhone、iPad 和 Mac 上。
          </SheetDescription>
          {last && <CautionBox>这是最后一把能用的通行密钥。删除后只能在 Mac 上重新生成配对链接。</CautionBox>}
          {remove.error instanceof PasskeyVerificationDeclined ? (
            <NotVerified what="没有删除" />
          ) : (
            remove.error && <ApiFault error={remove.error} title="没有删除" />
          )}
          <div className="grid grid-cols-[1fr_1.4fr] gap-2">
            <Button type="button" variant="secondary" size="lg" disabled={remove.isPending} onClick={onClose}>
              取消
            </Button>
            <Button type="button" size="lg" disabled={remove.isPending} onClick={() => remove.mutate()}>
              {remove.isPending ? '删除中…' : '确认删除'}
            </Button>
          </div>
        </div>
        {verification.sheet}
      </SheetContent>
    </Sheet>
  );
}

/**
 * 连接新设备: a QR code to scan on the new device and the whole pairing link beside it, good for 15
 * minutes and one use. A new one replaces the one before. Whether one can be made is the host's word
 * (GET /api/relay/status, lib/pairing/host-status.ts): not joined to the relay, revoked, switched
 * off, no web address or no relay identity each say why; a status that could not be read still
 * lets the user try.
 */
function LinkMaker() {
  const status = useRelayStatus();
  // The link shown stays while a new one is made: a mutation forgets its data once it starts again.
  const [link, setLink] = useState<PasskeyLink>();
  // A pairing link registers a new passkey: a passkey login proves its user first (security review B-O1).
  const verification = usePasskeyVerification('生成配对链接');
  const create = useMutation({
    mutationFn: () => withPasskeyVerification(api.createPasskeyLink, verification.confirm),
    retry: false,
    onSuccess: setLink,
    // Refused for a reason the status has: the status is read again to say so in its place.
    onError: (error) => {
      if (pairingReasonOf(error)) void status.refetch();
    },
  });
  const maker = status.isPending ? undefined : linkMaker(status.data);
  const refused = pairingReasonOf(create.error);
  if (!hosted.connection && maker?.kind === 'unavailable' && maker.reason === 'relay_unjoined')
    return (
      <section className="rounded-lg border border-panel-edge bg-card p-4">
        <h3 className="text-sm font-semibold">连接新设备</h3>
        <p className="mt-1 text-sm text-muted-foreground">先让这台 Mac 加入中转，再用手机扫码登记通行密钥。</p>
        <RelayJoin />
      </section>
    );
  return (
    <div className="space-y-3">
      {link ? (
        <LinkView link={link} regenerating={create.isPending} onRegenerate={() => create.mutate()} />
      ) : (
        <div className="space-y-1.5">
          <Button
            type="button"
            size="lg"
            className="w-full sm:w-auto"
            disabled={maker === undefined || maker.kind === 'unavailable' || create.isPending}
            aria-describedby={maker?.kind === 'unavailable' || maker?.kind === 'available' ? 'link-maker-note' : undefined}
            onClick={() => create.mutate()}
          >
            <QrCodeIcon />
            {create.isPending ? '生成中…' : '连接新设备'}
          </Button>
          {maker?.kind === 'unavailable' && (
            <p id="link-maker-note" className="text-[0.8125rem] leading-relaxed font-semibold text-caution-ink">
              {maker.text}
            </p>
          )}
          {maker?.kind === 'available' && (
            <p id="link-maker-note" className="text-[0.8125rem] leading-relaxed text-muted-foreground">
              {maker.note ?? '生成一次性的配对链接，在新设备上打开它，添加通行密钥并连接这台 Mac。'}
            </p>
          )}
          {status.error && (
            <p className="text-[0.8125rem] leading-relaxed text-muted-foreground">
              读不到主机的中转状态（{status.error instanceof Error ? status.error.message : String(status.error)}），可以先试着生成。
            </p>
          )}
        </div>
      )}
      {create.error &&
        (create.error instanceof PasskeyVerificationDeclined ? (
          <NotVerified what="没有生成配对链接" />
        ) : refused ? (
          <FaultBox title="没有生成配对链接" detail={pairingUnavailableText(refused)} code={refused} />
        ) : (
          <ApiFault error={create.error} title="没有生成配对链接" />
        ))}
      {verification.sheet}
    </div>
  );
}

function LinkView({
  link,
  regenerating,
  onRegenerate,
}: {
  link: PasskeyLink;
  regenerating: boolean;
  onRegenerate: () => void;
}) {
  const now = useTick(1000);
  const expired = Date.parse(link.expiresAt) <= now;
  return (
    <section aria-label="配对链接" className="space-y-3 rounded-lg border border-panel-edge bg-card p-4">
      {expired ? (
        <CautionBox>
          <p className="font-semibold">已过期</p>
          <p>这条配对链接已经不能用了，重新生成一条。</p>
        </CautionBox>
      ) : (
        <div className="flex gap-4 max-sm:flex-col">
          <QrCode text={link.url} label="配对链接的二维码" className="size-48 shrink-0 max-sm:mx-auto" />
          <div className="min-w-0 flex-1 space-y-3">
            <p className="text-[0.8125rem] leading-relaxed text-muted-foreground">
              在新设备上扫码或打开这条链接；iPhone 上先把 Vibench 添加到主屏幕，在 App 里点「通过链接配对」粘贴。之后用系统的通行密钥面板添加（iPhone
              上是 Face ID）。
            </p>
            <CommandBlock command={link.url} label="配对链接" />
            <p className="text-sm font-semibold">
              15 分钟内有效，只能用一次（<span className="font-mono tabular">{formatClock(link.expiresAt)}</span> 前）
            </p>
            <p className="text-[0.8125rem] leading-relaxed text-muted-foreground">
              请当作密码对待，只通过自己的设备传递。
            </p>
          </div>
        </div>
      )}
      <Button
        type="button"
        variant={expired ? 'default' : 'secondary'}
        size={expired ? 'lg' : 'default'}
        className="w-full sm:w-auto"
        disabled={regenerating}
        onClick={onRegenerate}
      >
        {regenerating ? '生成中…' : '重新生成'}
      </Button>
      {!expired && <p className="text-[0.8125rem] text-muted-foreground">重新生成后，这一条就不能再用了。</p>}
    </section>
  );
}
