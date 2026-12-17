import { ChevronRight } from 'lucide-react';
import { useId, useState } from 'react';
import { useEntryState } from '@/app/entry-memory.ts';
import type { StorageDevice, StorageResult } from '@/lib/api/types.ts';
import { agentRows, CATEGORIES, type CategoryRow, formatBytes, type ItemRow } from '@/lib/storage.ts';
import { OwnerLink } from './OwnerLink.tsx';

/** Where the space goes: a row for each category, opening to what is in it. */
export function Categories({ device, rows }: { device: StorageDevice; rows: CategoryRow[] }) {
  return (
    <section className="stg-section" aria-labelledby="stg-categories">
      <div className="stg-title">
        <h2 id="stg-categories">空间用在哪里</h2>
      </div>
      <ul>
        {device.result
          ? rows.map((row) => <Category key={row.key} device={device} row={row} />)
          : CATEGORIES.map(({ key, name, note }) => (
              <li key={key} className="stg-category" data-category={key}>
                <div className="stg-category-head">
                  <i className="stg-swatch" />
                  <b>{name}</b>
                  <Blank />
                  <span />
                  <span className="stg-detail">{note}</span>
                </div>
              </li>
            ))}
      </ul>
    </section>
  );
}

function Category({ device, row }: { device: StorageDevice; row: CategoryRow }) {
  // Until the user folds or opens it, one that could not be measured stands open to say why.
  const [choice, setChoice] = useEntryState(`storage-open-${device.deviceId}-${row.key}`, '');
  const open = choice === '' ? row.lost !== 'none' : choice === 'open';
  const id = useId();
  return (
    <li className="stg-category" data-category={row.key}>
      <button
        type="button"
        className="stg-category-head"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setChoice(open ? 'closed' : 'open')}
      >
        <i className="stg-swatch" />
        <b>{row.name}</b>
        <Size bytes={row.lost === 'all' ? null : row.bytes} partly={row.lost === 'some'} />
        <ChevronRight size={16} className="stg-chevron" />
        <span className="stg-detail">{row.note}</span>
      </button>
      {open && (
        <ul id={id} className="stg-items">
          {row.items.map((item) => (
            <Item key={item.id} item={item} />
          ))}
          {row.previous && (
            <li className="stg-detail">
              这一类{row.previous}。{device.online && '点「重新计算」再试。'}
            </li>
          )}
        </ul>
      )}
    </li>
  );
}

function Item({ item }: { item: ItemRow }) {
  const [all, setAll] = useState(false);
  return (
    <li>
      <div className="stg-item">
        <span>{item.owner ? <OwnerLink owner={item.owner}>{item.name}</OwnerLink> : item.name}</span>
        <Size bytes={item.bytes} partly={item.partly} />
        {item.problem && <span className="stg-detail">{item.problem}。</span>}
        {item.detail && <span className="stg-detail">{item.detail}</span>}
      </div>
      {item.each.length > 0 && (
        <>
          <button type="button" className="stg-each" aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? '收起' : '看每一份'}
          </button>
          {all && (
            <ul className="stg-each-list">
              {item.each.map((each) => (
                <li key={each.name}>
                  <code>{each.name}</code>
                  <Size bytes={each.bytes} />
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </li>
  );
}

/** What the agents keep for themselves: apart from the categories, with no colour, as it is not in the total. */
export function AgentRecords({ result }: { result: StorageResult | null }) {
  const rows = result ? agentRows(result) : [];
  const known = rows.filter((row) => row.bytes !== null);
  return (
    <section className="stg-section stg-own" aria-labelledby="stg-own">
      <div className="stg-title">
        <h2 id="stg-own">Agent 自己的会话记录</h2>
        {known.length > 0 && (
          <span className="stg-size">另外 {formatBytes(known.reduce((sum, row) => sum + row.bytes!, 0))}</span>
        )}
        {!result && <Blank />}
      </div>
      {result?.store === null ? (
        <p>这次没能读出设备会话库，所以不知道有哪些会话。</p>
      ) : result && rows.length === 0 ? (
        <p>这台设备上还没有 Vibench 启动的会话。</p>
      ) : (
        <p>
          <b>不算在 Vibench 的占用里。</b>
          这些文件由各个 Agent 自己写、自己清理。这里只算 Vibench 启动的会话，你在别处用 Agent 的记录不算。
        </p>
      )}
      {rows.length > 0 && (
        <ul>
          {rows.map((row) => (
            <li key={row.name} className="stg-item">
              <span>{row.name}</span>
              <Size bytes={row.bytes} />
              <span className="stg-detail">{row.detail}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Where a size will stand. */
const Blank = () => <span className="stg-blank stg-blank-size" />;

function Size({ bytes, partly = false }: { bytes: number | null; partly?: boolean }) {
  if (bytes === null) return <span className="stg-size stg-warn">没有算出来</span>;
  return (
    <span className="stg-size">
      {partly && <span className="stg-warn">至少 </span>}
      {formatBytes(bytes)}
    </span>
  );
}
