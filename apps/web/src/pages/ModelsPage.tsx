import { House } from 'lucide-react';
import { useEffect } from 'react';
import { Link } from 'react-router';
import { useEntryState } from '@/app/entry-memory.ts';
import { paths } from '@/app/paths.ts';
import { useClaudeApiCredentials, useDevices, useSetupGuide } from '@/app/queries.ts';
import { useWorkPageColor } from '@/app/theme.tsx';
import { CoordinatorMenu } from '@/features/deck/DeckHeader.tsx';
import { ReadNotice } from '@/features/deck/ReadNotice.tsx';
import { AgentCard } from '@/features/models/AgentCard.tsx';
import { useAgentVersions, useUpdates } from '@/features/models/use-agent-versions.ts';
import { requestFault, useDeviceAgents, useRefreshes } from '@/features/models/use-device-agents.ts';
import { useNow } from '@/features/workbench/use-now.ts';
import { agentCard, offlineWords, stillBelow } from '@/lib/agent-models.ts';
import { agentUpdate } from '@/lib/agent-versions.ts';
import type { Device } from '@/lib/api/types.ts';
import '@/features/storage/storage.css';
import '@/features/models/models-page.css';

/**
 * The agents of each device (kb/plans/2026-12-22-model-refresh/index.md, 「界面」): version, login, the models
 * and their efforts, checking one again once its command line was updated, and updating it from here. The frame
 * is the storage page's.
 */
export function ModelsPage() {
  useWorkPageColor();
  const devices = useDevices();
  const guide = useSetupGuide();
  const credentials = useClaudeApiCredentials().data;
  const keyPreview = credentials?.configured ? (credentials.keyPreview ?? '…') : null;
  const refreshes = useRefreshes(keyPreview);
  const updates = useUpdates(keyPreview, refreshes);
  const [picked, setPicked] = useEntryState('models-device', '');

  // The one that runs the Server first: it is what the page opens on.
  const local = guide.data?.device?.id;
  const listed = (devices.data ?? []).toSorted((a, b) => Number(b.id === local) - Number(a.id === local));
  const device = listed.find(({ id }) => id === picked) ?? (guide.isPending ? undefined : listed[0]);

  return (
    <div className="crd dk stg mdl">
      <header className="stg-head">
        <Link to={paths.home()} aria-label="回到首页" title="回到首页">
          <House size={18} />
        </Link>
        <span aria-hidden>›</span>
        <h1>模型</h1>
        <CoordinatorMenu />
      </header>
      <main className="stg-body">
        <p className="mdl-lede">
          Vibench 知道的每台设备上各 Agent 的版本、登录和模型目录。配置里不带版本号的别名（如 <code>opus</code>
          ）每次开会话时都指向这里最新的模型，开着的 Coordinator 也一样。设备上的命令行更新以后，点
          <b>「刷新模型目录」</b>重新检查这个 Agent。
        </p>
        <ReadNotice query={devices} name="设备" />
        {devices.data?.length === 0 && (
          <div className="stg-zero">
            <h2>还没有设备</h2>
            <p>接入一台设备以后，这里会写它上面各 Agent 的版本、登录和模型目录。</p>
          </div>
        )}
        {device && (
          <>
            <div className="stg-devices" role="group" aria-label="设备">
              {listed.map((each) => (
                <button key={each.id} type="button" aria-pressed={each === device} onClick={() => setPicked(each.id)}>
                  <i data-off={!each.online || undefined} />
                  {each.name}
                  {!each.online && <small>离线</small>}
                </button>
              ))}
            </div>
            <DeviceAgents
              key={device.id}
              device={device}
              keyPreview={keyPreview}
              refreshes={refreshes}
              updates={updates}
            />
          </>
        )}
      </main>
    </div>
  );
}

function DeviceAgents({
  device,
  keyPreview,
  refreshes,
  updates: { follow, start },
}: {
  device: Device;
  keyPreview: string | null;
  refreshes: ReturnType<typeof useRefreshes>;
  updates: ReturnType<typeof useUpdates>;
}) {
  const now = new Date(useNow());
  const agents = useDeviceAgents(device);
  const versions = useAgentVersions(device.id);
  useEffect(() => {
    if (versions.data) follow(device, versions.data);
  }, [device, follow, versions.data]);
  const checked = agents.some(({ data }) => data?.some(({ inspection }) => inspection));
  const read = agents.every(({ isPending }) => !isPending);
  return (
    <>
      {!device.online && read && (
        <div className="mdl-notice" role="status">
          <i />
          <span>{offlineWords(device, checked, now)}</span>
        </div>
      )}
      {agents.map(({ agent, data, error, isPending, isFetching }) => {
        const refresh = refreshes.of(device.id, agent);
        const release = versions.data?.find((each) => each.agent === agent);
        const card = agentCard({
          agent,
          entries: data,
          device,
          keyPreview,
          now,
          checking: refresh.running || (isFetching && device.online),
          failed: refresh.outcome?.kind === 'failed',
          updating: release?.update.state === 'running',
          ...(error && !data ? { unread: requestFault(error, agent, device.name) } : {}),
        });
        const update = agentUpdate({
          agent,
          entries: data,
          release,
          device,
          now,
          ...(versions.error && !versions.data ? { unread: requestFault(versions.error, agent, device.name) } : {}),
        });
        return (
          <AgentCard
            key={agent}
            card={card}
            update={update}
            refresh={refresh}
            waiting={isPending}
            below={stillBelow(data, now)}
            onRefresh={() => void refreshes.refresh(device, agent)}
            onClose={() => refreshes.close(device.id, agent)}
            onAsk={() => void versions.refetch()}
            onUpdate={() => start(device, agent)}
            onCloseFault={(at) => refreshes.closeFault(device.id, agent, at)}
          />
        );
      })}
    </>
  );
}
