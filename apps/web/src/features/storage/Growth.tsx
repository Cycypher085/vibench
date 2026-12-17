import { useState } from 'react';
import type { StorageDevice, StorageTotals } from '@/lib/api/types.ts';
import {
  CATEGORIES,
  chartScale,
  compareDays,
  dayMessage,
  dayTotal,
  formatBytes,
  historyNote,
  lastDays,
  type StorageDay,
} from '@/lib/storage.ts';

/**
 * The last 7 days: a column a day, and the table that says the same in words. A day is picked by a tap, on
 * the desktop too; a day without a record keeps its place and says so.
 */
export function Growth({ device, today }: { device: StorageDevice; today: string }) {
  const [picked, setPicked] = useState<string | null>(null);
  const days = lastDays(today, device.history);
  // A picked day that slid out of the week is no longer picked.
  const day = days.find(({ date, kind }) => date === picked && kind !== 'before');
  const held = days.flatMap(({ categories }) => (categories ? [dayTotal(categories)] : []));
  const table = compareDays(days, day?.date ?? null);
  const note = historyNote(days);
  return (
    <section className="stg-section" aria-labelledby="stg-growth">
      <div className="stg-title">
        <h2 id="stg-growth">最近 7 天</h2>
        {held.length > 1 && <span>点某一天看那天的</span>}
      </div>
      {held.length === 0 ? (
        <p className="stg-empty">{emptyWords(device, days)}</p>
      ) : (
        <>
          <Chart
            days={days}
            most={Math.max(...held)}
            shown={day?.date ?? table?.shown.date}
            onPick={(date) => setPicked(date === day?.date ? null : date)}
          />
          {note && <p className="stg-note stg-quiet">{note}</p>}
          {table ? (
            <Changes table={table} onBack={day && (() => setPicked(null))} />
          ) : (
            day && <p className="stg-empty">{dayMessage(day)}</p>
          )}
        </>
      )}
    </section>
  );
}

function emptyWords(device: StorageDevice, days: StorageDay[]): string {
  if (days.at(-1)!.kind === 'part') return '今天的结果不完整，没有记下来。重新算出完整的结果以后，从那天开始记。';
  return device.online ? '算完以后从今天开始记，每天一次。' : '最近 7 天没有记录。连上以后每天记一次。';
}

function Chart({
  days,
  most,
  shown,
  onPick,
}: {
  days: StorageDay[];
  most: number;
  shown: string | undefined;
  onPick: (date: string) => void;
}) {
  const { ceil, labels } = chartScale(most);
  const height = (index: number) => ({ bottom: `${(index / 3) * 100}%` });
  return (
    <div className="stg-chart">
      <div className="stg-plot">
        <div className="stg-grid" aria-hidden>
          {labels.map((label, i) => (
            <i key={label} style={height(i)} />
          ))}
        </div>
        {days.map((day) => {
          const total = day.categories && formatBytes(dayTotal(day.categories));
          const missing = { day: '', before: '', gap: '没有\n记录', part: '结果\n不完整' }[day.kind];
          return (
            <button
              key={day.date}
              type="button"
              className="stg-day"
              disabled={day.kind === 'before'}
              aria-pressed={day.date === shown}
              aria-label={`${day.label}，${total ?? (missing.replace('\n', '') || '还没有记录')}`}
              onClick={() => onPick(day.date)}
            >
              <span className="stg-day-total">{day.date === shown && total}</span>
              {day.categories ? (
                <Column totals={day.categories} ceil={ceil} />
              ) : (
                <span className="stg-day-missing">{missing}</span>
              )}
              <span className="stg-day-date">{day.label}</span>
            </button>
          );
        })}
      </div>
      <div className="stg-axis" aria-hidden>
        {labels.map((label, i) => (
          <span key={label} style={height(i)}>
            {label}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Each part is as high as its size; the seam is drawn inside it, so that it adds nothing to the column. */
function Column({ totals, ceil }: { totals: StorageTotals; ceil: number }) {
  const parts = CATEGORIES.filter(({ key }) => totals[key] > 0);
  let low = 0;
  return (
    <span className="stg-stack">
      {parts.map(({ key }, i) => {
        const height = (totals[key] / ceil) * 100;
        const style = { bottom: `${low}%`, height: `${height}%` };
        low += height;
        return <i key={key} data-category={key} data-seam={height > 3 && i < parts.length - 1} style={style} />;
      })}
    </span>
  );
}

function Changes({ table, onBack }: { table: NonNullable<ReturnType<typeof compareDays>>; onBack?: () => void }) {
  const { shown, base, rows } = table;
  return (
    <table className="stg-changes">
      <thead>
        <tr>
          <th scope="col">
            {onBack ? (
              <button type="button" className="stg-back" onClick={onBack}>
                看整段的变化
              </button>
            ) : (
              <span className="sr-only">分类</span>
            )}
          </th>
          <th scope="col">{shown.label}</th>
          {base && <th scope="col">比 {base.label}</th>}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.key}>
            <td data-category={row.key}>
              <i className="stg-swatch" />
              {row.name}
            </td>
            <td>{formatBytes(row.bytes)}</td>
            {base && <td data-tone={row.tone}>{row.change}</td>}
          </tr>
        ))}
        <tr className="stg-sum">
          <td>合计</td>
          <td>{formatBytes(table.total)}</td>
          {base && <td>{table.totalChange}</td>}
        </tr>
      </tbody>
    </table>
  );
}
