// A flag set at build time, for a trial: vite.config.ts puts it in from VIBENCH_TOP_BAR
// (build/web-build.ts topBarFrom). Once the default is settled and the other value is no longer
// wanted, delete this file and the 'column' path of the top bar (kb/plans/2026-11-11-wide-desktop-pages/index.md).

export type TopBarMode = 'full' | 'column';

declare const __VIBENCH_TOP_BAR__: TopBarMode | undefined;

/** full: the top bar spans the window. column: it follows the page's width. Storybook and the tests: full. */
export const TOP_BAR: TopBarMode = typeof __VIBENCH_TOP_BAR__ === 'undefined' ? 'full' : __VIBENCH_TOP_BAR__;
