import { ArrowDownNarrowWide, ArrowDownWideNarrow, ChevronRight, ListTree } from 'lucide-react';
import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Link } from 'react-router';
import { useCoordinatorPrefetch } from '@/app/coordinator-prefetch.ts';
import { useEntryState } from '@/app/entry-memory.ts';
import { useDeckAttention } from '@/app/queries.ts';
import { KeyCap } from '@/features/cmd-bar/KeyCap.tsx';
import { HoverTip } from '@/features/coordinator/HoverTip.tsx';
import { useNow } from '@/features/workbench/use-now.ts';
import type { DeckAttentionRow } from '@/lib/api/types.ts';
import { shortSpan } from '@/lib/coordinator-work.ts';
import { orderWaits, type WaitGroup, waitGroups, type WaitView } from '@/lib/deck-waits.ts';
import { attentionItem, attentionKey } from '@/lib/deck-work.ts';
import { deckCoordinatorLink } from './coordinator-link.ts';
import { RowContent } from './DeckList.tsx';
import { ReadNotice } from './ReadNotice.tsx';
import type { ExecutionListProps } from './sections.ts';
import { useWaitView } from './use-wait-view.ts';

export function AttentionGroups({ scope, narrow }: ExecutionListProps) {
  const attention = useDeckAttention(scope);
  const [view, setView] = useWaitView();
  const [folded, fold] = useFolded(scope, !!narrow);
  const rows = attention.data?.rows ?? [];
  const shared = { now: new Date(useNow()), scope, narrow, prefetch: useCoordinatorPrefetch() };
  const empty = attention.data?.rows.length === 0 && !attention.error && !attention.isPaused;

  return (
    <section className="dk-list dk-waits" aria-label="等你处理">
      <div className="dk-h">
        <h2>等你处理</h2>
        {!narrow && <KeyCap k="k" />}
        {rows.length > 0 && <WaitOrder view={view} change={setView} />}
      </div>
      {empty && <p className="dk-empty">没有在等你的事</p>}
      <ReadNotice query={attention} name="等你处理的事" />
      {view.group ? (
        waitGroups(rows, view.order).map((group) => (
          <Group key={group.id} group={group} open={!folded.has(group.id)} toggle={() => fold(group.id)} {...shared} />
        ))
      ) : (
        <div className="rows">
          {orderWaits(rows, view.order).map((row) => (
            <WaitRow key={attentionKey(row)} row={row} {...shared} />
          ))}
        </div>
      )}
    </section>
  );
}

/**
 * The Coordinators whose groups are folded. Beside the work page the list outlives the history entry, as
 * CoordinatorRows' ended ones do. The home page keeps them for its entry, but not past a reload, unlike what
 * else an entry holds: something new must not go unseen in a group folded long ago. Hence the page's own start
 * in the name.
 */
function useFolded(scope: string | null, narrow: boolean) {
  const remembered = useEntryState(`deck:waits:${performance.timeOrigin}:${scope}`, '');
  const own = useState('');
  const [held, setHeld] = narrow ? own : remembered;
  const folded = new Set(held.split(',').filter(Boolean));
  const toggle = (id: string) => {
    if (!folded.delete(id)) folded.add(id);
    setHeld([...folded].join(','));
  };
  return [folded, toggle] as const;
}

/** Both hints stand above, off the list the buttons change. */
function WaitOrder({ view, change }: { view: WaitView; change: (next: WaitView) => void }) {
  const oldFirst = view.order === 'old';
  const other = oldFirst ? '换成从新到旧' : '换成从旧到新';
  const Order = oldFirst ? ArrowDownWideNarrow : ArrowDownNarrowWide;
  const name = '按 Coordinator 分组';
  return (
    <div className="dk-order">
      <HoverTip tip={view.group ? '取消分组' : name} named={!view.group} side="top" align="end">
        <button
          type="button"
          aria-label={name}
          aria-pressed={view.group}
          onClick={() => change({ ...view, group: !view.group })}
        >
          <ListTree aria-hidden size={15} />
        </button>
      </HoverTip>
      <HoverTip tip={other} named side="top" align="end">
        <button type="button" aria-label={other} onClick={() => change({ ...view, order: oldFirst ? 'new' : 'old' })}>
          <Order aria-hidden size={15} />
        </button>
      </HoverTip>
    </div>
  );
}

interface RowsProps extends ExecutionListProps {
  now: Date;
  prefetch: ReturnType<typeof useCoordinatorPrefetch>;
}

function Group({
  group,
  open,
  toggle,
  ...shared
}: RowsProps & { group: WaitGroup; open: boolean; toggle: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const press = () => {
    flushSync(toggle);
    // Folded while its name was held at the top, the group would be left above it, name and all.
    box.current?.scrollIntoView({ block: 'nearest' });
  };
  return (
    <div ref={box} className="dk-wait-group" role="group" aria-label={group.title}>
      <button type="button" className="dk-wait-fold" aria-expanded={open} onClick={press}>
        <span className="nm">{group.title}</span>
        {!open && <span className="n">· {group.rows.length}</span>}
        <ChevronRight aria-hidden size={12} />
        {shared.scope === null && <span className="pj">{group.projectName}</span>}
      </button>
      {open && (
        <div className="rows">
          {group.rows.map((row) => (
            <WaitRow key={attentionKey(row)} row={row} grouped {...shared} />
          ))}
        </div>
      )}
    </div>
  );
}

/** `grouped`: the group says already whose it is, and in which project. */
function WaitRow({
  row,
  grouped,
  now,
  scope,
  narrow,
  prefetch,
}: RowsProps & { row: DeckAttentionRow; grouped?: boolean }) {
  const item = attentionItem(row);
  const { target, label, title, icon } = item;
  const ask = 'ask' in item ? item.ask : null;
  const coordinator = row.coordinatorTitle ?? '新的 Coordinator';
  const whose = grouped ? null : coordinator;
  const words = (
    <>
      {label && <span className="id">{label}</span>}
      {title}
    </>
  );
  return (
    <Link
      className="row"
      title={
        narrow &&
        `${[label, title].filter(Boolean).join(' ')}\n${ask ? ask + '\n' : ''}${coordinator} · ${row.projectName}`
      }
      {...(narrow ? narrow.link(row.coordinatorId, target) : deckCoordinatorLink(row.coordinatorId, scope, target))}
      {...prefetch(row.coordinatorId)}
    >
      <RowContent
        icon={icon}
        title={grouped ? <span>{words}</span> : words}
        detail={narrow ? whose && <span className="pj">{whose}</span> : [whose, ask].filter(Boolean).join(' · ')}
        time={shortSpan(row.since, now)}
        project={scope === null && !narrow && !grouped ? row.projectName : null}
      />
    </Link>
  );
}
