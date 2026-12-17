import { Bell, Copy, KeyRound, LogIn } from 'lucide-react';
import { useEffect, useState } from 'react';
import { CautionBox, FaultBox } from '@/components/signals.tsx';
import { Button } from '@/components/ui/button';
import { asksForHomeScreen } from '@/lib/hosted-shell.ts';
import {
  type CeremonyFailure,
  ceremonyFailure,
  createdRows,
  type CreatedPasskey,
  environmentRows,
  failureLabel,
  type ProbeStep,
  probeReport,
  type PushOutcome,
  pushRows,
  type Row,
  stepVerdict,
  type UsedPasskey,
  usedPasses,
  usedRows,
} from '@/lib/probe.ts';
import { WEB_BUILD } from '@/lib/web-build.ts';
import type { ProbeBrowser } from './probe-browser.ts';
import { BuildLine, Facts, ShellSection } from './shell-parts.tsx';

/** Values a machine printed, set in mono. */
const MONO = ['ID', '网址', '推送服务', '传输方式'];

type Busy = 'create' | 'use' | 'push';

/**
 * The probe page (/probe on the hosted page, linked from nowhere; tmp brief 决定 14): whether this
 * browser, on this domain and in the home screen app, can make and use a passkey and subscribe to
 * Web Push. It runs in the browser only (lib/probe.ts, ./probe-browser.ts): no host, no server, the
 * results only on the page, to be copied.
 */
export function ProbePage({ probe }: { probe: ProbeBrowser }) {
  const [environment] = useState(() => probe.environment());
  const [platform, setPlatform] = useState<boolean | null>(null);
  const [permission, setPermission] = useState(() => probe.permission());
  /** The service worker registered and the key made, so that the press subscribes at once; or why not. */
  const [pushReady, setPushReady] = useState<'pending' | 'ready' | CeremonyFailure>('pending');
  const [created, setCreated] = useState<ProbeStep<CreatedPasskey>>();
  const [used, setUsed] = useState<ProbeStep<UsedPasskey>>();
  const [push, setPush] = useState<ProbeStep<PushOutcome>>();
  const [busy, setBusy] = useState<Busy>();
  const [copied, setCopied] = useState<'done' | 'failed'>();

  useEffect(() => {
    probe.platformAuthenticator().then(setPlatform, () => setPlatform(null));
    if (!environment.push) return;
    probe.preparePush().then(
      ({ existing }) => {
        setPushReady('ready');
        if (existing !== null) setPush({ ok: true, value: { kind: 'existing', host: existing } });
      },
      (error: unknown) => setPushReady(ceremonyFailure(error)),
    );
  }, [probe, environment.push]);

  async function run<T>(which: Busy, action: () => Promise<T>, done: (step: ProbeStep<T>) => void) {
    setBusy(which);
    setCopied(undefined);
    try {
      done({ ok: true, value: await action() });
    } catch (error) {
      done({ ok: false, failure: ceremonyFailure(error) });
    } finally {
      setBusy(undefined);
      setPermission(probe.permission());
    }
  }

  const made = created?.ok ? created.value : undefined;
  const existing = push?.ok && push.value.kind === 'existing';

  async function copy() {
    const report = probeReport({
      build: WEB_BUILD.build,
      at: new Date().toISOString(),
      environment,
      platform,
      permission,
      created,
      used,
      push,
    });
    try {
      await probe.copy(report);
      setCopied('done');
    } catch {
      setCopied('failed');
    }
  }

  return (
    <main className="mx-auto w-full max-w-2xl space-y-6 px-4 pt-6 pb-16">
      <div className="space-y-2">
        <h1 className="text-[1.0625rem] font-bold tracking-[0.01em]">Vibench 探测</h1>
        <p className="text-[0.8125rem] leading-relaxed text-muted-foreground">
          只在这台设备的浏览器里运行，不连主机，也不发给任何服务器。结果只显示在这个页面上，可以复制下来。
        </p>
      </div>

      <ShellSection title="运行环境">
        <Facts rows={environmentRows(environment, platform, permission)} mono={MONO} />
      </ShellSection>

      <ShellSection title="测试通行密钥">
        <p className="text-[0.8125rem] leading-relaxed text-muted-foreground">
          在 <span className="font-mono">{environment.rpId}</span> 下新建一把名为「Vibench
          探测（可删除）」的测试通行密钥，再用它登录一次。挑战在页面里随机生成，签名用新建时的公钥在页面里验证。这把测试通行密钥可以在系统设置的密码里删除。
        </p>
        {!environment.webauthn && <CautionBox>这个浏览器没有通行密钥 API。</CautionBox>}
        <div className="flex flex-wrap gap-2.5">
          <Button
            type="button"
            disabled={!environment.webauthn || busy !== undefined}
            onClick={() =>
              void run(
                'create',
                () => probe.createPasskey(),
                (step) => {
                  setCreated(step);
                  setUsed(undefined);
                },
              )
            }
          >
            <KeyRound />
            {busy === 'create' ? '新建中…' : '新建测试通行密钥'}
          </Button>
          <Button
            type="button"
            variant="secondary"
            disabled={!environment.webauthn || busy !== undefined}
            onClick={() => void run('use', () => probe.usePasskey(made), setUsed)}
          >
            <LogIn />
            {busy === 'use' ? '登录中…' : made ? '用它登录' : '用已有的测试通行密钥登录'}
          </Button>
        </div>
        <StepResult title="新建测试通行密钥" step={created} rows={createdRows} />
        <StepResult title="用测试通行密钥登录" step={used} rows={usedRows} passes={usedPasses} />
      </ShellSection>

      <ShellSection title="推送">
        <p className="text-[0.8125rem] leading-relaxed text-muted-foreground">
          请求通知权限，用页面里临时生成的公钥订阅一次 Web Push，显示推送服务的域名，然后退订。不会收到任何通知。
        </p>
        {asksForHomeScreen(environment) && (
          <CautionBox>
            iPhone 和 iPad 上只有从主屏幕打开的 App 能订阅推送：先添加到主屏幕，再从主屏幕打开这一页。
          </CautionBox>
        )}
        {!environment.push && !asksForHomeScreen(environment) && <CautionBox>这个浏览器没有推送 API。</CautionBox>}
        {typeof pushReady === 'object' && (
          <FaultBox title="推送没有准备好：service worker 或已有的订阅没有回答" code={pushReady.name} detail={pushReady.message} />
        )}
        <div>
          <Button
            type="button"
            disabled={!environment.push || pushReady !== 'ready' || existing || busy !== undefined}
            onClick={() => void run('push', () => probe.subscribePush(), setPush)}
          >
            <Bell />
            {busy === 'push' ? '订阅中…' : '请求权限并订阅'}
          </Button>
        </div>
        <StepResult title="推送" step={push} rows={pushRows} />
      </ShellSection>

      <ShellSection title="结果">
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="secondary" disabled={busy !== undefined} onClick={() => void copy()}>
            <Copy />
            复制结果
          </Button>
          {copied && (
            <p role="status" className="text-[0.8125rem] text-muted-foreground">
              {copied === 'done' ? '已复制' : '浏览器不让复制'}
            </p>
          )}
        </div>
        <BuildLine />
      </ShellSection>
    </main>
  );
}

/** How a step came out: its heading, and what came back, or what went wrong in the browser's own words. */
function StepResult<T>({
  title,
  step,
  rows,
  passes,
}: {
  title: string;
  step: ProbeStep<T> | undefined;
  rows: (value: T) => Row[];
  passes?: (value: T) => boolean;
}) {
  if (!step) return null;
  const heading = `${title}：${stepVerdict(step, passes)}`;
  return (
    <section aria-label={`${title}的结果`} className="space-y-2">
      <p className="text-sm font-bold">{heading}</p>
      {step.ok ? (
        <Facts rows={rows(step.value)} mono={MONO} />
      ) : step.failure.kind === 'cancelled' ? (
        <CautionBox>
          {failureLabel(step.failure)}，可以再点一次。
          <span className="mt-1 block font-mono text-xs opacity-80">
            {step.failure.name}: {step.failure.message}
          </span>
        </CautionBox>
      ) : (
        <FaultBox title={failureLabel(step.failure)} code={step.failure.name} detail={step.failure.message} />
      )}
    </section>
  );
}
