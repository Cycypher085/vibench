import { createContext, useContext, useEffect } from 'react';
import { useStable } from './stable.ts';

/**
 * The boxes open in the viewer with words not saved yet. Each saves its own and says whether it could: before the
 * viewer closes, goes to another file or sends, what was typed is kept (CoordinatorFileViewer.tsx).
 */
export const UnsavedWords = createContext<Set<() => boolean> | null>(null);

export function useUnsavedWords(save: () => boolean): void {
  const boxes = useContext(UnsavedWords);
  const saves = useStable(save);
  useEffect(() => {
    boxes?.add(saves);
    return () => {
      boxes?.delete(saves);
    };
  }, [boxes, saves]);
}
