import type { DeckActivityWatermark, DeckProject, DeckProjectRow, DeckProjectsResponse } from './api/types.ts';

export function deckEntry(phone: boolean, search: string) {
  return phone || new URLSearchParams(search).get('new') === '1' ? 'coordinators' : 'deck';
}

export function deckScope(
  rows: DeckProjectRow[] | undefined,
  id: string | null,
  { directoryReady, project, notFound }: { directoryReady: boolean; project?: DeckProject | null; notFound?: boolean },
): { state: 'unknown' | 'missing' | 'ready' | 'empty'; project?: DeckProject } {
  // Only a completed directory read can establish absence. Its failure must not
  // invalidate a successful scoped read, but a scoped 404 supersedes both caches.
  if (id === null) return { state: rows?.length ? 'ready' : directoryReady ? 'empty' : 'unknown' };
  if (notFound) return { state: 'missing' };
  const confirmed = project?.id === id ? project : rows?.find((row) => row.id === id);
  if (confirmed) return { state: 'ready', project: confirmed };
  return { state: directoryReady ? 'missing' : 'unknown' };
}

export const rail = 34;
const bothSides = 300 + 696 + 300 + 2;
export const oneSide = 300 + 696 + rail + 2;

export function deckColumns(width: number, folded: boolean) {
  return { left: !folded && width >= oneSide ? 300 : rail, right: width >= bothSides ? 300 : rail };
}

export const frequent = 5;

export function projectCells(rows: DeckProjectRow[], scope: string | null, expanded: boolean) {
  if (expanded || rows.findIndex((row) => row.id === scope) >= frequent) return rows;
  return rows.slice(0, frequent);
}

export function seenKey(identity: string, project: string) {
  return 'vibench.deck.seen.v1.' + JSON.stringify([identity, project]);
}

/** Compare server snapshots only. Store numeric fields first so the opaque entry key
 * (which can itself contain pipes) never needs parsing or ordering. */
export function visit(previous: string | undefined, asOf: string, mark: DeckActivityWatermark, selected: boolean) {
  const key = [
    mark.activityTotal,
    mark.commentPosition,
    mark.issueUpdatedAt,
    mark.coordinatorCreatedAt,
    mark.entryAt,
    JSON.stringify(mark.entryKey),
  ].join('|');
  // A legacy record starts with asOf|[...], without a total. Establish a new baseline.
  const held = previous && /^([^|]+)\|(\d+)\|(\d*)\|/.exec(previous);
  if (previous && held) {
    const [, at, total, position] = held;
    const olderAtTie =
      at === asOf && (BigInt(total!) > BigInt(mark.activityTotal) || Number(position) > (mark.commentPosition ?? 0));
    if (at! > asOf || olderAtTie) return { saved: previous, unread: false };
    if (!selected) return { saved: previous, unread: previous.slice(at!.length + 1) !== key };
  }
  return { saved: asOf + '|' + key, unread: false };
}

interface UnreadOptions {
  window: EventTarget & { readonly localStorage: Pick<Storage, 'getItem' | 'setItem'> };
  document: EventTarget & Pick<Document, 'visibilityState'>;
  identity: string;
  scope: string | null;
  fresh: boolean;
  data: DeckProjectsResponse;
  onChange: (unread: Set<string>) => void;
}

export function watchUnread({ window, document, identity, scope, fresh, data, onChange }: UnreadOptions) {
  const update = (write: boolean) => {
    const next = new Set<string>();
    try {
      const storage = window.localStorage;
      for (const row of data.rows) {
        const key = seenKey(identity, row.id);
        const held = storage.getItem(key) ?? undefined;
        const result = visit(held, data.asOf, row.watermark, write && scope === row.id);
        if (write && held !== result.saved) storage.setItem(key, result.saved);
        if (result.unread) next.add(row.id);
      }
    } catch {
      // Storage is optional, all three columns still work without dots.
    }
    onChange(next);
  };
  const refresh = () => update(fresh && document.visibilityState === 'visible');
  const otherWindow = (event: Event) => {
    const { key } = event as StorageEvent;
    if (!key || key.startsWith('vibench.deck.seen.')) update(false);
  };
  refresh();
  window.addEventListener('storage', otherWindow);
  document.addEventListener('visibilitychange', refresh);
  return () => {
    window.removeEventListener('storage', otherWindow);
    document.removeEventListener('visibilitychange', refresh);
  };
}
