import { useMutation } from '@tanstack/react-query';
import { Bell, BellOff, BellRing, RotateCw, Send, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { usePushSettings } from '@/app/queries.ts';
import { api, noticeMarks, push, sync } from '@/app/runtime.ts';
import { ApiFault, CautionBox, FaultBox, Lamp, Plate, RowsSkeleton } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Section } from '@/features/devices/device-parts.tsx';
import { ApiError } from '@/lib/api/client.ts';
import type { PushSubscriptionView } from '@/lib/api/types.ts';
import { formatWhen } from '@/lib/format.ts';
import { guessDeviceName } from '@/lib/passkey.ts';
import {
  type HeldSubscription,
  type PushEnvironment,
  PushReplaceError,
  pushAvailability,
  pushDeviceName,
  reconcile,
  subscriptionInput,
} from '@/lib/push-support.ts';
import { PasskeyVerificationDeclined, withPasskeyVerification } from '@/lib/passkey-verification.ts';
import { EditableName } from './EditableName.tsx';
import { NotVerified, usePasskeyVerification } from './PasskeyVerifySheet.tsx';

/**
 * 通知 on the account page (kb/plans/2026-10-28-public-access/web-push.md, PRD 2;
 * kb/plans/2026-10-29-hosted-pwa-relay/hosted-push.md「开启、断开与主屏幕」): whether this device gets a
 * notification when an issue starts waiting for the user, turning it on and off here, a test, and
 * every device of the account that gets them, each to rename or remove. The server's list is what
 * counts: opened, the page drops this browser's subscription when the server no longer has it
 * (removed on another device, its passkey deleted), drops it and asks to turn it on again when the
 * server no longer sends to it (requiresReenable), and hands the server its keys again when it is
 * live. Turning it on or off here tells the service worker too (`noticeMarks`), which shows a
 * notification's business only while it is on for the host the page is paired with.
 */
export function NotificationSection() {
  const [env, rereadEnv] = usePushEnvironment();
  const settings = usePushSettings();
  // This browser's subscription: undefined while it is read.
  const [local, setLocal] = useState<HeldSubscription | null>();
  // What opening found to say: this device's notifications stopped (turn them on again), or the
  // subscription a disconnect left could still not be dropped.
  const [found, setFound] = useState<'reenable' | 'cleanup_failed'>();
  // 在本机关闭 or removing this device: the server's answer is the mutation's, the browser's is this.
  const [browserKept, setBrowserKept] = useState(false);
  const browserAnswered = (kept: boolean) => {
    if (!kept) setLocal(null);
    setBrowserKept(kept);
  };
  useEffect(() => {
    if (!env.hasServiceWorker || !env.hasPushManager) return setLocal(null);
    push.current().then(setLocal, (error: unknown) => {
      console.warn('could not read the push subscription', error);
      setLocal(null);
    });
    // Read once, when the page opens.
  }, []);
  useReconcile(local, setLocal, settings, setFound);

  const devices = settings.data?.subscriptions;
  const endpoint = local?.json.endpoint;
  const localDevice = endpoint ? devices?.find((one) => one.endpoint === endpoint) : undefined;

  // A new subscription is a new receiver of the attention summaries: a passkey login proves its user
  // first (decision 46). The browser's subscription is made once, in the press; after the
  // verification the same one is handed in again.
  const verification = usePasskeyVerification('开启通知');
  const enable = useMutation({
    mutationFn: async (publicKey: string) => {
      const name = pushDeviceName(env.userAgent, env.standalone, env.maxTouchPoints);
      const handIn = (held: PushSubscriptionJSON) =>
        withPasskeyVerification(() => api.subscribePush(subscriptionInput(held, name)), verification.confirm);
      let json = await push.subscribe(publicKey);
      let subscription: PushSubscriptionView;
      try {
        subscription = await handIn(json);
      } catch (error) {
        if (!(error instanceof ApiError && error.code === 'push_subscription_scope_mismatch')) throw error;
        // This browser's subscription was handed in before under another login or host: a new one, once.
        await push.unsubscribe();
        json = await push.subscribe(publicKey);
        subscription = await handIn(json);
      }
      await noticeMarks.enabled(true).catch((error: unknown) => console.warn('could not mark notifications on', error));
      return { held: { json, key: publicKey }, subscription };
    },
    retry: false,
    onSuccess: ({ held, subscription }) => {
      sync.storePushSubscription(subscription);
      setLocal(held);
      setFound(undefined);
      setBrowserKept(false);
      // Subscribing dropped whatever the browser held for the host before.
      noticeMarks.cleaned();
      // The server drops a new device at once when the push service says it is gone already.
      void sync.refreshPushSettings();
    },
    onSettled: rereadEnv,
  });
  const test = useMutation({
    mutationFn: (subscriptionId: string) => api.testPushSubscription(subscriptionId),
    retry: false,
    onSuccess: (subscription) => sync.storePushSubscription(subscription),
    onError: (error, subscriptionId) => {
      if (error instanceof ApiError && error.code === 'push_gone') {
        // Gone at the push service, and removed by the server: this browser's subscription is dead too.
        sync.dropPushSubscription(subscriptionId);
        void noticeMarks.enabled(false).catch(() => undefined);
        push.unsubscribe().then(
          () => setLocal(null),
          (failed: unknown) => console.warn('could not drop the push subscription', failed),
        );
      } else {
        // The server marked it failed.
        void sync.refreshPushSettings();
      }
    },
  });
  const close = useMutation({
    mutationFn: (subscriptionId: string) => removeDevice(subscriptionId, true, browserAnswered),
    retry: false,
    onSuccess: (_, subscriptionId) => sync.dropPushSubscription(subscriptionId),
  });
  const cleanup = useMutation({
    mutationFn: () => push.unsubscribe(),
    retry: false,
    onSuccess: () => {
      setLocal(null);
      setFound(undefined);
      noticeMarks.cleaned();
    },
  });

  const availability = pushAvailability(env);
  return (
    <Section title="通知">
      <p className="text-[0.8125rem] leading-relaxed text-muted-foreground">
        Issue 开始等你处理时，开启了通知的设备都会收到一条。每台设备分别开启；点开通知时，打开的是开启时用的网址。
      </p>
      <div aria-label="本机的通知" role="group" className="space-y-3">
        {availability === 'insecure' ? (
          <CautionBox>这个地址不是 HTTPS，浏览器不让开通知。要在手机上收通知，请用托管网页。</CautionBox>
        ) : availability === 'ios_browser' ? (
          <CautionBox>
            <p className="font-semibold">在这里收不到通知</p>
            <p>在 iPhone 上，先点 Safari 的分享按钮，选「添加到主屏幕」，从主屏幕打开后再来这里开启。</p>
          </CautionBox>
        ) : availability === 'unsupported' ? (
          <CautionBox>这个浏览器收不到通知。</CautionBox>
        ) : availability === 'denied' ? (
          <CautionBox>
            <p className="font-semibold">通知被拒绝了</p>
            <p>
              到系统设置里允许 Vibench 的通知，然后回到这里。
              {isAppleMobile(env)
                ? '在 iPhone 上是「设置 › 通知 › Vibench」。'
                : '在电脑的浏览器里，是这个网站的通知权限。'}
            </p>
          </CautionBox>
        ) : local === undefined || settings.isPending ? (
          <RowsSkeleton rows={1} />
        ) : localDevice && !localDevice.requiresReenable ? (
          <div className="space-y-3">
            <p className="flex items-center gap-2 text-sm font-semibold">
              <BellRing aria-hidden className="size-4 text-muted-foreground" />
              本机已开启
            </p>
            <p className="text-[0.8125rem] leading-relaxed text-muted-foreground">
              有 Issue 等你处理时，这台设备会收到通知。
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="secondary"
                disabled={test.isPending || close.isPending}
                onClick={() => test.mutate(localDevice.id)}
              >
                <Send />
                {test.isPending ? '发送中…' : '发一条测试通知'}
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={close.isPending || test.isPending}
                onClick={() => close.mutate(localDevice.id)}
              >
                <BellOff />
                {close.isPending ? '关闭中…' : '在本机关闭'}
              </Button>
            </div>
            {test.isSuccess && (
              <p role="status" className="text-[0.8125rem] text-muted-foreground">
                测试通知已发出，等系统弹出来。
              </p>
            )}
            {test.error && <ApiFault error={test.error} title="测试通知没有送达" />}
          </div>
        ) : (
          <div className="space-y-1.5">
            {test.error instanceof ApiError && test.error.code === 'push_gone' && (
              <CautionBox className="mb-3">
                推送服务说这台设备的订阅已经失效，Server 已经移除了它。重新开启就好。
              </CautionBox>
            )}
            {found === 'reenable' && (
              <CautionBox className="mb-3">
                <p className="font-semibold">这台设备的通知已经停发</p>
                <p>
                  之前开启的通知属于主机换中转身份（或托管网址）之前，主机已经不再发给它，这里也已经取消。重新开启就好。
                </p>
              </CautionBox>
            )}
            {found === 'cleanup_failed' && (
              <CautionBox className="mb-3">
                <p className="font-semibold">之前那台主机的通知订阅还没清掉</p>
                <p>
                  断开那台主机时，这个浏览器没能取消它的通知订阅。它发来的通知只会说「来自之前的主机」，不带内容；清掉之后才能开启这台主机的通知。
                </p>
                <Button
                  type="button"
                  variant="secondary"
                  className="mt-2"
                  disabled={cleanup.isPending}
                  onClick={() => cleanup.mutate()}
                >
                  <RotateCw />
                  {cleanup.isPending ? '取消中…' : '再试一次'}
                </Button>
                {cleanup.isError && (
                  <p role="alert" className="mt-1 text-[0.8125rem]">
                    还是没能取消。可以在浏览器的网站设置里删掉这个网站的通知权限，再回到这里。
                  </p>
                )}
              </CautionBox>
            )}
            <Button
              type="button"
              size="lg"
              className="w-full sm:w-auto"
              disabled={!settings.data || enable.isPending}
              onClick={() => settings.data && enable.mutate(settings.data.publicKey)}
            >
              <Bell />
              {enable.isPending ? '开启中…' : '在这台设备上接收通知'}
            </Button>
            <p className="text-[0.8125rem] text-muted-foreground">系统会先问你是否允许 Vibench 发通知。</p>
            {enable.error && <EnableFault error={enable.error} permission={env.permission} />}
          </div>
        )}
        {/* Dropped here already, so shown whichever state follows: the device may still be on the list. */}
        {close.error && <ApiFault error={close.error} title="没有从 Server 移除" />}
        {browserKept && (
          <CautionBox>
            <p className="font-semibold">这个浏览器的订阅没能取消</p>
            <p>
              {close.isError
                ? '浏览器和 Server 都还留着这台设备的通知。'
                : 'Server 已经不再给这台设备发通知；浏览器里的订阅还在，下次打开这一页时会再试着取消。'}
            </p>
          </CautionBox>
        )}
      </div>
      <DeviceList settings={settings} localEndpoint={endpoint} browserAnswered={browserAnswered} />
      {verification.sheet}
    </Section>
  );
}

/** Why turning it on failed; a refused permission shows as the box above instead. */
function EnableFault({ error, permission }: { error: unknown; permission: NotificationPermission }) {
  if (error instanceof PasskeyVerificationDeclined) return <NotVerified what="没有开启" />;
  if (error instanceof ApiError) return <ApiFault error={error} title="没有开启" />;
  if (error instanceof PushReplaceError) {
    return (
      <FaultBox
        title="没能开启这台主机的通知"
        detail="这个浏览器里还留着之前那台主机的通知订阅，取消不了，所以没有开启新的。可以在浏览器的网站设置里删掉这个网站的通知权限，再回到这里开启。"
      />
    );
  }
  if (permission === 'denied') return null;
  if (error instanceof Error && error.name === 'NotAllowedError') {
    return (
      <p className="text-[0.8125rem] text-muted-foreground">没有得到允许，通知没有开启。再点一次，系统会重新询问。</p>
    );
  }
  return <FaultBox title="没有开启" detail={error instanceof Error ? error.message : String(error)} />;
}

function DeviceList({
  settings,
  localEndpoint,
  browserAnswered,
}: {
  settings: ReturnType<typeof usePushSettings>;
  localEndpoint: string | undefined;
  browserAnswered: (kept: boolean) => void;
}) {
  return (
    <div className="space-y-2">
      <h3 className="text-xs font-bold text-muted-foreground">接收通知的设备</h3>
      {settings.isPending ? (
        <RowsSkeleton rows={2} />
      ) : settings.error ? (
        <ApiFault error={settings.error} title="读不到接收通知的设备">
          <Button variant="secondary" onClick={() => void settings.refetch()}>
            再试一次
          </Button>
        </ApiFault>
      ) : settings.data.subscriptions.length === 0 ? (
        <p className="rounded-lg border border-dashed border-input p-3 text-sm leading-relaxed text-muted-foreground">
          还没有设备接收通知。
        </p>
      ) : (
        <ul aria-label="接收通知的设备" className="overflow-hidden rounded-lg border border-panel-edge bg-card">
          {settings.data.subscriptions.map((device) => (
            <DeviceRow
              key={device.id}
              device={device}
              local={device.endpoint === localEndpoint}
              browserAnswered={browserAnswered}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function DeviceRow({
  device,
  local,
  browserAnswered,
}: {
  device: PushSubscriptionView;
  local: boolean;
  browserAnswered: (kept: boolean) => void;
}) {
  const [removing, setRemoving] = useState(false);
  const rename = useMutation({
    mutationFn: (name: string) => api.renamePushSubscription(device.id, name),
    retry: false,
    onSuccess: (saved) => sync.storePushSubscription(saved),
  });
  // The new name while it is saved; the old one again if it was refused.
  const shown = rename.isPending ? rename.variables : device.name;
  return (
    <li data-push-device-id={device.id} className="border-b border-rule px-3 py-3 last:border-b-0">
      <div className="flex items-start gap-3">
        <Bell aria-hidden className="mt-1 size-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex min-w-0 items-center gap-2">
            <div className="min-w-0">
              <EditableName
                name={shown}
                fieldLabel="设备的名字"
                saving={rename.isPending}
                onSave={(name) => {
                  rename.reset();
                  rename.mutate(name);
                }}
              />
            </div>
            {local && <Plate tone="faint">本机</Plate>}
          </div>
          <p className="text-[0.8125rem] leading-relaxed text-muted-foreground">
            {device.deliveryScope === 'hosted' ? '托管网页' : 'Mac 的网址'}
            {' · '}
            开启于 <span className="font-mono tabular">{formatWhen(device.createdAt)}</span>
            {' · '}
            {device.lastSuccessAt ? (
              <>
                最近送达 <span className="font-mono tabular">{formatWhen(device.lastSuccessAt)}</span>
              </>
            ) : (
              '还没送达过'
            )}
          </p>
          <DeliveryState device={device} />
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={`移除 ${device.name}`}
          title="移除"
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
      {removing && (
        <RemoveSheet
          device={device}
          local={local}
          browserAnswered={browserAnswered}
          onClose={() => setRemoving(false)}
        />
      )}
    </li>
  );
}

/**
 * 已停发 when the server no longer sends to it (requiresReenable); 正常 once it was reached and has
 * not failed since; 最近送达失败 with the server's reason after a failure.
 */
function DeliveryState({ device }: { device: PushSubscriptionView }) {
  if (device.requiresReenable) {
    return (
      <p className="flex items-start gap-1.5 text-[0.8125rem] leading-relaxed text-danger-ink">
        <Lamp tone="fault" size="sm" className="mt-1.5" />
        <span className="min-w-0">已停发：主机之后换过中转身份或托管网址。要在那台设备上重新开启。</span>
      </p>
    );
  }
  if (failing(device)) {
    return (
      <p className="flex items-center gap-1.5 text-[0.8125rem] leading-relaxed text-danger-ink">
        <Lamp tone="fault" size="sm" />
        <span className="min-w-0 wrap-anywhere">
          最近送达失败
          {device.lastFailure && (
            <>
              ：<span className="font-mono text-xs">{device.lastFailure}</span>
            </>
          )}
          （<span className="font-mono tabular">{formatWhen(device.lastFailureAt!)}</span>）
        </span>
      </p>
    );
  }
  if (!device.lastSuccessAt) return null;
  return (
    <p className="flex items-center gap-1.5 text-[0.8125rem] leading-relaxed text-muted-foreground">
      <Lamp tone="done" size="sm" />
      正常
    </p>
  );
}

/** Failed when the last failure came after the last success (the server keeps both). */
function failing(device: PushSubscriptionView): boolean {
  if (!device.lastFailureAt) return false;
  return !device.lastSuccessAt || Date.parse(device.lastFailureAt) > Date.parse(device.lastSuccessAt);
}

function RemoveSheet({
  device,
  local,
  browserAnswered,
  onClose,
}: {
  device: PushSubscriptionView;
  local: boolean;
  browserAnswered: (kept: boolean) => void;
  onClose: () => void;
}) {
  const remove = useMutation({
    mutationFn: () => removeDevice(device.id, local, browserAnswered),
    retry: false,
    onSuccess: () => sync.dropPushSubscription(device.id),
  });
  return (
    <Sheet open onOpenChange={(open) => !open && !remove.isPending && onClose()}>
      <SheetContent>
        <SheetHeader>
          <SheetTitle className="min-w-0 break-words">移除「{device.name}」？</SheetTitle>
        </SheetHeader>
        <div className="space-y-4 overflow-y-auto px-4 pb-4">
          <SheetDescription className="text-[0.8125rem] leading-relaxed text-muted-foreground">
            {local
              ? '移除后本机不再收到通知，要收的话在这里重新开启。'
              : '移除后这台设备不再收到通知，例如丢了的手机。要再收，得在那台设备上重新开启。'}
          </SheetDescription>
          {remove.error && <ApiFault error={remove.error} title="没有移除" />}
          <div className="grid grid-cols-[1fr_1.4fr] gap-2">
            <Button type="button" variant="secondary" size="lg" disabled={remove.isPending} onClick={onClose}>
              取消
            </Button>
            <Button type="button" size="lg" disabled={remove.isPending} onClick={() => remove.mutate()}>
              {remove.isPending ? '移除中…' : '确认移除'}
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}

/**
 * This device is dropped here first, so it stops at once even if the server does not answer: the
 * service worker is told they are off, and the browser unsubscribes. Whether the browser did is its
 * own answer (`browserAnswered`), never folded into the server's.
 */
async function removeDevice(
  subscriptionId: string,
  local: boolean,
  browserAnswered: (kept: boolean) => void,
): Promise<void> {
  if (local) {
    await noticeMarks.enabled(false).catch((error: unknown) => console.warn('could not mark notifications off', error));
    const kept = await push.unsubscribe().then(
      () => false,
      (error: unknown) => {
        console.warn('could not drop the push subscription', error);
        return true;
      },
    );
    browserAnswered(kept);
  }
  await api.removePushSubscription(subscriptionId);
}

/** What this browser has and allows, read again when the user comes back (from the system's settings, say). */
function usePushEnvironment(): readonly [PushEnvironment, () => void] {
  const [env, setEnv] = useState(() => push.environment());
  useEffect(() => {
    const reread = () => {
      if (document.visibilityState === 'visible') setEnv(push.environment());
    };
    document.addEventListener('visibilitychange', reread);
    return () => document.removeEventListener('visibilitychange', reread);
  }, []);
  return [env, () => setEnv(push.environment())] as const;
}

/**
 * Once per opening, against a list read since the page opened (a cached one may still hold a device
 * removed meanwhile), as push-support.ts's reconcile says: a subscription the server no longer has,
 * or one made for another key, is dropped here, so a removal elsewhere holds; one the server stopped
 * sending to is dropped, its row removed, and the user asked to turn it on again (subscribing needs
 * their press); a live one gets the browser's keys again (which may have changed) and the service
 * worker is told it is on. A subscription a disconnect left is cleaned up on the way.
 */
function useReconcile(
  local: HeldSubscription | null | undefined,
  setLocal: (local: null) => void,
  settings: ReturnType<typeof usePushSettings>,
  setFound: (found: 'reenable' | 'cleanup_failed') => void,
): void {
  const done = useRef(false);
  const fresh = settings.isFetchedAfterMount && !settings.isFetching ? settings.data : undefined;
  useEffect(() => {
    if (done.current || local === undefined || !fresh) return;
    done.current = true;
    const step = reconcile(local, fresh);
    const warn = (what: string) => (error: unknown) => console.warn(what, error);
    switch (step.kind) {
      case 'none':
        noticeMarks.cleaned();
        return;
      case 'drop':
        push.unsubscribe().then(
          () => {
            setLocal(null);
            noticeMarks.cleaned();
          },
          (error: unknown) => {
            console.warn('could not drop the push subscription', error);
            if (noticeMarks.cleanupPending()) setFound('cleanup_failed');
          },
        );
        return;
      case 'reenable':
        setFound('reenable');
        void noticeMarks.enabled(false).catch(warn('could not mark notifications off'));
        push.unsubscribe().then(() => setLocal(null), warn('could not drop the push subscription'));
        api.removePushSubscription(step.device.id).then(
          () => sync.dropPushSubscription(step.device.id),
          warn('could not remove the stopped subscription'),
        );
        return;
      case 'keep':
        noticeMarks.cleaned();
        void noticeMarks.enabled(true).catch(warn('could not mark notifications on'));
        // Handed in under another login (409 push_subscription_scope_mismatch): it still gets them as it is.
        // Never a verification here (no press to open the passkey sheet in): the host does not ask one
        // for a subscription it has, so a 403 passkey_verification_required only means it dropped this one meanwhile.
        Promise.resolve()
          .then(() => api.subscribePush(subscriptionInput(local!.json, step.device.name)))
          .then((subscription) => sync.storePushSubscription(subscription), warn('could not hand the server the push keys again'));
    }
  }, [local, fresh, setLocal, setFound]);
}

function isAppleMobile(env: PushEnvironment): boolean {
  const device = guessDeviceName(env.userAgent, env.maxTouchPoints);
  return device === 'iPhone' || device === 'iPad';
}
