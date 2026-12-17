import { ChevronRight, Flag, Search, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useEntryState } from '@/app/entry-memory.ts';
import { useDeckDraft, useDeckIssues } from '@/app/queries.ts';
import type { DeckIssueRow } from '@/lib/api/types.ts';
import { type IssueFilter, settleFilter, typeFilter } from '@/lib/deck-issue-filter.ts';
import { drawerEscape, issueGroups, issueTag, openGroups, planLabel, rowMeta } from '@/lib/deck-issues.ts';
import { ReadNotice } from './ReadNotice.tsx';
import { IssueWriteNotice, MoreIssues, useIssueAction } from './IssueAction.tsx';
import type { IssueGroupsProps } from './sections.ts';
import './issue-groups.css';

export function IssueGroups(props: IssueGroupsProps) {
  const { scope, createdId } = props;
  const [filter] = useDeckDraft<IssueFilter>('filter', scope);
  const query = useDeckIssues(scope, 'open', { q: filter?.q });
  const { data } = query;
  // Everything below goes by the words of the rows on the screen, not by the ones being read.
  const q = data?.q ?? '';
  const groups = issueGroups(data?.rows ?? []);
  const root = useRef<HTMLElement>(null);
  const consumed = useRef<string | null>(null);
  // Each filter starts with every group open. The folds of the whole list wait under their own name.
  const [folded, setFolded] = useEntryState('deck-issues-' + scope + (q && '?' + q), '');

  // There can be several pages of in-progress/planned work before the newest note.
  useEffect(() => {
    if (!createdId || consumed.current === createdId || !data || q) return;
    if (query.error || query.isFetching || query.isPaused) return;
    if (query.hasNextPage && !data.rows.some((row) => row.id === createdId)) void query.fetchNextPage();
  }, [createdId, data, q, query]);

  useLayoutEffect(() => {
    if (!createdId || consumed.current === createdId || q) return;
    const group = openGroups.find((name) => groups[name].some((i) => i.id === createdId));
    if (!group) return;
    if (folded.includes(group)) {
      setFolded(folded.replace(group, ''));
      return;
    }
    const node = root.current?.querySelector<HTMLElement>('[data-issue-row="' + CSS.escape(createdId) + '"]');
    if (!node) return;
    node.scrollIntoView({ block: 'nearest' });
    consumed.current = createdId;
  }, [createdId, q, groups, folded, setFolded]);

  return (
    <section ref={root} className="dk-issues" aria-label="Issue" tabIndex={-1}>
      <h2 className="dk-h">Issue</h2>
      <FilterInput scope={scope} />
      <ReadNotice query={query} name="Issue 列表" />
      {data && (
        <>
          {q && !data.counts.open && !data.counts.closed && (
            <p className="dk-empty" role="status">
              没有匹配「{q}」的 Issue
            </p>
          )}
          {!q && !data.counts.open && !query.error && !query.isPaused && (
            <p className="dk-empty">
              没有 open 的 Issue。在中间的输入框里写一句话，按 <b>⌘↵</b> 记成一个。
            </p>
          )}
          {openGroups.map((name) => {
            if (!groups[name].length) return null;
            const open = !folded.includes(name);
            return (
              <div key={name} className="dk-issue-group">
                <button
                  className="dk-issue-fold"
                  aria-expanded={open}
                  onClick={() => setFolded(open ? folded + name : folded.replace(name, ''))}
                >
                  {name}
                  <ChevronRight size={12} />
                </button>
                {open && groups[name].map((row) => <IssueRow key={row.id} row={row} {...props} />)}
              </div>
            );
          })}
          <MoreIssues query={query} />
          {q ? (
            data.counts.closed > 0 && <History key="filter" {...props} group="closed" q={q} count={data.counts.closed} />
          ) : (
            <>
              {data.counts.recent > 0 && <History {...props} group="recent" count={data.counts.recent} />}
              {data.counts.closed > 0 && <History {...props} group="closed" count={data.counts.closed} />}
            </>
          )}
        </>
      )}
    </section>
  );
}

function FilterInput({ scope }: { scope: string | null }) {
  const [filter, slot] = useDeckDraft<IssueFilter>('filter', scope);
  const [composing, setComposing] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  // Half-typed pinyin is not a word to look for.
  useEffect(() => (composing ? undefined : settleFilter(slot)), [composing, filter, slot]);
  return (
    <div className="dk-issue-filter">
      <Search size={14} aria-hidden />
      <input
        ref={input}
        type="text"
        aria-label="筛选 Issue"
        placeholder="筛选 Issue：标题或 #编号"
        autoComplete="off"
        spellCheck={false}
        value={filter?.text ?? ''}
        onChange={(e) => typeFilter(slot, e.target.value)}
        onCompositionStart={() => setComposing(true)}
        onCompositionEnd={() => setComposing(false)}
        onKeyDown={(e) => {
          // With nothing to clear, Esc still folds a raised column.
          if (!filter || !drawerEscape(e.nativeEvent)) return;
          e.preventDefault();
          slot.set(undefined);
        }}
      />
      {filter && (
        <button
          type="button"
          aria-label="清除筛选"
          title="清除筛选"
          onClick={() => {
            slot.set(undefined);
            input.current?.focus();
          }}
        >
          <X size={14} />
        </button>
      )}
    </div>
  );
}

function History(props: IssueGroupsProps & { group: 'recent' | 'closed'; q?: string; count: number }) {
  const { group, scope, q = '', count } = props;
  const [open, setOpen] = useEntryState('deck-' + group + '-' + scope + (q && '?' + q), q !== '');
  const query = useDeckIssues(scope, group, { enabled: open, q });
  const label = q ? '已关掉的' : group === 'recent' ? '最近关掉的' : '全部已关掉的';
  return (
    <div className="dk-issue-history">
      <button className="dk-issue-fold" aria-expanded={open} onClick={() => setOpen(!open)}>
        {label} · {count}
        <ChevronRight size={14} />
      </button>
      {open && (
        <>
          <ReadNotice query={query} name={label + ' Issue'} />
          {query.data?.rows.map((row) => (
            <IssueRow key={row.id} {...props} row={row} recent={group === 'recent'} />
          ))}
          <MoreIssues query={query} />
        </>
      )}
    </div>
  );
}

function IssueRow({
  row,
  recent,
  scope,
  selectedId,
  onOpen,
  onTag,
}: IssueGroupsProps & { row: DeckIssueRow; recent?: boolean }) {
  const action = useIssueAction(row);
  const tag = issueTag(row);
  const meta = rowMeta(row, scope);
  const suffix = ' #' + row.number;
  return (
    <>
      <div className="dk-issue-row">
        <button
          className="dk-issue-hit"
          aria-label={'打开' + suffix + ' ' + row.title}
          title={row.title + ' · ' + meta}
          data-issue-row={row.id}
          aria-current={row.id === selectedId}
          onClick={(e) => {
            e.currentTarget.focus({ preventScroll: true });
            onOpen(row.id);
          }}
        >
          <span>{row.title}</span>
          <small>{meta}</small>
        </button>
        {tag ? (
          <span className="dk-issue-tools">
            <button aria-label={'开工' + suffix} onClick={() => onTag(tag)}>
              开工
            </button>
            <button
              aria-label={planLabel(row.planned) + suffix}
              title={planLabel(row.planned)}
              disabled={action.busy}
              onClick={() => action.change('planned')}
            >
              <Flag size={14} fill={row.planned ? 'currentColor' : 'none'} />
            </button>
          </span>
        ) : (
          recent && (
            <span className="dk-issue-tools">
              <button aria-label={'重新打开' + suffix} disabled={action.busy} onClick={() => action.change('open')}>
                重新打开
              </button>
            </span>
          )
        )}
      </div>
      <IssueWriteNotice action={action} />
    </>
  );
}
