import { day, digest, enabled, issue, query, status, type Answer, type Env, type Settings } from './access.ts';
import { validEmail } from './validate.ts';

// D1 evaluates 'subsec' at millisecond resolution. Recheck in each conditional write.
export const clock = "CAST(round(unixepoch('subsec')*1000) AS INTEGER)";
const windowSQL = `round_id=? AND binding=? AND ends_at-starts_at BETWEEN 1 AND 600000
  AND starts_at<=? AND ?<ends_at AND starts_at<=${clock} AND ${clock}<ends_at`;
const active = "state IN ('waiting','claimed','ready','sending')";
const idle = `NOT EXISTS(SELECT 1 FROM mail_jobs WHERE id IS NOT survey_trial_current.job_id AND ${active})`;
// Only the archived, uncertain attempt may occupy the other slot.
// The next grant must register against exactly the revision released by replace.
function budget(t: Trial) {
  if (t.twoSlots)
    return `EXISTS (
    SELECT 1 FROM trial_released_member released JOIN members original ON original.id=released.member_id
    WHERE original.email_key=?
      AND released.revision=CASE WHEN survey_trial_current.state='armed' THEN original.relay_revision
        ELSE (SELECT expected_revision FROM grants WHERE id=survey_trial_current.grant_id AND member_id=original.id) END
      AND NOT EXISTS(SELECT 1 FROM mail_jobs WHERE id IS NOT survey_trial_current.job_id
        AND id IS NOT released.first_job AND id IS NOT released.second_job
        AND (created_at>${clock}-${day} OR first_attempt_at>${clock}-${day})))`;
  return `NOT EXISTS(SELECT 1 FROM mail_jobs WHERE id IS NOT survey_trial_current.job_id AND
  (created_at>${clock}-${day} OR first_attempt_at>${clock}-${day}))
  AND NOT EXISTS(SELECT 1 FROM survey_trial_history WHERE queued_at>${clock}-${day} OR attempted_at>${clock}-${day})`;
}

export async function isPublic(env: Env) {
  if (env.SURVEY_MODE !== 'public') return false;
  const { results } = await env.DB.prepare(
    "SELECT id FROM survey_trial_current WHERE id=1 AND state='public' AND stopped_at IS NOT NULL",
  ).run();
  return results.length === 1;
}

export async function configuration(env: Env, settings: Settings) {
  const id = env.TRIAL_ID ?? '';
  const hash = env.TRIAL_TOKEN_HASH ?? '';
  const recipient = env.TRIAL_EMAIL?.trim() ?? '';
  if (
    env.SURVEY_MODE !== 'restricted' ||
    !enabled(env, settings) ||
    (env.MAIL_DAILY_LIMIT !== '1' && env.MAIL_DAILY_LIMIT !== '2') ||
    env.MAIL_FROM !== 'Vibench <vibench@intake.llc>' ||
    !validEmail(recipient) ||
    !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id) ||
    !/^[a-f0-9]{64}$/.test(hash)
  )
    return;
  const normalized = recipient.toLowerCase();
  return {
    id,
    twoSlots: env.MAIL_DAILY_LIMIT === '2',
    hash,
    recipient,
    binding: await digest([id, hash, normalized].join('\n')),
    key: await digest(normalized),
  };
}
type Trial = NonNullable<Awaited<ReturnType<typeof configuration>>>;

function matches(a: string, b: string) {
  let diff = 0;
  for (let i = 0; i < 64; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function authorizeTrial(env: Env, settings: Settings, header: string, email: string) {
  const trial = await configuration(env, settings);
  if (!trial || !/^Bearer [a-f0-9]{64}$/.test(header)) return;
  const token = header.slice(7);
  if (
    !matches(await digest(token), trial.hash) ||
    !validEmail(email) ||
    email.trim().toLowerCase() !== trial.recipient.toLowerCase() ||
    [env.ACCESS_KEY, env.ACCESS_SYNC_SECRET, env.RESEND_API_KEY].includes(token)
  )
    return;
  const now = settings.now();
  const { results } = await query(
    env,
    `SELECT id FROM survey_trial_current WHERE state='armed' AND ${windowSQL}`,
    trial.id,
    trial.binding,
    now,
    now,
  ).run();
  if (results.length === 1) return trial;
}

export async function reserve(env: Env, settings: Settings, t: Trial, answer: Answer) {
  const grant = crypto.randomUUID(),
    job = crypto.randomUUID(),
    member = crypto.randomUUID();
  const code = await issue(env, grant);
  const now = settings.now();
  const owner = "state='queued' AND round_id=? AND grant_id=? AND job_id=?";
  const ids = [t.id, grant, job];
  // The temporary review marker exists only inside this transaction. No connection-local
  // last_insert_rowid or cross-request lookup of the latest answer.
  const [reserved] = await env.DB.batch([
    query(
      env,
      `UPDATE survey_trial_current SET state='queued',grant_id=?,job_id=?,queued_at=${clock}
      WHERE state='armed' AND ${windowSQL} AND ${idle} AND ${budget(t)}
      AND NOT EXISTS(SELECT 1 FROM answers WHERE email=? COLLATE NOCASE AND invited_at IS NOT NULL)
      AND NOT EXISTS(SELECT 1 FROM withdrawn WHERE email_key=?)
      AND NOT EXISTS(SELECT 1 FROM members m WHERE (m.email_key=? OR m.recipient=?)
        AND NOT (m.email_key=? AND m.recipient=? COLLATE BINARY AND m.relay_state='open'
          AND EXISTS(SELECT 1 FROM survey_trial old JOIN grants g ON g.id=old.grant_id
            WHERE old.state='stopped' AND g.member_id=m.id AND g.state='closed'
              AND m.relay_revision>g.expected_revision+1)
          AND NOT EXISTS(SELECT 1 FROM grants WHERE member_id=m.id AND state!='closed'))) RETURNING id`,
      grant,
      job,
      t.id,
      t.binding,
      now,
      now,
      ...(t.twoSlots ? [t.key] : []),
      t.recipient,
      t.key,
      t.key,
      t.recipient,
      t.key,
      t.recipient,
    ),
    query(
      env,
      `INSERT INTO answers(form_version,email,answers,suspect,email_key,review)
      SELECT ?,?,?,0,?,grant_id FROM survey_trial_current WHERE ${owner}`,
      answer.version,
      t.recipient,
      JSON.stringify(answer.answers),
      t.key,
      ...ids,
    ),
    query(
      env,
      `INSERT INTO members(id,email_key,recipient,consent_version)
      SELECT ?,?,?,? FROM survey_trial_current WHERE ${owner}
      AND NOT EXISTS(SELECT 1 FROM members WHERE email_key=?)`,
      member,
      t.key,
      t.recipient,
      answer.version,
      ...ids,
      t.key,
    ),
    query(
      env,
      `INSERT INTO grants(id,member_id,answer_id,expected_revision,token_hash,sealed_code,key_version,expires_at,state)
      SELECT grant_id,m.id,a.id,m.relay_revision,?,?,?,queued_at+?,'pending' FROM survey_trial_current
      JOIN answers a ON a.review=grant_id JOIN members m ON m.email_key=a.email_key
      WHERE ${owner} AND m.relay_state='open' AND m.recipient=? COLLATE BINARY`,
      code.hash,
      code.sealed,
      env.ACCESS_KEY_VERSION!,
      7 * day,
      ...ids,
      t.recipient,
    ),
    query(
      env,
      `INSERT INTO mail_jobs(id,grant_id,kind,sender,template_version,created_at,state,next_attempt_at)
      SELECT job_id,grant_id,'first',?,?,queued_at,'waiting',queued_at FROM survey_trial_current WHERE ${owner}`,
      env.MAIL_FROM!,
      settings.template!.version,
      ...ids,
    ),
    query(
      env,
      `UPDATE answers SET review=NULL WHERE review=? AND EXISTS(SELECT 1 FROM survey_trial_current WHERE ${owner})`,
      grant,
      ...ids,
    ),
    // Force a constraint failure if a statement silently wrote zero rows for the winner.
    query(
      env,
      `UPDATE survey_trial_current SET state='incomplete' WHERE ${owner} AND
      (${clock}>=ends_at OR NOT EXISTS(SELECT 1 FROM mail_jobs j JOIN grants g ON j.grant_id=g.id
       JOIN members m ON g.member_id=m.id JOIN answers a ON g.answer_id=a.id
       WHERE j.id=survey_trial_current.job_id AND g.id=survey_trial_current.grant_id AND m.email_key=? AND a.review IS NULL AND a.email_key=m.email_key))`,
      ...ids,
      t.key,
    ),
  ]);
  return status(reserved.results.length === 1 ? 204 : 403);
}

// Shared by claim, registration, cron acquisition and the final consume. All checks
// are inside the UPDATE, including the absence of other work and recent attempts.
export function candidate(env: Env, settings: Settings, t: Trial, now: number, registered = false) {
  const registration = registered
    ? "registered_at IS NOT NULL AND g.state='registered' AND m.relay_state='registered' AND m.relay_revision=g.expected_revision+1"
    : "((g.state='pending' AND m.relay_state='open' AND m.relay_revision=g.expected_revision) OR (g.state='registered' AND m.relay_state='registered' AND m.relay_revision=g.expected_revision+1))";
  return {
    sql: `SELECT j.id FROM survey_trial_current JOIN mail_jobs j ON j.id=survey_trial_current.job_id
      JOIN grants g ON g.id=survey_trial_current.grant_id AND g.id=j.grant_id JOIN members m ON m.id=g.member_id
      WHERE survey_trial_current.state='queued' AND attempted_at IS NULL AND ${windowSQL} AND ${idle} AND ${budget(t)}
      AND j.kind='first' AND j.attempts=0 AND j.first_attempt_at IS NULL AND j.created_at=queued_at
      AND j.sender=? AND j.template_version=? AND g.key_version=? AND g.sealed_code IS NOT NULL
      AND g.expires_at>? AND g.expires_at>${clock} AND m.email_key=? AND m.recipient=? COLLATE BINARY
      AND ${registration}`,
    args: [
      t.id,
      t.binding,
      now,
      now,
      ...(t.twoSlots ? [t.key] : []),
      env.MAIL_FROM!,
      settings.template!.version,
      env.ACCESS_KEY_VERSION!,
      now,
      t.key,
      t.recipient,
    ],
  };
}

export function stopBacklog(env: Env) {
  return env.DB.prepare(`UPDATE survey_trial_current SET state='stopped', stopped_at=${clock}
    WHERE state IN ('armed','queued') AND (${clock}>=ends_at OR NOT ${idle})`);
}
