import { createContext, Fragment, type ReactNode, useContext, useRef, useState } from 'react';
import { canCancel, cancelledLine, onlyShelved, type ThreadEntry } from '@/lib/coordinator-thread.ts';
import { useTakenBack } from './Artifacts.tsx';
import { Ic } from './parts.tsx';

// Words of the user that nobody was given yet: 「取消发送」 under them, and the line they become (Q57).
// Drawn in the Thread and at the foot of a Worker's session.

/** Where the user pressed it: what went wrong is said there. */
export type CancelPlace = 'thread' | 'worker';

export interface MessageCancelling {
  /** The seqs whose request is out. */
  pending: readonly number[];
  /** Why the last one from a Worker's session was not cancelled; the Thread says its own above the input. */
  failure: string | null;
  cancel: (entry: ThreadEntry, place: CancelPlace) => Promise<unknown>;
}

/** Null where nothing can be cancelled: an ended Coordinator. */
export const CancelMessages = createContext<MessageCancelling | null>(null);

export function CancelButton({ entry, place }: { entry: ThreadEntry; place: CancelPlace }) {
  const cancelling = useContext(CancelMessages);
  // The pending seqs arrive on the next render. Claim the click synchronously.
  const claimed = useRef(false);
  if (!cancelling || !canCancel(entry)) return null;
  const pending = cancelling.pending.includes(entry.seq);
  return (
    <button
      type="button"
      className="ub-cancel"
      disabled={pending}
      onClick={() => {
        if (claimed.current || pending) return;
        claimed.current = true;
        void cancelling.cancel(entry, place).finally(() => {
          claimed.current = false;
        });
      }}
    >
      {pending ? '正在取消' : onlyShelved(entry) ? '取消搁置' : '取消发送'}
    </button>
  );
}

/**
 * Cancelled words next to each other as one line, which says where their comments are now; pressed, the words
 * and files as they were.
 */
export function CancelledLine({
  entries,
  place,
  time,
  children,
}: {
  entries: readonly ThreadEntry[];
  place: CancelPlace;
  /** When the first was said, left of the line (the Thread's). */
  time?: ReactNode;
  children: (entry: ThreadEntry) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const back = useTakenBack(entries);
  // A session's own anchors are the numbers of its items.
  const anchor = place === 'worker' ? 'unsent-gone-' : '';
  return (
    <div
      className="ub-gone"
      data-anchor={`${anchor}${entries[0]!.seq}`}
      data-holds={entries.map((entry) => `${anchor}${entry.seq}`).join(' ')}
      role="group"
      aria-label="取消了的消息"
    >
      <span className="ub-at">
        {time}
        <button type="button" className="ub-gone-t" aria-expanded={open} onClick={() => setOpen(!open)}>
          {cancelledLine(entries, back)}
          <Ic name="chev" />
        </button>
      </span>
      {open ? entries.map((entry) => <Fragment key={entry.seq}>{children(entry)}</Fragment>) : null}
    </div>
  );
}
