import { Info } from 'lucide-react';
import { useState } from 'react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover.tsx';
import type { StorageDevice, StorageResult } from '@/lib/api/types.ts';
import { type CategoryRow, formatBytes, lostNote, shortPath, storageMode, totalSize } from '@/lib/storage.ts';

/** What Vibench takes in all, what the disk has left, and the bar of the categories. */
export function Overview({ device, rows, failed }: { device: StorageDevice; rows: CategoryRow[]; failed: boolean }) {
  const { result, diskFreeBytes, diskTotalBytes } = device;
  const nothing = failed || storageMode(device) === 'firstFailed';
  const lost = lostNote(rows);
  const measured = rows.filter((row) => row.bytes > 0);
  return (
    <section aria-label="总览">
      <dl className="stg-over">
        <div>
          <dt>
            Vibench 占用
            {result && <HowCounted result={result} />}
          </dt>
          <dd className={result ? undefined : 'stg-waiting'}>
            {result ? totalSize(device, result) : nothing ? '没有算出来' : '正在计算'}
          </dd>
        </div>
        {diskFreeBytes !== null && (
          <div className="stg-disk">
            <dt>磁盘剩余</dt>
            <dd>
              {formatBytes(diskFreeBytes)}
              {diskTotalBytes !== null && <small>共 {formatBytes(diskTotalBytes)}</small>}
            </dd>
          </div>
        )}
      </dl>
      {result ? (
        <div
          className="stg-bar"
          role="img"
          aria-label={measured.map((row) => `${row.name} ${formatBytes(row.bytes)}`).join('，')}
        >
          {measured.map((row) => (
            <i
              key={row.key}
              data-category={row.key}
              style={{ flexGrow: row.bytes }}
              title={`${row.name} ${formatBytes(row.bytes)}`}
            />
          ))}
        </div>
      ) : (
        <div className="stg-bar stg-blank" />
      )}
      {!result && !nothing && (
        <p className="stg-note stg-quiet">
          第一次要把所有文件看一遍，一般几秒，worktree 多时会久一些。可以先离开，算完会留在这里。
        </p>
      )}
      {lost && (
        <p className="stg-note">
          <span className="stg-warn">合计不完整：</span>
          {lost}
        </p>
      )}
    </section>
  );
}

function HowCounted({ result }: { result: StorageResult }) {
  const [trigger, setTrigger] = useState<HTMLButtonElement | null>(null);
  const bytes = result.totalBytes;
  // As the Finder counts: 1 GB is 1000 MB there.
  const finder = bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.round(bytes / 1e6)} MB`;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" className="stg-info" aria-label="怎么算的" ref={setTrigger}>
          <Info size={15} />
        </button>
      </PopoverTrigger>
      {/* Within the page, whose colours it takes. */}
      <PopoverContent
        container={trigger?.closest<HTMLElement>('.crd')}
        align="start"
        sideOffset={4}
        collisionPadding={16}
        aria-label="怎么算的"
        className="stg-pop"
      >
        <ul>
          <li>
            算的是 Vibench 自己的目录 <code>{shortPath(result.root)}</code>
            。你的代码仓库不算，链接到别的磁盘上的内容也不算。
          </li>
          <li>
            同一份数据只算一次，下面各类加起来就是合计。
            {result.server &&
              `Server 的数据库是一个 ${formatBytes(result.server.bytes)} 的文件，里面的会话和文件分别算进「会话」和「文件」，其余算进「其他数据」。`}
          </li>
          <li>1 GB 按 1024 MB 算。访达按 1000 算，同样的内容会显示得大一点{result.complete && `：${finder}`}。</li>
        </ul>
      </PopoverContent>
    </Popover>
  );
}
