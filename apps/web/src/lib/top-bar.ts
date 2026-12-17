import type { TopBarMode } from './feature-flags.ts';
import { WIDE_PAGE } from './page-width.ts';

// How the strip at the top of a page is framed (components/panel.tsx TopBar). Pure, so that the
// rules are tested: see kb/plans/2026-11-11-wide-desktop-pages/index.md「顶栏与页面容器」.

export interface TopBarFrame {
  /** The max-width class of the bar's inner row; none: it runs edge to edge. */
  width: string | undefined;
  padding: string;
  /** The page buttons beside the trail show icons only. */
  compact: boolean;
}

/**
 * full: the bar spans the window, so that the way home is 8px from its left edge on every page, and
 * the buttons never shrink. column: the row follows the page's own width (`full` the issue page, `wide`
 * a wide page, otherwise the column) and a trail of three levels or more shrinks the buttons.
 * `depth` is the number of levels in the trail.
 */
export function topBarFrame({
  mode,
  full,
  wide,
  depth,
}: {
  mode: TopBarMode;
  full: boolean;
  wide: boolean;
  depth: number;
}): TopBarFrame {
  if (mode === 'full') return { width: undefined, padding: 'px-2', compact: false };
  return {
    width: full ? undefined : wide ? WIDE_PAGE : 'max-w-2xl',
    padding: 'px-2 sm:px-3',
    compact: !full && !wide && depth >= 3,
  };
}
