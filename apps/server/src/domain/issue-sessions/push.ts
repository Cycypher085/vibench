import type { SessionView } from '../views.ts';
import type { SessionChange, SessionsApi } from '@vibench/sessions';
import { and, eq, inArray } from 'drizzle-orm';
import type { Subscriber, WebEvent } from '../../bus.ts';
import type { Db } from '../../db/client.ts';
import { sessions } from '../../db/schema.ts';
import { touchSessionActivities } from './activities.ts';
import type { Logger } from '../../logger.ts';
import { sessionView } from '../queries.ts';
import { toItemView } from '../views.ts';
import { itemCreated, itemUpdated, sessionUpdated } from './writes.ts';
import { OWNER } from './events.ts';
import { asRead, isClosed, itemRow, itemTable } from './items.ts';

// What the screens are told about an Issue's session that runs on the device (issue-on-sessions.md 6BC「push.ts」):
// each change the package reports after a commit, its items created and updated (a plan's with its version on it,
// plans.ts) and the session. Only for the screens: a change lost is read again with the next page. The events'
// reactions push what they change of the issue themselves (events.ts).

/**
 * Pushes the changes of owner issue from now on; the function given back stops. watch sees every event published: a
 * session the screens were last told of as it still is (toldOf) is not pushed again, as the old module pushed a session
 * only when what it shows changed (each event the device syncs changes its row).
 */
export function pushIssueSessions(
  db: Db,
  sessionsApi: SessionsApi,
  publish: (events: WebEvent[]) => void,
  logger: Logger,
  now: () => Date,
  watch?: (subscriber: Subscriber) => () => void,
): () => void {
  const told = new Map<string, string>();
  const unwatch = watch?.((event) => {
    if (event.type === 'session.updated') told.set(event.session.id, toldOf(event.session));
  });
  const stop = sessionsApi.onChange((change) => {
    if (change.owner !== OWNER) return;
    try {
      touchItemActivities(db, change, now().toISOString());
      const events = changeEvents(db, change).filter(
        (event) => event.type !== 'session.updated' || told.get(event.session.id) !== toldOf(event.session),
      );
      if (events.length) publish(events);
    } catch (error) {
      logger.warn('could not push an issue session change', { sessionId: change.sessionId, error: String(error) });
    }
  });
  return () => {
    stop();
    unwatch?.();
  };
}

/**
 * What of a session's view a push is for: everything it shows (its context's tokens and cache expiry too), not how
 * many events it has had or when its row last changed (an event that changed nothing else is not pushed).
 */
function toldOf(view: SessionView): string {
  const { lastSeq: _seq, updatedAt: _at, ...shown } = view;
  return JSON.stringify(shown);
}

/**
 * The activities whose subject is an item that changed are newer by it (a message's delivery, a request's answer), as
 * the old module's updateItem touched them: their push goes with the item's, and its updatedAt says it is the later.
 */
function touchItemActivities(db: Db, change: SessionChange, timestamp: string): void {
  if (!change.updated.length) return;
  db.transaction((tx) =>
    touchSessionActivities(tx, change.sessionId, change.updated, timestamp),
  );
}

/** The web events of one change: none for a session the server has no record of. */
export function changeEvents(db: Db, change: SessionChange): WebEvent[] {
  const session = db.select().from(sessions).where(eq(sessions.id, change.sessionId)).get();
  // A side session is not in the Web's lists (events.ts; 审阅组 5 S2).
  if (!session || session.role === 'side') return [];
  const table = itemTable(db, session.id);
  const ids = [...change.created, ...change.updated];
  const rows = ids.length
    ? db
        .select()
        .from(table)
        .where(and(eq(table.sessionId, session.id), inArray(table.id, ids)))
        .all()
    : [];
  const closed = isClosed(db, change.sessionId);
  const views = new Map(rows.map((row) => [row.id, asRead(db, toItemView(itemRow(table, row)), closed)]));
  // In the timeline's order: a change says what it created and updated, not in which order, and an earlier item's
  // change (a request detached) goes before the line after it (the interruption), as the old module pushed them.
  const created = new Set(change.created);
  return [
    ...[...new Set(ids)]
      .sort((a, b) => a - b)
      .flatMap((id) => (views.has(id) ? [(created.has(id) ? itemCreated : itemUpdated)(views.get(id)!)] : [])),
    ...(change.session ? [sessionUpdated(sessionView(db, session))] : []),
  ];
}
