// Where the Workbench's panes stood, kept in this browser between visits. The storage may be
// missing or refuse to be read (a private window, blocked site data): the layout then falls back to
// its defaults, field by field, and nothing is thrown.

export interface WorkbenchLayout {
  /** The sidebar's width while it is open, in pixels. */
  sidebar: number;
  /** The session pane's width while it is open, in pixels. */
  session: number;
  /** Folded to the narrow strip of tabs. */
  sidebarCollapsed: boolean;
  /** Folded to a strip on the right. */
  sessionCollapsed: boolean;
  /** The issue's activity shows only what was said (its cards), the other events left out. */
  activityDetailsHidden: boolean;
}

export const DEFAULT_LAYOUT: WorkbenchLayout = {
  sidebar: 340,
  session: 480,
  sidebarCollapsed: false,
  sessionCollapsed: false,
  activityDetailsHidden: false,
};

/**
 * Versioned: a later shape gets its own key instead of reading this one wrong. A field added
 * since falls back to its default when an older layout lacks it, so the key stays. So it does for
 * a field dropped (`metaCollapsed`, from when the issue details folded): an older layout's extra
 * field is not read, and the next write leaves it out.
 */
export const LAYOUT_KEY = 'vibench.workbench.layout.v1';

export type LayoutStorage = Pick<Storage, 'getItem' | 'setItem'>;

const WIDTH = { min: 160, max: 2400 };

export function readLayout(storage: () => LayoutStorage | undefined): WorkbenchLayout {
  let raw: unknown;
  try {
    const text = storage()?.getItem(LAYOUT_KEY);
    raw = text ? JSON.parse(text) : undefined;
  } catch {
    return DEFAULT_LAYOUT;
  }
  if (typeof raw !== 'object' || raw === null) return DEFAULT_LAYOUT;
  const held = raw as Record<string, unknown>;
  const width = (value: unknown, fallback: number) =>
    typeof value === 'number' && Number.isFinite(value) && value >= WIDTH.min && value <= WIDTH.max ? value : fallback;
  const flag = (value: unknown, fallback: boolean) => (typeof value === 'boolean' ? value : fallback);
  return {
    sidebar: width(held.sidebar, DEFAULT_LAYOUT.sidebar),
    session: width(held.session, DEFAULT_LAYOUT.session),
    sidebarCollapsed: flag(held.sidebarCollapsed, DEFAULT_LAYOUT.sidebarCollapsed),
    sessionCollapsed: flag(held.sessionCollapsed, DEFAULT_LAYOUT.sessionCollapsed),
    activityDetailsHidden: flag(held.activityDetailsHidden, DEFAULT_LAYOUT.activityDetailsHidden),
  };
}

export function writeLayout(storage: () => LayoutStorage | undefined, layout: WorkbenchLayout): void {
  try {
    storage()?.setItem(LAYOUT_KEY, JSON.stringify(layout));
  } catch {
    // Not kept this time; the layout on the page is unaffected.
  }
}

/** The browser's localStorage, when the browser lets the page have it. */
export function browserStorage(): LayoutStorage | undefined {
  return typeof window === 'undefined' ? undefined : window.localStorage;
}
