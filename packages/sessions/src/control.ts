import {
  type Ctx,
  inputIdOf,
  inputsIn,
  iso,
  lastOrd,
  ownWords,
  sessionRow,
  setDelivery,
  statusItems,
  updateSession,
} from './context.ts';
import { endSession } from './end.ts';
import { SessionsError, type Tx } from './host.ts';
import { writeEvent } from './outbox.ts';
import { NO_WAITS } from './wait.ts';
import { insertItem } from './store.ts';
import { inputsUnhandled, interruptOutcome } from './reads.ts';
import { asSessions, OWN_TABLES, type SessionRow } from './schema.ts';
import { asks, pendingRequests, withdraw } from './requests.ts';
import { manualUsage } from './quota.ts';
import type { ConfigurePatch, InterruptResult, OpenOptions } from './types.ts';

// What the package's users call, each in their own transaction (K11): open, interrupt, stop (send is in input.ts).
// They only write; the lane looks at the session once the caller's code has run (queueMicrotask). A
// rolled back transaction leaves nothing for it to see, so nothing is sent.

/**
 * The row a session is opened with: the package's and the server's proxy's (its replica's first row) alike
 * (sessions-on-device.md 问题 1).
 */
export function openRow(options: OpenOptions, id: string, now: string): typeof asSessions.$inferInsert {
  return {
    id,
    owner: options.owner,
    deviceId: options.deviceId,
    cwd: options.cwd,
    agent: options.agent,
    provider: options.agent === 'claude' ? (options.provider ?? 'subscription') : null,
    claudeCredentialUserId:
      options.agent === 'claude' && options.provider === 'api' ? (options.claudeCredentialUserId ?? null) : null,
    model: options.model ?? null,
    effort: options.effort ?? null,
    launch: options.launch ?? {},
    observeGit: options.observeGit ?? true,
    autoInput: options.autoInput ?? null,
    policy: {
      afterHalt: options.policy?.afterHalt ?? 'resume',
      tasks: options.policy?.tasks ?? null,
      ...(options.policy?.statusItems ? { statusItems: true } : {}),
    },
    status: 'starting',
    createdAt: now,
    updatedAt: now,
  };
}

/** Opens a session; one with options.id there already is returned as it is (D5: the proxy's open may come twice). */
export function open(ctx: Ctx, tx: Tx, options: OpenOptions): string {
  if (options.id !== undefined && sessionRow(tx, options.id)) return options.id;
  const id = options.id ?? ctx.host.newId();
  tx.insert(asSessions)
    .values(openRow(options, id, iso(ctx.host.now())))
    .run();
  ctx.soon(id);
  return id;
}

/**
 * What the server asks of the session besides its launch (issue-on-sessions.md 问题 2「policy」): the policy's items
 * the patch names change, the rest stay; quota 'manual' makes the current wait for the usage limit one that does
 * not go on by itself (cancelled; nothing when there is none), 'end' ends it (the old module's endWait). requests
 * 'withdraw': the requests still waiting go as at a stop by its user (requests.ts withdraw), the old module's
 * withdrawPending when the issue went to To Merge. Only writes: no event.
 */
export function configure(ctx: Ctx, tx: Tx, sessionId: string, patch: ConfigurePatch): void {
  const row = existing(tx, sessionId);
  const now = iso(ctx.host.now());
  const withdrawn =
    patch.requests === 'withdraw' && asks(row)
      ? pendingRequests(tx, sessionId).flatMap((item) => withdraw(tx, row, item, now))
      : [];
  const policy = {
    afterHalt: patch.afterHalt ?? row.policy.afterHalt,
    tasks: patch.tasks === undefined ? row.policy.tasks : patch.tasks,
    ...((patch.statusItems ?? row.policy.statusItems) ? { statusItems: true } : {}),
  };
  const changes: Partial<SessionRow> = {
    ...(JSON.stringify(policy) !== JSON.stringify(row.policy) ? { policy } : {}),
    // No tasks to watch: a wait begun is over (review rl-p6-rev2 S5).
    ...(policy.tasks === null && row.backgroundWaitSince !== null ? { backgroundWaitSince: null } : {}),
    ...(patch.autoInput !== undefined && JSON.stringify(patch.autoInput) !== JSON.stringify(row.autoInput)
      ? { autoInput: patch.autoInput }
      : {}),
    ...(patch.quota === 'manual' ? manualUsage(row, 'cancelled') : {}),
    ...(patch.quota === 'end' && row.usage !== null ? { usage: null } : {}),
  };
  if (Object.keys(changes).length === 0 && withdrawn.length === 0) return;
  if (Object.keys(changes).length > 0) updateSession(tx, sessionId, changes, now);
  ctx.soon(sessionId);
}

/** The session's state for a call: it must exist. */
function existing(tx: Tx, sessionId: string): SessionRow {
  const row = sessionRow(tx, sessionId);
  if (!row) throw new SessionsError('not_found', `no session ${sessionId}`);
  return row;
}

/**
 * Interrupts the turn there is at this moment, and only that one: it records which turn and after
 * which input, and the lane sends it ahead of the inputs that come later. Each call that returns turn
 * is an intent of its own and sends its command, a second one in the same turn too. Background tasks
 * alone, an idle session and one that is not running get no command.
 */
export function interrupt(ctx: Ctx, tx: Tx, sessionId: string): InterruptResult {
  const row = existing(tx, sessionId);
  const outcome = interruptOutcome(
    row,
    row.status === 'running' && !row.turnActive && inputsUnhandled(tx, OWN_TABLES, sessionId),
  );
  if (outcome !== 'turn') return outcome;
  const now = iso(ctx.host.now());
  updateSession(
    tx,
    sessionId,
    {
      interruptPending: true,
      interruptTurn: row.turnCount + 1,
      interruptAfter: lastOrd(tx, sessionId),
      interruptSeq: row.interruptSeq + 1,
    },
    now,
  );
  // The timeline's line of the interrupt (I25): it becomes the turn's end in place when an input follows (ingest.ts).
  if (!statusItems(row)) {
    ctx.soon(sessionId);
    return 'turn';
  }
  const item = insertItem(tx, { sessionId, data: { kind: 'interrupt' }, turn: row.turnCount + 1 }, now);
  ctx.soon(sessionId, { created: [item.id] });
  return 'turn';
}

/**
 * Stops the session. Not started yet: ended at once, nothing sent. Ended already: the reason stays,
 * its queued inputs fail. Otherwise the stop goes out and the inputs queued until now fail with the
 * end that follows. The package's own words never show among them (kb/plans/coordinator/
 * sessions-recovery.md「包自己写的话在哪都不列」): they fail here, quietly.
 */
export function stop(ctx: Ctx, tx: Tx, sessionId: string): void {
  let row = existing(tx, sessionId);
  const now = iso(ctx.host.now());
  // The package's own words, read before the waits are cleared (the usage limit's continue: review cb-p4-rv R5).
  const own = ownWords(row);
  // A recovery claimed, its start not out: it never came back. Ended again as it was (no second ended).
  if (row.status === 'starting' && row.startSentAt === null && row.recover)
    row = updateSession(tx, sessionId, { status: 'ended', recover: null }, now);
  if (row.status === 'ended') {
    // Everything automatic on it is cancelled, without a resumed; the inputs queued before the stop fail
    // (the package's own words quietly). An input after it brings the session back.
    // A compaction it was to come back for will not happen (review rl-p6-rev2 B2).
    updateSession(
      tx,
      sessionId,
      { stopRequested: true, stopAfter: lastOrd(tx, sessionId), ...NO_WAITS, compacting: null },
      now,
    );
    const failed = inputsIn(tx, sessionId, ['queued']);
    // Stopped by its user: what still waits for the user and cannot be answered any more is cancelled (requests.ts).
    const withdrawn = asks(row) ? pendingRequests(tx, sessionId).flatMap((item) => withdraw(tx, row, item, now)) : [];
    for (const item of failed) {
      setDelivery(tx, item, 'failed', now);
      if (own.includes(item.id)) continue;
      writeEvent(
        tx,
        row,
        'input_failed',
        `item:${item.id}`,
        { at: now, input: inputIdOf(item), error: { code: 'session_ended', message: 'the session has ended' } },
        now,
      );
    }
    ctx.soon(sessionId, { updated: [...failed.map((item) => item.id), ...withdrawn] });
    return;
  }
  // Everything automatic on it ends here, without a resumed: the ended will be its end. The package's own
  // words still queued fail now, so that the ended lists only the user's: by the end the claim that names
  // them may be gone (a session.started before it clears it), the usage limit's continue is cleared here.
  const quiet = inputsIn(tx, sessionId, ['queued']).filter((item) => own.includes(item.id));
  for (const item of quiet) setDelivery(tx, item, 'failed', now);
  const stopping = updateSession(
    tx,
    sessionId,
    { stopRequested: true, stopAfter: lastOrd(tx, sessionId), usage: null, offline: null },
    now,
  );
  if (row.startSentAt === null && row.status === 'starting') endSession(tx, stopping, {}, now);
  ctx.soon(sessionId, { updated: quiet.map((item) => item.id) });
}
