import { useMutation } from '@tanstack/react-query';
import { type MouseEvent, useState } from 'react';
import { Link } from 'react-router';
import { useEntryState } from '@/app/entry-memory.ts';
import { useDeckCoordinators } from '@/app/queries.ts';
import { sync } from '@/app/runtime.ts';
import { useNow } from '@/features/workbench/use-now.ts';
import type { DeckCoordinatorRow } from '@/lib/api/types.ts';
import { commandFailure } from '@/lib/coordinator-error.ts';
import { coordinatorLine } from '@/lib/deck-work.ts';
import { deckCoordinatorLink } from './coordinator-link.ts';
import { Fold, RowContent } from './DeckList.tsx';
import { ReadNotice } from './ReadNotice.tsx';
import type { ExecutionListProps } from './sections.ts';

export function CoordinatorRows({ scope, narrow }: ExecutionListProps) {
  const query = useDeckCoordinators(scope);
  const now = new Date(useNow());
  const kept = useEntryState('deck:ended:' + scope, false);
  // Beside the work page the list outlives the history entry: opening another Coordinator folds nothing.
  const own = useState(false);
  const [showEnded, setEnded] = narrow ? own : kept;
  const open = query.data?.rows.filter((row) => row.state === 'open');
  const ended = query.data?.rows.filter((row) => row.state === 'ended') ?? [];
  return (
    <section className="dk-list" aria-label="进行中的 Coordinator">
      <h2 className="dk-h">进行中的 Coordinator</h2>
      <ReadNotice query={query} name="Coordinator 列表" />
      {open?.length === 0 && !query.error && !query.isPaused && (
        <p className="dk-empty">没有进行中的 Coordinator{!narrow && '。在上面的输入框里写一句话就能开始。'}</p>
      )}
      <div className="rows">
        {open?.map((row) => (
          <CoordinatorLink key={row.id} row={row} now={now} scope={scope} narrow={narrow} />
        ))}
      </div>
      {ended.length > 0 && (
        <>
          <Fold open={showEnded} toggle={() => setEnded(!showEnded)}>
            最近结束的 · {ended.length}
          </Fold>
          {showEnded && (
            <div className="rows">
              {ended.map((row) => (
                <EndedRow key={row.id} row={row} now={now} scope={scope} narrow={narrow} />
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}

interface RowProps extends ExecutionListProps {
  row: DeckCoordinatorRow;
  now: Date;
}

function CoordinatorLink({ row, scope, narrow, now }: RowProps) {
  const { title, tags, icon, line, wait, ago } = coordinatorLine(row, now);
  return (
    <Link
      className="row"
      title={[title, tags].filter(Boolean).join(' ') + (narrow ? `\n${row.projectName}` : '')}
      {...(narrow ? narrow.link(row.id) : deckCoordinatorLink(row.id, scope))}
      {...(narrow?.current === row.id && {
        'aria-current': true,
        onClick: (event: MouseEvent) => event.preventDefault(),
      })}
    >
      <RowContent
        icon={icon}
        time={narrow && row.state === 'ended' ? '' : ago}
        project={scope === null && !narrow ? row.projectName : null}
        title={
          <>
            {title}
            {tags && <span className="dk-numbers">{tags}</span>}
          </>
        }
        detail={
          <>
            {narrow && <span className="pj">{row.projectName}</span>}
            {narrow ? <span className="sep-dot">{line}</span> : line}
            {wait && <span className={'sep-dot ' + wait.tone}>{wait.text}</span>}
          </>
        }
      />
    </Link>
  );
}

function EndedRow(props: RowProps) {
  const { row } = props;
  const reopen = useMutation({
    mutationFn: () => sync.deck.reopen(row.id, row.projectId),
    networkMode: 'always',
    retry: false,
  });
  return (
    <div className="dk-ended-row">
      <CoordinatorLink {...props} />
      <button
        type="button"
        className="dk-reopen"
        disabled={reopen.isPending || reopen.isSuccess}
        onClick={() => reopen.mutate()}
      >
        {reopen.isPending ? '正在打开' : reopen.isSuccess ? '已重新打开' : '重新打开'}
      </button>
      {reopen.error && (
        <p className="cmd-err in-list" role="alert">
          {commandFailure('reopen', reopen.error)}
        </p>
      )}
    </div>
  );
}
