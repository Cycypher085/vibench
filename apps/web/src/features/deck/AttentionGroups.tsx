import { Link } from 'react-router';
import { useDeckAttention } from '@/app/queries.ts';
import { useNow } from '@/features/workbench/use-now.ts';
import { shortSpan } from '@/lib/coordinator-work.ts';
import { attentionItem } from '@/lib/deck-work.ts';
import { deckCoordinatorLink } from './coordinator-link.ts';
import { RowContent } from './DeckList.tsx';
import { ReadNotice } from './ReadNotice.tsx';
import type { ExecutionListProps } from './sections.ts';

export function AttentionGroups({ scope, narrow }: ExecutionListProps) {
  const attention = useDeckAttention(scope);
  const now = new Date(useNow());
  const empty = attention.data?.rows.length === 0 && !attention.error && !attention.isPaused;

  return (
    <section className="dk-list dk-waits" aria-label="等你处理">
      <h2 className="dk-h">等你处理</h2>
      {empty && <p className="dk-empty">没有在等你的事</p>}
      <ReadNotice query={attention} name="等你处理的事" />
      <div className="rows">
        {attention.data?.rows.map((row) => {
          const { target, label, title, icon } = attentionItem(row);
          const coordinator = row.coordinatorTitle ?? '新的 Coordinator';
          return (
            <Link
              key={row.coordinatorId + ':' + (row.kind === 'question' ? 'group' + row.askedEntry : label)}
              className="row"
              title={narrow && `${[label, title].filter(Boolean).join(' ')}\n${coordinator} · ${row.projectName}`}
              {...(narrow
                ? narrow.link(row.coordinatorId, target)
                : deckCoordinatorLink(row.coordinatorId, scope, target))}
            >
              <RowContent
                icon={icon}
                title={
                  <>
                    {label && <span className="id">{label}</span>}
                    {title}
                  </>
                }
                detail={narrow ? <span className="pj">{coordinator}</span> : coordinator}
                time={shortSpan(row.since, now)}
                project={scope === null && !narrow ? row.projectName : null}
              />
            </Link>
          );
        })}
      </div>
    </section>
  );
}
