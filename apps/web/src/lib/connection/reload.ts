// The one reload a hosted page makes by itself when the host is newer: once per tab for each host
// and target version, the drafts written down and the mark set before reloading, so a page that is
// still older after reloading stops instead of reloading over and over (api-version spec「Web 对接与草稿」).

/** What a reload aims at: this host behind this relay, at the versions it said. */
export interface ReloadTarget {
  relayOrigin: string;
  hostId: string;
  apiVersion: number;
  tunnelVersion: number;
}

/**
 * reloading: on its way. reloaded_before: this tab reloaded for this target already and is still
 * older. drafts_unsaved / mark_unsaved: writing to this tab's storage failed, so it does not reload
 * by itself: the user reloads, knowing what is lost. A hosted page whose offline shell would only
 * reload it into the same build waits for the new one instead (version-control.ts): fetching_web
 * while it is looked for and downloaded, no_newer_web when the static site has none yet,
 * web_download_failed when it could not be had.
 */
export type ReloadOutcome =
  | 'reloading'
  | 'reloaded_before'
  | 'drafts_unsaved'
  | 'mark_unsaved'
  | 'fetching_web'
  | 'no_newer_web'
  | 'web_download_failed';

export interface Reloader {
  /** This tab's storage (sessionStorage): the marks of reloads made. */
  marks: Pick<Storage, 'getItem' | 'setItem'> | undefined;
  /** Writes the drafts down (reload-drafts.ts's `flush`); false when one could not be. */
  flushDrafts: () => boolean;
  reload: () => void;
}

export function reloadMarkKey({ relayOrigin, hostId, apiVersion, tunnelVersion }: ReloadTarget): string {
  return `vibench:version-reload:${JSON.stringify([relayOrigin, hostId, apiVersion, tunnelVersion])}`;
}

/** Why this tab may not reload for `target` by itself: it did already, or it cannot tell; undefined when it may. */
export function reloadBarred(target: ReloadTarget, marks: Reloader['marks']): 'reloaded_before' | 'mark_unsaved' | undefined {
  if (!marks) return 'mark_unsaved';
  try {
    return marks.getItem(reloadMarkKey(target)) === null ? undefined : 'reloaded_before';
  } catch {
    return 'mark_unsaved';
  }
}

/** Reloads for `target` unless this tab did already; the drafts first, then the mark, then the reload. */
export function reloadOnce(target: ReloadTarget, { marks, flushDrafts, reload }: Reloader): ReloadOutcome {
  const key = reloadMarkKey(target);
  const barred = reloadBarred(target, marks);
  if (barred || !marks) return barred ?? 'mark_unsaved';
  if (!flushDrafts()) return 'drafts_unsaved';
  try {
    marks.setItem(key, new Date().toISOString());
  } catch {
    return 'mark_unsaved';
  }
  reload();
  return 'reloading';
}
