import { createContext, type ReactNode, useCallback, useContext, useRef, useState } from 'react';
import { type CallFold, foldWords } from '../../lib/coordinator-fold.ts';
import { Ic, WorkerLabel } from './parts.tsx';
import { When } from './thread-time.tsx';

// Calls folded into one line where they stood (ui/02-work.md「展开和折叠」), opened there by pressing it.

/** The Thread's calls folded, the ones opened again, and what opens or closes a line. */
export const CallFolds = createContext<{
  folded: boolean;
  opened: ReadonlySet<number>;
  toggle: (seqs: readonly number[], line: HTMLElement) => void;
  /** Something else opened or closed in place (a long message): at the end or not goes by where the column is now. */
  settle: () => void;
}>({ folded: false, opened: new Set(), toggle: () => {}, settle: () => {} });

const NONE: ReadonlySet<number> = new Set();

/**
 * Which lines are open, by the seqs of their calls and not by the line: a Worker's line moves as its turn
 * ends and as a batch takes it, and grows at either end. Folding or unfolding everything closes them all.
 */
export function useCallFolds(folded: boolean) {
  const [opened, setOpened] = useState(NONE);
  const [was, setWas] = useState(folded);
  if (was !== folded) {
    setWas(folded);
    setOpened(NONE);
  }
  /** Set by a press until the page has taken it into account. */
  const pressed = useRef(false);
  const toggle = useCallback((seqs: readonly number[]) => {
    pressed.current = true;
    setOpened((held) => {
      const next = new Set(held);
      const open = seqs.some((seq) => held.has(seq));
      for (const seq of seqs) {
        if (open) next.delete(seq);
        else next.add(seq);
      }
      return next;
    });
  }, []);
  return { opened, pressed, toggle };
}

/** The line, and the calls under it while open. Open, each row marks its own place in the scroll. */
export function FoldedCalls({ fold, children }: { fold: CallFold<unknown>; children: ReactNode }) {
  const { opened, toggle } = useContext(CallFolds);
  const open = fold.seqs.some((seq) => opened.has(seq));
  const place = open ? {} : { 'data-anchor': fold.seqs[0], 'data-holds': fold.seqs.join(' '), 'data-call': '' };
  return (
    <>
      <div {...place}>
        <button
          type="button"
          className="th-row th-fold"
          aria-expanded={open}
          onClick={(event) => toggle(fold.seqs, event.currentTarget)}
        >
          <Ic name="chev" />
          {fold.worker ? <WorkerLabel name={fold.worker} /> : null}
          <span className="n">{foldWords(fold.seqs.length)}</span>
          <span className="end">
            <When at={fold.at} />
          </span>
        </button>
      </div>
      {open ? children : null}
    </>
  );
}
