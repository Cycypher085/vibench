import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createHmac, createHash, randomUUID } from 'node:crypto';
import fixture from './access-sync.json' with { type: 'json' };
import * as site from '../worker/index.ts';

const minute = 60000;
const day = 1440 * minute;
const sample = {
  email: ' Test+1@example.org ',
  version: 2,
  consent: true,
  elapsed_ms: 4000,
  website: '',
  answers: {
    tools: ['none'],
    orchestration: ['none'],
    os: 'linux',
    permission: 'all',
    sandbox: 'none',
    machines: { 'mac-arm': '0', 'mac-intel': '0', linux: '1', windows: '0' },
    message: 'private answer',
  },
};
const fakeTemplate = {
  version: 1,
  render: ({ code, expiresAt }: { code: string; expiresAt: string }) => ({
    subject: 'test',
    text: code + '\n' + expiresAt,
  }),
};
const origin = 'https://survey.invalid';
const digest = (code: string) =>
  createHash('sha256')
    .update('vibench-relay:invite:v1\0' + code)
    .digest('hex');

function setup(version = 2) {
  const sql = new DatabaseSync(':memory:');
  const migrate = (name: string) =>
    sql.exec(readFileSync(new URL('../worker/migrations/' + name, import.meta.url), 'utf8'));
  migrate('0001_answers.sql');
  sql.exec(`INSERT INTO answers(form_version,email,answers,suspect,invited_at) VALUES
    (1,'test+1@example.org','{}',0,NULL),(1,'sent@example.org','{}',0,'2026-01-01')`);
  migrate('0002_access.sql');
  function prepare(query: string, args: (string | number)[] = []) {
    const stmt = sql.prepare(query);
    const execute = () => ({ results: stmt.all(...args) });
    return { bind: (...values: (string | number)[]) => prepare(query, values), execute, run: async () => execute() };
  }
  const DB = {
    prepare,
    async batch(batch: ReturnType<typeof prepare>[]) {
      sql.exec('BEGIN');
      try {
        const result = batch.map((s) => s.execute());
        sql.exec('COMMIT');
        return result;
      } catch (error) {
        sql.exec('ROLLBACK');
        throw error;
      }
    },
  };
  let now = fixture.timestamp;
  const env = {
    DB,
    LIMIT: { limit: async () => ({ success: true }) },
    ACCESS_SYNC_SECRET: fixture.secret,
    ACCESS_KEY: '01'.repeat(32),
    ACCESS_KEY_VERSION: '1',
    RESEND_API_KEY: 'fake-key',
    MAIL_ENABLED: 'true',
    MAIL_FROM: JSON.parse(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8')).vars.MAIL_FROM,
    MAIL_DAILY_LIMIT: '20',
  };
  const sent: { key: string; body: any }[] = [];
  const replies: (number | 'timeout')[] = [];
  const worker = site.createWorker({
    version,
    template: fakeTemplate,
    now: () => now,
    send: async (url: string, init: RequestInit) => {
      assert.equal(url, 'https://api.resend.com/emails');
      const headers = new Headers(init.headers);
      assert.equal(headers.get('authorization'), 'Bearer fake-key');
      sent.push({ key: headers.get('idempotency-key')!, body: JSON.parse(String(init.body)) });
      const status = replies.shift() ?? 200;
      if (status === 'timeout') throw Error('test+1@example.org private answer');
      return Response.json(status === 200 ? { id: 'provider-123' } : { message: 'private answer' }, { status });
    },
  });
  const post = (path: string, input: unknown, headers = {}) =>
    worker.fetch(
      new Request(origin + path, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin, ...headers },
        body: JSON.stringify(input),
      }),
      env,
    );
  const submit = (changes = {}) => post('/survey/submit', { ...sample, ...changes });
  const resend = (email = sample.email) => post('/survey/resend', { email });
  function sync(path: string, body: object, nonce: string = randomUUID(), time = now, signature?: string) {
    const raw = ['v1', 'POST', path, time, nonce, JSON.stringify(body)].join('\n');
    return post(path, body, {
      'x-access-time': String(time),
      'x-access-nonce': nonce,
      'x-access-signature': signature ?? createHmac('sha256', fixture.secret).update(raw).digest('hex'),
    });
  }
  async function claim() {
    const res = await sync('/access/claim', { version: 1 });
    assert.equal(res.status, 200);
    return ((await res.json()) as typeof fixture.claim.response).grants;
  }
  const ack = (body: object) => sync('/access/ack', body);
  const register = (g: (typeof fixture.claim.response.grants)[number]) =>
    ack({
      version: 1,
      grantId: g.grantId,
      memberId: g.memberId,
      leaseId: g.leaseId,
      state: 'registered',
      revision: g.expectedRevision + 1,
    });
  const tick = () => worker.scheduled({}, env);
  const all = (query: string) => sql.prepare(query).all() as any[];
  return {
    sql,
    env,
    sent,
    replies,
    post,
    submit,
    resend,
    sync,
    claim,
    ack,
    register,
    tick,
    all,
    advance(ms: number) {
      now += ms;
    },
  };
}

test('v1 migration, manual list/done, no implicit consent or auto-upgrade', async () => {
  const admin = await import('../answers.ts');
  const a = setup(1);
  assert.equal((await a.submit({ version: 1, consent: undefined })).status, 204);
  assert.equal(a.all(admin.listSQL).length, 1);
  assert.equal(a.all(admin.doneSQL(3)).length, 1);
  assert.equal(a.all(admin.listSQL).length, 0);
  assert.equal(a.all('SELECT * FROM members').length, 0);
  const b = setup();
  assert.equal((await b.submit({ version: 1, consent: undefined })).status, 400);
  assert.equal((await b.submit({ consent: false })).status, 400);
  for (const change of [{ website: 'bot' }, { elapsed_ms: 2999 }, { email: 'sent@example.org' }])
    assert.equal((await b.submit(change)).status, 204);
  assert.equal(b.all('SELECT * FROM answers').length, 5);
  assert.deepEqual(await b.claim(), []);
  await b.submit();
  assert.equal((await b.claim()).length, 1);
  assert.equal(b.all(admin.listSQL).length, 0);
  assert.deepEqual(b.all(admin.doneSQL(1)), []);
});

test('disabled service saves only answers, no delayed campaign', async () => {
  for (const change of [
    { RESEND_API_KEY: '' },
    { MAIL_ENABLED: 'false' },
    { ACCESS_SYNC_SECRET: '' },
    { ACCESS_KEY: '' },
    { MAIL_DAILY_LIMIT: '0' },
  ]) {
    const a = setup();
    const saved = { ...a.env };
    Object.assign(a.env, change);
    assert.equal((await a.submit()).status, 503);
    assert.equal((await a.resend()).status, 503);
    Object.assign(a.env, saved);
    assert.equal(a.all('SELECT * FROM answers').length, 3);
    assert.deepEqual(await a.claim(), []);
    await a.tick();
    assert.equal(a.sent.length, 0);
  }
});

test('signed vectors, exact body, replay across routes and expiry', async () => {
  const a = setup();
  assert.equal(digest(fixture.code), fixture.claim.response.grants[0].tokenHash);
  for (const path of ['claim', 'ack'] as const) {
    const { body, nonce, signature } = fixture[path];
    const url = '/access/' + path;
    assert.equal((await a.sync(url, { ...body, version: 2 }, nonce, fixture.timestamp, signature)).status, 401);
    assert.equal((await a.sync(url, body, nonce, fixture.timestamp, signature)).status, path === 'claim' ? 200 : 204);
    assert.equal((await a.sync('/access/claim', { version: 1 }, nonce)).status, 401);
  }
  assert.equal((await a.sync('/access/claim', { version: 2 })).status, 400);
  assert.equal(
    (await a.sync('/access/claim', { version: 1 }, randomUUID(), fixture.timestamp - minute - 1)).status,
    401,
  );
  assert.equal((await a.ack({ ...fixture.events[0], email: sample.email })).status, 400);
  assert.equal((await a.post('/access/ack', fixture.ack.body)).status, 401);
});

test('seed 417: casing, concurrent submissions, one lease, accepted only after ack and explicit resend uses same code', async () => {
  const a = setup();
  await a.submit();
  let seed = 417;
  const cases = Array.from({ length: 12 }, () =>
    sample.email.replace(/[a-z]/gi, (c) =>
      (seed = (seed * 16807) % 2147483647) % 2 ? c.toUpperCase() : c.toLowerCase(),
    ),
  );
  for (const res of await Promise.all(cases.map((email) => a.submit({ email })))) assert.equal(res.status, 204);
  assert.equal(a.all('SELECT * FROM members').length, 1);
  assert.equal(a.all('SELECT * FROM grants').length, 1);
  const claims = (await Promise.all([a.claim(), a.claim()])).flat();
  assert.equal(claims.length, 1);
  const [g] = claims;
  assert.deepEqual(Object.keys(g).sort(), Object.keys(fixture.claim.response.grants[0]).sort());
  await a.tick();
  assert.equal(a.sent.length, 0);
  a.advance(minute);
  const [fresh] = await a.claim();
  assert.notEqual(g.leaseId, fresh.leaseId);
  await a.register(g);
  await a.tick();
  assert.equal(a.sent.length, 0);
  assert.equal((await a.register(fresh)).status, 204);
  await a.register(fresh);
  await Promise.all([a.tick(), a.tick()]);
  assert.equal(a.sent.length, 1);
  const { body, key } = a.sent[0];
  assert.ok(key);
  assert.equal(body.from, 'Vibench <vibench@intake.llc>');
  assert.deepEqual(body.to, [sample.email.trim()]);
  assert.equal(body.text.split('\n')[1], g.expiresAt);
  const code = body.text.split('\n')[0];
  assert.equal(digest(code), g.tokenHash);
  assert.ok(!JSON.stringify(a.all('SELECT * FROM grants')).includes(code));
  assert.ok(!JSON.stringify(body).includes('private answer'));
  for (const email of [sample.email, 'unknown@example.org', 'sent@example.org']) {
    const res = await a.resend(email);
    assert.equal(res.status, 204);
    assert.equal(await res.text(), '');
  }
  assert.deepEqual(await a.claim(), []);
  a.advance(5 * minute);
  await a.submit();
  assert.deepEqual(await a.claim(), []);
  await Promise.all([a.resend(), a.resend()]);
  const [again] = await a.claim();
  assert.equal(again.grantId, g.grantId);
  assert.equal(again.expectedRevision, 0);
  await a.tick();
  assert.equal(a.sent.length, 1);
  await a.register(again);
  await a.tick();
  assert.deepEqual(a.sent[1].body, body);
  assert.notEqual(a.sent[1].key, key);
  await a.submit({ email: 'Test+2@example.org' });
  assert.equal((await a.claim()).length, 1);
});

test('suspension, reordered events, refusal, expiry and deletion', async () => {
  const admin = await import('../answers.ts');
  const a = setup();
  await a.submit();
  const [g] = await a.claim();
  const event = (n: number) => a.ack({ ...fixture.events[n], memberId: g.memberId });
  await a.register(g);
  await event(1);
  await event(0);
  await a.register(g);
  await a.tick();
  assert.equal(a.sent.length, 0);
  assert.equal(a.all('SELECT sealed_code FROM grants')[0].sealed_code, null);
  a.advance(day);
  await a.submit();
  await a.resend();
  assert.deepEqual(await a.claim(), []);
  await event(2);
  assert.deepEqual(await a.claim(), []);
  await a.submit();
  const [next] = await a.claim();
  assert.equal(next.expectedRevision, 4);
  await a.ack({
    ...fixture.rejected,
    revision: 5,
    memberId: next.memberId,
    grantId: next.grantId,
    leaseId: next.leaseId,
  });
  await a.register(next);
  await a.tick();
  assert.equal(a.sent.length, 0);
  await a.ack({ version: 1, memberId: g.memberId, revision: 5, state: 'suspended' });
  a.sql.exec(admin.eraseSQL(g.memberId));
  for (const table of ['members', 'grants', 'mail_jobs']) assert.deepEqual(a.all('SELECT * FROM ' + table), []);
  assert.equal(a.all('SELECT * FROM answers').length, 1);
  await event(2);
  assert.deepEqual(await a.claim(), []);
  const b = setup();
  await b.submit();
  const [first] = await b.claim();
  await b.register(first);
  b.advance(day * 7);
  await b.tick();
  assert.equal(b.sent.length, 0);
  await b.submit();
  const [second] = await b.claim();
  assert.notEqual(first.tokenHash, second.tokenHash);
  assert.equal(second.expectedRevision, 1);
  await b.register(first);
  await b.tick();
  assert.equal(b.sent.length, 0);
});

test('retry with identical payload and key, stop after 24 hours, permanent error or attempt limit', async () => {
  for (const status of [429, 503, 'timeout', 422] as const) {
    const a = setup();
    a.replies.push(...Array(8).fill(status));
    await a.submit();
    const [g] = await a.claim();
    await a.register(g);
    await a.tick();
    assert.deepEqual(await a.claim(), []);
    for (let i = 0; i < 7; i++) {
      a.advance(status === 'timeout' ? day : 60 * minute);
      for (const retry of await a.claim()) await a.register(retry);
      await a.tick();
    }
    assert.equal(a.sent.length, status === 422 || status === 'timeout' ? 1 : 5);
    for (const mail of a.sent) assert.deepEqual(mail, a.sent[0]);
    const job = a.all('SELECT * FROM mail_jobs')[0];
    assert.equal(job.state, status === 422 ? 'failed' : 'manual');
    assert.ok(!JSON.stringify(job).includes('private answer'));
  }
});

test('rolling budgets and redeemed members cannot be bypassed by new answers', async () => {
  const a = setup();
  a.env.MAIL_DAILY_LIMIT = '3';
  await a.submit();
  const [g] = await a.claim();
  await a.register(g);
  await a.tick();
  for (let i = 0; i < 3; i++) {
    a.advance(5 * minute);
    await a.resend();
    for (const copy of await a.claim()) await a.register(copy);
    await a.tick();
  }
  await a.submit({ email: 'other@example.org' });
  assert.deepEqual(await a.claim(), []);
  await a.ack({ ...fixture.events[0], memberId: g.memberId });
  a.advance(day);
  await a.submit();
  await a.resend();
  assert.deepEqual(await a.claim(), []);
  assert.equal(a.sent.length, 3);
});

test('actual sends observe rolling budget even after a relay outage', async () => {
  const a = setup();
  a.env.MAIL_DAILY_LIMIT = '1';
  await a.submit();
  a.advance(day);
  await a.submit({ email: 'delayed@example.org' });
  const batch = await a.claim();
  for (const grant of batch) await a.register(grant);
  await a.tick();
  assert.equal(a.sent.length, 1);
  a.advance(day);
  for (const grant of await a.claim()) await a.register(grant);
  await a.tick();
  assert.equal(a.sent.length, 2);
});

test('lost registration at expiry, rejection advances only the next fresh application', async () => {
  const a = setup();
  await a.submit();
  const [lost] = await a.claim();
  a.advance(7 * day);
  await a.submit();
  const [next] = await a.claim();
  assert.notEqual(next.grantId, lost.grantId);
  await a.ack({
    ...fixture.rejected,
    revision: 1,
    grantId: next.grantId,
    memberId: next.memberId,
    leaseId: next.leaseId,
  });
  a.advance(5 * minute);
  assert.deepEqual(await a.claim(), []);
  await a.submit();
  const [fresh] = await a.claim();
  assert.equal(fresh.expectedRevision, 1);
  await a.register(fresh);
  await a.tick();
  assert.equal(a.sent.length, 1);
});

test('pause cancels a pending delivery, explicit resend rechecks the same grant', async () => {
  const a = setup();
  await a.submit();
  const [lost] = await a.claim();
  a.env.RESEND_API_KEY = '';
  await a.tick();
  a.env.RESEND_API_KEY = 'fake-key';
  a.advance(day);
  await a.register(lost);
  await a.tick();
  assert.deepEqual(await a.claim(), []);
  await a.resend();
  const [retry] = await a.claim();
  assert.equal(retry.grantId, lost.grantId);
  await a.register(retry);
  await a.tick();
  assert.equal(a.sent.length, 1);
});

test('template contract rejects subject substitution, links, missing fields and repeat placeholders', async () => {
  const { configuredTemplate } = await import('../worker/mail.ts');
  const mail = { version: 1, subject: 'subject', text: '{{code}}\n{{expiresAt}}' };
  for (const change of [
    { subject: '{{code}}' },
    { text: 'https://example.org/{{code}}\n{{expiresAt}}' },
    { text: '{{code}}' },
    { text: mail.text + '{{code}}' },
    { text: mail.text + '{{recipient}}' },
  ])
    assert.equal(configuredTemplate({ ...mail, ...change }), undefined);
  assert.deepEqual(configuredTemplate(mail)!.render({ code: 'fake', expiresAt: 'UTC' }), {
    subject: 'subject',
    text: 'fake\nUTC',
  });
});

test('admin lookup hides PII, allows answer-only deletion and keeps suspension after erasure', async () => {
  const admin = await import('../answers.ts');
  const a = setup();
  await a.submit();
  const [g] = await a.claim();
  const lookup = () => a.all(admin.lookupSQL('TEST+1@example.org'));
  assert.equal(lookup()[0].mail_state, 'claimed');
  a.sql.exec(admin.eraseSQL(g.memberId));
  assert.equal(lookup().length, 1);
  await a.register(g);
  await a.tick();
  const [row] = lookup();
  assert.equal(row.mail_state, 'accepted');
  assert.equal(row.provider_id, 'provider-123');
  assert.doesNotMatch(JSON.stringify(row), /@|private|ri_|token_hash|sealed_code/);
  a.sql.exec(admin.deleteAnswerSQL(3));
  assert.equal(lookup()[0].mail_state, 'accepted');
  await a.ack({ ...fixture.events[1], memberId: g.memberId });
  a.sql.exec(admin.eraseSQL(g.memberId));
  await a.submit();
  assert.deepEqual(await a.claim(), []);
  assert.deepEqual(lookup(), []);
});

test('lookup finds paused and suspect answers without a member or clear address in CLI arguments', async () => {
  const admin = await import('../answers.ts');
  const a = setup();
  await a.submit({ elapsed_ms: 200 });
  a.env.MAIL_ENABLED = 'false';
  await a.submit();
  const sql = admin.answerLookupSQL(sample.email);
  assert.doesNotMatch(sql, /@/);
  const rows = a.all(sql);
  assert.deepEqual(
    rows.map((row) => row.review),
    ['paused', 'suspect'],
  );
  assert.doesNotMatch(JSON.stringify(rows), /@|private answer/);
  assert.deepEqual(a.all(admin.lookupSQL(sample.email)), []);
});
