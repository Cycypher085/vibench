import { useState, useEffect, useRef, useMemo, useLayoutEffect, type ReactNode } from 'react';
import type { ContextBrief, ContextRow } from '@vibench/http';
import type { ApiClient } from '@/lib/api/client.ts';
import { sync } from '@/app/runtime.ts';
import { COPY_FAILED, copyText } from '@/lib/copy-text.ts';
import {
  briefTitle,
  direction,
  foldRanges,
  heading,
  rawFields,
  sources,
  stamp,
  titles,
} from '@/lib/inspect-context.ts';
import './context.css';

type Reader = ReturnType<ApiClient['inspectContext']>;
export async function whole(api: Reader, sid: string, key: string) {
  const first = await api.record(sid, key);
  const parts = [first.row.text];
  let cursor = first.next;
  while (cursor !== undefined) {
    const more = await api.record(sid, key, cursor);
    if (
      more.row.length !== first.row.length ||
      more.row.key !== first.row.key ||
      (more.next !== undefined && more.next <= cursor)
    )
      throw Error('记录已变化');
    parts.push(more.row.text);
    cursor = more.next;
  }
  const text = parts.join('');
  if (text.length !== first.row.length) throw Error('未读完');
  return { ...first.row, text };
}
export function useReading<T>(id: string, token: string, load: (api: Reader) => Promise<T>) {
  const [state, set] = useState<{ token: string; value?: T; failed?: boolean }>({ token: '' });
  const [retry, reload] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    set({ token });
    if (token)
      void sync.coordinators.inspect(id, abort.signal, load).then(
        (value) => {
          if (!abort.signal.aborted) set({ token, value });
        },
        () => {
          if (!abort.signal.aborted) set({ token, failed: true });
        },
      );
    return () => abort.abort();
  }, [id, token, retry]);
  return {
    value: state.token === token ? state.value : undefined,
    pending:
      state.failed && state.token === token ? (
        <button onClick={() => reload(retry + 1)}>读取失败，点此重试</button>
      ) : (
        '正在读取…'
      ),
  };
}
function colored(text: string, query: string, offset: number, hit?: number) {
  if (query && text.includes(query)) {
    const pieces = text.split(query);
    let p = offset;
    return pieces.map((part, i) => {
      const start = p + part.length;
      p = start + query.length;
      return (
        <span key={i}>
          {part}
          {i < pieces.length - 1 && <mark data-current={hit === start || undefined}>{query}</mark>}
        </span>
      );
    });
  }
  if (heading.test(text)) return <b>{text}</b>;
  if (/省略|omitted|truncated/i.test(text)) return <em>{text}</em>;
  return text.split(/("(?:[^"\\]|\\.)*"\s*:?|\b(?:true|false|null|\d+)\b|^[A-Za-z ]+:)/g).map((t, i) =>
    i % 2 ? (
      <span className={t.endsWith(':') ? 'cx-key' : t[0] === '"' ? 'cx-str' : 'cx-val'} key={i}>
        {t}
      </span>
    ) : (
      t
    ),
  );
}
function Body({
  row,
  text,
  label,
  query,
  hit,
  jump,
  raw,
  brief,
}: {
  row: ContextRow;
  text: string;
  label: string;
  query: string;
  hit?: number;
  jump?: number;
  raw: boolean;
  brief: boolean;
}) {
  const lines = useMemo(() => text.split('\n'), [text]);
  const ranges = useMemo(() => foldRanges(lines), [lines]);
  const [fold, setFold] = useState<Set<number>>(new Set());
  const [all, setAll] = useState(false),
    [message, info] = useState('');
  const parent = useRef<HTMLDivElement>(null);
  const target = jump ?? (hit === undefined ? -1 : text.slice(0, hit).split('\n').length - 1);
  const [dest, go] = useState(-1);
  const focus = dest >= 0 ? dest : target;
  useLayoutEffect(() => {
    if (focus >= 0) parent.current?.querySelector('[data-line="' + focus + '"]')?.scrollIntoView({ block: 'nearest' });
  }, [focus, hit, text]);
  useEffect(() => go(-1), [hit, jump]);
  const toggle = (i: number) => {
    const s = new Set(fold);
    if (s.has(i)) s.delete(i);
    else s.add(i);
    setFold(s);
    go(-1);
  };
  const code: ReactNode[] = [];
  const limit = row.kind === 'call' ? 8 : 22;
  let pos = 0;
  for (let i = 0; i < lines.length; i++) {
    let end = fold.has(i) ? ranges.get(i) : undefined;
    if (!all && !brief && lines.length > limit + 6 && i === limit - 1) end = lines.length - 5;
    const line = lines[i]!;
    code.push(
      <div key={i} data-line={i} className="cx-line">
        <span>
          {i + 1}
          {ranges.has(i) && (
            <button onClick={() => toggle(i)} aria-label={'折叠或展开第 ' + (i + 1) + ' 行'}>
              {fold.has(i) ? '▸' : '▾'}
            </button>
          )}
        </span>
        <code>{colored(line, query, pos, hit)}</code>
      </div>,
    );
    pos += line.length + 1;
    if (end !== undefined && !(focus > i && focus <= end)) {
      code.push(
        <button
          key={'fold' + i}
          className="cx-gap"
          onClick={() => {
            setAll(true);
            if (fold.has(i)) toggle(i);
          }}
        >
          展开中间 {end - i} 行
        </button>,
      );
      while (i < end) pos += lines[++i]!.length + 1;
    }
  }
  return (
    <section className="cx-section" ref={parent}>
      <div className="cx-bar">
        <b>{label}</b>
        <small>
          {direction(row.kind)} · {sources[row.source]} · {stamp(row.at)} · {lines.length} 行
        </small>
        <button
          onClick={async () => {
            try {
              await copyText(text);
              info('已复制');
            } catch {
              info(COPY_FAILED);
            }
          }}
        >
          {raw
            ? '复制原始记录'
            : row.omitted
              ? '复制已保留部分'
              : brief
                ? '复制简报'
                : label === '完整首条输入'
                  ? '复制整条输入'
                  : '复制正文'}
        </button>
        {message}
      </div>
      {brief && (
        <div className="cx-bar">
          <select
            aria-label="段落定位"
            value=""
            onChange={(e) => {
              setFold(new Set());
              go(+e.target.value);
            }}
          >
            <option value="">段落定位</option>
            {lines.map(
              (line, i) =>
                heading.test(line) && (
                  <option key={i} value={i}>
                    {line.replace(/^#+ /, '')}
                  </option>
                ),
            )}
          </select>
          {lines.map(
            (line, i) =>
              /^## (Status|Recent Decisions|tasks|The Thread)/i.test(line) && (
                <button key={i} onClick={() => go(i)}>
                  {line.includes('Thread') ? 'Thread' : line.replace(/^## (Recent )?/, '').split(' ')[0]}
                </button>
              ),
          )}
        </div>
      )}
      {row.omitted && <p>仅显示已保留部分，字段已省略或内容已截断</p>}
      {row.state && <small>{row.state}</small>}
      <div className="cx-code">{code}</div>
    </section>
  );
}
type Props = {
  id: string;
  row: ContextRow;
  brief?: ContextBrief;
  query?: string;
  hit?: number;
  actions?: ReactNode;
  footer?: ReactNode;
  first?: boolean;
  onCandidate?: (key: string) => void;
  positions?: Map<string, number>;
};
export function ContextReader({
  id,
  row,
  brief,
  query = '',
  hit,
  actions,
  footer,
  first,
  onCandidate,
  positions,
}: Props) {
  const { value, pending } = useReading(id, row.sid + ':' + row.key, (api) => whole(api, row.sid, row.key));
  const other = useReading(id, value?.pair ?? '', (api) => whole(api, row.sid, value!.pair!));
  const scroll = useRef<HTMLDivElement>(null);
  const [raw, setRaw] = useState(hit !== undefined && hit < 0),
    [full, setFull] = useState(false),
    [wrap, setWrap] = useState(true),
    [end, setEnd] = useState(row.kind === 'result');
  const [batch, setBatch] = useState(false);
  const split = brief?.state === 'confirmed' ? brief.end : undefined;
  const boundary = value && split !== undefined ? value.text.slice(0, split).split('\n').length + 1 : undefined;
  const isBrief = split !== undefined && !full;
  const body = value && isBrief ? value.text.slice(0, split) : value?.text;
  const pair = value?.pair;
  const rows = value?.kind === 'result' ? [other.value, value] : [value, other.value];
  const chosen = (end ? rows[1] : rows[0]) ?? value;
  useLayoutEffect(() => {
    const node = scroll.current;
    if (!node || !value || !positions || (pair && !other.value) || hit !== undefined) return;
    const key = row.sid + ':' + row.key;
    node.scrollTop = positions.get(key) ?? 0;
    return () => {
      positions.set(key, node.scrollTop);
    };
  }, [value, other.value, hit]);
  useEffect(() => {
    if (hit !== undefined) {
      setRaw(hit < 0);
      setBatch(false);
      setFull(split !== undefined && hit >= split);
      setEnd(row.kind === 'result');
    }
  }, [hit]);
  return (
    <div className="cx-reader" data-wrap={wrap}>
      <div className="cx-bar cx-head">
        <b>{value?.tool ?? row.tool ?? (isBrief ? briefTitle : titles[value?.kind ?? row.kind])}</b>
        <small>
          {row.turn ? '第 ' + row.turn + ' 回合' : '回合未知'} {row.toolId}
        </small>
        {actions}
      </div>
      <div className="cx-bar">
        <button
          data-active={!raw && !full}
          onClick={() => {
            setRaw(false);
            setFull(false);
            setBatch(false);
          }}
        >
          {pair ? '调用与返回' : split !== undefined ? '简报原文' : '正文'}
        </button>
        {split !== undefined && (
          <>
            <button
              data-active={full && !raw}
              onClick={() => {
                setRaw(false);
                setFull(true);
                setBatch(false);
              }}
            >
              完整首条输入
            </button>
            <button
              onClick={() => {
                setFull(true);
                setRaw(false);
                setBatch(true);
                if (batch && boundary !== undefined)
                  scroll.current?.querySelector('[data-line="' + boundary + '"]')?.scrollIntoView({ block: 'start' });
              }}
            >
              本批消息
            </button>
          </>
        )}
        <button data-active={raw} onClick={() => setRaw(!raw)}>
          原始记录
        </button>
        {pair &&
          ['调用', '返回'].map((name, i) => (
            <button
              key={name}
              data-active={end === !!i}
              onClick={() => {
                setEnd(!!i);
                if (!raw) scroll.current?.querySelectorAll('section')[i]?.scrollIntoView({ block: 'nearest' });
              }}
            >
              {name} {rows[i]?.key}
            </button>
          ))}
        <button onClick={() => setWrap(!wrap)}>{wrap ? '取消换行' : '自动换行'}</button>
      </div>
      <div className="cx-scroll" ref={scroll}>
        {!value || !chosen ? (
          pending
        ) : (
          <>
            <details>
              <summary>
                来源详情 · {sources[chosen.source]} · {chosen.key}
              </summary>
              <p>
                {chosen.sid} · {chosen.evidence} {row.evidence !== chosen.evidence && row.evidence}{' '}
                {chosen.inferred ? '回合为推断' : ''} {pair ? '按调用标识关联' : ''}{' '}
                {split !== undefined ? '简报第 1–' + value.text.slice(0, split).split('\n').length + ' 行' : ''}
              </p>
              原始记录仅展示保留的消息字段和定位信息，省略凭据、运行环境、内部错误和私有载荷。
            </details>
            {value.candidates?.length ? (
              <p>
                无法确定对应哪次返回{' '}
                {value.candidates.map((k) => (
                  <button key={k} onClick={() => onCandidate?.(k)}>
                    {k}
                  </button>
                ))}
              </p>
            ) : null}
            {raw ? (
              <Body
                key={chosen.key + 'raw'}
                row={chosen}
                text={rawFields(chosen)}
                hit={hit !== undefined && hit < 0 && chosen === value ? -hit - 1 : undefined}
                label="JSON · 已格式化"
                query={query}
                raw
                brief={false}
              />
            ) : pair ? (
              rows.map((r, i) =>
                r ? (
                  <Body
                    key={r.key}
                    row={r}
                    text={r.text}
                    label={titles[r.kind] + ' ' + r.key}
                    query={query}
                    hit={r === value ? hit : undefined}
                    raw={false}
                    brief={false}
                  />
                ) : (
                  <div key={i}>{other.pending}</div>
                ),
              )
            ) : (
              <Body
                key={isBrief ? 'brief' : 'text'}
                row={value}
                text={body ?? ''}
                label={isBrief ? '简报原文' : first ? '完整首条输入' : titles[value.kind]}
                query={query}
                hit={hit}
                raw={false}
                brief={isBrief}
                jump={batch ? boundary : undefined}
              />
            )}
            {!pair && value.kind === 'call' && (
              <p>
                {value.state === 'running'
                  ? '正在调用'
                  : value.state === '只保留引用'
                    ? value.state
                    : '没有确认配对的返回'}
              </p>
            )}
          </>
        )}
      </div>
      <div className="cx-bar cx-foot">
        {footer}
        <small>
          {value &&
            new TextEncoder().encode(
              raw && chosen ? rawFields(chosen) : pair ? rows.map((r) => r?.text).join('') : body,
            ).length + ' B'}
        </small>
        <button onClick={() => scroll.current?.scrollTo(0, 0)}>回顶部</button>
        <button onClick={() => scroll.current?.scrollTo(0, scroll.current.scrollHeight)}>到末行</button>
      </div>
    </div>
  );
}
