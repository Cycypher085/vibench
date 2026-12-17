import { House } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Link } from 'react-router';
import { useEntryState } from '@/app/entry-memory.ts';
import { paths } from '@/app/paths.ts';
import { useMeasureStorage, useStorage } from '@/app/queries.ts';
import { useWorkPageColor } from '@/app/theme.tsx';
import { CoordinatorMenu } from '@/features/deck/DeckHeader.tsx';
import { ReadNotice } from '@/features/deck/ReadNotice.tsx';
import { AgentRecords, Categories } from '@/features/storage/Categories.tsx';
import { DeviceBar } from '@/features/storage/DeviceBar.tsx';
import { Growth } from '@/features/storage/Growth.tsx';
import { Largest } from '@/features/storage/Largest.tsx';
import { Overview } from '@/features/storage/Overview.tsx';
import { categoryRows, needsMeasure } from '@/lib/storage.ts';
import '@/features/storage/storage.css';

/**
 * What Vibench takes on each device (kb/plans/2026-12-16-artifact-versions-and-storage/storage-page.md):
 * the sizes by category, the last 7 days and who takes the most. The words and sums are lib/storage.ts's.
 */
export function StoragePage() {
  useWorkPageColor();
  const query = useStorage();
  const measure = useMeasureStorage();
  const [picked, setPicked] = useEntryState('storage-device', '');
  useMeasureOnOpening(query, measure.mutate);

  // The one that runs the server first: it is what the page opens on.
  const devices = (query.data?.devices ?? []).toSorted((a, b) => Number(b.local) - Number(a.local));
  const device = devices.find(({ deviceId }) => deviceId === picked) ?? devices[0];
  // Read again every few seconds: each answer brings the time it is now.
  const now = new Date(query.dataUpdatedAt || Date.now());
  const asking = measure.variables === device?.deviceId ? measure : undefined;

  return (
    <div className="crd dk stg">
      <header className="stg-head">
        <Link to={paths.home()} aria-label="回到首页" title="回到首页">
          <House size={18} />
        </Link>
        <span aria-hidden>›</span>
        <h1>存储</h1>
        <CoordinatorMenu />
      </header>
      <main className="stg-body">
        <ReadNotice query={query} name="存储占用" />
        {query.data && !device && (
          <div className="stg-zero">
            <h2>还没有设备</h2>
            <p>接入一台设备以后，这里会写它上面的 Vibench 占了多少空间。</p>
          </div>
        )}
        {query.data && device && (
          <>
            <DeviceBar
              devices={devices}
              device={device}
              now={now}
              busy={device.measuring || asking?.isPending === true}
              refused={device.measuring ? null : (asking?.error ?? null)}
              onPick={setPicked}
              onMeasure={() => measure.mutate(device.deviceId)}
            />
            {device.result === null && !device.online ? (
              <div className="stg-zero">
                <h2>还没有 {device.name} 的数据</h2>
                <p>它现在离线。连上以后会自动算一次，结果会显示在这里。</p>
              </div>
            ) : (
              // Folds and the picked day are the device's own.
              <div key={device.deviceId} className="stg-device">
                <Overview device={device} rows={categoryRows(device)} failed={!!asking?.error} />
                <div className="stg-cols">
                  <div>
                    <Categories device={device} rows={categoryRows(device, query.data.today)} />
                    <AgentRecords result={device.result} />
                  </div>
                  <div>
                    <Growth device={device} today={query.data.today} />
                    <Largest result={device.result} />
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}

/**
 * Measures what is over an hour old, once for each device: when the page opens, or when the device comes
 * back while it is open. It waits for an answer read since the page opened, as a kept one may be older.
 */
function useMeasureOnOpening(
  { data, isFetchedAfterMount }: ReturnType<typeof useStorage>,
  measure: (deviceId: string) => void,
) {
  const seen = useRef(new Set<string>());
  useEffect(() => {
    if (!isFetchedAfterMount || !data) return;
    for (const device of data.devices) {
      if (!device.online || seen.current.has(device.deviceId)) continue;
      seen.current.add(device.deviceId);
      if (needsMeasure(device, new Date())) measure(device.deviceId);
    }
  }, [data, isFetchedAfterMount, measure]);
}
