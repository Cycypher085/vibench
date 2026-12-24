import { useMutation } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { Link, useParams } from 'react-router';
import { useInterfacePaths } from '@/app/interface.ts';
import { useDevice, useDevices, useProjects } from '@/app/queries.ts';
import { api, sync } from '@/app/runtime.ts';
import { crumbLabel } from '@/components/app-header.tsx';
import { ApiFault, CautionBox, FaultBox, Page, RowsSkeleton, TopBar } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
import { MasterPanel, SubPanel } from '@/features/devices/AccessPanels.tsx';
import { AgentList } from '@/features/devices/AgentList.tsx';
import { CheckList } from '@/features/devices/CheckList.tsx';
import { PermissionsSection } from '@/features/devices/PermissionsSection.tsx';
import { ProcessPanel } from '@/features/devices/ProcessPanel.tsx';
import {
  DeviceName,
  Fact,
  Facts,
  Presence,
  ReadinessPlate,
  Section,
  useUpgradeRefresh,
} from '@/features/devices/device-parts.tsx';
import { unavailableReason } from '@/features/herdr/labels.ts';
import { useNow } from '@/features/workbench/use-now.ts';
import { RemoveDevice } from '@/features/devices/RemoveDevice.tsx';
import { ApiError } from '@/lib/api/client.ts';
import type { DeviceDetail, Project } from '@/lib/api/types.ts';
import { deviceTags, isMac, proxyText, readinessText, thisMachine, upgradeAdvice } from '@/lib/devices.ts';
import { formatWhen } from '@/lib/format.ts';

/**
 * One device (PRD 设备详情): what it is, its agents with their accounts and quota, the checklist,
 * what it lets in as a master and what it may reach as a sub-device, and removing it. Offline, the
 * last known of all of it, with the times, and what cannot be done until it is back.
 */
export function DevicePage() {
  const { deviceId } = useParams() as { deviceId: string };
  const detail = useDevice(deviceId);
  const devices = useDevices();
  const projects = useProjects();
  useUpgradeRefresh(detail.data ? [detail.data] : undefined);
  const device = detail.data;
  const tag = device && deviceTags(devices.data ?? [device]).get(device.id);
  const here = useInterfacePaths();

  return (
    <>
      <TopBar
        crumbs={[
          { label: '设备', to: here.devices() },
          { label: device ? <DeviceName device={device} tag={tag} /> : crumbLabel(undefined, detail.error, '设备') },
        ]}
        phoneTitle
      />
      <Page className="space-y-6">
        {detail.isPending ? (
          <RowsSkeleton rows={4} />
        ) : detail.error ? (
          <Unreadable error={detail.error} onRetry={() => void detail.refetch()} />
        ) : (
          <DeviceBody device={detail.data} devices={devices.data} projects={projects.data} />
        )}
      </Page>
    </>
  );
}

function Unreadable({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const here = useInterfacePaths();
  if (error instanceof ApiError && error.code === 'not_found') {
    return (
      <FaultBox
        title="没有这台设备"
        code={error.code}
        detail="它可能已经被移除。移除的设备不再显示，它的历史会话仍可在 Issue 里查看。"
      >
        <Button asChild variant="secondary">
          <Link to={here.devices()}>回到设备列表</Link>
        </Button>
      </FaultBox>
    );
  }
  return (
    <ApiFault error={error} title="读不到这台设备">
      <Button variant="secondary" onClick={onRetry}>
        再试一次
      </Button>
    </ApiFault>
  );
}

function DeviceBody({
  device,
  devices,
  projects,
}: {
  device: DeviceDetail;
  devices: ReturnType<typeof useDevices>['data'];
  projects: Project[] | undefined;
}) {
  const now = useNow();
  const recheck = useMutation({
    mutationFn: () => api.checkDevice(device.id),
    retry: false,
    onSuccess: (checked) => sync.storeDeviceDetail(checked),
  });
  const isMaster = device.masterOf.length > 0 || device.access.subDevices.length > 0;

  return (
    <>
      {!device.online && (
        <CautionBox>
          <p className="font-semibold">
            设备离线
            {device.lastDisconnectedAt && (
              <>
                ，
                <time className="font-mono text-xs tabular" dateTime={device.lastDisconnectedAt}>
                  {formatWhen(device.lastDisconnectedAt)}
                </time>
                断开
              </>
            )}
          </p>
          <p>下面是最后一次已知的信息，各项标着当时的时间。重新检查和授权访问要等它上线。</p>
        </CautionBox>
      )}
      <Upgrade device={device} />

      <Section title="基本信息" action={<ReadinessPlate device={device} />}>
        <Facts>
          <Fact label="状态">
            <Presence device={device} />
          </Fact>
          <Fact label="就绪状态">
            <Readiness device={device} />
          </Fact>
          <Fact label="系统">
            <span className="font-mono text-xs">
              {device.os} · {device.arch}
            </span>
          </Fact>
          <Fact label="Dispatcher">
            <span className="font-mono text-xs">{device.version}</span>
          </Fact>
          {device.herdr && <Fact label="herdr">{device.herdr.state === 'connected' ? <span><span className="font-mono text-xs">{device.herdr.serverVersion ?? '版本未知'}</span>{device.herdr.serverStale && <span className="ml-2 text-xs font-semibold text-caution-ink">待重启</span>}</span> : unavailableReason(device.herdr.reason)}</Fact>}
          <Fact label="Claude 代理">
            <span className={device.claudeProxy === 'none' ? undefined : 'font-mono text-xs break-all'}>
              {proxyText(device.claudeProxy)}
            </span>
            <span className="mt-0.5 block text-xs text-muted-foreground">
              在{thisMachine(device, '的')} Dispatcher 配置里用 claude_proxy 修改，改完重启 Dispatcher。
            </span>
          </Fact>
          <Fact label="主设备">
            <MasterOf device={device} projects={projects} />
          </Fact>
          <Fact label="会话">
            {device.runningSessions > 0 ? (
              `${device.runningSessions} 个在运行`
            ) : (
              <span className="text-muted-foreground">没有在运行的</span>
            )}
          </Fact>
          <Fact label="标识">
            <span className="font-mono text-xs break-all">{device.id}</span>
          </Fact>
        </Facts>
      </Section>

      <ProcessPanel device={device} />

      <Section title="Agent">
        <AgentList device={device} now={now} />
      </Section>

      {isMac(device) && <PermissionsSection device={device} />}

      <Section
        title="检查清单"
        action={
          <Button
            variant="secondary"
            size="sm"
            disabled={!device.online || recheck.isPending}
            onClick={() => recheck.mutate()}
          >
            <RefreshCw />
            {recheck.isPending ? '检查中…' : '重新检查'}
          </Button>
        }
      >
        {!device.online && <p className="text-[0.8125rem] text-muted-foreground">设备离线，上线后才能重新检查。</p>}
        {recheck.isPending && (
          <p role="status" className="text-[0.8125rem] text-muted-foreground">
            正在检查工具和两个 Agent，最多一分钟。检查只读取状态，不安装、不修改任何东西。
          </p>
        )}
        {recheck.error && <ApiFault error={recheck.error} title="没有重新检查" />}
        <CheckList checks={device.checks} devices={devices} />
      </Section>

      {isMaster && <MasterPanel device={device} />}
      <SubPanel device={device} devices={devices} />
      <RemoveDevice device={device} />
    </>
  );
}

function Readiness({ device }: { device: DeviceDetail }) {
  const { readiness } = device;
  if (readiness.state !== 'blocked') {
    return (
      <span>
        {readinessText(readiness)}
        {readiness.state === 'pending' && <span className="text-muted-foreground"> · 还没有检查结果</span>}
      </span>
    );
  }
  return (
    <div>
      <span className="font-semibold">{readinessText(readiness)}</span>
      <ul className="mt-1 list-none space-y-0.5 text-[0.8125rem] text-muted-foreground">
        {readiness.reasons.map((reason) => (
          <li key={reason.id}>{reason.message}</li>
        ))}
      </ul>
    </div>
  );
}

function MasterOf({ device, projects }: { device: DeviceDetail; projects: Project[] | undefined }) {
  const here = useInterfacePaths();
  if (device.masterOf.length === 0) return <span className="text-muted-foreground">不是任何项目的主设备</span>;
  if (!projects) return <span>{device.masterOf.length} 个项目</span>;
  return (
    <ul className="space-y-0.5">
      {device.masterOf.map((id) => {
        const project = projects.find((held) => held.id === id);
        return (
          <li key={id}>
            <Link to={here.project(id)} className="underline decoration-input underline-offset-4">
              {project?.name ?? id}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * 升级中 while an upgrade runs; 升级未完成 once ten minutes passed without the new version
 * connecting. What to do depends on whether the Dispatcher upgrades itself (Device.autoUpdate): a Mac
 * added with the install command does, the first Mac's Dispatcher is updated the way it always was.
 */
function Upgrade({ device }: { device: DeviceDetail }) {
  const { upgrade } = device;
  if (!upgrade) return null;
  const advice = upgradeAdvice(device);
  const since = (
    <time className="font-mono text-xs tabular" dateTime={upgrade.since}>
      {formatWhen(upgrade.since)}
    </time>
  );
  if (upgrade.state === 'upgrading') {
    return (
      <CautionBox>
        <p className="font-semibold">升级中</p>
        <p>
          Dispatcher {upgrade.from} 与 Server 不再兼容，
          {advice === 'reinstall' ? (
            <>{since}开始下载匹配的版本并重启。</>
          ) : (
            <>从 {since}起等它以新版本连回。</>
          )}
          正在运行的会话会中断，Dispatcher 回来后自动接着做。
        </p>
      </CautionBox>
    );
  }
  return (
    <CautionBox>
      <p className="font-semibold">升级未完成</p>
      <p>
        从 {since}起，这台设备一直没有以新版本连回。
        {advice === 'reinstall'
          ? '它是通过安装命令接入的：在它的终端里重跑安装命令，已经配对过的设备不会重复登记；需要命令时在设备页点「添加设备」生成。'
          : `${thisMachine(device, '上的')} Dispatcher 不会自己升级：按原来的方式更新它，然后重启。`}
      </p>
    </CautionBox>
  );
}
