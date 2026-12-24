import type { ComponentProps } from 'react';
import { useStartDialog } from '@/features/cmd-bar/page-shell.ts';
import { AttentionGroups } from '@/features/deck/AttentionGroups.tsx';
import { CoordinatorRows } from '@/features/deck/CoordinatorRows.tsx';
import type { NarrowList } from '@/features/deck/sections.ts';
import { Ic } from './parts.tsx';
import { WorkHead } from './WorkHead.tsx';
import './coordinator.css';
import '@/features/deck/deck.css';
import './coordinator-list.css';

/**
 * Every Coordinator, over the left column of the open one. It stays while another is opened, so it neither
 * reads again nor loses its place. The home page's lists, in a row narrow enough for the column.
 */
export function CoordinatorListPanel({
  head,
  narrow,
}: {
  head: ComponentProps<typeof WorkHead>;
  narrow: NarrowList;
}) {
  const start = useStartDialog();
  return (
    <aside className="crd clist" aria-label="所有 Coordinator">
      <WorkHead {...head} />
      <div className="clist-new">
        <h1 className="clist-title">所有 Coordinator</h1>
        <button
          type="button"
          className="newrow"
          aria-haspopup="dialog"
          onClick={(event) => start(event.currentTarget)}
        >
          <Ic name="plus" />
          新建 Coordinator
        </button>
      </div>
      <div className="crd dk scroll clist-body">
        <AttentionGroups scope={null} narrow={narrow} />
        <CoordinatorRows scope={null} narrow={narrow} />
      </div>
    </aside>
  );
}
