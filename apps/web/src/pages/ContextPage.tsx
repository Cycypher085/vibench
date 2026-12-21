import { useParams, useLocation } from 'react-router';
import { useState, useEffect, useRef, useLayoutEffect, type KeyboardEvent } from 'react';
import type { ContextSession, ContextPage as Page, ContextRow } from '@vibench/http';
import { sync } from '@/app/runtime.ts';
import { useViewSettings } from '@/features/coordinator/ViewSettings.tsx';
import { ContextReader, useReading } from '@/features/coordinator/ContextReader.tsx';
import { adjacent, briefTitle, direction, fieldHits, ref, stamp, titles } from '@/lib/inspect-context.ts';
import { CoordinatorFrame } from '@/features/coordinator/CoordinatorFrame.tsx';

const reasons = {
  offline: '设备离线',
  expired: '已过清理期限，原生事件未保留',
  missing: '设备上没有这条会话',
  empty: '没有原生事件',
  timeout: '设备读取超时',
  unavailable: '原生事件暂不可用',
  available: '',
};
const filters = { query: '', kind: '', direction: '', tool: '', error: false, all: false, from: '', to: '' };
const label = (s: ContextSession) => s.name + ' · 会话 ' + s.n;
const turnKey = (r: ContextRow) => r.sid + ':' + r.turn;
type Selection = { row: ContextRow; hit?: number; intro?: boolean };
type Reading = { page?: Page; selected?: Selection; top?: number; folds?: Record<string, boolean> };

export function ContextPage() {
  const { coordinatorId: id = '' } = useParams();
  const settings = useViewSettings();
  const [temp, enable] = useState(false);
  const [invalid, drop] = useState(false);
  useEffect(
    () =>
      sync.coordinators.onContextUpdate((x) => {
        if (x === null) drop(true);
      }),
    [],
  );
  useEffect(() => {
    if (settings.display.debug) enable(false);
  }, [settings.display.debug]);
  const allowed = !invalid && (settings.display.debug || temp);
  return (
    <CoordinatorFrame>
      {allowed ? (
        <Inspect key={id} id={id} />
      ) : (
        <div className="cx-off">
          <h1>Inspect context</h1>
          {invalid ? (
            '登录已变化，请刷新页面'
          ) : (
            <>
              请在「界面设置」开启 Debug 模式。内容可能含私密信息。
              <button onClick={() => enable(true)}>临时开启，仅本页生效</button>
            </>
          )}
        </div>
      )}
    </CoordinatorFrame>
  );
}
function Inspect({ id }: { id: string }) {
  const hash = useLocation().hash;
  const call = Number(new URLSearchParams(hash.slice(1)).get('call'));
  const [version, refresh] = useState(0),
    [changed, update] = useState(false);
  const { value, pending } = useReading(id, 'directory' + version, async (api) => ({
    directory: await api.directory(),
    call: call && !version ? await api.call(call).catch(() => null) : undefined,
  }));
  useEffect(
    () =>
      sync.coordinators.onContextUpdate((x) => {
        if (x === id) update(true);
      }),
    [id],
  );
  const [sid, choose] = useState('');
  const [mobile, expand] = useState(''),
    [name, find] = useState(''),
    [archived, showOld] = useState(false);
  const [state, set] = useState<Reading>({});
  const memory = useRef(new Map<string, Reading>());
  const introductions = useRef(new Map<string, Pick<Page, 'first' | 'brief'>>());
  const positions = useRef(new Map<string, number>());
  const [back, save] = useState<Selection>();
  const list = useRef<HTMLDivElement>(null),
    search = useRef<HTMLInputElement>(null);
  const [f, filter] = useState(filters),
    [context, show] = useState(false),
    [more, options] = useState(false);
  const [results, result] = useState<ContextRow[]>(),
    [status, report] = useState(''),
    [busy, scanning] = useState(false);
  const cancel = useRef<AbortController | null>(null);
  const sessions = value?.directory.sessions ?? [];
  const current = sessions.find((s) => s.id === sid);
  const { page, selected } = state;
  const row = selected?.row;
  const [error, fail] = useState('');
  const fetcher = useRef<AbortController | null>(null);
  const restore = useRef<number | undefined>(undefined);
  function reset() {
    cancel.current?.abort();
    filter(filters);
    result(undefined);
    report('');
    scanning(false);
    show(false);
  }
  async function open(s: ContextSession, at?: ContextRow, way?: 'before' | 'after' | 'latest', force = false) {
    fetcher.current?.abort();
    const a = new AbortController();
    fetcher.current = a;
    const different = sid !== s.id;
    if (sid && different) memory.current.set(sid, { ...state, top: list.current?.scrollTop });
    const held = different ? memory.current.get(s.id) : state;
    choose(s.id);
    save(undefined);
    expand('');
    fail('');
    if (!way && !force && !at && held?.page) {
      restore.current = held.top;
      set(held);
      return;
    }
    if (different) set({});
    try {
      const p = await sync.coordinators.inspect(id, a.signal, (api) =>
        api.page(
          s.id,
          way === 'before'
            ? { before: page?.before }
            : way === 'after'
              ? { after: page?.after }
              : at
                ? { around: at.key }
                : {},
        ),
      );
      if (a.signal.aborted) return;
      const adding = way === 'before' || way === 'after';
      const rows =
        way === 'before' ? [...p.rows, ...page!.rows] : way === 'after' ? [...page!.rows, ...p.rows] : p.rows;
      introductions.current.set(s.id, { first: p.first, brief: p.brief });
      // Thread anchors refer to an item. On the page the same operation may have a native block key.
      const linked =
        at?.toolId && at.source === 'copy' ? rows.filter((r) => r.toolId === at.toolId && r.kind === at.kind) : [];
      const anchor = linked.length === 1 ? linked[0] : at;
      const destination =
        anchor?.kind === 'call' ? (rows.find((r) => r.key === anchor.pair && r.kind === 'result') ?? anchor) : anchor;
      const start = destination ?? (way !== 'latest' && s.router ? p.first : undefined) ?? rows.at(-1);
      const chosen = at
        ? { row: destination ?? at }
        : way !== 'latest' && held?.selected
          ? held.selected
          : start
            ? { row: start, intro: start === p.first }
            : undefined;
      set({
        page: {
          ...p,
          rows,
          before: way === 'after' ? page?.before : p.before,
          after: way === 'before' ? page?.after : p.after,
        },
        selected: chosen,
        folds: at && chosen ? { ...held?.folds, [turnKey(chosen.row)]: false } : held?.folds,
      });
      if (!adding) restore.current = way === 'latest' ? 1e9 : at ? undefined : (held?.top ?? 1e9);
    } catch {
      if (!a.signal.aborted) fail('无法读取这条会话，请刷新');
    }
  }
  useEffect(() => {
    if (!value) return;
    const s = sessions.find((x) => x.id === (value.call?.sid ?? sid)) ?? sessions[0];
    if (s)
      void open(s, value.call ?? (version && row?.sid === s.id && !selected?.intro ? row : undefined), undefined, true);
  }, [value]);
  useEffect(
    () => () => {
      fetcher.current?.abort();
      cancel.current?.abort();
    },
    [],
  );
  const active = JSON.stringify(f) !== JSON.stringify(filters);
  useEffect(() => {
    cancel.current?.abort();
    if (!active || !current || !value) {
      result(undefined);
      scanning(false);
      return;
    }
    const a = new AbortController();
    cancel.current = a;
    scanning(true);
    result([]);
    report('准备查找…');
    const scan = async () => {
      const rows: ContextRow[] = [];
      let limited = false;
      let missed = 0,
        unknown = 0;
      for (const s of f.all ? sessions : [current]) {
        if (f.kind === 'brief' && !s.router) continue;
        let before: string | undefined;
        let unavailable = false;
        const found: ContextRow[] = [];
        do {
          const p: Page = await sync.coordinators.inspect(id, a.signal, (api) =>
            api.search({ sid: s.id, query: f.query, before, briefOnly: f.kind === 'brief' }),
          );
          if (a.signal.aborted) return;
          introductions.current.set(s.id, { first: p.first, brief: p.brief });
          limited ||= p.rows.some((r) => r.hits?.length === 4096);
          unavailable ||= p.availability !== 'available';
          if (f.kind === 'brief' && p.brief?.state === 'unknown') unknown++;
          // Body offsets are nonnegative. Negative positions address the separate raw fields view.
          for (const r of p.rows) {
            if (f.query && f.kind !== 'brief' && !r.hits?.length)
              r.hits = fieldHits(r, f.query).map((offset) => -offset - 1);
          }
          found.unshift(...p.rows);
          before = p.before;
          report('正在查找 ' + label(s) + ' · ' + found.length + ' 条');
          result([...rows, ...found]);
        } while (before);
        if (unavailable) missed++;
        rows.push(...found);
      }
      report(
        (missed ? missed + ' 条会话原生事件不可用，已查副本 ' : '') +
          (unknown ? unknown + ' 条会话无法核验简报 ' : '') +
          (limited ? '单条最多显示前 4096 处命中' : ''),
      );
      scanning(false);
    };
    const timer = setTimeout(
      () =>
        void scan().catch(() => {
          if (!a.signal.aborted) {
            report('读取失败，仅显示已查部分');
            scanning(false);
          }
        }),
      180,
    );
    return () => {
      clearTimeout(timer);
      a.abort();
    };
  }, [f, sid, value]);
  const matches = results?.filter(
    (r) =>
      (!f.query || r.hits?.length) &&
      (!f.kind || f.kind === 'brief' || f.kind === r.kind || (f.kind === 'input' && r.kind === 'retry')) &&
      (!f.direction || direction(r.kind) === f.direction) &&
      (!f.tool || r.tool?.includes(f.tool)) &&
      (!f.error || r.failed || r.omitted || (['call', 'result'].includes(r.kind) && !r.pair)) &&
      (!f.from || Number(r.turn) >= +f.from) &&
      (!f.to || Number(r.turn) <= +f.to),
  );
  const turns = new Set(matches?.map(turnKey));
  const rows = matches ? (context ? results!.filter((r) => turns.has(turnKey(r))) : matches) : (page?.rows ?? []);
  const hits = matches?.flatMap((row) => row.hits?.map((hit) => ({ row, hit })) ?? []) ?? [];
  const index = hits.findIndex((h) => row && ref(h.row) === ref(row) && h.hit === selected?.hit);
  function select(r: ContextRow, hit?: number, intro = false) {
    if (intro && selected && !selected.intro) save(selected);
    else if (!intro) save(undefined);
    set((prev) => ({ ...prev, selected: { row: r, hit, intro }, folds: { ...prev.folds, [turnKey(r)]: false } }));
    if (mobile !== 'large') expand('');
  }
  function move(n: number) {
    const next = hits[index < 0 ? (n > 0 ? 0 : hits.length - 1) : (index + n + hits.length) % hits.length];
    if (next) select(next.row, next.hit);
  }
  function escape() {
    if (mobile) expand('');
    else if (back) {
      set({ ...state, selected: back });
      save(undefined);
    } else if (active) clearFilters();
  }
  useEffect(() => {
    const key = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        escape();
        return;
      }
      if (
        e.key === '/' &&
        !(e.target as Element).closest('input,select,textarea') &&
        !window.getSelection()?.toString()
      ) {
        e.preventDefault();
        search.current?.focus();
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  useLayoutEffect(() => {
    if (!list.current) return;
    if (restore.current !== undefined) {
      list.current.scrollTop = restore.current;
      restore.current = undefined;
    } else list.current.querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest' });
  }, [selected, page, mobile]);
  // Group contiguous spans only. Sorting all unknown-turn events into a single bucket changes the transcript.
  const groups: [string, ContextRow[]][] = [];
  for (const r of rows) {
    const key = turnKey(r),
      last = groups.at(-1);
    if (last?.[0] === key) last[1].push(r);
    else groups.push([key, [r]]);
  }
  const folded = (k: string) =>
    state.folds?.[k] ?? (!active && k !== turnKey(rows.at(-1)!) && (!row || turnKey(row) !== k));
  const visible = rows.filter((r) => !folded(turnKey(r)));
  const calls = row ? adjacent(visible, row) : { prev: undefined, next: undefined };
  function toggle(k: string, closed: boolean) {
    set({ ...state, folds: { ...state.folds, [k]: closed } });
  }
  function keys(e: KeyboardEvent) {
    if (!row || !e.key.startsWith('Arrow') || window.getSelection()?.toString()) return;
    e.preventDefault();
    if (['ArrowLeft', 'ArrowRight'].includes(e.key)) toggle(turnKey(row), e.key === 'ArrowLeft');
    else {
      const r = visible[visible.findIndex((r) => ref(r) === ref(row)) + (e.key === 'ArrowDown' ? 1 : -1)];
      if (r) select(r);
    }
  }
  const first = page?.first;
  const intro = row && introductions.current.get(row.sid);
  const original = intro?.first && row && ref(intro.first) === ref(row);
  const brief = page?.brief;
  const owner = sessions.find((s) => s.id === row?.sid);
  const other = sessions.find((s) => s.router && current?.router && s.n === current.n + 1);
  const previous = sessions.find((s) => s.router && current?.router && s.n === current.n - 1);
  function clearFilters() {
    reset();
    if (owner && row && !page?.rows.some((r) => ref(r) === ref(row))) void open(owner, row);
  }
  const tools = (
    <>
      <button className="cx-mobile" onClick={() => expand(mobile === 'large' ? '' : 'large')}>
        {mobile === 'large' ? '分屏' : '放大'}
      </button>
      <button className="cx-mobile" aria-label="收起详情" onClick={() => expand('list')}>
        ×
      </button>
    </>
  );
  return (
    <div className="cx" data-mode={mobile}>
      <header className="cx-bar">
        <strong>Inspect context</strong>
        <b>{value?.directory.title}</b>
        <small>显示已记录的收发内容，部分上游内容不可见</small>
        <span style={{ flex: 1 }} />
        <small>{changed ? '有更新' : value && '截至 ' + stamp(value.directory.at)}</small>
        <button
          onClick={() => {
            update(false);
            refresh(version + 1);
          }}
        >
          刷新
        </button>
      </header>
      <div className="cx-bar cx-search">
        <select
          aria-label="查找范围"
          value={f.all ? 'all' : ''}
          onChange={(e) => filter({ ...f, all: !!e.target.value })}
        >
          <option value="">当前会话</option>
          <option value="all">整个 Coordinator</option>
        </select>
        <input
          ref={search}
          value={f.query}
          maxLength={256}
          placeholder="查找原文  /"
          onChange={(e) => filter({ ...f, query: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Enter') move(e.shiftKey ? -1 : 1);
          }}
        />
        <small>
          {matches?.length ?? rows.length} 条 {f.query && ' · ' + (index + 1) + ' / ' + hits.length + ' 处'}
        </small>
        {f.query && (
          <>
            <button disabled={!hits.length} onClick={() => move(-1)}>
              上一处
            </button>
            <button disabled={!hits.length} onClick={() => move(1)}>
              下一处
            </button>
          </>
        )}
        <button onClick={() => options(!more)}>筛选</button>
        {active && (
          <>
            <button onClick={() => show(!context)}>{context ? '只看匹配' : '显示上下文'}</button>
            <button onClick={clearFilters}>清空筛选</button>
          </>
        )}
        {busy && (
          <button
            onClick={() => {
              cancel.current?.abort();
              scanning(false);
              report('仅显示已查部分');
            }}
          >
            取消
          </button>
        )}
        <small>{status}</small>
      </div>
      {more && (
        <div className="cx-bar">
          <select aria-label="类型" value={f.kind} onChange={(e) => filter({ ...f, kind: e.target.value })}>
            <option value="">全部类型</option>
            <option value="brief">{briefTitle}</option>
            {Object.entries(titles).map(([k, t]) => (
              <option key={k} value={k}>
                {t}
              </option>
            ))}
          </select>
          <select aria-label="方向" value={f.direction} onChange={(e) => filter({ ...f, direction: e.target.value })}>
            <option value="">全部方向</option>
            {['↙ 输入', '↗ 输出', '运行事件'].map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
          <input placeholder="工具名" value={f.tool} onChange={(e) => filter({ ...f, tool: e.target.value })} />
          <input
            type="number"
            placeholder="起始回合"
            value={f.from}
            onChange={(e) => filter({ ...f, from: e.target.value })}
          />
          <input
            type="number"
            placeholder="结束回合"
            value={f.to}
            onChange={(e) => filter({ ...f, to: e.target.value })}
          />
          <label>
            <input type="checkbox" checked={f.error} onChange={(e) => filter({ ...f, error: e.target.checked })} />{' '}
            失败或缺失
          </label>
        </div>
      )}
      {!value ? (
        <p>{pending}</p>
      ) : !sessions.length ? (
        <p>还没有启动会话</p>
      ) : (
        <div className="cx-layout">
          <aside>
            <div className="cx-bar">
              <b>会话 · {sessions.length}</b>
              <button className="cx-mobile" onClick={() => expand('')}>
                返回
              </button>
            </div>
            <div className="cx-scroll">
              {current &&
                [...new Map(page?.rows.filter((r) => r.turn && r.kind === 'input').map((r) => [r.turn, r])).values()]
                  .slice(-3)
                  .map((r) => (
                    <button
                      className="cx-session cx-shortcut"
                      key={ref(r)}
                      onClick={() => {
                        reset();
                        select(r);
                      }}
                    >
                      第 {r.turn} 回合 · {stamp(r.at)} {r.omitted && '部分省略'}
                      <small>{r.text}</small>
                    </button>
                  ))}
              {sessions
                .filter((s) => s.router)
                .map((s) => (
                  <button
                    className="cx-session"
                    key={s.id}
                    data-active={sid === s.id}
                    onClick={() => {
                      reset();
                      void open(s);
                    }}
                  >
                    {label(s)}
                    <small>{s.end ? stamp(s.start) : '当前'}</small>
                  </button>
                ))}
              <input placeholder="查找 Worker" value={name} onChange={(e) => find(e.target.value)} />
              <button onClick={() => showOld(!archived)}>{archived ? '隐藏' : '显示'}已归档</button>
              {sessions
                .filter((s) => !s.router && (!s.archived || archived) && s.name.includes(name))
                .map((s) => (
                  <button
                    className="cx-session"
                    key={s.id}
                    data-active={sid === s.id}
                    onClick={() => {
                      reset();
                      void open(s);
                    }}
                  >
                    {label(s)}
                    <small>{s.archived ? '已归档' : stamp(s.start)}</small>
                  </button>
                ))}
            </div>
            {current && (
              <footer>
                {current.device} · {current.agent}
                <br />
                观测模型　{current.observed ?? '未知'}
                <br />
                配置模型　{current.model ?? '未知'}
              </footer>
            )}
          </aside>
          <main>
            {current && (
              <div className="cx-bar">
                <button className="cx-mobile" onClick={() => expand('sessions')}>
                  会话
                </button>
                <b>{label(current)}</b>
                <button
                  onClick={() =>
                    select(
                      {
                        sid,
                        key: 'system',
                        kind: 'system',
                        source: 'launch',
                        turn: null,
                        text: '',
                        at: current.start,
                        length: 0,
                      },
                      undefined,
                      true,
                    )
                  }
                >
                  启动指令
                </button>
                <button
                  onClick={() => {
                    reset();
                    void open(current, undefined, 'latest');
                  }}
                >
                  到最新
                </button>
              </div>
            )}
            {current?.router && (
              <button
                className="cx-brief"
                data-active={selected?.intro}
                disabled={!first}
                onClick={() => first && select(first, undefined, true)}
              >
                <b>{briefTitle}</b>
                <small>
                  {brief?.state === 'confirmed'
                    ? '会话 ' + (current.n - 1) + ' → ' + current.n
                    : brief?.state === 'none'
                      ? '首次启动，未附简报'
                      : '无法确认简报范围'}{' '}
                  · {stamp(first?.at ?? current.start)}
                </small>
              </button>
            )}
            {value.call === null && <p>找不到这次调用，已打开会话记录</p>}
            {error || (page && reasons[page.availability] && <p>{reasons[page.availability]}，已查副本</p>)}
            <div className="cx-scroll" ref={list} tabIndex={0} onKeyDown={keys}>
              {page?.before && !active && current && (
                <button onClick={() => void open(current, undefined, 'before')}>加载更早记录</button>
              )}
              {[...groups].map(([k, group]) => {
                const h = group[0]!,
                  s = sessions.find((x) => x.id === h.sid)!;
                return (
                  <div key={ref(h)}>
                    <button className="cx-turn" onClick={() => toggle(k, !folded(k))}>
                      {folded(k) ? '▸' : '▾'} {f.all && label(s)} {h.turn ? '第 ' + h.turn + ' 回合' : '回合未知'} ·{' '}
                      {group.length} 条
                    </button>
                    {!folded(k) &&
                      group.map((r) => (
                        <button
                          className="cx-row"
                          key={ref(r)}
                          aria-current={!!row && ref(r) === ref(row)}
                          data-pair={row?.sid === r.sid && row?.pair === r.key}
                          onClick={() => select(r, r.hits?.[0])}
                        >
                          <span>
                            <small>{r.key}</small> <b data-kind={r.kind}>{direction(r.kind)}</b>{' '}
                            {r.kind !== 'event' && (r.tool ?? titles[r.kind])} {r.kind === 'result' && '返回'}{' '}
                            {r.failed ? '失败' : ''}{' '}
                            {brief?.state === 'confirmed' && first && ref(first) === ref(r) && '含启动简报'}
                            <time>{stamp(r.at)}</time>
                          </span>
                          <small>
                            {r.toolId} {r.pair && '↔ ' + r.pair} {r.text}
                          </small>
                          {r.kind === 'call' && <small>返回　{r.preview ?? r.pair ?? r.state ?? '未确认配对'}</small>}
                        </button>
                      ))}
                  </div>
                );
              })}
              {!rows.length && page && !busy && <p>没有匹配记录</p>}
              {page?.after && !active && current && (
                <button onClick={() => void open(current, undefined, 'after')}>加载后续记录</button>
              )}
            </div>
          </main>
          {row ? (
            <ContextReader
              key={ref(row) + ':' + version + ':' + !!selected?.intro}
              id={id}
              row={row}
              query={f.query}
              hit={selected?.hit}
              first={!!original}
              brief={original ? intro?.brief : undefined}
              positions={positions.current}
              onCandidate={(key) => select({ ...row, key })}
              actions={
                <>
                  {back && <button onClick={escape}>返回记录</button>}
                  {owner && owner !== current && (
                    <button
                      onClick={() => {
                        reset();
                        void open(owner, row);
                      }}
                    >
                      {label(owner)}
                    </button>
                  )}
                  {tools}
                </>
              }
              footer={
                <>
                  {(calls.prev || calls.next) && (
                    <>
                      <button disabled={!calls.prev} onClick={() => calls.prev && select(calls.prev)}>
                        上个调用
                      </button>
                      <button disabled={!calls.next} onClick={() => calls.next && select(calls.next)}>
                        下个调用
                      </button>
                    </>
                  )}
                  {previous && (
                    <button
                      onClick={() => {
                        reset();
                        void open(previous, undefined, 'latest');
                      }}
                    >
                      上一会话末尾
                    </button>
                  )}
                  {other && (
                    <button
                      onClick={() => {
                        reset();
                        memory.current.delete(other.id);
                        void open(other);
                      }}
                    >
                      查看新简报
                    </button>
                  )}
                </>
              }
            />
          ) : (
            <p>选择记录查看原文</p>
          )}
        </div>
      )}
    </div>
  );
}
