import { ceilingOf, enabled, query, status, type Env, type Settings } from './access.ts';
import { isPublic } from './trial.ts';

const minute = 60000;
/** The first 300 distinct applicants keep priority while their first code is still within its seven days. */
export const PRIORITY = 300;
export const HOLD_MS = 48 * 60 * minute;
/** A report from the relay older than this is "unknown", never a guess. The relay reports every ten seconds. */
export const FRESH_MS = 3 * minute;
/** Last place in the priority lane: a person who comes back after losing a hold goes behind everyone there. */
export const TAIL = 1000;
const OFFERS_PER_RUN = 20;

export type Row = {
  id: number;
  applySeq: number | null;
  firstExpiresAt: number | null;
  queuedAt: number;
  pkey: number;
};

export const fresh = (now: number, at: number) => now - at < FRESH_MS;
const capable = (r: Row) => r.applySeq !== null && r.applySeq <= PRIORITY && r.firstExpiresAt !== null;
export const inPriority = (r: Row, now: number) => capable(r) && now < r.firstExpiresAt!;
// Ordinary place: the moment the person joined the line, or the moment their priority ran out, whichever applies.
const ordinaryAt = (r: Row) => (capable(r) && r.queuedAt < r.firstExpiresAt! ? r.firstExpiresAt! : r.queuedAt);

/** Everyone waiting, in the order they will be served. */
export function order<T extends Row>(rows: T[], now: number): T[] {
  const high = rows
    .filter((r) => inPriority(r, now))
    .sort((a, b) => a.pkey - b.pkey || a.queuedAt - b.queuedAt || a.id - b.id);
  const low = rows.filter((r) => !inPriority(r, now)).sort((a, b) => ordinaryAt(a) - ordinaryAt(b) || a.id - b.id);
  return [...high, ...low];
}

/** The same order built by replaying the timeline: enqueue and demotion events, one list per lane. */
export function reference<T extends Row>(rows: T[], now: number): T[] {
  type Event = { at: number; id: number; row: T; demote: boolean };
  const events: Event[] = [];
  for (const row of rows) {
    if (row.queuedAt > now) continue;
    if (capable(row) && row.queuedAt < row.firstExpiresAt!) {
      events.push({ at: row.queuedAt, id: row.id, row, demote: false });
      if (row.firstExpiresAt! <= now) events.push({ at: row.firstExpiresAt!, id: row.id, row, demote: true });
    } else events.push({ at: row.queuedAt, id: row.id, row, demote: false });
  }
  events.sort((a, b) => a.at - b.at || a.id - b.id);
  const high: T[] = [];
  const low: T[] = [];
  for (const e of events) {
    if (e.demote) {
      high.splice(high.indexOf(e.row), 1);
      low.push(e.row);
    } else if (capable(e.row) && e.row.queuedAt < e.row.firstExpiresAt!) high.push(e.row);
    else low.push(e.row);
  }
  high.sort((a, b) => a.pkey - b.pkey || a.queuedAt - b.queuedAt || a.id - b.id);
  return [...high, ...low];
}

// SQL fragments over `c` (the relay's last report), `?` placeholders documented per use.
export const reserved = `(SELECT COUNT(*) FROM queue h WHERE h.state='offering' OR (h.state='held' AND h.hold_until>?))`;
/** Free seats nobody has been promised: limit - used - promised. One `now` argument. */
export const spare = `(c.hostlimit-c.used-${reserved})`;
const waiting = `EXISTS(SELECT 1 FROM queue w WHERE w.state IN ('waiting','offering'))`;
/** Given a known (fresh) report: would a newcomer have to wait? Arguments: now. */
const full = `(${spare}<=0 OR ${waiting})`;
const known = `(c.id IS NOT NULL AND ?-c.at<${FRESH_MS})`;

/** Put a member in the line if the relay is full; hold the place as "unchecked" if the report is stale. Args: now, now, now, now, key. */
export const enqueueFor = `INSERT INTO queue(member_id,state,queued_at,pkey)
  SELECT m.id,CASE WHEN ${known} THEN 'waiting' ELSE 'unchecked' END,?,COALESCE(m.apply_seq,${TAIL})
  FROM members m LEFT JOIN capacity_state c ON c.id=1
  WHERE m.email_key=? AND m.relay_state IN ('open','registered','unknown')
  AND EXISTS(SELECT 1 FROM grants g WHERE g.member_id=m.id AND g.state!='closed')
  AND (NOT ${known} OR ${full})
  ON CONFLICT(member_id) DO NOTHING`;
export const enqueueArgs = (now: number, key: string) => [now, now, key, now, now];

export async function publicState(env: Env, now: number): Promise<'full' | 'open' | 'checking'> {
  const { results } = await query(
    env,
    `SELECT CASE WHEN NOT ${known} THEN 'checking' WHEN ${full} THEN 'full' ELSE 'open' END s
    FROM (SELECT 1) LEFT JOIN capacity_state c ON c.id=1`,
    now,
    now,
  ).run();
  return results[0].s as 'full' | 'open' | 'checking';
}

/** Store the relay's report, then settle every place that was waiting on an unknown state. */
export async function report(env: Env, now: number, limit: number, used: number) {
  await env.DB.batch([
    query(
      env,
      `INSERT INTO capacity_state(id,hostlimit,used,at) VALUES(1,?,?,?)
      ON CONFLICT(id) DO UPDATE SET hostlimit=excluded.hostlimit,used=excluded.used,at=excluded.at
      WHERE excluded.at>=capacity_state.at`,
      limit,
      used,
      now,
    ),
    query(
      env,
      `DELETE FROM queue WHERE state='unchecked' AND EXISTS(
      SELECT 1 FROM capacity_state c WHERE c.id=1 AND NOT ${full})`,
      now,
    ),
    query(
      env,
      `UPDATE queue SET state='waiting' WHERE state='unchecked' AND EXISTS(
      SELECT 1 FROM capacity_state c WHERE c.id=1 AND ${full})`,
      now,
    ),
  ]);
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const count = (v: unknown, min: number) => typeof v === 'number' && Number.isSafeInteger(v) && v >= min && v <= 100000;

export async function capacity(env: Env, body: Record<string, unknown>, settings: Settings) {
  if (Object.keys(body).length !== 3 || !count(body.limit, 1) || !count(body.used, 0)) return status(400);
  await report(env, settings.now(), body.limit as number, body.used as number);
  return status(204);
}

/** The queue as plain rows, with what the order needs. */
export async function lineRows(env: Env, states: string[]) {
  const { results } = await query(
    env,
    `SELECT q.id,q.member_id memberId,q.state,q.queued_at queuedAt,q.pkey,q.hold_until holdUntil,
    m.apply_seq applySeq,m.first_expires_at firstExpiresAt
    FROM queue q JOIN members m ON m.id=q.member_id WHERE q.state IN (${states.map(() => '?').join(',')})`,
    ...states,
  ).run();
  return results as unknown as (Row & { memberId: string; state: string; holdUntil: number | null })[];
}

/**
 * The answer to the relay: may this member take a seat now? Someone with a seat promised to them may; a newcomer may only when
 * seats are free beyond every promise and nobody is waiting. Everyone else is put in the line, once, and told "queued".
 */
export async function admit(env: Env, body: Record<string, unknown>, settings: Settings) {
  const { memberId, grantId } = body;
  if (
    Object.keys(body).length !== 5 ||
    typeof memberId !== 'string' ||
    typeof grantId !== 'string' ||
    !uuid.test(memberId) ||
    !uuid.test(grantId) ||
    !count(body.limit, 1) ||
    !count(body.used, 0)
  )
    return status(400);
  const now = settings.now();
  await report(env, now, body.limit as number, body.used as number);
  const { results } = await query(
    env,
    `SELECT m.relay_state state,
    (SELECT state FROM queue WHERE member_id=m.id) place,
    (SELECT hold_until FROM queue WHERE member_id=m.id) holdUntil,
    (SELECT COUNT(*) FROM queue WHERE state IN ('waiting','offering') AND member_id!=m.id) ahead,
    (SELECT COUNT(*) FROM queue h WHERE member_id!=m.id AND (h.state='offering' OR (h.state='held' AND h.hold_until>?))) promised
    FROM members m JOIN grants g ON g.member_id=m.id
    WHERE m.id=? AND g.id=? AND g.state!='closed' AND g.expires_at>?`,
    now,
    memberId,
    grantId,
    now,
  ).run();
  const row = results[0] as
    | { state: string; place: string | null; holdUntil: number | null; ahead: number; promised: number }
    | undefined;
  if (!row || !['open', 'registered', 'unknown'].includes(row.state)) return status(404);
  const free = (body.limit as number) - (body.used as number) - row.promised;
  const hold = row.place === 'held' && row.holdUntil! > now;
  const open = hold ? free >= 1 : free >= 1 && row.ahead === 0 && row.place !== 'offering';
  if (!open) {
    // Joining while full is how a valid code becomes a place. A lapsed hold comes back at the tail by joining again.
    await env.DB.batch([
      query(
        env,
        `UPDATE queue SET state='waiting',queued_at=?,pkey=${TAIL},offer_id=NULL,hold_until=NULL
        WHERE member_id=? AND (state='timeout' OR (state='held' AND hold_until<=?))`,
        now,
        memberId,
        now,
      ),
      query(
        env,
        `INSERT INTO queue(member_id,state,queued_at,pkey)
        SELECT id,'waiting',?,COALESCE(apply_seq,${TAIL}) FROM members WHERE id=? ON CONFLICT(member_id) DO NOTHING`,
        now,
        memberId,
      ),
    ]);
  }
  return Response.json(
    { version: 1, memberId, grantId, decision: open ? 'admit' : 'queued' },
    { headers: { 'cache-control': 'no-store' } },
  );
}

/** Once a minute: end lapsed holds and tell as many waiting people as there are unpromised seats. */
export async function plan(env: Env, settings: Settings) {
  if (!(await isPublic(env)) || !enabled(env, settings)) return;
  const now = settings.now();
  await query(env, `UPDATE queue SET state='timeout' WHERE state='held' AND hold_until<=?`, now).run();
  const { results } = await query(
    env,
    `SELECT ${spare} seats FROM capacity_state c WHERE c.id=1 AND ?-c.at<${FRESH_MS}`,
    now,
    now,
  ).run();
  const seats = Number(results[0]?.seats ?? 0);
  if (seats <= 0) return;
  // A large expansion is announced over a few minutes: one run does a bounded amount of work.
  const next = order(await lineRows(env, ['waiting']), now).slice(0, Math.min(seats, OFFERS_PER_RUN));
  const ceiling = ceilingOf(settings);
  for (const row of next) {
    const notice = crypto.randomUUID();
    // Each pair re-checks the free seats, so a second planner cannot promise the same seat twice.
    await env.DB.batch([
      query(
        env,
        `INSERT INTO notices(id,member_id,kind,created_at,state,next_attempt_at)
        SELECT ?,member_id,'offer',?,'waiting',? FROM queue q JOIN capacity_state c ON c.id=1
        WHERE q.member_id=? AND q.state='waiting' AND ?-c.at<${FRESH_MS} AND ${spare}>0
        AND (SELECT COUNT(*) FROM mail_jobs WHERE created_at>?)+(SELECT COUNT(*) FROM notices WHERE created_at>?)<?`,
        notice,
        now,
        now,
        row.memberId,
        now,
        now,
        now - 24 * 60 * minute,
        now - 24 * 60 * minute,
        ceiling,
      ),
      query(
        env,
        `UPDATE queue SET state='offering',offer_id=? WHERE member_id=? AND state='waiting'
        AND EXISTS(SELECT 1 FROM notices WHERE id=?)`,
        notice,
        row.memberId,
        notice,
      ),
    ]);
  }
}
