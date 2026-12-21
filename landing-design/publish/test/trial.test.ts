import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import fixture from './access-sync.json' with { type: 'json' };
import { setup, minute, day, digest, sample } from './support.ts';

test('production fetch rejects redirects without rejecting the original POST', () => {
  const config = JSON.parse(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8'));
  assert.deepEqual(config.compatibility_flags, ['fetch_redirect_error']);
  assert.deepEqual(config.triggers.crons, ['* * * * *']);
  assert.deepEqual(
    config.d1_databases.map((db: { binding: string }) => db.binding),
    ['DB'],
  );
});

test('restricted false/0 refuses both routes without recording answers', async () => {
  const a = setup(sample.version, 'restricted');
  Object.assign(a.env, { MAIL_ENABLED: 'false', MAIL_DAILY_LIMIT: '0' });
  const responses = [];
  for (const email of [sample.email, 'other@example.org'])
    responses.push(await a.submit({ email }), await a.resend(email));
  const counts = ['answers', 'members', 'grants', 'mail_jobs'].map((t) => a.all('SELECT * FROM ' + t).length);
  assert.deepEqual([...responses.map((r) => r.status), ...counts], [403, 403, 403, 403, 2, 0, 0, 0]);
});

const start = fixture.timestamp;
const end = start + 10 * minute;
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const token = randomBytes(32).toString('hex');
const auth = 'Bearer ' + token;
const target = sample.email.trim().toLowerCase();
const round = randomUUID();
const binding = sha([round, sha(token), target].join('\n'));
function trial(arm = true, history?: Parameters<typeof setup>[2]) {
  const a = setup(sample.version, 'restricted', history);
  const env = Object.assign(a.env, {
    MAIL_DAILY_LIMIT: '1',
    TRIAL_ID: round,
    TRIAL_TOKEN_HASH: sha(token),
    TRIAL_EMAIL: target,
  });
  if (arm)
    a.sql
      .prepare("UPDATE survey_trial_current SET state='armed',round_id=?,binding=?,starts_at=?,ends_at=?")
      .run(round, binding, start, end);
  const state = () => a.all('SELECT * FROM survey_trial_current')[0];
  const snapshot = () =>
    sha(
      JSON.stringify(
        ['answers', 'members', 'grants', 'mail_jobs', 'survey_trial_current', 'withdrawn'].map((t) =>
          a.all('SELECT * FROM ' + t),
        ),
      ),
    );
  const stop = () =>
    a.sql.prepare("UPDATE survey_trial_current SET state='stopped',stopped_at=?").run(a.settings.now());
  const submitTrial = (fields = {}) => a.post('/survey/submit', { ...sample, ...fields }, { authorization: auth });
  return { ...a, env, state, snapshot, stop, submitTrial };
}
type Trial = ReturnType<typeof trial>;
test('restricted application keeps its TypeID through rollback before registration', async () => {
  const a = trial();
  Object.assign(a.env, { ACCESS_CODE_FORMAT: 'typeid' });
  assert.equal((await a.submitTrial()).status, 204);
  Object.assign(a.env, { ACCESS_CODE_FORMAT: undefined });
  const [g] = await a.claim();
  await a.register(g);
  await a.tick();
  const code = a.sent[0].body.text.split('\n')[0];
  assert.ok(/^vb_[0-7][0-9abcdefghjkmnpqrstvwxyz]{25}$/.test(code));
  assert.equal(digest(code), g.tokenHash);
});
async function denied(a: Trial, action: () => Promise<Response>) {
  const before = a.snapshot();
  const res = await action();
  assert.equal(res.status, 403);
  assert.equal(await res.text(), '');
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.equal(a.snapshot(), before);
  assert.equal(a.sent.length, 0);
}
test('seed 591: both routes × identity × target × half-open UTC window', async () => {
  const { authorizeTrial } = await import('../worker/trial.ts');
  let seed = 591;
  for (const offset of [-1, 0, 599999, 600000]) {
    const a = trial();
    a.advance(offset);
    const match = target.replace(/[a-z]/g, (c) => ((seed = (seed * 16807) % 2147483647) % 2 ? c.toUpperCase() : c));
    for (const email of ['other@example.org', 'test@example.org', 'tes.t+1@example.org', ' ' + match + ' '])
      for (const authorization of ['', auth + ', ' + auth, 'Bearer ' + sha(token), auth]) {
        const valid = authorization === auth && email.trim() === match && offset >= 0 && offset < 600000;
        assert.equal(!!(await authorizeTrial(a.env, a.settings, authorization, email)), valid);
        await denied(a, () => a.post('/survey/resend', { email }, { authorization }));
        if (!valid) await denied(a, () => a.post('/survey/submit', { ...sample, email }, { authorization }));
        else assert.equal((await a.submitTrial({ email })).status, 204);
      }
    await a.tick();
    assert.equal(a.sent.length, 0);
    a.sql.close();
  }
});
test('missing, malformed or mismatched controls cannot enable trial or public', async () => {
  for (const patch of [
    { TRIAL_ID: randomUUID() },
    { TRIAL_EMAIL: 'other@example.org' },
    { TRIAL_TOKEN_HASH: '' },
    { MAIL_FROM: 'x' },
    { SURVEY_MODE: '' },
    { SURVEY_MODE: 'public' },
    { MAIL_DAILY_LIMIT: '2' },
    { MAIL_ENABLED: 'false' },
    { ACCESS_KEY: '' },
  ]) {
    const a = trial();
    Object.assign(a.env, patch);
    await denied(a, a.submitTrial);
    await denied(a, () => a.post('/survey/resend', { email: target }, { authorization: auth }));
    await a.tick();
  }
  for (const sql of [
    'DROP TABLE survey_trial_current',
    'DROP TRIGGER current_trial_no_delete; DELETE FROM survey_trial_current',
    "PRAGMA ignore_check_constraints=ON; DROP TRIGGER current_trial_transition; UPDATE survey_trial_current SET state='invalid'",
  ]) {
    const a = trial();
    a.sql.exec(sql);
    for (const mode of ['restricted', 'public']) {
      a.env.SURVEY_MODE = mode;
      for (const r of [await a.submitTrial(), await a.resend()]) assert.equal(r.status, 403);
      assert.equal(a.all('SELECT * FROM answers').length, 2);
      assert.equal(a.sent.length, 0);
    }
  }
  const a = trial(false);
  await denied(a, a.submitTrial);
  assert.throws(() =>
    a.sql
      .prepare("UPDATE survey_trial_current SET state='armed',round_id=?,binding=?,starts_at=?,ends_at=?")
      .run(round, binding, start, end + 1),
  );
  a.stop();
  assert.throws(() => a.sql.exec("UPDATE survey_trial_current SET state='locked'"));
  assert.throws(() => a.sql.exec('DELETE FROM survey_trial_current'));
  await denied(a, a.submitTrial);
  a.sql.exec("UPDATE survey_trial_current SET state='public'");
  await denied(a, a.submitTrial);
});
test('qualification, contention, no partial batch even on ignored insert', async () => {
  const a = trial();
  for (const fields of [{ website: 'bot' }, { elapsed_ms: 2999 }]) await denied(a, () => a.submitTrial(fields));
  for (const fields of [{ version: 1 }, { consent: false }]) assert.equal((await a.submitTrial(fields)).status, 400);
  for (const sql of [
    "UPDATE answers SET invited_at='x' WHERE id=1",
    "INSERT INTO withdrawn VALUES('" + sha(target) + "')",
    "INSERT INTO members(id,email_key,recipient,consent_version,relay_revision,relay_state) VALUES('old','" + sha(target) + "','" + target + "',2,0,'open')",
    'CREATE TRIGGER skip BEFORE INSERT ON mail_jobs BEGIN SELECT RAISE(IGNORE); END',
    "CREATE TRIGGER abort BEFORE INSERT ON grants BEGIN SELECT RAISE(ABORT,'test'); END",
  ]) {
    const b = trial();
    b.sql.exec(sql);
    await denied(b, b.submitTrial);
  }
  const responses = await Promise.all([a.submitTrial(), a.submitTrial()]);
  assert.deepEqual(responses.map((r) => r.status).sort(), [204, 403]);
  assert.deepEqual(
    ['answers', 'members', 'grants', 'mail_jobs'].map((t) => a.all('SELECT * FROM ' + t).length),
    [3, 1, 1, 1],
  );
  assert.equal(a.all('SELECT answer_id FROM grants')[0].answer_id, 3);
  await denied(a, a.submitTrial);
});
test('real signatures independent of survey, nonce shared, late lease and stop', async () => {
  const a = trial();
  a.env.MAIL_ENABLED = 'false';
  const claim = '/access/claim',
    body = { version: 1 };
  assert.equal((await a.post(claim, body)).status, 401);
  assert.equal((await a.sync(claim, body, fixture.claim.nonce, start, fixture.claim.signature)).status, 503);
  assert.equal((await a.sync('/access/ack', fixture.events[0], fixture.claim.nonce)).status, 401);
  assert.equal((await a.sync(claim, body, randomUUID(), start - minute - 1)).status, 401);
  assert.equal((await a.sync(claim, { version: 2 }, fixture.claim.nonce, start, fixture.claim.signature)).status, 401);
  assert.equal((await a.ack(fixture.events[0])).status, 204);
  a.env.MAIL_ENABLED = 'true';
  assert.deepEqual(await a.claim(), []);
  await a.submitTrial();
  const gs = (await Promise.all([a.claim(), a.claim()])).flat();
  assert.equal(gs.length, 1);
  const [g] = gs;
  assert.equal(g.grantId, a.state().grant_id);
  await a.tick();
  assert.equal(a.sent.length, 0);
  a.advance(minute);
  const [fresh] = await a.claim();
  await a.register(g);
  await a.tick();
  assert.equal(a.sent.length, 0);
  a.stop();
  assert.equal((await a.register(fresh)).status, 204);
  assert.equal(a.state().registered_at, null);
  await a.tick();
  assert.equal(a.sent.length, 0);
  assert.equal((await a.ack({ ...fixture.events[0], memberId: g.memberId })).status, 204);
  assert.equal(a.all('SELECT relay_state FROM members')[0].relay_state, 'redeemed');
});
async function ready() {
  const a = trial();
  assert.equal((await a.submitTrial()).status, 204);
  a.advance(1);
  const [g] = await a.claim();
  a.advance(1);
  assert.equal((await a.register(g)).status, 204);
  assert.equal(a.state().claimed_at, start + 1);
  assert.equal(a.state().registered_at, start + 2);
  a.advance(1);
  return { ...a, g };
}

test('one attempt only, including uncertain responses, cross-day public cannot retry or resend trial', async () => {
  for (const result of [200, 201, 408, 409, 429, 500, 503, 422, 'timeout'] as const) {
    const a = await ready();
    a.replies.push(result);
    await Promise.all([a.tick(), a.tick()]);
    assert.equal(a.state().attempted_at, start + 3);
    assert.equal(a.state().state, 'spent');
    assert.equal(a.sent.length, 1);
    assert.equal(a.sent[0].key, a.state().job_id);
    assert.deepEqual(a.sent[0].body.to, [target]);
    assert.equal(digest(a.sent[0].body.text.split('\n')[0]), a.g.tokenHash);
    assert.equal(
      a.all('SELECT state FROM mail_jobs')[0].state,
      result === 200 ? 'accepted' : result === 422 ? 'failed' : 'manual',
    );
    a.advance(3 * minute);
    await a.tick();
    a.stop();
    a.advance(day);
    a.sql.exec("UPDATE survey_trial_current SET state='public'");
    a.env.SURVEY_MODE = 'public';
    await a.resend();
    assert.equal(a.all('SELECT * FROM mail_jobs').length, 1);
    for (const state of ['waiting', 'sending', 'ready']) {
      a.sql
        .prepare('UPDATE mail_jobs SET state=?,lease_until=?')
        .run(state, a.settings.now() + (state === 'ready' ? minute : -1));
      assert.deepEqual(await a.claim(), []);
      await a.tick();
    }
    assert.equal(a.sent.length, 1);
    assert.throws(() => a.sql.exec('UPDATE survey_trial_current SET attempted_at=NULL'));
  }
});
function backlog(a: Trial, state: string, created: number, attempt: number | null) {
  a.sql.exec("INSERT INTO members(id,email_key,recipient,consent_version,relay_revision,relay_state) VALUES('m','k','old@example.org',2,1,'registered')");
  a.sql.prepare("INSERT INTO grants VALUES('g','m',NULL,0,'h','s','1',?,'registered')").run(end + day);
  a.sql
    .prepare(
      "INSERT INTO mail_jobs(id,grant_id,kind,sender,template_version,created_at,state,next_attempt_at,lease_until,first_attempt_at) VALUES('j','g','resend','old',1,?,?,0,?,?)",
    )
    .run(created, state, end, attempt);
}
test('unrelated active job, rolling admission and attempt caps', async () => {
  for (const [state, created, attempt] of [
    ['ready', start - day, null],
    ['accepted', start, null],
    ['failed', start - day, start],
  ] as const) {
    const a = trial();
    backlog(a, state, created, attempt);
    await denied(a, a.submitTrial);
    const b = await ready();
    backlog(b, state, created, attempt);
    await b.tick();
    assert.equal(b.sent.length, 0);
    assert.deepEqual(await b.claim(), []);
    if (state === 'ready') assert.equal(b.state().state, 'stopped');
  }
});
test('lease, target, registration, cancellation, deadline and remaining timeout rechecked after render', async () => {
  for (const change of [
    (a: Trial) => a.stop(),
    (a: Trial) => a.advance(end - start),
    (a: Trial) => a.advance(end - start - 10000),
    (a: Trial) => a.sql.exec("UPDATE members SET recipient='other@example.org'"),
    (a: Trial) => a.sql.exec("UPDATE mail_jobs SET lease_id='lost'"),
    (a: Trial) => a.sql.exec("UPDATE grants SET state='closed'"),
    (a: Trial) => a.sql.exec("UPDATE members SET relay_state='open'"),
    (a: Trial) => a.sql.exec("UPDATE mail_jobs SET kind='resend'"),
    (a: Trial) => a.sql.exec('UPDATE mail_jobs SET attempts=1'),
    (a: Trial) => a.sql.exec('UPDATE mail_jobs SET template_version=99'),
    (a: Trial) => a.sql.exec("UPDATE mail_jobs SET sender='wrong'"),
    (a: Trial) => a.sql.exec('UPDATE mail_jobs SET lease_until=' + start),
    (a: Trial) => {
      a.env.TRIAL_ID = randomUUID();
    },
  ]) {
    const a = await ready();
    const render = a.settings.template.render;
    a.settings.template.render = (input) => {
      change(a);
      return render(input);
    };
    await a.tick();
    a.advance(3 * minute);
    await a.tick();
    assert.equal(a.sent.length, 0);
    assert.deepEqual(await a.claim(), []);
  }
});
test('after consumption check clock, late receipts and failed writeback never requeue', async () => {
  for (const kind of ['clock', 'late', 'lost', 'stop', 'cancel', 'failure', 'crash']) {
    const a = await ready();
    const send = a.settings.send;
    if (kind === 'clock') {
      const now = a.settings.now;
      a.settings.now = () => {
        if (a.state().state === 'spent' && now() < end) a.advance(end - now());
        return now();
      };
    }
    if (kind === 'crash') a.sql.exec("UPDATE mail_jobs SET state='sending'");
    a.settings.send = async (url, init) => {
      if (kind === 'cancel') await a.ack({ ...fixture.events[1], memberId: a.g.memberId });
      if (kind === 'stop') a.stop();
      if (kind === 'late') a.advance(10001);
      if (kind === 'lost') a.advance(3 * minute);
      if (kind === 'failure')
        a.sql.exec("CREATE TRIGGER fail BEFORE UPDATE ON mail_jobs BEGIN SELECT RAISE(ABORT,'test'); END");
      return send(url, init);
    };
    if (kind === 'failure') {
      await assert.rejects(a.tick());
      a.sql.exec('DROP TRIGGER fail');
    } else await a.tick();
    a.advance(3 * minute);
    await a.tick();
    assert.deepEqual(await a.claim(), []);
    assert.equal(a.sent.length, ['clock', 'crash'].includes(kind) ? 0 : 1);
    assert.equal(a.all('SELECT state FROM mail_jobs')[0].state, kind === 'cancel' ? 'cancelled' : 'manual');
  }
});

test('delivery requires positive spend proof, exact payload and ten seconds remaining on a live lease', async () => {
  for (const remaining of [10000, 10001]) {
    const a = trial();
    await a.submitTrial();
    a.advance(end - start - remaining);
    const [g] = await a.claim();
    await a.register(g);
    await a.tick();
    assert.equal(a.sent.length, remaining > 10000 ? 1 : 0);
  }
  for (const fault of ['payload', 'trigger']) {
    const a = await ready();
    if (fault === 'trigger') a.sql.exec('DROP TRIGGER current_trial_consume');
    else {
      const batch = a.env.DB.batch;
      a.env.DB.batch = async (statements) => {
        const rows = await batch(statements);
        for (const row of rows.at(-1)!.results) if ('recipient' in row) row.recipient = 'other@example.org';
        return rows;
      };
    }
    await a.tick();
    assert.equal(a.sent.length, 0);
  }
});
test('stale resend with a trial grant stays excluded and the erased trial leaves no gate on public applicants', async () => {
  const a = await ready();
  await a.tick();
  a.stop();
  a.sql.exec("UPDATE survey_trial_current SET state='public'");
  a.env.SURVEY_MODE = 'public';
  a.advance(day);
  a.sql
    .prepare(`INSERT INTO mail_jobs(id,grant_id,kind,sender,template_version,created_at,state,next_attempt_at,lease_until)
    SELECT 'copy',grant_id,'resend',sender,template_version,?,'ready',0,? FROM mail_jobs`)
    .run(a.settings.now(), a.settings.now() + minute);
  await a.tick();
  a.advance(minute);
  assert.deepEqual(await a.claim(), []);
  assert.equal(a.sent.length, 1);
  const b = await ready();
  await b.tick();
  b.stop();
  await b.ack({ ...fixture.events[1], memberId: b.g.memberId });
  b.sql.exec("DELETE FROM members; UPDATE survey_trial_current SET state='public'");
  b.env.SURVEY_MODE = 'public';
  // Public mode has no fixed task gate any more: an erased trial leaves nothing that holds back the first real applicant.
  await b.submit({ email: 'fresh@example.org' });
  assert.equal((await b.claim()).length, 1);
});

const previous = randomUUID();
const oldGrant = randomUUID();
const oldMember = randomUUID();
const oldJob = randomUUID();
function withPreviousAttempt(age: number) {
  return trial(false, (db) => {
    const at = start - age;
    db.prepare("UPDATE survey_trial SET state='armed',round_id=?,binding=?,starts_at=?,ends_at=?").run(
      previous,
      sha('older'),
      at - 1,
      at + 60000,
    );
    db.prepare("UPDATE survey_trial SET state='queued',grant_id=?,job_id=?,queued_at=?").run(oldGrant, oldJob, at);
    db.prepare('UPDATE survey_trial SET claimed_at=?,registered_at=?').run(at, at);
    db.prepare("UPDATE survey_trial SET state='spent',attempted_at=?").run(at);
    db.prepare("UPDATE survey_trial SET state='stopped',stopped_at=?").run(at + 1);
    db.prepare("INSERT INTO members(id,email_key,recipient,consent_version,relay_revision,relay_state) VALUES(?,?,?,2,1,'registered')").run(oldMember, sha(target), target);
    db.prepare("INSERT INTO grants VALUES(?,?,NULL,0,'old','sealed','1',?,'registered')").run(
      oldGrant,
      oldMember,
      start + day,
    );
    db.prepare(`INSERT INTO mail_jobs(id,grant_id,kind,sender,template_version,created_at,state,next_attempt_at,attempts,first_attempt_at,error_class)
      VALUES(?,?,'first','old',1,?,'manual',?,1,?,'uncertain')`).run(oldJob, oldGrant, at, at, at);
  });
}

test('0004 keeps the old attempt, refuses stale identities and requires confirmed release before a new grant', async () => {
  const a = withPreviousAttempt(day + 1);
  const old = () => a.all('SELECT t.*,j.* FROM survey_trial t JOIN mail_jobs j ON t.job_id=j.id');
  const before = old();
  assert.equal(before[0].error_class, 'uncertain');
  assert.equal(a.state().state, 'locked');
  assert.throws(() => a.sql.exec("UPDATE survey_trial SET state='public'"));
  const arm = a.sql.prepare("UPDATE survey_trial_current SET state='armed',round_id=?,binding=?,starts_at=?,ends_at=?");
  assert.throws(() => arm.run(previous, binding, start, end));
  arm.run(round, binding, start, end);
  await denied(a, a.submitTrial);
  await a.ack({ version: 1, state: 'open', memberId: oldMember, revision: 1 });
  await denied(a, a.submitTrial);
  await a.ack({ version: 1, state: 'open', memberId: oldMember, revision: 2 });
  assert.equal((await a.submitTrial()).status, 204);
  const [grant] = await a.claim();
  assert.equal(grant.memberId, oldMember);
  assert.equal(grant.expectedRevision, 2);
  assert.notEqual(grant.grantId, oldGrant);
  assert.equal((await a.register(grant)).status, 204);
  await a.tick();
  await a.tick();
  assert.equal(a.sent.length, 1);
  assert.notEqual(a.sent[0].key, oldJob);
  assert.equal(a.state().state, 'spent');
  a.stop();
  assert.equal((await a.resend()).status, 403);
  a.sql.exec("UPDATE survey_trial_current SET state='public'");
  a.env.SURVEY_MODE = 'public';
  a.advance(day);
  await a.resend();
  await a.tick();
  assert.deepEqual(await a.claim(), []);
  assert.equal(a.all('SELECT id FROM mail_jobs').length, 2);
  assert.deepEqual(old(), before);
});

test('0004 retains old rolling budget independently of erasable jobs', async () => {
  const a = withPreviousAttempt(day - 1);
  await a.ack({ version: 1, state: 'suspended', memberId: oldMember, revision: 2 });
  a.sql.exec('DELETE FROM members');
  assert.equal(a.all('SELECT * FROM mail_jobs').length, 0);
  const { rollingCount } = await import('../worker/access.ts');
  for (const stamp of ['created_at', 'first_attempt_at'] as const) {
    const count = a.sql.prepare(rollingCount(stamp));
    count.setReturnArrays(true);
    assert.deepEqual(count.get(start - day, start - day), [1]);
    assert.deepEqual(count.get(start - day + 1, start - day + 1), [0]);
  }
  a.sql
    .prepare("UPDATE survey_trial_current SET state='armed',round_id=?,binding=?,starts_at=?,ends_at=?")
    .run(round, binding, start, end);
  assert.throws(() =>
    a.sql
      .prepare("UPDATE survey_trial_current SET state='queued',job_id=?,grant_id=?,queued_at=?")
      .run(oldJob, randomUUID(), start),
  );
});

test('daily limit two reserves just one additional attempt for the released first trial member', async () => {
  const a = withPreviousAttempt(minute);
  a.env.MAIL_DAILY_LIMIT = '2';
  a.sql
    .prepare("UPDATE survey_trial_current SET state='armed',round_id=?,binding=?,starts_at=?,ends_at=?")
    .run(round, binding, start, end);
  await denied(a, a.submitTrial);
  await a.ack({ version: 1, state: 'open', memberId: oldMember, revision: 2 });
  a.env.MAIL_DAILY_LIMIT = '1';
  await denied(a, a.submitTrial);
  a.env.MAIL_DAILY_LIMIT = '2';
  const old = () => a.all('SELECT j.* FROM mail_jobs j JOIN survey_trial t ON t.job_id=j.id');
  const original = old();
  assert.equal((await a.submitTrial()).status, 204);
  await denied(a, a.submitTrial);
  const [g] = await a.claim();
  assert.equal(g.expectedRevision, 2);
  assert.equal((await a.register(g)).status, 204);
  a.replies.push(503);
  await Promise.all([a.tick(), a.tick()]);
  a.advance(minute);
  await a.tick();
  assert.equal(a.state().state, 'spent');
  assert.equal(a.sent.length, 1);
  assert.notEqual(a.sent[0].key, oldJob);
  assert.equal((await a.resend()).status, 403);
  assert.deepEqual(await a.claim(), []);
  assert.deepEqual(old(), original);
});

test('limit two does not admit an unrelated or modified attempt or a late competing job', async () => {
  for (const change of [
    "UPDATE mail_jobs SET provider_id='accepted'",
    "UPDATE mail_jobs SET error_class='other'",
    'UPDATE members SET relay_revision=3',
    'extra',
    'late',
  ]) {
    const a = withPreviousAttempt(minute);
    a.env.MAIL_DAILY_LIMIT = '2';
    await a.ack({ version: 1, state: 'open', memberId: oldMember, revision: 2 });
    a.sql
      .prepare("UPDATE survey_trial_current SET state='armed',round_id=?,binding=?,starts_at=?,ends_at=?")
      .run(round, binding, start, end);
    if (change === 'late') {
      assert.equal((await a.submitTrial()).status, 204);
      const [g] = await a.claim();
      await a.register(g);
      backlog(a, 'failed', start, start);
      await a.tick();
      assert.equal(a.sent.length, 0);
      assert.equal(a.state().attempted_at, null);
    } else {
      if (change === 'extra') backlog(a, 'failed', start, start);
      else a.sql.exec(change);
      await denied(a, a.submitTrial);
    }
  }
});
