import type { ComponentProps, Ref } from 'react';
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
  create,
  onCreate,
}: {
  head: ComponentProps<typeof WorkHead>;
  narrow: NarrowList;
  /** The button of 新建, which the dialog gives the focus back to. */
  create: Ref<HTMLButtonElement>;
  onCreate: () => void;
}) {
  return (
    <aside className="crd clist" aria-label="所有 Coordinator">
      <WorkHead {...head} />
      <div className="clist-new">
        <h1 className="clist-title">所有 Coordinator</h1>
        <button ref={create} type="button" className="newrow" aria-haspopup="dialog" onClick={onCreate}>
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
