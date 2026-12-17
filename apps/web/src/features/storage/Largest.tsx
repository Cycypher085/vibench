import { SquareKanban, Workflow } from 'lucide-react';
import type { StorageResult } from '@/lib/api/types.ts';
import { formatBytes, ownerDetail, ownerTitle } from '@/lib/storage.ts';
import { OwnerLink } from './OwnerLink.tsx';

/** The ten Coordinators and Issues that take the most on this device, each a link to it. */
export function Largest({ result }: { result: StorageResult | null }) {
  const rows = result?.largest ?? [];
  const most = Math.max(1, ...rows.map((row) => row.totalBytes));
  const share = (bytes: number) => ({ width: `${(bytes / most) * 100}%` });
  return (
    <section className="stg-section" aria-labelledby="stg-largest">
      <div className="stg-title">
        <h2 id="stg-largest">占用最多的 Coordinator 和 Issue</h2>
        {rows.length > 0 && (
          <span className="stg-legend">
            <em data-category="session">
              <i className="stg-swatch" />
              会话
            </em>
            <em data-category="file">
              <i className="stg-swatch" />
              文件
            </em>
          </span>
        )}
      </div>
      {!result && [1, 2, 3].map((n) => <div key={n} className="stg-blank stg-blank-row" />)}
      {result && rows.length === 0 && (
        <p className="stg-empty">
          {result.store === null
            ? '这次没能读出设备会话库，算不出谁占得多。'
            : '还没有 Coordinator 或 Issue 在这台设备上留下会话和文件。'}
        </p>
      )}
      {rows.length > 0 && (
        <ul>
          {rows.map((row) => (
            <li key={row.id}>
              <OwnerLink owner={row} className="stg-rank" title={ownerTitle(row)}>
                {row.kind === 'coordinator' ? <Workflow size={16} /> : <SquareKanban size={16} />}
                <span className="stg-rank-name">{ownerTitle(row)}</span>
                <span className="stg-size">{formatBytes(row.totalBytes)}</span>
                <span className="stg-detail">{ownerDetail(row)}</span>
                <span className="stg-track" aria-hidden>
                  {row.sessionBytes > 0 && <i data-category="session" style={share(row.sessionBytes)} />}
                  {row.fileBytes > 0 && <i data-category="file" style={share(row.fileBytes)} />}
                </span>
              </OwnerLink>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
