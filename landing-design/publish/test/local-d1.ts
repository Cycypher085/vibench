// Run only against the disposable, freshly migrated local state described in README.
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { sample, setup } from './support.ts';
import { clock } from '../worker/trial.ts';
import type { Env } from '../worker/access.ts';

const [wrangler, state] = process.argv.slice(2);
assert(wrangler && state);
const { getPlatformProxy } = createRequire(resolve(wrangler))('wrangler');
const proxy = await getPlatformProxy({ remoteBindings: false, envFiles: [], persist: { path: resolve(state, 'v3') } });
const DB: Env['DB'] = proxy.env.DB;
const row = async (sql: string) => (await DB.prepare(sql).run()).results[0];
const check = async () =>
  row(`SELECT state,(SELECT count(*) FROM answers) answers,
  (SELECT count(*) FROM members) members,(SELECT count(*) FROM grants) grants,
  (SELECT count(*) FROM mail_jobs) jobs FROM survey_trial_current`);
const empty = { state: 'locked', answers: 0, members: 0, grants: 0, jobs: 0 };
try {
  assert.deepEqual(await check(), empty);
  const time = await row(`SELECT ${clock} ms,strftime('%f','now') fraction`);
  assert.equal(Number(time.ms) % 60000, Math.round(Number(time.fraction) * 1000));
  console.log('local D1', time, empty);
  const a = setup(sample.version, 'restricted');
  a.settings.now = Date.now;
  const token = randomBytes(32).toString('hex');
  const hash = (s: string) => createHash('sha256').update(s).digest('hex');
  const round = randomUUID(),
    email = sample.email.trim().toLowerCase();
  Object.assign(a.env, {
    DB,
    TRIAL_ID: round,
    TRIAL_EMAIL: email,
    TRIAL_TOKEN_HASH: hash(token),
    MAIL_DAILY_LIMIT: '1',
  });
  const binding = hash([round, hash(token), email].join('\n'));
  await DB.prepare(`UPDATE survey_trial_current SET state='armed',round_id=?,binding=?,starts_at=${clock},ends_at=${clock}+600000
    WHERE state='locked'`)
    .bind(round, binding)
    .run();
  const submit = () => a.post('/survey/submit', sample, { authorization: 'Bearer ' + token });
  await DB.prepare('CREATE TRIGGER skip_job BEFORE INSERT ON mail_jobs BEGIN SELECT RAISE(IGNORE); END').run();
  assert.equal((await submit()).status, 403);
  assert.deepEqual(await check(), { ...empty, state: 'armed' });
  await DB.prepare('DROP TRIGGER skip_job').run();
  const statuses = (await Promise.all([submit(), submit()])).map((r) => r.status).sort();
  assert.deepEqual(statuses, [204, 403]);
  assert.deepEqual(await check(), { state: 'queued', answers: 1, members: 1, grants: 1, jobs: 1 });
  console.log('rollback intact, concurrent submit', statuses, await check());
  const grants = await a.claim();
  assert.equal(grants.length, 1);
  await a.tick();
  assert.equal(a.sent.length, 0);
  assert.equal((await a.register(grants[0])).status, 204);
  await Promise.all([a.tick(), a.tick()]);
  assert.equal(a.sent.length, 1);
  assert.ok(a.sent[0].body.to.length === 1 && a.sent[0].body.to[0] === email);
  const stamps = await row(`SELECT t.state,j.state delivery,claimed_at,registered_at,attempted_at,attempts
    FROM survey_trial_current t JOIN mail_jobs j ON j.id=t.job_id`);
  assert.equal(stamps.state, 'spent');
  assert.equal(stamps.delivery, 'accepted');
  assert.equal(stamps.attempts, 1);
  assert.ok(
    Number(stamps.claimed_at) <= Number(stamps.registered_at) &&
      Number(stamps.registered_at) <= Number(stamps.attempted_at),
  );
  console.log('claim 200 registration 204 calls 0 -> 1', stamps);
  await DB.prepare(`UPDATE survey_trial_current SET state='stopped',stopped_at=${clock} WHERE state='spent'`).run();
  assert.equal((await a.ack({ version: 1, state: 'redeemed', revision: 2, memberId: grants[0].memberId })).status, 204);
  await DB.prepare("UPDATE survey_trial_current SET state='public' WHERE state='stopped'").run();
  console.log('stopped status 204, public', await check());
  a.sql.close();
} finally {
  await proxy.dispose();
}
