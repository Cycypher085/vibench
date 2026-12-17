import type { IssueItem, IssueItemVersion } from './api/types.ts';

// The versions of an issue's plan (kb/plans/2026-09-30-plan-as-issue-item.md): which one an entry
// of the register, the address of a review page or a session that carries one out means, and the
// ones around it. The web holds the issue's items; these functions only look in them.

/** A version and the item it belongs to. */
export interface VersionAt {
  item: IssueItem;
  version: IssueItemVersion;
}

/** The version an entry of the register points at, among the issue's items the web holds. */
export function findVersion(
  items: IssueItem[] | undefined,
  versionId: string | null | undefined,
): VersionAt | undefined {
  if (!items || versionId == null) return undefined;
  for (const item of items) {
    const version = item.versions.find((held) => held.id === versionId);
    if (version) return { item, version };
  }
  return undefined;
}

/** The version the address of a review page names: an item of the issue and the version's number. */
export function versionAt(items: IssueItem[] | undefined, itemId: string, number: number): VersionAt | undefined {
  const item = items?.find((held) => held.id === itemId);
  const version = item?.versions.find((held) => held.version === number);
  return item && version ? { item, version } : undefined;
}

/**
 * The version that waits on the user now: a pending one of `sessionId` (the main session) first,
 * then the newest pending one of any session.
 */
export function waitingVersion(items: IssueItem[] | undefined, sessionId: string | undefined): VersionAt | undefined {
  const waiting = (items ?? [])
    .flatMap((item) => item.versions.map((version) => ({ item, version })))
    .filter(({ version }) => version.state === 'pending')
    .sort(
      (a, b) =>
        Number(b.version.sessionId === sessionId) - Number(a.version.sessionId === sessionId) ||
        b.version.version - a.version.version,
    );
  return waiting[0];
}

export interface Neighbours {
  previous: IssueItemVersion | undefined;
  next: IssueItemVersion | undefined;
  /** How many versions the item has. */
  count: number;
}

/** The versions before and after this one, by number. */
export function neighbours(item: IssueItem, version: IssueItemVersion): Neighbours {
  const ordered = [...item.versions].sort((a, b) => a.version - b.version);
  return {
    previous: ordered.findLast((held) => held.version < version.version),
    next: ordered.find((held) => held.version > version.version),
    count: ordered.length,
  };
}

/**
 * Where a review page goes when the version its address names was deleted alone (`deleted`: there or
 * elsewhere): the newest version left, waiting or not. Nothing while the item still has it, when it
 * was not deleted (the list is behind), or when the item is not there: a plan deleted as a whole
 * takes the page away instead.
 */
export function versionLeft(
  items: IssueItem[] | undefined,
  itemId: string,
  number: number,
  deleted: boolean,
): IssueItemVersion | undefined {
  const item = items?.find((held) => held.id === itemId);
  if (!deleted || !item || item.versions.some((held) => held.version === number)) return undefined;
  return item.versions.toSorted((a, b) => b.version - a.version)[0];
}

/** The version claude asks with now, when it came after this one: the newest later version that waits. */
export function newerPending(item: IssueItem, version: IssueItemVersion): IssueItemVersion | undefined {
  return item.versions
    .filter((held) => held.version > version.version && held.state === 'pending')
    .sort((a, b) => b.version - a.version)[0];
}
