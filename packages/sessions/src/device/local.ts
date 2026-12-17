import type { Sessions } from '../sessions.ts';

/**
 * The local device's entry (sessions-on-device.md「新模块」, phase 3 Q7 #2): the sessions run where their
 * device is, so the package is told of it once, at start. The hello is put together here: alive lists the
 * processes still running (none after a Dispatcher's restart, whose processes died with it), so that a
 * session the store has as running without one is recorded as gone. Then the tidy-up after a restart and
 * the lanes let go: what the server has to allow (D18) is held by the gate until the device sync opens it.
 */
export function attachLocal(
  sessions: Sessions,
  deviceId: string,
  alive: { sessionId: string; lastSeq: number }[] = [],
): void {
  sessions.reconcile({
    dispatcher: { id: deviceId },
    sessions: alive.map((entry) => ({ sessionId: entry.sessionId, alive: true, lastSeq: entry.lastSeq })),
  });
  sessions.recoverAfterRestart();
  sessions.deviceReady(deviceId);
}
