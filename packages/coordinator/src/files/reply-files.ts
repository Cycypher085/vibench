import { and, asc, desc, eq, isNull, lt } from 'drizzle-orm';
import { type Ctx, coordinatorRow } from '../context.ts';
import { crdArtifacts, crdCoordinators, crdEntries, crdWorkerSessions, type EntryRow } from '../schema.ts';
import type { NewEntry } from '../store.ts';
import { recordReplyFiles } from '../store.ts';
import { baseName } from './paths.ts';
import { mentionedPaths } from './mentions.ts';

// The files a Worker's reply mentions (kb/plans/coordinator/artifacts.md「回复里提到的文件」and「审阅之后
// 的修订」B4): looked up on the device after the worker.turn_end is written, outside any transaction,
// and recorded beside it (crd_reply_files), never in its content. A turn_end that is not completed or
// mentions no path is marked looked up when written, so it does not hold the Thread's watermark. One
// that cannot reach the device is tried again after replyFilesRetryMs; after a day it is given up on.

export const replyLookupKey = (coordinatorId: string, seq: number) => coordinatorId + '/' + seq;

/** The paths of a turn's reply, as the device has them: against the Worker's directory and the device's home. */
function paths(ctx: Ctx, deviceId: string, content: Record<string, unknown>): string[] {
  if (content.outcome !== 'completed' || typeof content.reply !== 'string' || typeof content.cwd !== 'string')
    return [];
  const home = ctx.host.deviceHome?.(deviceId);
  return mentionedPaths(content.reply, {
    cwd: content.cwd,
    ...(home === undefined ? {} : { home }),
    limit: ctx.limits.mentionLimit,
  });
}

/** A worker.turn_end about to be written: looked up already when there is nothing to look up. */
export function withReplyCheck(ctx: Ctx, deviceId: string, entry: NewEntry): { entry: NewEntry; pending: boolean } {
  if (entry.kind !== 'worker.turn_end') return { entry, pending: false };
  const pending = paths(ctx, deviceId, entry.content).length > 0;
  return { entry: pending ? entry : { ...entry, filesCheckedAt: entry.at }, pending };
}

/** A look-up after the current synchronous code (after the commit of the turn_end, recover(), reopen). */
export function scheduleReplyFiles(ctx: Ctx, coordinatorId?: string): void {
  if (ctx.closed) return;
  queueMicrotask(() => checkReplyFiles(ctx, coordinatorId));
}

/** Looks up every turn_end of open coordinators still to look up whose next try is due. */
export function checkReplyFiles(ctx: Ctx, coordinatorId?: string): void {
  if (ctx.closed) return;
  const rows = ctx.db
    .select({ coordinatorId: crdEntries.coordinatorId, seq: crdEntries.seq })
    .from(crdEntries)
    .innerJoin(crdCoordinators, eq(crdCoordinators.id, crdEntries.coordinatorId))
    .where(
      and(
        eq(crdEntries.kind, 'worker.turn_end'),
        isNull(crdEntries.filesCheckedAt),
        eq(crdCoordinators.status, 'open'),
        coordinatorId === undefined ? undefined : eq(crdEntries.coordinatorId, coordinatorId),
      ),
    )
    .orderBy(asc(crdEntries.coordinatorId), asc(crdEntries.seq))
    .all();
  const now = ctx.host.now().getTime();
  for (const row of rows) {
    const k = replyLookupKey(row.coordinatorId, row.seq);
    if (ctx.pending.lookups.has(k) || (ctx.pending.lookupAfter.get(k) ?? 0) > now) continue;
    ctx.pending.lookups.add(k);
    void lookUp(ctx, row.coordinatorId, row.seq)
      .catch((error: unknown) => {
        ctx.pending.lookupAfter.set(k, ctx.host.now().getTime() + ctx.limits.replyFilesRetryMs);
        ctx.log.error('looking up the files of a reply failed', {
          coordinatorId: row.coordinatorId,
          seq: row.seq,
          error: String(error),
        });
      })
      .finally(() => {
        ctx.pending.lookups.delete(k);
        if (!ctx.closed) ctx.kick(row.coordinatorId);
      });
  }
}

async function lookUp(ctx: Ctx, coordinatorId: string, seq: number): Promise<void> {
  const coordinator = coordinatorRow(ctx.db, coordinatorId);
  const entry = ctx.db
    .select()
    .from(crdEntries)
    .where(and(eq(crdEntries.coordinatorId, coordinatorId), eq(crdEntries.seq, seq)))
    .get();
  if (!coordinator || !entry || entry.filesCheckedAt !== null) return;
  const k = replyLookupKey(coordinatorId, seq);
  const at = ctx.now();
  if (ctx.host.now().getTime() - Date.parse(entry.at) > ctx.limits.replyFilesGiveUpMs) {
    ctx.db.transaction((tx) => recordReplyFiles(tx, coordinatorId, seq, [], at));
    ctx.pending.lookupAfter.delete(k);
    return;
  }
  const deadline = ctx.host.now().getTime() + ctx.limits.replyFilesWaitMs;
  const found: DocumentStat[] = [];
  for (const path of paths(ctx, coordinator.deviceId, entry.content)) {
    const timeoutMs = deadline - ctx.host.now().getTime();
    if (timeoutMs <= 0) {
      ctx.pending.lookupAfter.set(k, ctx.host.now().getTime() + ctx.limits.replyFilesRetryMs);
      return;
    }
    const stat = await ctx.files.statFile(coordinator.deviceId, path, { timeoutMs });
    if (ctx.closed) return;
    if (ctx.host.now().getTime() >= deadline || (!stat.ok && stat.error.retryable)) {
      ctx.pending.lookupAfter.set(k, ctx.host.now().getTime() + ctx.limits.replyFilesRetryMs);
      return;
    }
    if (stat.ok) found.push({ path, ...stat.value });
  }
  ctx.pending.lookupAfter.delete(k);
  ctx.db.transaction((tx) => {
    const current = tx
      .select({ filesCheckedAt: crdEntries.filesCheckedAt })
      .from(crdEntries)
      .where(and(eq(crdEntries.coordinatorId, coordinatorId), eq(crdEntries.seq, seq)))
      .get();
    if (!current || current.filesCheckedAt !== null) return;
    const start = turnStart(tx, entry);
    const artifacts = tx
      .select({
        n: crdArtifacts.n,
        version: crdArtifacts.version,
        path: crdArtifacts.path,
        name: crdArtifacts.name,
        size: crdArtifacts.size,
      })
      .from(crdArtifacts)
      .where(and(eq(crdArtifacts.coordinatorId, coordinatorId), lt(crdArtifacts.entry, seq)))
      .orderBy(desc(crdArtifacts.entry))
      .all();
    const files = found.map((file) => {
      const prior = artifacts.find((a) => a.path === file.path);
      return {
        path: file.path,
        artifact: prior?.n ?? null,
        artifactVersion: prior ? (prior.version ?? 1) : null,
        unsubmitted: isUnsubmitted(file, start, artifacts),
      };
    });
    recordReplyFiles(tx, coordinatorId, seq, files, at);
  });
}

type DocumentStat = { path: string; size: number; modifiedAt: string };

function isUnsubmitted(file: DocumentStat, start: number, artifacts: { name: string; size: number }[]) {
  return (
    /\.(md|markdown|html?|pdf|docx)$/i.test(file.path) &&
    Date.parse(file.modifiedAt) > start &&
    !artifacts.some((a) => a.name === baseName(file.path) && a.size === file.size)
  );
}

function turnStart(tx: Ctx['db'], entry: EntryRow): number {
  if (!entry.sessionId) return Infinity;
  const previous = tx
    .select({ at: crdEntries.at })
    .from(crdEntries)
    .where(
      and(
        eq(crdEntries.coordinatorId, entry.coordinatorId),
        eq(crdEntries.sessionId, entry.sessionId),
        eq(crdEntries.kind, 'worker.turn_end'),
        lt(crdEntries.seq, entry.seq),
      ),
    )
    .orderBy(desc(crdEntries.seq))
    .limit(1)
    .get();
  if (previous) return Date.parse(previous.at);
  // Turn events come from the device. Only session registration uses the host clock.
  const session = tx
    .select({ at: crdWorkerSessions.startedAt })
    .from(crdWorkerSessions)
    .where(eq(crdWorkerSessions.sessionId, entry.sessionId))
    .get();
  return session ? Date.parse(session.at) - 2000 : Infinity;
}
