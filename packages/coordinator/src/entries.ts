import { and, eq, inArray, isNotNull, not, or, sql, type SQL } from 'drizzle-orm';
import type { Tx } from './host.ts';
import { crdEntries, type EntryRow } from './schema.ts';

// Who sees an entry (kb/plans/coordinator/coordinator-interactions.md「在会话里直接谈」): the two judgements
// of the Thread every layer asks, here once. At the top of src/ so that the work layer and the Components
// can import them as well as the control layer.

/** The user's words said in a Worker's own session (via session), not to the Router nor through it. */
export function saidInSession(entry: Pick<EntryRow, 'kind' | 'content'>): boolean {
  return entry.kind === 'user.message' && entry.content.via === 'session';
}

export function privateSpeech(entry: Pick<EntryRow, 'kind' | 'content' | 'expects'>): boolean {
  return saidInSession(entry) && entry.expects === null;
}

/** The kinds an entry of which, expecting nothing, is the user's talk with a Worker or its reply to it. */
const HIDABLE = ['user.message', 'worker.turn_end'] as const;

/** Both forms of waiting can still change. Includes private messages, whose expects is null. */
export const waitingEntry = () => inArray(crdEntries.held, ['attachments', 'worker']);

/** Queued user messages and the queued summary request addressed to this Worker. */
export function waitingForWorker(id: string, name: string) {
  return and(
    eq(crdEntries.coordinatorId, id),
    waitingEntry(),
    or(
      eq(crdEntries.to, name),
      and(eq(crdEntries.kind, 'system.event'), sql`json_extract(${crdEntries.content}, '$.worker') = ${name}`),
    ),
  );
}

export function hasWaitingInputs(tx: Tx, id: string, name: string): boolean {
  return (
    tx.select({ seq: crdEntries.seq }).from(crdEntries).where(waitingForWorker(id, name)).limit(1).get() !== undefined
  );
}

/**
 * Words the user cancelled before they were given to anyone: nobody but the user sees them, and they count
 * for nothing said. The other reasons of dropped words do not hide them.
 */
export function cancelled(entry: Pick<EntryRow, 'held' | 'heldDetail'>): boolean {
  return entry.held === 'dropped' && entry.heldDetail?.kind === 'cancelled';
}

/** The entries not cancelled, as a condition on crd_entries. */
export function notCancelled(): SQL {
  return sql`coalesce(json_extract(${crdEntries.heldDetail}, '$.kind'), '') <> 'cancelled'`;
}

const HIDABLE_EVENTS = ['input_failed', 'input_unknown', 'worker_idle'] as const;

/**
 * Not there for the Router's and Workers' tools: the words said in a Worker's session and the turns only
 * they caused, including failures to deliver those inputs, words the user cancelled, and idle records for
 * Workers with unfinished Tasks. The host's reads show them.
 */
export function hiddenFromRouter(
  entry: Pick<EntryRow, 'kind' | 'expects' | 'content' | 'held' | 'heldDetail'>,
): boolean {
  return (
    cancelled(entry) ||
    (entry.expects === null &&
      ((HIDABLE as readonly string[]).includes(entry.kind) ||
        (entry.kind === 'system.event' &&
          (HIDABLE_EVENTS.some((event) => event === entry.content.event) ||
            (entry.content.event === 'attachment_delivery_failed' && entry.content.via === 'session')))))
  );
}

/** hiddenFromRouter as a condition on crd_entries: the entries that are there for the tools. */
export function visibleToRouter(): SQL {
  const systemEvent = and(
    eq(crdEntries.kind, 'system.event'),
    or(
      inArray(sql`coalesce(json_extract(${crdEntries.content}, '$.event'), '')`, [...HIDABLE_EVENTS]),
      sql`coalesce(json_extract(${crdEntries.content}, '$.event') = 'attachment_delivery_failed' and json_extract(${crdEntries.content}, '$.via') = 'session', 0)`,
    ),
  );
  return and(
    notCancelled(),
    or(isNotNull(crdEntries.expects), not(or(inArray(crdEntries.kind, [...HIDABLE]), systemEvent)!)),
  )!;
}
