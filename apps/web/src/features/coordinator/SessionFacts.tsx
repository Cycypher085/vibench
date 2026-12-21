import type { ReactNode } from 'react';
import {
  contextWords,
  type CoordinatorSession,
  type contextMeter,
  type sessionTimes,
} from '../../lib/session-facts.ts';

type Meter = ReturnType<typeof contextMeter>;

export function ContextBar({ line, large = false }: { line: Pick<Meter, 'percent' | 'marker'>; large?: boolean }) {
  if (line.percent === null && (large || line.marker === null)) return null;
  return (
    <span className={large ? 'wc-bar' : 'cbar'} aria-hidden="true">
      <i style={{ width: `${Math.min(100, Math.max(0, line.percent ?? 0))}%` }} />
      {line.marker !== null && <i className="tk" style={{ left: `${line.marker}%` }} />}
    </span>
  );
}

export function TimingNote() {
  return (
    <p>
      <b>Total</b> 从这条会话开始算，包含空闲时间。<b>Last</b> 表示距最近一次收发消息、开始或结束一轮过去了多久。
    </p>
  );
}

export function SessionFacts({
  model,
  usage,
  times: { total, last },
  meter,
  blocked,
  children,
}: {
  children?: ReactNode;
  model: ReactNode;
  usage: CoordinatorSession['contextUsage'];
  times: ReturnType<typeof sessionTimes>;
  meter: Meter;
  blocked: boolean;
}) {
  return (
    <div className="session-facts">
      <dl>
        <div>
          <dt>模型</dt>
          <dd>{model}</dd>
        </div>
        <div>
          <dt>Context</dt>
          <dd>{contextWords(usage)}</dd>
        </div>
        <div>
          <dt>Total</dt>
          <dd>{total}</dd>
        </div>
        {last && (
          <div>
            <dt>Last</dt>
            <dd>{last}</dd>
          </div>
        )}
      </dl>
      {children || <ReadOnlyMeter meter={meter} blocked={blocked} />}
    </div>
  );
}

function ReadOnlyMeter({ meter, blocked }: { meter: Meter; blocked: boolean }) {
  return (
    <>
      <div className="wc-legend">
        {meter.amount && <span>{meter.amount}</span>}
        {meter.updated && <span>{meter.updated}</span>}
        {!blocked && (
          <span className="wc-limit">
            {meter.marker !== null && <i aria-hidden="true" />}
            {meter.limit ? (
              <>
                自动换会话 <b>{meter.limit}</b>
                {meter.outside && ' · 窗口外'}
              </>
            ) : (
              '不按用量换会话'
            )}
          </span>
        )}
      </div>
      {meter.percent !== null && (
        <div className="wc-meter">
          <ContextBar line={meter} large />
          {meter.outside && (
            <svg
              aria-hidden="true"
              width="21"
              height="12"
              viewBox="0 0 21 12"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.55"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path strokeDasharray="1 4" d="M1 6h11" />
              <path d="M15 2l4 4-4 4" />
            </svg>
          )}
        </div>
      )}
    </>
  );
}
