import {
  ceilingOf,
  day,
  digest,
  enabled,
  enqueue,
  expire,
  minute,
  query,
  replaceGrant,
  seal,
  status,
  unseal,
  type Env,
  type Settings,
} from './access.ts';
import { classify, sendTimeout } from './mail.ts';
import { isPublic } from './trial.ts';
import { HOLD_MS, inPriority, lineRows, order, TAIL } from './queue.ts';

const PROOF_MS = 15 * minute;
const SESSION_MS = 15 * minute;
const PROOF_COOLDOWN_MS = 2 * minute;
const PROOF_PER_HOUR = 5;
const MAX_TRIES = 5;

const hex = (bytes: Uint8Array) => Array.from(bytes, (n) => n.toString(16).padStart(2, '0')).join('');
const proofHash = (key: string, code: string) => digest('vibench-survey:proof:v1\0' + key + '\0' + code);
const sessionHash = (token: string) => digest('vibench-survey:session:v1\0' + token);
const sixDigits = () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, '0');

/** Always the same answer. Only the owner of a mailbox receives anything, and nothing here reveals whether they do. */
export async function lookup(env: Env, settings: Settings, email: string) {
  if (!(await isPublic(env)) || !settings.notices) return status(403);
  if (!enabled(env, settings)) return status(503);
  const now = settings.now();
  const key = await digest(email.toLowerCase());
  const code = sixDigits();
  const notice = crypto.randomUUID();
  const hash = await proofHash(key, code);
  const sealed = await seal(env, notice, code);
  await env.DB.batch([
    query(
      env,
      `INSERT INTO proofs(member_id,code_hash,expires_at,tries)
      SELECT m.id,?,?,0 FROM members m WHERE m.email_key=? AND m.relay_state!='suspended'
      AND NOT EXISTS(SELECT 1 FROM notices n WHERE n.member_id=m.id AND n.kind='proof' AND n.created_at>?)
      AND (SELECT COUNT(*) FROM notices n WHERE n.member_id=m.id AND n.kind='proof' AND n.created_at>?)<?
      AND (SELECT COUNT(*) FROM mail_jobs WHERE created_at>?)+(SELECT COUNT(*) FROM notices WHERE created_at>?)<?
      ON CONFLICT(member_id) DO UPDATE SET code_hash=excluded.code_hash,expires_at=excluded.expires_at,tries=0`,
      hash,
      now + PROOF_MS,
      key,
      now - PROOF_COOLDOWN_MS,
      now - 60 * minute,
      PROOF_PER_HOUR,
      now - day,
      now - day,
      ceilingOf(settings),
    ),
    query(
      env,
      `INSERT INTO notices(id,member_id,kind,sealed,created_at,state,next_attempt_at)
      SELECT ?,m.id,'proof',?,?,'waiting',? FROM members m JOIN proofs p ON p.member_id=m.id
      WHERE m.email_key=? AND p.code_hash=?`,
      notice,
      sealed,
      now,
      now,
      key,
      hash,
    ),
  ]);
  return status(204);
}

type Member = { id: string; email: string; key: string };
const refused = () => status(403);

async function sessionMember(env: Env, now: number, ticket: unknown) {
  if (typeof ticket !== 'string' || !/^[0-9a-f]{64}$/.test(ticket)) return;
  const { results } = await query(
    env,
    `SELECT m.id,m.recipient email,m.email_key key FROM sessions s JOIN members m ON m.id=s.member_id
    WHERE s.token_hash=? AND s.expires_at>?`,
    await sessionHash(ticket),
    now,
  ).run();
  return results[0] as Member | undefined;
}

/** Either a mailbox with its one-time code, or a ticket from an earlier check. Any failure looks the same. */
export async function check(env: Env, settings: Settings, body: Record<string, unknown>) {
  if (!(await isPublic(env))) return status(403);
  const now = settings.now();
  const keys = Object.keys(body);
  if (keys.length === 1 && keys[0] === 'ticket') {
    const member = await sessionMember(env, now, body.ticket);
    return member ? json({ view: await view(env, settings, member.id) }) : refused();
  }
  if (keys.length !== 2 || typeof body.email !== 'string' || typeof body.code !== 'string') return refused();
  const key = await digest(body.email.trim().toLowerCase());
  const { results } = await query(
    env,
    `SELECT p.member_id id,p.code_hash hash,p.expires_at expiresAt,p.tries FROM proofs p JOIN members m ON m.id=p.member_id
    WHERE m.email_key=?`,
    key,
  ).run();
  const proof = results[0] as { id: string; hash: string; expiresAt: number; tries: number } | undefined;
  const given = await proofHash(key, body.code.trim());
  if (!proof || proof.expiresAt <= now || proof.tries >= MAX_TRIES) return refused();
  if (proof.hash !== given) {
    await query(env, `UPDATE proofs SET tries=tries+1 WHERE member_id=?`, proof.id).run();
    return refused();
  }
  // Single use: only the request that deletes the code gets a ticket.
  const spent = await query(
    env,
    `DELETE FROM proofs WHERE member_id=? AND code_hash=? RETURNING member_id`,
    proof.id,
    given,
  ).run();
  if (!spent.results.length) return refused();
  const ticket = hex(crypto.getRandomValues(new Uint8Array(32)));
  await query(
    env,
    `INSERT INTO sessions(token_hash,member_id,expires_at) VALUES(?,?,?)`,
    await sessionHash(ticket),
    proof.id,
    now + SESSION_MS,
  ).run();
  return json({ ticket, view: await view(env, settings, proof.id) });
}

const json = (body: unknown, code = 200) =>
  Response.json(body, { status: code, headers: { 'cache-control': 'no-store' } });

/** What the person may see: their own place, both deadlines and their next step. Never anyone else. */
export async function view(env: Env, settings: Settings, memberId: string) {
  const now = settings.now();
  const { results } = await query(
    env,
    `SELECT m.relay_state state,m.apply_seq applySeq,m.first_expires_at firstExpiresAt,
    q.id qid,q.state place,q.queued_at queuedAt,q.pkey,q.hold_until holdUntil,
    (SELECT MAX(expires_at) FROM grants WHERE member_id=m.id AND state!='closed' AND expires_at>?) codeExpiresAt
    FROM members m LEFT JOIN queue q ON q.member_id=m.id WHERE m.id=?`,
    now,
    memberId,
  ).run();
  const m = results[0] as {
    state: string;
    applySeq: number | null;
    firstExpiresAt: number | null;
    qid: number | null;
    place: string | null;
    queuedAt: number;
    pkey: number;
    holdUntil: number | null;
    codeExpiresAt: number | null;
  };
  const paused = !enabled(env, settings);
  const code = { codeExpiresAt: m.codeExpiresAt, codeExpired: m.codeExpiresAt === null, paused };
  if (m.state === 'redeemed') return { state: 'joined', paused };
  if (m.place === 'held' && m.holdUntil! <= now) m.place = 'timeout';
  const row = {
    id: m.qid ?? 0,
    applySeq: m.applySeq,
    firstExpiresAt: m.firstExpiresAt,
    queuedAt: m.queuedAt,
    pkey: m.pkey,
  };
  switch (m.place) {
    case 'unchecked':
      return { state: 'checking', ...code };
    case 'waiting':
    case 'offering': {
      const line = order(await lineRows(env, ['waiting', 'offering']), now);
      const rank = line.findIndex((r) => r.memberId === memberId) + 1;
      const lane = inPriority(row, now) ? 'priority' : 'ordinary';
      // Priority ran out while waiting: the place moved to the back of the ordinary line, once.
      const demoted = lane === 'ordinary' && m.applySeq !== null && m.applySeq <= 300 && m.queuedAt < m.firstExpiresAt!;
      return {
        state: 'queued',
        lane,
        rank,
        demoted,
        priorityUntil: lane === 'priority' ? m.firstExpiresAt : null,
        ...code,
      };
    }
    case 'held':
      return { state: 'ready', holdUntil: m.holdUntil, ...code };
    case 'timeout':
      return { state: 'timeout', priority: inPriority({ ...row, queuedAt: now }, now), ...code };
    case 'failed':
      return { state: 'blocked', ...code };
  }
  return { state: m.codeExpiresAt === null ? 'expired' : 'issued', ...code };
}

const actions = ['resend', 'replace', 'resume'];
export async function act(env: Env, settings: Settings, body: Record<string, unknown>) {
  if (!(await isPublic(env))) return status(403);
  const now = settings.now();
  if (Object.keys(body).length !== 2 || typeof body.action !== 'string' || !actions.includes(body.action))
    return status(400);
  const member = await sessionMember(env, now, body.ticket);
  if (!member) return refused();
  if (!enabled(env, settings)) return status(503);
  const now2 = settings.now();
  const { id, email, key } = member;
  const { results } = await query(
    env,
    `SELECT relay_state state,(SELECT COUNT(*) FROM grants WHERE member_id=members.id AND state!='closed' AND expires_at>?) active
    FROM members WHERE id=?`,
    now2,
    id,
  ).run();
  const row = results[0] as { state: string; active: number };
  const requested = async () => {
    const mail = await query(
      env,
      `SELECT 1 FROM mail_jobs j JOIN grants g ON g.id=j.grant_id WHERE g.member_id=? AND j.created_at=?`,
      id,
      now2,
    ).run();
    return mail.results.length ? 'requested' : 'limited';
  };
  let result = 'requested';
  if (body.action === 'resend') {
    if (!row.active) return json({ error: 'conflict' }, 409);
    await env.DB.batch([expire(env, now2), enqueue(env, settings, key, now2)]);
    result = await requested();
  } else if (body.action === 'replace') {
    if (row.active || !['open', 'registered', 'unknown'].includes(row.state)) return json({ error: 'conflict' }, 409);
    await replaceGrant(env, settings, key, email, now2);
    result = await requested();
  } else {
    const back = await query(
      env,
      `UPDATE queue SET state='waiting',queued_at=?,pkey=${TAIL},offer_id=NULL,hold_until=NULL
      WHERE member_id=? AND (state='timeout' OR (state='held' AND hold_until<=?)) RETURNING id`,
      now2,
      id,
      now2,
    ).run();
    const current = await query(env, `SELECT state FROM queue WHERE member_id=?`, id).run();
    if (!back.results.length && current.results[0]?.state !== 'waiting') return json({ error: 'conflict' }, 409);
    result = 'requested';
  }
  return json({ result, view: await view(env, settings, id) });
}

type Notice = {
  id: string;
  kind: 'proof' | 'offer';
  sealed: string | null;
  attempts: number;
  lease: string;
  recipient: string;
};

/** Verification codes and "your turn" notices share the cron and the provider with the access-code mail. */
export async function drainNotices(env: Env, settings: Settings) {
  if (!(await isPublic(env))) return;
  const now = settings.now();
  if (!enabled(env, settings) || !settings.notices) {
    await env.DB.batch([
      query(
        env,
        `UPDATE notices SET state='manual',error_class='disabled',lease_id=NULL,lease_until=NULL WHERE state IN ('waiting','sending')`,
      ),
      query(env, `UPDATE queue SET state='failed' WHERE state='offering'`),
    ]);
    return;
  }
  const lease = crypto.randomUUID();
  const rows = await env.DB.batch([
    query(env, `DELETE FROM sessions WHERE expires_at<=?`, now),
    query(env, `DELETE FROM proofs WHERE expires_at<=?`, now),
    // A code that nobody can use any more is not sent; an offer to someone who has left the line is not sent.
    query(
      env,
      `UPDATE notices SET state='manual',error_class='expired' WHERE kind='proof' AND state IN ('waiting','sending') AND created_at+?<=?`,
      PROOF_MS,
      now,
    ),
    query(
      env,
      `UPDATE notices SET state='manual',error_class='stale' WHERE kind='offer' AND state='waiting'
      AND NOT EXISTS(SELECT 1 FROM queue WHERE offer_id=notices.id AND state='offering')`,
    ),
    query(
      env,
      `UPDATE notices SET state='manual',error_class='uncertain',lease_id=NULL,lease_until=NULL
      WHERE state IN ('waiting','sending') AND first_attempt_at<=?`,
      now - day + minute,
    ),
    query(
      env,
      `UPDATE notices SET state='waiting',lease_id=NULL,lease_until=NULL WHERE state='sending' AND lease_until<=?`,
      now,
    ),
    query(
      env,
      `UPDATE queue SET state='failed' WHERE state='offering' AND offer_id IN (SELECT id FROM notices WHERE state IN ('manual','failed'))`,
    ),
    query(
      env,
      `UPDATE notices SET state='sending',attempts=attempts+1,first_attempt_at=COALESCE(first_attempt_at,?),lease_id=?,lease_until=?
      WHERE id IN (SELECT id FROM notices WHERE state='waiting' AND next_attempt_at<=? ORDER BY created_at LIMIT 5)`,
      now,
      lease,
      now + 2 * minute,
      now,
    ),
    query(
      env,
      `SELECT n.id,n.kind,n.sealed,n.attempts,n.lease_id lease,m.recipient FROM notices n JOIN members m ON m.id=n.member_id
      WHERE n.state='sending' AND n.lease_id=?`,
      lease,
    ),
  ]);
  for (const row of rows.at(-1)!.results) await send(env, settings, row as unknown as Notice);
}

async function send(env: Env, settings: Settings, notice: Notice) {
  let outcome: Awaited<ReturnType<typeof classify>>;
  try {
    const text = notice.kind === 'proof' ? await unseal(env, notice.id, notice.sealed!) : undefined;
    const { subject, text: body } = settings.notices![notice.kind].render({ code: text });
    const response = await settings.send('https://api.resend.com/emails', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(sendTimeout),
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + env.RESEND_API_KEY,
        'Idempotency-Key': notice.id,
      },
      body: JSON.stringify({ from: env.MAIL_FROM, to: [notice.recipient], subject, text: body }),
    });
    outcome = await classify(response, false);
  } catch {
    outcome = { state: 'waiting', error: 'uncertain' };
  }
  if (outcome.state === 'waiting' && notice.attempts >= 5) outcome.state = 'manual';
  const now = settings.now();
  await env.DB.batch([
    query(
      env,
      `UPDATE notices SET state=?,error_class=NULLIF(?,''),provider_id=NULLIF(?,''),next_attempt_at=?,lease_id=NULL,lease_until=NULL
      WHERE id=? AND lease_id=? AND state='sending'`,
      outcome.state,
      outcome.error ?? '',
      outcome.provider ?? '',
      now + minute * 2 ** (notice.attempts - 1),
      notice.id,
      notice.lease,
    ),
    // The 48 hours begin when the provider took the message; a message that was never accepted promised nothing.
    query(
      env,
      `UPDATE queue SET state='held',hold_until=? WHERE offer_id=? AND state='offering'
      AND EXISTS(SELECT 1 FROM notices WHERE id=? AND state='accepted')`,
      now + HOLD_MS,
      notice.id,
      notice.id,
    ),
    query(
      env,
      `UPDATE queue SET state='failed' WHERE offer_id=? AND state='offering'
      AND EXISTS(SELECT 1 FROM notices WHERE id=? AND state IN ('manual','failed'))`,
      notice.id,
      notice.id,
    ),
  ]);
}

