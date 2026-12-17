// Numbers the events of the sessions a SessionManager runs and hands each one to the outlet at once. Nothing is
// kept: the outlet is the sessions package (local-runner.ts), whose store on this device is these sessions'
// event log. Nothing goes over the connection either; since B10 the server takes events from the package's
// sync, never from a driver.
import type { EventName, EventPayload, SessionEvent } from '@vibench/sessions';

type Outlet = (event: SessionEvent) => void;

export class EventLog {
  private outlet?: Outlet;
  /** The seq of the newest event of each session this process has begun. */
  private readonly lastSeq = new Map<string, number>();

  /** now: the clock an event's ts is read from (the local runner's tests give their own). */
  constructor(private readonly now: () => Date = () => new Date()) {}

  /** From now on each event goes to `outlet` as it is made. */
  online(outlet: Outlet): void {
    this.outlet = outlet;
  }

  /** A session (re)starts: its next event is numbered firstSeq, or after what it has had in this process. */
  begin(sessionId: string, firstSeq = 1): void {
    this.lastSeq.set(sessionId, Math.max(this.lastSeq.get(sessionId) ?? 0, firstSeq - 1));
  }

  append<Name extends EventName>(sessionId: string, name: Name, payload: EventPayload<Name>): SessionEvent {
    const last = this.lastSeq.get(sessionId);
    if (last === undefined) throw new Error(`event for a session that was never begun: ${sessionId}`);
    const event = {
      kind: 'event',
      name,
      sessionId,
      seq: last + 1,
      ts: this.now().toISOString(),
      payload,
    } as SessionEvent;
    this.lastSeq.set(sessionId, event.seq);
    this.outlet?.(event);
    return event;
  }
}
