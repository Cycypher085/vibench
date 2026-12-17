import type { PendingInput } from '@vibench/http';
import { and, eq, inArray, ne, notExists } from 'drizzle-orm';
import { asCommands, asReplicaItems } from '@vibench/sessions';
import type { Tx } from '../../db/client.ts';
import { onDevice } from './facts.ts';

// The inputs of a session on the device that are not on its timeline yet (Session.pendingInputs, 6BC): the proxy's,
// which the runtime hands over once it made it (useProxyInputs). A session of the old tables has none.
// The proxy reads them from the transaction it is given, so any runtime's reader answers for any database: several
// runtimes in one process (the tests) each add theirs, and one closing leaves the others' (审阅组 6 S6).

type Reader = (sessionId: string, tx: Tx) => PendingInput[];

const readers = new Set<Reader>();

/** The runtime's proxy answers pendingInputs from now on; the returned function takes it back. */
export function useProxyInputs(read: Reader): () => void {
  readers.add(read);
  return () => {
    readers.delete(read);
  };
}

function currentReader(): Reader | undefined {
  let last: Reader | undefined;
  for (const read of readers) last = read;
  return last;
}

export function pendingInputsOf(tx: Tx, sessionId: string): PendingInput[] {
  const reader = currentReader();
  if (!reader || !onDevice(tx, sessionId)) return [];
  return reader(sessionId, tx);
}

/**
 * The pending inputs of several sessions (an issue's, a list's), by session; those with none are left out. Only the
 * sessions with a send whose input is not on the replica's timeline are read one by one: the proxy's pendingInputs
 * lists nothing else, and a list's statements do not grow with its sessions (review rl-p6-rev8 B3).
 */
export function pendingInputsFor(tx: Tx, sessions: { id: string }[]): Map<string, PendingInput[]> {
  const byId = new Map<string, PendingInput[]>();
  if (!currentReader() || !sessions.length) return byId;
  for (const sessionId of withSendsOffTimeline(tx, sessions.map((session) => session.id))) {
    const inputs = pendingInputsOf(tx, sessionId);
    if (inputs.length > 0) byId.set(sessionId, inputs);
  }
  return byId;
}

/** Of the sessions, those with a send whose input is not on the replica's timeline. */
export function withSendsOffTimeline(tx: Tx, sessionIds: string[], excludeFailed = false): string[] {
  return tx
    .selectDistinct({ id: asCommands.sessionId })
    .from(asCommands)
    .where(
      and(
        inArray(asCommands.sessionId, sessionIds),
        eq(asCommands.kind, 'send'),
        excludeFailed ? ne(asCommands.state, 'failed') : undefined,
        notExists(
          tx
            .select({ id: asReplicaItems.id })
            .from(asReplicaItems)
            .where(and(eq(asReplicaItems.sessionId, asCommands.sessionId), eq(asReplicaItems.inputUuid, asCommands.key))),
        ),
      ),
    )
    .all()
    .map((row) => row.id);
}
