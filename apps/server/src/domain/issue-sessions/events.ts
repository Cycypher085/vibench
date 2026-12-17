import { eventHandled } from './wait.ts';
import { runOf } from './runs.ts';
import type { SessionsApi, SessionsEvent, SessionsProxy } from '@vibench/sessions';
import { eq } from 'drizzle-orm';
import type { WebEvent } from '../../bus.ts';
import type { Db, Tx } from '../../db/client.ts';
import { sessions } from '../../db/schema.ts';
import type { Logger } from '../../logger.ts';
import { isSuperseded } from '../queries.ts';
import { type SessionRow, isEnded } from '../views.ts';
import type { After, Reaction } from './reactions/context.ts';
import { ended } from './reactions/ended.ts';
import { inputDelivered } from './reactions/input-delivered.ts';
import { inputFailed } from './reactions/input-failed.ts';
import { turnBegan } from './reactions/turn-began.ts';
import { recovered } from './reactions/recovered.ts';
import { recoveryFailed } from './reactions/recovery-failed.ts';
import { request } from './reactions/request.ts';
import { requestClosed } from './reactions/request-closed.ts';
import { resumed } from './reactions/resumed.ts';
import { settled } from './reactions/settled.ts';
import { startFailed } from './reactions/start-failed.ts';
import { started } from './reactions/started.ts';
import { turnEnded } from './reactions/turn-ended.ts';

// The events of the Issues' sessions (owner issue), turned into what the Issue does
// (kb/plans/2026-12-07-runtime-layering/issue-on-sessions.md 6BC「事件到业务反应的对应」). Each in a transaction of
// its own, consumed first: an event handed over again is consumed already and does nothing (the table of
// idempotence). A reaction that throws rolls back its consume with it: the event stays, the session's later events
// wait behind it and it is tried again after a pause that doubles (from a second to a minute); the other sessions'
// go on. What a reaction changed is pushed once it committed; what it asks for outside the transaction after.
//
// The session is the one of the server's own records, found by the event's sessionId, never by what the event says
// it belongs to: one the server has no row of (deleted) is consumed and logged. An issue that has ended or is
// being ended (quiet) only gets history; an older session of the issue (not current) changes neither its status
// nor its attention. The events that change only the session (waiting, resumed) do nothing here: push.ts pushes the
// session; input_failed and input_unknown only point a late message's activity at its item.

export const OWNER = 'issue';

/**
 * Whether a session of the proxy is the Issues' (an Issue's on the device engine, or its Reporter's): the owner it was
 * opened with. Any other owner's (a Coordinator's) is the package's own; a session the proxy does not have is the old
 * module's. What reads sessions by id goes by this, not by the id's prefix (spec 6BC「按前缀分流的七处」).
 */
export function issuesOwner(owner: string | undefined): boolean {
  return owner === OWNER || owner === 'reporter';
}

/** What the reactions ask the rest of the server for. */
export interface IssueEventHooks {
  /** Pushes what a transaction changed, once it committed. */
  publish(events: WebEvent[]): void;
  /** The issue is being ended (SessionService's ending): its sessions' events add history only. */
  ending?(issueId: string): boolean;
  report?(sessionId: string): void;
  observe?(issueId: string): void;
  settleMerge?(sessionId: string, reportId: string): void;
}

/** The sessions' API, with the proxy's inputs that wait to go when it is the proxy (the server's always is). */
export type EventSessions = SessionsApi & Partial<Pick<SessionsProxy, 'pendingInputs'>>;

type Handler = (r: Reaction, event: never) => void;

const REACTIONS: Partial<Record<SessionsEvent['kind'], Handler>> = {
  started,
  start_failed: startFailed,
  ended,
  recovered,
  recovery_failed: recoveryFailed,
  turn_ended: turnEnded,
  settled,
  input_delivered: inputDelivered,
  input_failed: inputFailed,
  input_unknown: inputFailed,
  turn_began: turnBegan,
  request,
  request_closed: requestClosed,
  resumed,
};

/**
 * What a reaction to something about the session works with, in the transaction: the session as the server records
 * it, whether it is the issue's main session, whether the issue only takes history now.
 */
export function reactionOn(
  tx: Tx,
  session: SessionRow,
  context: { timestamp: string; ending(issueId: string): boolean; inputWaiting(): boolean },
): Reaction {
  const issue = runOf(tx, session.issueId);
  return {
    tx,
    session,
    issue,
    timestamp: context.timestamp,
    current: !isSuperseded(tx, session),
    quiet: isEnded(issue) || context.ending(issue.id),
    webEvents: [],
    after: {},
    inputWaiting: context.inputWaiting,
  };
}

const FIRST_PAUSE_MS = 1_000;
const LAST_PAUSE_MS = 60_000;

export class IssueSessionEvents {
  private readonly paused = new Map<string, { until: number; ms: number }>();
  private unsubscribe: (() => void) | undefined;

  private readonly db: Db;
  private readonly sessions: EventSessions;
  private readonly hooks: IssueEventHooks;
  private readonly now: () => Date;
  private readonly logger: Logger;

  constructor(db: Db, sessions: EventSessions, hooks: IssueEventHooks, now: () => Date, logger: Logger) {
    this.db = db;
    this.sessions = sessions;
    this.hooks = hooks;
    this.now = now;
    this.logger = logger;
  }

  /** Takes the events of owner issue from now on. */
  start(): void {
    this.unsubscribe ??= this.sessions.onEvent(OWNER, (event) => this.handle(event));
  }

  close(): void {
    this.unsubscribe?.();
    this.unsubscribe = undefined;
  }

  /** One event: consumed with its reaction, or left for later when the reaction throws. */
  handle(event: SessionsEvent): void {
    const pause = this.paused.get(event.sessionId);
    if (pause && pause.until > this.now().getTime()) return;
    let reaction: Reaction | null;
    try {
      reaction = this.db.transaction((tx) => {
        if (!this.sessions.consume(tx, event.id)) return null;
        return this.react(tx, event);
      });
    } catch (error) {
      const ms = pause ? Math.min(pause.ms * 2, LAST_PAUSE_MS) : FIRST_PAUSE_MS;
      this.paused.set(event.sessionId, { until: this.now().getTime() + ms, ms });
      this.logger.error('an issue session event failed, tried again later', {
        sessionId: event.sessionId,
        id: event.id,
        kind: event.kind,
        error: String(error),
      });
      return;
    }
    this.paused.delete(event.sessionId);
    if (!reaction) return;
    this.hooks.publish(reaction.webEvents);
    this.follow(reaction);
    eventHandled(this.sessions, event.sessionId);
  }

  private react(tx: Parameters<Parameters<Db['transaction']>[0]>[0], event: SessionsEvent): Reaction | null {
    const session = tx.select().from(sessions).where(eq(sessions.id, event.sessionId)).get();
    if (!session) {
      this.logger.warn('an event of an issue session the server has no record of', {
        sessionId: event.sessionId,
        kind: event.kind,
      });
      return null;
    }
    const reaction = reactionOn(tx, session, {
      timestamp: this.now().toISOString(),
      ending: (issueId) => this.hooks.ending?.(issueId) ?? false,
      inputWaiting: () =>
        (this.sessions.pendingInputs?.(session.id, tx) ?? []).some((input) => input.state === 'waiting'),
    });
    // Only the issue owner's events come here: the Reporter's sessions (owner reporter) are the Reporter's business.
    (REACTIONS[event.kind] as ((r: Reaction, e: SessionsEvent) => void) | undefined)?.(reaction, event);
    return reaction;
  }

  private follow({ session, after }: { session: Reaction['session']; after: After }): void {
    if (after.observe) this.hooks.observe?.(session.issueId);
    if (after.report) this.hooks.report?.(session.id);
    if (after.settleMerge) this.hooks.settleMerge?.(session.id, after.settleMerge);
  }
}
