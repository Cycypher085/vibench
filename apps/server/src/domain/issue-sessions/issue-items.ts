import { type SQL, and, asc, desc, eq, getColumns, sql } from 'drizzle-orm';
import type { WebEvent } from '../../bus.ts';
import type { Tx } from '../../db/client.ts';
import { files, issueItemVersions, issueItems } from '../../db/schema.ts';
import { touchPlanActivity } from './activities.ts';
import { notFound } from '../../errors.ts';
import { newId } from '../../ids.ts';
import { type NewFile, insertFile } from '../files.ts';
import type { Plan } from './plan-review.ts';
import { type RequestRow, findRequest, nextUpdatedAt, requestRow, requireIssue } from '../queries.ts';
import {
  type IssueItemRow,
  type IssueItemVersionDetailView,
  type IssueItemVersionRow,
  type IssueItemVersionView,
  type IssueItemView,
  type SessionRow,
  toIssueItemVersionView,
  toIssueItemView,
} from '../views.ts';

// The things attached to an issue, and their versions: its one plan (kb/plans/2026-09-30-plan-as-issue-item.md,
// PRD 5.6), and its artifacts, one item per name, each version pointing at its file in the file layer
// (fileId, domain/files.ts; kb/plans/2026-10-23-session-naming-and-acceptance/agent-acceptance.md). What works on the plan only
// looks at items of type plan (findPlanItem); an artifact's version has no request, so it never waits
// and the plan's write interfaces refuse it.
//
//   - Every plan request that carries a plan is a version of the issue's plan, whichever session of
//     the issue made it: a request to leave plan mode (ExitPlanMode), a plan Codex wrote in plan mode,
//     one the Reporter submitted (kb/plans/2026-11-11-plan-as-issue-data.md). Versions are numbered
//     from 1 in the order they came; a cancelled one keeps its number, and the same text submitted
//     again is a new version. Deleting the plan (domain/issue-sessions/plan-removal.ts) starts again from 1.
//   - Numbers only go up: the next one is the item's lastVersion plus one, so a deleted version's
//     number (one version of the plan, a batch of artifacts, a deleted session's artifacts) is not
//     used again, and there can be gaps. The counter goes with the item: an item deleted as a whole
//     starts again from 1 (kb/plans/2026-11-24-delete-plan-version-and-artifact-batch.md).
//   - A version is the plan as it was submitted (the plan of the request), and never changes.
//     What the user wrote on it (annotations, comment) and did with it (decision) is on the version.
//   - A version is the issue's, not its session's: it waits until the user decides on it or a newer
//     version cancels it (endedAs), whatever becomes of the session. The state follows from decision
//     and endedAs (versionState in views.ts). Its request stays on the timeline and follows the
//     version; a version outlives its session, sessionId and requestId are null then.
//   - updatedAt of a version and of its item move on with every change of either, also when only
//     the request changed: the web keeps the copy of an item with the latest updatedAt.

/** Where the web addresses a version: by its number within its item, under the issue. */
export interface VersionAddress {
  issueId: string;
  itemId: string;
  /** As it came in the path. Anything but the number of an existing version is not found. */
  version: string;
}


/** What can change on a version after it was made. */
export type VersionChanges = Partial<
  Pick<IssueItemVersionRow, 'annotations' | 'comment' | 'decision' | 'decidedAt' | 'executionSessionId' | 'endedAs' | 'sessionId' | 'requestId'>
>;

const { content: _content, ...VERSION_FIELDS } = getColumns(issueItemVersions);

// ---- read ----

/** Plans and artifacts, oldest first. Description files are listed on the issue itself. */
export function listIssueItems(tx: Tx, issueId: string): IssueItemView[] {
  requireIssue(tx, issueId);
  const rows = tx
    .select()
    .from(issueItems)
    .where(eq(issueItems.issueId, issueId))
    .orderBy(asc(issueItems.createdAt), asc(sql`rowid`))
    .all();
  return rows.map((row) => issueItemView(tx, row));
}

/** One version with its content. */
export function getVersion(tx: Tx, address: VersionAddress): IssueItemVersionDetailView {
  const { id, content } = requireVersion(tx, address);
  return { ...versionView(tx, id), content };
}

/** A version as the list of its item has it: without its content. */
export function versionView(tx: Tx, versionId: string): IssueItemVersionView {
  const [view] = versionViews(tx, eq(issueItemVersions.id, versionId));
  if (!view) throw new Error(`issue item version ${versionId} does not exist`);
  return view;
}

/** Not found unless the issue, the item and the version exist and belong together. */
export function requireVersion(tx: Tx, address: VersionAddress): IssueItemVersionRow {
  requireIssue(tx, address.issueId);
  const item = tx.select().from(issueItems).where(eq(issueItems.id, address.itemId)).get();
  if (!item || item.issueId !== address.issueId) throw notFound('item');
  const version = /^[1-9]\d*$/.test(address.version)
    ? tx
        .select()
        .from(issueItemVersions)
        .where(and(eq(issueItemVersions.issueItemId, item.id), eq(issueItemVersions.version, Number(address.version))))
        .get()
    : undefined;
  if (!version) throw notFound('版本');
  return version;
}


/** The request that brought the version, undefined when none did. */
export function requestOfVersion(tx: Tx, version: IssueItemVersionRow): RequestRow | undefined {
  if (version.sessionId === null || version.requestId === null) return undefined;
  return requestRow(findRequest(tx, version.sessionId, version.requestId));
}

function issueItemView(tx: Tx, item: IssueItemRow): IssueItemView {
  return toIssueItemView(item, versionViews(tx, eq(issueItemVersions.issueItemId, item.id)));
}

/**
 * Versions without their content, which is large, each with whether the Reporter submitted it and,
 * for an artifact, its file without the bytes. Oldest first.
 */
export function versionViews(tx: Tx, where: SQL): IssueItemVersionView[] {
  const rows = tx
    .select({
      ...VERSION_FIELDS,
      type: issueItems.type,
      fileRowId: files.id,
      fileMime: files.mime,
      fileSize: files.size,
      fileSha256: files.sha256,
      fileStored: sql<boolean>` ${files.bytes} IS NOT NULL`.mapWith(Boolean),
      fileDeviceId: files.deviceId,
      fileModifiedAt: files.modifiedAt,
      fileWidth: files.width,
      fileHeight: files.height,
      fileDevicePath: files.path,
    })
    .from(issueItemVersions)
    .innerJoin(issueItems, eq(issueItems.id, issueItemVersions.issueItemId))
    .leftJoin(files, eq(files.id, issueItemVersions.fileId))
    .where(where)
    .orderBy(asc(issueItemVersions.version))
    .all();
  return rows.map(({ type, fileRowId, fileMime, fileSize, fileSha256, fileStored, fileDeviceId, fileModifiedAt, fileWidth, fileHeight, fileDevicePath, ...row }) =>
    ({ ...toIssueItemVersionView(
      row,
      type,
      fileRowId === null || fileMime === null || fileSize === null || fileSha256 === null ? null : { id: fileRowId, mime: fileMime, size: fileSize, sha256: fileSha256, stored: fileStored, deviceId: fileDeviceId, modifiedAt: fileModifiedAt, width: fileWidth, height: fileHeight, path: fileDevicePath },
    ), ...(submittedByReporter(tx, row) ? { via: 'reporter' as const } : {}) }),
  );
}

/** The start of the request id of a plan the Reporter submitted (reports.ts). */
const REPORTER_PLAN_PREFIX = 'plan_report_';

function submittedByReporter(tx: Tx, version: Pick<IssueItemVersionRow, 'sessionId' | 'requestId'>): boolean {
  if (version.sessionId === null || version.requestId === null) return false;
  // Told by its request's id too: on the device the request is not on the timeline until the device has it (审阅组 5 B3).
  if (version.requestId.startsWith(REPORTER_PLAN_PREFIX)) return true;
  const request = requestRow(findRequest(tx, version.sessionId, version.requestId))?.data.request;
  return request?.kind === 'plan' && request.via === 'reporter';
}

/** The sha256 of the latest version of the issue's artifact of that name; undefined without one. */
export function latestArtifactSha256(tx: Tx, issueId: string, name: string): string | undefined {
  return tx
    .select({ sha256: files.sha256 })
    .from(issueItems)
    .innerJoin(issueItemVersions, eq(issueItemVersions.issueItemId, issueItems.id))
    .innerJoin(files, eq(files.id, issueItemVersions.fileId))
    .where(and(eq(issueItems.issueId, issueId), eq(issueItems.type, 'artifact'), eq(issueItems.name, name)))
    .orderBy(desc(issueItemVersions.version))
    .get()?.sha256;
}

/** The latest plan version, regardless of state or whether its source file still exists. */
export function latestPlanVersion(tx: Tx, issueId: string): number | null {
  return latestPlanOf(tx, issueId)?.version ?? null;
}

/** The latest plan version's number, what the user decided on it or how it ended, and the session that executes it. */
export function latestPlanOf(tx: Tx, issueId: string) {
  const item = findPlanItem(tx, issueId);
  if (!item) return undefined;
  return tx.select({
    version: issueItemVersions.version,
    decision: issueItemVersions.decision,
    endedAs: issueItemVersions.endedAs,
    executionSessionId: issueItemVersions.executionSessionId,
  }).from(issueItemVersions)
    .where(eq(issueItemVersions.issueItemId, item.id))
    .orderBy(desc(issueItemVersions.version)).limit(1).get();
}

// ---- write ----

/**
 * A plan was submitted: that is the next version of the issue's plan. The issue gets its plan item
 * with the first one. endedAs: a plan that came after its issue ended never waits. The version keeps
 * the latest version of each of the issue's artifacts (artifactVersions): in a report, its artifacts
 * are made before its plan, in the same transaction, so they are among them. Returns the version, for
 * the request on the timeline to point to; the versions it cancels are sessions/plan-requests.ts's.
 */
export function addPlanVersion(
  tx: Tx,
  session: Pick<SessionRow, 'id' | 'issueId'>,
  requestId: string,
  plan: Plan,
  timestamp: string,
  endedAs: IssueItemVersionRow['endedAs'] = null,
): IssueItemVersionRow {
  const existing = findPlanItem(tx, session.issueId);
  const item = existing
    ? claimVersion(tx, existing, timestamp)
    : createItem(tx, { issueId: session.issueId, type: 'plan', name: null }, timestamp);
  return tx.insert(issueItemVersions)
    .values({
      id: newId('iiv'),
      issueItemId: item.id,
      version: item.lastVersion,
      content: plan.plan,
      filePath: plan.planFilePath ?? null,
      sessionId: session.id,
      requestId,
      annotations: [],
      endedAs,
      artifactVersions: latestArtifactVersions(tx, session.issueId),
      createdAt: timestamp,
      updatedAt: timestamp,
    })
    .returning()
    .get();
}

/**
 * The id of the latest version of each of the issue's artifacts, by the artifact's item id: what a
 * plan's version keeps of them when it is made. `{}` for an issue without artifacts.
 */
function latestArtifactVersions(tx: Tx, issueId: string): Record<string, string> {
  const rows = tx
    .select({ itemId: issueItems.id, versionId: issueItemVersions.id })
    .from(issueItems)
    .innerJoin(issueItemVersions, eq(issueItemVersions.issueItemId, issueItems.id))
    .where(and(eq(issueItems.issueId, issueId), eq(issueItems.type, 'artifact')))
    .orderBy(asc(issueItems.createdAt), asc(issueItemVersions.version))
    .all();
  // Oldest first: each artifact's last row, its highest number, is the one that stays.
  return Object.fromEntries(rows.map((row) => [row.itemId, row.versionId]));
}

/**
 * A file of an artifacts submission: the next version of the issue's artifact of its name, which its
 * first file makes. Versions are numbered within the artifact. Returns the version's id and its file's.
 */
export function addArtifactVersion(
  tx: Tx,
  session: Pick<SessionRow, 'id' | 'issueId'>,
  file: NewFile,
  timestamp: string,
): { id: string; fileId: string } {
  const existing = tx
    .select()
    .from(issueItems)
    .where(and(eq(issueItems.issueId, session.issueId), eq(issueItems.type, 'artifact'), eq(issueItems.name, file.name)))
    .get();
  const item = existing
    ? claimVersion(tx, existing, timestamp)
    : createItem(tx, { issueId: session.issueId, type: 'artifact', name: file.name }, timestamp);
  return addFileVersion(tx, session, item, file, timestamp);
}

/**
 * The file first, then the version that points at it, with the number the item has just claimed.
 * Where the file was is only on the file, and so is its text: the version's content stays empty.
 */
function addFileVersion(
  tx: Tx,
  session: Pick<SessionRow, 'id' | 'issueId'>,
  item: IssueItemRow,
  file: NewFile,
  timestamp: string,
): { id: string; fileId: string } {
  const fileId = insertFile(tx, session.issueId, file, timestamp);
  const id = newId('iiv');
  tx.insert(issueItemVersions)
    .values({
      id,
      issueItemId: item.id,
      version: item.lastVersion,
      content: '',
      filePath: null,
      fileId,
      sessionId: session.id,
      requestId: null,
      annotations: [],
      createdAt: timestamp,
      updatedAt: timestamp,
    })
    .run();
  return { id, fileId };
}

/**
 * Changes a version. Its updatedAt and its item's move on, also without changes: that is how the
 * web learns that something about the version has changed. Returns what to push; the item in it is
 * read now, so a request that changes along with the version has to be changed before.
 */
export function updateVersion(tx: Tx, versionId: string, changes: VersionChanges, timestamp: string): WebEvent {
  const previous = tx.select().from(issueItemVersions).where(eq(issueItemVersions.id, versionId)).get();
  if (!previous) throw new Error(`issue item version ${versionId} does not exist`);
  tx.update(issueItemVersions)
    .set({ ...changes, updatedAt: nextUpdatedAt(previous.updatedAt, timestamp) })
    .where(eq(issueItemVersions.id, versionId))
    .run();
  touchPlanActivity(tx, versionId, timestamp);
  const item = tx.select().from(issueItems).where(eq(issueItems.id, previous.issueItemId)).get();
  if (!item) throw new Error(`issue item ${previous.issueItemId} does not exist`);
  return issueItemUpdated(tx, touchItem(tx, item, timestamp));
}

/**
 * Of the items these versions belong to, the ones without another version: deleting the versions
 * leaves them empty, and they go too. Session removal and deleting a batch of artifacts both ask.
 */
export function itemsLeftEmpty(tx: Tx, versions: Pick<IssueItemVersionRow, 'id' | 'issueItemId'>[]): string[] {
  const going = new Set(versions.map((v) => v.id));
  return [...new Set(versions.map((v) => v.issueItemId))].filter((itemId) =>
    tx
      .select({ id: issueItemVersions.id })
      .from(issueItemVersions)
      .where(eq(issueItemVersions.issueItemId, itemId))
      .all()
      .every((v) => going.has(v.id)),
  );
}

/**
 * Items that lost some of their versions and still have others: their updatedAt moves on. Returns
 * an issue.item.updated for each, with the versions it has now.
 */
export function itemLostVersions(tx: Tx, itemIds: string[], timestamp: string): WebEvent[] {
  return itemIds.map((itemId) => {
    const item = tx.select().from(issueItems).where(eq(issueItems.id, itemId)).get();
    if (!item) throw new Error(`issue item ${itemId} does not exist`);
    return issueItemUpdated(tx, touchItem(tx, item, timestamp));
  });
}

/** What to push for the item of a version that has just been made. */
export function versionAdded(tx: Tx, versionId: string): WebEvent {
  const item = tx
    .select(getColumns(issueItems))
    .from(issueItems)
    .innerJoin(issueItemVersions, eq(issueItemVersions.issueItemId, issueItems.id))
    .where(eq(issueItemVersions.id, versionId))
    .get();
  if (!item) throw new Error(`issue item version ${versionId} does not exist`);
  return issueItemUpdated(tx, item);
}

/** The plan of the issue: the oldest item of that type. Nothing makes a second one. */
export function findPlanItem(tx: Tx, issueId: string): IssueItemRow | undefined {
  return tx
    .select()
    .from(issueItems)
    .where(and(eq(issueItems.issueId, issueId), eq(issueItems.type, 'plan')))
    .orderBy(asc(issueItems.createdAt), asc(sql`rowid`))
    .limit(1)
    .get();
}

/** A new item, made with its first version: that one is version 1. */
function createItem(
  tx: Tx,
  item: Pick<IssueItemRow, 'issueId' | 'type' | 'name'>,
  timestamp: string,
): IssueItemRow {
  return tx
    .insert(issueItems)
    .values({ id: newId('ii'), ...item, lastVersion: 1, createdAt: timestamp, updatedAt: timestamp })
    .returning()
    .get();
}

/** The item gets a new version: its counter goes one up (lastVersion is that version's number), with its updatedAt. */
function claimVersion(tx: Tx, item: IssueItemRow, timestamp: string): IssueItemRow {
  return tx
    .update(issueItems)
    .set({ lastVersion: sql`${issueItems.lastVersion} + 1`, updatedAt: nextUpdatedAt(item.updatedAt, timestamp) })
    .where(eq(issueItems.id, item.id))
    .returning()
    .get()!;
}

function touchItem(tx: Tx, item: IssueItemRow, timestamp: string): IssueItemRow {
  return tx
    .update(issueItems)
    .set({ updatedAt: nextUpdatedAt(item.updatedAt, timestamp) })
    .where(eq(issueItems.id, item.id))
    .returning()
    .get();
}

function issueItemUpdated(tx: Tx, item: IssueItemRow): WebEvent {
  return { type: 'issue.item.updated', issueId: item.issueId, item: issueItemView(tx, item) };
}
