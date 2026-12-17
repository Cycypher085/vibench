import type { UseQueryResult } from '@tanstack/react-query';
import { ApiError } from '@/lib/api/client.ts';

export function ReadNotice({
  query,
  name,
}: {
  query: Pick<UseQueryResult, 'data' | 'error' | 'isPaused' | 'isFetching' | 'refetch'>;
  name: string;
}) {
  const { data, error, isPaused } = query;
  if (!error && !isPaused) {
    return data === undefined ? (
      <p className="dk-empty" role="status">
        正在读取{name}…
      </p>
    ) : null;
  }
  const status = error instanceof ApiError ? error.status : undefined;
  const message = isPaused ? '连接恢复后继续读取' : status === 403 ? '无权查看' : status === 404 ? '找不到' : '读不到';
  return (
    <div role="status" className="dk-read">
      {message}
      {name}。{data !== undefined && '显示的是上次读到的内容。'}
      <button disabled={query.isFetching} onClick={() => void query.refetch()}>
        重试
      </button>
    </div>
  );
}
