import { questionRow } from './questions.ts';
import { resolveArtifact } from './artifacts.ts';
import { refuse } from '../refusal.ts';
import { and, eq, max } from 'drizzle-orm';
import type { Tx } from '../host.ts';
import { crdFlags, type FlagRow } from '../schema.ts';
import { insertFlag, NOT_MUTED, noticeText, patchFlag, recordNotice } from '../store.ts';
import { taskRow } from './tasks.ts';

/** A blocking Flag says which Task it holds up: that is how the check of the Task knows (clocks/task-check.ts). */
function requireTask(tx: Tx, id: string, links: readonly string[]) {
  if (!links.some((ref) => /^T[1-9]\d*$/.test(ref) && taskRow(tx, id, Number(ref.slice(1))))) refuse({ kind: 'flag_task' });
}

export function flagRow(tx: Tx, id: string, n: number) {
  return tx
    .select()
    .from(crdFlags)
    .where(and(eq(crdFlags.coordinatorId, id), eq(crdFlags.n, n)))
    .get();
}
export function allFlags(tx: Tx, id: string): FlagRow[] {
  return tx.select().from(crdFlags).where(eq(crdFlags.coordinatorId, id)).orderBy(crdFlags.n).all();
}
export function openFlag(
  tx: Tx,
  id: string,
  input: {
    title: string;
    impact: string;
    blocking: boolean;
    state?: string;
    links?: string[];
    at: string;
    entry: number;
  },
): FlagRow {
  const { title, impact, blocking, state, links, at, entry } = input;
  const resolved = (links ?? []).map((ref) => {
    if (/^Q\d+$/.test(ref) && (!/^Q[1-9]\d*$/.test(ref) || !questionRow(tx, id, Number(ref.slice(1)))))
      refuse({ kind: 'missing_question', ref });
    if (!/^A\d/.test(ref)) return ref;
    if (!resolveArtifact(tx, id, ref)) refuse({ kind: 'missing_artifact', ref, versions: [] });
    return ref;
  });
  if (blocking) requireTask(tx, id, resolved);
  const last = tx
    .select({ n: max(crdFlags.n) })
    .from(crdFlags)
    .where(eq(crdFlags.coordinatorId, id))
    .get();
  const row: FlagRow = {
    coordinatorId: id,
    n: (last?.n ?? 0) + 1,
    title,
    impact,
    blocking,
    blockingSince: blocking ? at : null,
    state: state ?? null,
    status: 'open',
    statusSince: at,
    links: resolved,
    createdEntry: entry,
    createdAt: at,
    updatedAt: at,
    ...NOT_MUTED,
  };
  insertFlag(tx, row);
  if (blocking) recordFlagNotice(tx, row, entry, at);
  return row;
}

/** 11b「通知」: an open Flag starts to block (made blocking, or changed to). Its occurrence: the entry that did it. */
function recordFlagNotice(tx: Tx, flag: Pick<FlagRow, 'coordinatorId' | 'n' | 'title'>, entry: number, at: string) {
  recordNotice(tx, {
    coordinatorId: flag.coordinatorId,
    event: 'flag',
    ref: 'F' + flag.n,
    occurrence: entry,
    payload: { title: noticeText(flag.title) },
    at,
  });
}
export function updateFlag(
  tx: Tx,
  id: string,
  n: number,
  patch: { impact?: string; blocking?: boolean; state?: string; status?: 'closed' },
  at: string,
  /** The entry of the call that changes it. */
  entry: number,
) {
  const old = flagRow(tx, id, n);
  if (!old || old.status === 'closed') refuse({ kind: 'closed_flag' });
  if (Object.values(patch).every((v) => v === undefined)) refuse({ kind: 'empty_flag_update' });
  const blocking = patch.status === 'closed' ? false : (patch.blocking ?? old.blocking);
  if (blocking && !old.blocking) requireTask(tx, id, old.links);
  patchFlag(tx, id, n, {
    ...NOT_MUTED,
    ...patch,
    blocking,
    blockingSince: blocking ? (old.blockingSince ?? at) : null,
    statusSince: patch.status ? at : old.statusSince,
    updatedAt: at,
  });
  if (blocking && !old.blocking) recordFlagNotice(tx, old, entry, at);
}
