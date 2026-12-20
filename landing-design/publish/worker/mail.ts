import { day, digest, enabled, minute, query, unseal, type Env, type Settings, type Template } from './access.ts';
import { cleanup } from './sync.ts';

export function configuredTemplate(mail?: { version: number; subject: string; text: string }): Template | undefined {
  if (
    !mail ||
    !Number.isSafeInteger(mail.version) ||
    mail.version < 1 ||
    !mail.subject?.trim() ||
    /[\r\n{}]/.test(mail.subject) ||
    !mail.text?.includes('{{expiresAt}}') ||
    mail.text.split('{{code}}').length !== 2 ||
    !mail.text.split('\n').includes('{{code}}') ||
    /{{|}}/.test(mail.text.replace('{{expiresAt}}', '').replace('{{code}}', ''))
  )
    return;
  return {
    version: mail.version,
    render: ({ code, expiresAt }) => ({
      subject: mail.subject,
      text: mail.text.replace('{{code}}', code).replace('{{expiresAt}}', expiresAt),
    }),
  };
}

type Job = {
  id: string;
  grant_id: string;
  sender: string;
  template_version: number;
  attempts: number;
  payload_hash: string | null;
  recipient: string;
  sealed_code: string;
  key_version: string;
  expires_at: number;
  lease_id: string;
};
type Outcome = { state: 'manual' | 'accepted' | 'waiting' | 'failed'; error?: string; provider?: string };

async function deliver(env: Env, settings: Settings, job: Job): Promise<Outcome> {
  if (job.key_version !== env.ACCESS_KEY_VERSION || job.template_version !== settings.template!.version)
    return { state: 'manual', error: 'configuration' };
  const code = await unseal(env, job.grant_id, job.sealed_code);
  const { subject, text } = settings.template!.render({ code, expiresAt: new Date(job.expires_at).toISOString() });
  const body = JSON.stringify({ from: job.sender, to: [job.recipient], subject, text });
  const hash = await digest(body);
  if (job.payload_hash && job.payload_hash !== hash) return { state: 'manual', error: 'payload_changed' };
  const now = settings.now();
  // Recheck ownership and cancellation after rendering. Never retry an uncertain send outside the provider window.
  const { results } = await query(
    env,
    `UPDATE mail_jobs SET payload_hash=? WHERE id=? AND state='sending'
    AND lease_id=? AND lease_until>? AND first_attempt_at>? AND EXISTS(
      SELECT 1 FROM grants WHERE id=mail_jobs.grant_id AND state='registered' AND expires_at>?) RETURNING id`,
    hash,
    job.id,
    job.lease_id,
    now,
    now - day + minute,
    now,
  ).run();
  if (!results.length) return { state: 'manual', error: 'stale' };
  const response = await settings.send('https://api.resend.com/emails', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + env.RESEND_API_KEY,
      'Idempotency-Key': job.id,
    },
    body,
  });
  if (response.status === 429 || response.status === 408 || response.status >= 500)
    return { state: 'waiting', error: 'temporary' };
  if (response.status === 409) {
    const { name } = (await response.json()) as { name?: string };
    return name === 'concurrent_idempotent_requests'
      ? { state: 'waiting', error: 'busy' }
      : { state: 'manual', error: 'conflict' };
  }
  if (!response.ok) return { state: 'failed', error: 'permanent' };
  const { id } = (await response.json()) as { id?: string };
  return typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id)
    ? { state: 'accepted', provider: id }
    : { state: 'waiting', error: 'uncertain' };
}

async function runJob(env: Env, settings: Settings, job: Job) {
  let outcome: Outcome;
  try {
    outcome = await deliver(env, settings, job);
  } catch {
    outcome = { state: 'waiting', error: 'uncertain' };
  }
  if (outcome.state === 'waiting' && job.attempts >= 5) outcome.state = 'manual';
  const next = settings.now() + minute * 2 ** (job.attempts - 1);
  await query(
    env,
    `UPDATE mail_jobs SET state=?,error_class=NULLIF(?,''),provider_id=NULLIF(?,''),next_attempt_at=?,
    lease_id=NULL,lease_until=NULL WHERE id=? AND lease_id=? AND state='sending'`,
    outcome.state,
    outcome.error ?? '',
    outcome.provider ?? '',
    next,
    job.id,
    job.lease_id,
  ).run();
}

export async function drain(env: Env, settings: Settings) {
  const now = settings.now();
  if (!enabled(env, settings)) {
    await env.DB.batch([
      ...cleanup(env, now),
      env.DB.prepare(`UPDATE mail_jobs SET state='manual',error_class='disabled',
      lease_id=NULL,lease_until=NULL WHERE state IN ('waiting','ready','claimed','sending')`),
    ]);
    return;
  }
  const lease = crypto.randomUUID();
  const rows = await env.DB.batch([
    ...cleanup(env, now),
    query(
      env,
      `UPDATE mail_jobs SET state='sending',attempts=attempts+1,first_attempt_at=COALESCE(first_attempt_at,?),
      lease_id=?,lease_until=? WHERE id IN (
        SELECT id FROM mail_jobs WHERE state='ready' AND lease_until>? AND first_attempt_at IS NOT NULL
        ORDER BY created_at LIMIT 5)`,
      now,
      lease,
      now + 2 * minute,
      now,
    ),
    // Admission quotas alone cannot bound a backlog after a prolonged relay outage.
    query(
      env,
      `UPDATE mail_jobs SET state='sending',attempts=1,first_attempt_at=?,lease_id=?,lease_until=?
      WHERE id IN (SELECT id FROM mail_jobs WHERE state='ready' AND lease_until>? AND first_attempt_at IS NULL
        ORDER BY created_at LIMIT MAX(0,MIN(5-(SELECT count(*) FROM mail_jobs WHERE lease_id=?),
          ?-(SELECT count(*) FROM mail_jobs WHERE first_attempt_at>?))))`,
      now,
      lease,
      now + 2 * minute,
      now,
      lease,
      Number(env.MAIL_DAILY_LIMIT),
      now - day,
    ),
    query(
      env,
      `SELECT j.*,g.key_version,g.sealed_code,g.expires_at,m.recipient FROM mail_jobs j
      JOIN grants g ON g.id=j.grant_id JOIN members m ON m.id=g.member_id
      WHERE j.state='sending' AND j.lease_id=? AND g.state='registered' AND m.relay_state='registered'`,
      lease,
    ),
  ]);
  for (const row of rows.at(-1)!.results) await runJob(env, settings, row as Job);
}
