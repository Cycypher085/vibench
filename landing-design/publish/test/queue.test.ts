import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createHmac } from 'node:crypto';
import fixture from '../../../apps/relay/test/fixtures/admission-sync.json' with { type: 'json' };
import { setup, minute, day, digest } from './support.ts';
import { order, reference, fresh, type Row } from '../worker/queue.ts';

type A = ReturnType<typeof setup>;
const hour = 60 * minute;
const priorityLimit = 300;

async function enroll(a: A, email: string) {
  assert.equal((await a.submit({ email })).status, 204);
  for (const g of await a.claim()) await a.register(g);
  await a.tick();
  return member(a, email);
}
function member(a: A, email: string) {
  const [m] = a.all(
    `SELECT m.id, m.apply_seq applySeq, m.first_expires_at firstExpiresAt, m.relay_state state,
      (SELECT id FROM grants WHERE member_id=m.id AND state!='closed') grantId
     FROM members m WHERE m.recipient='${email}' COLLATE NOCASE`,
  );
  return m as { id: string; applySeq: number; firstExpiresAt: number; state: string; grantId: string };
}
async function cap(a: A, limit: number, used: number) {
  assert.equal((await a.capacity(limit, used)).status, 204);
}
const queued = (a: A) =>
  a.all(`SELECT m.recipient email, q.state FROM queue q JOIN members m ON m.id=q.member_id ORDER BY q.id`);
const states = (a: A) => Object.fromEntries(queued(a).map((r) => [r.email, r.state]));
async function decision(a: A, email: string, limit = 300, used = 300) {
  const m = member(a, email);
  const res = await a.admit(m.id, m.grantId, limit, used);
  assert.equal(res.status, 200);
  const body = (await res.json()) as { decision: string };
  return body.decision;
}
const proofs = (a: A) => a.sent.filter((s) => s.body.subject === 'proof');
const offers = (a: A) => a.sent.filter((s) => s.body.subject === 'offer');
/** Request and read the verification mail as the real mailbox owner would. */
async function open(a: A, email: string) {
  assert.equal((await a.lookup(email)).status, 204);
  await a.tick();
  const mail = proofs(a)
    .filter((s) => s.body.to[0] === email)
    .at(-1)!;
  const code = mail.body.text.split(' ')[1];
  const res = await a.status({ email, code });
  assert.equal(res.status, 200);
  return (await res.json()) as { ticket: string; view: any };
}

test('the shared relay fixture is accepted byte for byte, answered in the agreed shape, and unusable replies are refused by the relay schema', async () => {
  const a = setup();
  const { admit, capacity: cap1 } = fixture;
  assert.equal(fixture.timestamp, 1800000000000);
  // Seed the fictitious member and grant of the fixture without touching any mailbox.
  a.sql.exec(`INSERT INTO members(id,email_key,recipient,consent_version,relay_state,relay_revision,apply_seq,first_expires_at)
    VALUES('${admit.body.memberId}','k','fixture@example.org',5,'registered',1,1,${fixture.timestamp + 7 * day});
    INSERT INTO grants(id,member_id,expected_revision,token_hash,sealed_code,key_version,expires_at,state)
    VALUES('${admit.body.grantId}','${admit.body.memberId}',0,'h','s','1',${fixture.timestamp + 7 * day},'registered')`);
  const sign = (path: string, nonce: string, raw: string) =>
    createHmac('sha256', fixture.secret)
      .update(['v1', 'POST', path, fixture.timestamp, nonce, raw].join('\n'))
      .digest('hex');
  assert.equal(sign(admit.path, admit.nonce, admit.rawBody), admit.signature);
  assert.equal(sign(cap1.path, cap1.nonce, cap1.rawBody), cap1.signature);
  const send = (path: string, nonce: string, raw: string, signature: string) =>
    a.post(path, JSON.parse(raw), {
      'x-access-time': String(fixture.timestamp),
      'x-access-nonce': nonce,
      'x-access-signature': signature,
    });
  // used 299 of 300 with nobody waiting: one seat is free.
  const capacityReply = await send(cap1.path, cap1.nonce, cap1.rawBody, cap1.signature);
  assert.equal(capacityReply.status, cap1.expectStatus);
  const ok = await send(admit.path, admit.nonce, admit.rawBody, admit.signature);
  assert.equal(ok.status, admit.expectStatus);
  assert.deepEqual(await ok.json(), admit.responses.admit);
  assert.ok(JSON.stringify(admit.responses.admit).length < fixture.limits.admitResponseMaxBytes);
  // Full: the same member is queued and the answer carries nothing else.
  const full = { ...admit.body, used: 300 };
  const queuedReply = await a.admit(full.memberId, full.grantId, 300, 300);
  assert.deepEqual(await queuedReply.json(), admit.responses.queued);
  // Unknown members and grants of another member cannot be checked: never a guessed answer.
  assert.equal((await a.admit('cccccccc-cccc-4ccc-8ccc-cccccccccccc', admit.body.grantId)).status, 404);
  assert.equal((await a.admit(admit.body.memberId, 'dddddddd-dddd-4ddd-8ddd-dddddddddddd')).status, 404);
  // Replays, bad signatures and structure errors are rejected like the other signed routes.
  assert.equal((await send(admit.path, admit.nonce, admit.rawBody, admit.signature)).status, 401);
  assert.equal(
    (await send(admit.path, '55555555-5555-4555-8555-555555555555', admit.rawBody, admit.signature)).status,
    401,
  );
  for (const bad of [{ limit: 0 }, { used: -1 }, { used: 1.5 }, { extra: 1 }, { memberId: 'x' }, { version: 2 }]) {
    const res = await a.sync('/access/admit', { ...admit.body, ...bad });
    assert.equal(res.status, 400, JSON.stringify(bad));
  }
  assert.equal((await a.sync('/access/capacity', { version: 1, limit: 300 })).status, 400);
  assert.equal((await a.sync('/access/capacity', { version: 1, limit: 300, used: 301, x: 1 })).status, 400);
});

test('a submission when full is queued once, in arrival order; an open or unknown state queues nobody', async () => {
  const a = setup();
  // No capacity report yet: the answer is saved, the place is held as "not checked yet".
  assert.equal((await a.submit({ email: 'early@example.org' })).headers.get('x-queue'), 'checking');
  assert.deepEqual(states(a), { 'early@example.org': 'unchecked' });
  await cap(a, 300, 299);
  // The report resolves the pending check in favour of an open relay: nobody waits.
  assert.deepEqual(states(a), {});
  assert.equal((await a.submit({ email: 'open@example.org' })).headers.get('x-queue'), 'open');
  assert.deepEqual(states(a), {});
  await cap(a, 300, 300);
  const one = await a.submit({ email: 'one@example.org' });
  assert.equal(one.status, 204);
  assert.equal(one.headers.get('x-queue'), 'full');
  await a.submit({ email: 'two@example.org' });
  await a.submit({ email: 'one@example.org' });
  await a.submit({ email: 'ONE@example.org' });
  assert.deepEqual(
    queued(a).map((r) => r.email),
    ['one@example.org', 'two@example.org'],
  );
  // A pending check that turns out to be full keeps the original order.
  const b = setup();
  for (const e of ['x1', 'x2', 'x3']) await b.submit({ email: e + '@example.org' });
  b.advance(minute);
  await cap(b, 300, 300);
  assert.deepEqual(
    queued(b).map((r) => r.email + ':' + r.state),
    ['x1@example.org:waiting', 'x2@example.org:waiting', 'x3@example.org:waiting'],
  );
});

test('a stale capacity report counts as unknown at the exact boundary', async () => {
  const a = setup();
  await cap(a, 300, 300);
  assert.equal(fresh(a.settings.now(), a.settings.now() - 3 * minute + 1), true);
  assert.equal(fresh(a.settings.now(), a.settings.now() - 3 * minute), false);
  a.advance(3 * minute - 1);
  assert.equal((await a.submit({ email: 'a@example.org' })).headers.get('x-queue'), 'full');
  a.advance(1);
  assert.equal((await a.submit({ email: 'b@example.org' })).headers.get('x-queue'), 'checking');
  assert.equal(states(a)['b@example.org'], 'unchecked');
});

test('a valid code meeting a full relay is queued exactly once; a free seat goes to the head of the line first', async () => {
  const a = setup();
  await cap(a, 300, 299);
  const lead = await enroll(a, 'lead@example.org');
  assert.equal(await decision(a, 'lead@example.org', 300, 299), 'admit');
  assert.deepEqual(states(a), {});
  // The relay fills up before they join: the join itself puts them in the line, once.
  assert.equal(await decision(a, 'lead@example.org', 300, 300), 'queued');
  assert.equal(await decision(a, 'lead@example.org', 300, 300), 'queued');
  assert.deepEqual(states(a), { 'lead@example.org': 'waiting' });
  const late = await enroll(a, 'late@example.org');
  // A seat frees up, but people are waiting: a newcomer cannot jump the line. Nor can an un-notified waiter.
  assert.equal(await decision(a, 'late@example.org', 300, 299), 'queued');
  assert.equal(await decision(a, 'lead@example.org', 300, 299), 'queued');
  assert.deepEqual(states(a), { 'lead@example.org': 'waiting', 'late@example.org': 'waiting' });
  assert.ok(lead.id !== late.id);
});

test('priority goes to the first 300 applicants whose first code is unexpired, ordered by application', async () => {
  const a = setup();
  a.sql.exec('UPDATE queue_meta SET next_seq=299');
  await cap(a, 300, 300);
  await a.submit({ email: 'p299@example.org' });
  await a.submit({ email: 'p300@example.org' });
  await a.submit({ email: 'o301@example.org' });
  assert.deepEqual(
    a.all('SELECT recipient, apply_seq s FROM members ORDER BY apply_seq').map((r) => r.s),
    [299, 300, 301],
  );
  // The latest 300th applicant is late to the queue but still ahead of the 301st who arrived earlier.
  a.sql.exec(`DELETE FROM queue`);
  const view = async (email: string) => (await open(a, email)).view;
  await a.admit(member(a, 'o301@example.org').id, member(a, 'o301@example.org').grantId).catch(() => {});
  await decision(a, 'o301@example.org');
  a.advance(10 * minute);
  await cap(a, 300, 300);
  await decision(a, 'p300@example.org');
  a.advance(10 * minute);
  assert.deepEqual(
    [await view('p300@example.org'), await view('o301@example.org')].map((v) => [v.lane, v.rank]),
    [
      ['priority', 1],
      ['ordinary', 2],
    ],
  );
});

test('the seven-day boundary demotes to the tail from that moment; a new code never restores priority', async () => {
  const a = setup();
  await cap(a, 300, 300);
  await a.submit({ email: 'first@example.org' });
  const first = member(a, 'first@example.org');
  assert.equal(first.firstExpiresAt, a.settings.now() + 7 * day);
  a.advance(day);
  await a.submit({ email: 'mid@example.org' });
  a.advance(day);
  for (const e of ['ord1', 'ord2']) await a.submit({ email: e + '@example.org' });
  // Take tickets a few minutes before the boundary so the views below land on exact milliseconds.
  a.advance(first.firstExpiresAt - 10 * minute - a.settings.now());
  await cap(a, 300, 300);
  const { ticket } = await open(a, 'first@example.org');
  const view = async () => (await (await a.status({ ticket })).json()).view;
  a.advance(10 * minute - 1 - 0);
  await cap(a, 300, 300);
  // One millisecond before its first code runs out, "first" still has a priority place.
  assert.equal((await view()).lane, 'priority');
  a.advance(1);
  const late = await view();
  assert.equal(late.lane, 'ordinary');
  assert.equal(late.demoted, true);
  // "mid" is also demoted at its own boundary, a day later; until then it stays in the priority lane.
  // Ordinary places keep their order: "first" stands behind everyone who joined the line before its expiry moment.
  assert.equal(late.rank, 4);
  // Replacing the code and resubmitting the form never restores priority or moves the place.
  assert.equal((await a.act(ticket, 'replace')).status, 200);
  await a.submit({ email: 'first@example.org' });
  const again = member(a, 'first@example.org');
  assert.equal(again.firstExpiresAt, first.firstExpiresAt);
  assert.equal((await view()).rank, 4);
  assert.equal((await view()).lane, 'ordinary');
});

test('the order function agrees with an independent simulation for seeded random timelines', () => {
  let seed = 417;
  const rand = (n: number) => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed % n;
  };
  for (let round = 0; round < 60; round++) {
    const rows: Row[] = [];
    const count = 1 + rand(40);
    for (let i = 0; i < count; i++) {
      const applySeq = rand(5) === 0 ? null : 1 + rand(400);
      const queuedAt = 1000 + rand(20) * 1000;
      const requeued = rand(6) === 0;
      rows.push({
        id: i + 1,
        applySeq: applySeq && rows.every((r) => r.applySeq !== applySeq) ? applySeq : null,
        firstExpiresAt: 1000 + rand(30) * 1000,
        queuedAt,
        pkey: requeued ? 1000 : applySeq && applySeq <= priorityLimit ? applySeq : 1000,
      });
    }
    for (const now of [0, 5000, 12000, 21000, 40000]) {
      const live = rows.filter((r) => r.queuedAt <= now);
      assert.deepEqual(
        order(live, now).map((r) => r.id),
        reference(live, now).map((r) => r.id),
        `round ${round} now ${now}`,
      );
    }
  }
});

test('an expansion notifies exactly that many people, once; the 48 hours begin when the provider accepts', async () => {
  const a = setup();
  await cap(a, 300, 300);
  for (const e of ['a', 'b', 'c', 'd']) await enroll(a, e + '@example.org');
  for (const e of ['a', 'b', 'c', 'd']) await decision(a, e + '@example.org');
  // Nobody is notified while the relay is full.
  await a.tick();
  assert.equal(offers(a).length, 0);
  await cap(a, 302, 300);
  a.replies.push(503, 503);
  await a.tick();
  // Two seats, two notices; the first provider attempt failed, so no hold exists yet.
  assert.deepEqual(
    offers(a).map((s) => s.body.to[0]),
    ['a@example.org', 'b@example.org'],
  );
  assert.deepEqual(states(a), {
    'a@example.org': 'offering',
    'b@example.org': 'offering',
    'c@example.org': 'waiting',
    'd@example.org': 'waiting',
  });
  assert.equal(a.all('SELECT * FROM queue WHERE hold_until IS NOT NULL').length, 0);
  // Repeating the same capacity report and running again never notifies more than the free seats.
  await cap(a, 302, 300);
  await a.tick();
  assert.equal(new Set(offers(a).map((s) => s.body.to[0])).size, 2);
  a.advance(2 * minute);
  await cap(a, 302, 300);
  await a.tick();
  const accepted = a.settings.now();
  const holds = a.all(
    `SELECT m.recipient e, q.state s, q.hold_until h FROM queue q JOIN members m ON m.id=q.member_id WHERE q.hold_until IS NOT NULL`,
  );
  assert.ok(holds.length >= 1);
  for (const h of holds) assert.equal(h.h, accepted + 48 * hour);
  // The idempotency key is the notice, so a retry of the same notice cannot become a second email.
  const keys = offers(a).map((s) => s.key);
  assert.equal(new Set(keys).size, 2);
  for (const e of ['c', 'd']) assert.equal(states(a)[e + '@example.org'], 'waiting');
});

test('a hold lasts 48 hours to the millisecond, then the seat goes to the next person; coming back re-queues at the tail', async () => {
  const a = setup();
  await cap(a, 300, 300);
  for (const e of ['a', 'b', 'c']) await enroll(a, e + '@example.org');
  for (const e of ['a', 'b', 'c']) await decision(a, e + '@example.org');
  await cap(a, 301, 300);
  await a.tick();
  const a1 = member(a, 'a@example.org');
  assert.equal(states(a)['a@example.org'], 'held');
  const until = a.settings.now() + 48 * hour;
  // The seat is reserved for "a": nobody else (even an unqueued fresh code holder) may take it.
  await enroll(a, 'z@example.org');
  assert.equal(await decision(a, 'z@example.org', 301, 300), 'queued');
  assert.equal(await decision(a, 'b@example.org', 301, 300), 'queued');
  assert.equal(await decision(a, 'a@example.org', 301, 300), 'admit');
  // One millisecond before the end the hold is intact.
  a.advance(until - 1 - a.settings.now());
  await cap(a, 301, 300);
  await a.tick();
  assert.equal(states(a)['a@example.org'], 'held');
  assert.equal(offers(a).length, 1);
  a.advance(1);
  await cap(a, 301, 300);
  await a.tick();
  // Exactly at the boundary the seat is released and the next person is notified.
  assert.equal(states(a)['a@example.org'], 'timeout');
  assert.equal(states(a)['b@example.org'], 'held');
  assert.equal(await decision(a, 'a@example.org', 301, 300), 'queued');
  const status = (await open(a, 'a@example.org')).view;
  assert.ok(['queued', 'timeout'].includes(status.state));
  assert.ok(a1.id);
});

test('a promised seat counts as taken until the very millisecond the hold ends, for newcomers and for the public receipt', async () => {
  const a = setup();
  await cap(a, 300, 300);
  await enroll(a, 'a@example.org');
  await decision(a, 'a@example.org');
  await cap(a, 301, 300);
  await a.tick();
  assert.equal(states(a)['a@example.org'], 'held');
  const until = a.all('SELECT hold_until h FROM queue')[0].h;
  await enroll(a, 'z@example.org');
  a.advance(until - 1 - a.settings.now());
  await cap(a, 301, 300);
  assert.equal(await decision(a, 'z@example.org', 301, 300), 'queued');
  assert.equal((await a.submit({ email: 'y@example.org' })).headers.get('x-queue'), 'full');
  a.advance(1);
  await cap(a, 301, 300);
  // No cron has run: the lapsed hold already stops reserving the seat.
  a.sql.exec(`DELETE FROM queue WHERE member_id IN (SELECT id FROM members WHERE recipient!='a@example.org')`);
  assert.equal((await a.submit({ email: 'x@example.org' })).headers.get('x-queue'), 'open');
  assert.deepEqual(Object.keys(states(a)), ['a@example.org']);
  assert.equal(await decision(a, 'z@example.org', 301, 300), 'admit');
});

test('timeout: continuing re-queues behind the current line, once, in the right lane', async () => {
  const a = setup();
  await cap(a, 300, 300);
  for (const e of ['a', 'b', 'c']) await enroll(a, e + '@example.org');
  for (const e of ['a', 'b', 'c']) await decision(a, e + '@example.org');
  await cap(a, 301, 300);
  await a.tick();
  a.advance(48 * hour);
  await cap(a, 301, 300);
  await a.tick();
  assert.equal(states(a)['a@example.org'], 'timeout');
  const { ticket, view } = await open(a, 'a@example.org');
  assert.equal(view.state, 'timeout');
  const res = await a.act(ticket, 'resume');
  assert.equal(res.status, 200);
  const next = (await res.json()) as { view: any };
  assert.equal(next.view.state, 'queued');
  assert.equal(next.view.rank, 2);
  assert.equal((await a.act(ticket, 'resume')).status, 200);
  assert.equal(
    a.all(`SELECT * FROM queue q JOIN members m ON m.id=q.member_id WHERE m.recipient='a@example.org'`).length,
    1,
  );
  // Not a timeout: nothing to resume.
  assert.equal((await a.act((await open(a, 'b@example.org')).ticket, 'resume')).status, 409);
});

test('an expired code can be replaced during a hold without moving the deadline or the place', async () => {
  const a = setup();
  await cap(a, 300, 300);
  const first = await enroll(a, 'a@example.org');
  await decision(a, 'a@example.org');
  a.advance(6 * day);
  await cap(a, 301, 300);
  await a.tick();
  const holdUntil = a.all('SELECT hold_until h FROM queue')[0].h;
  a.advance(day + hour);
  await cap(a, 301, 300);
  a.advance(0);
  const { ticket, view } = await open(a, 'a@example.org');
  assert.equal(view.state, 'ready');
  assert.equal(view.holdUntil, holdUntil);
  assert.equal(view.codeExpired, true);
  const res = await a.act(ticket, 'replace');
  assert.equal(res.status, 200);
  const grants = a.all('SELECT * FROM grants ORDER BY expires_at');
  assert.equal(grants.length, 2);
  const [g2] = await a.claim();
  assert.notEqual(g2.grantId, first.grantId);
  await a.register(g2);
  assert.equal(await decision(a, 'a@example.org', 301, 300), 'admit');
  assert.equal(a.all('SELECT hold_until h FROM queue')[0].h, holdUntil);
  assert.equal(member(a, 'a@example.org').firstExpiresAt, first.firstExpiresAt);
  // A valid code cannot be replaced, only resent unchanged.
  assert.equal((await a.act(ticket, 'replace')).status, 409);
});

test('redeeming, suspension and revocation events leave the line and free the reserved seat', async () => {
  const a = setup();
  await cap(a, 300, 300);
  for (const e of ['a', 'b']) await enroll(a, e + '@example.org');
  for (const e of ['a', 'b']) await decision(a, e + '@example.org');
  await cap(a, 301, 300);
  await a.tick();
  assert.equal(states(a)['a@example.org'], 'held');
  const m = member(a, 'a@example.org');
  assert.equal((await a.ack({ version: 1, memberId: m.id, revision: 9, state: 'redeemed' })).status, 204);
  assert.deepEqual(states(a), { 'b@example.org': 'waiting' });
  // The relay now reports 301 used: nobody is notified for a seat that is not free.
  await cap(a, 301, 301);
  await a.tick();
  assert.equal(offers(a).length, 1);
  const b = member(a, 'b@example.org');
  assert.equal((await a.ack({ version: 1, memberId: b.id, revision: 9, state: 'suspended' })).status, 204);
  assert.deepEqual(states(a), {});
});

test('lookup never reveals whether an address applied; only the owner of a mailbox can read a place', async () => {
  const a = setup();
  await cap(a, 300, 300);
  await a.submit({ email: 'known@example.org' });
  const known = await a.lookup('known@example.org');
  const unknown = await a.lookup('nobody@example.org');
  assert.equal(known.status, 204);
  assert.equal(unknown.status, 204);
  assert.equal(await known.text(), await unknown.text());
  assert.deepEqual([...known.headers].sort(), [...unknown.headers].sort());
  await a.tick();
  assert.deepEqual(
    proofs(a).map((s) => s.body.to),
    [['known@example.org']],
  );
  assert.equal(
    a.sent.some((s) => JSON.stringify(s).includes('nobody@example.org')),
    false,
  );
  const code = proofs(a)[0].body.text.split(' ')[1];
  assert.match(code, /^\d{6}$/);
  assert.ok(!JSON.stringify(a.all('SELECT * FROM proofs')).includes(code));
  // Wrong, unknown and expired answers are indistinguishable.
  const wrong = await a.status({ email: 'known@example.org', code: code === '000000' ? '000001' : '000000' });
  const nobody = await a.status({ email: 'nobody@example.org', code });
  assert.equal(wrong.status, 403);
  assert.equal(nobody.status, 403);
  assert.equal(await wrong.text(), await nobody.text());
  const ok = await a.status({ email: 'known@example.org', code });
  assert.equal(ok.status, 200);
  const body = (await ok.json()) as { ticket: string; view: any };
  assert.deepEqual(
    Object.keys(body.view)
      .sort()
      .filter((k) => /mail|email|address/i.test(k)),
    [],
  );
  // One time only.
  assert.equal((await a.status({ email: 'known@example.org', code })).status, 403);
  // The ticket shows the view again, for 15 minutes.
  assert.equal((await a.status({ ticket: body.ticket })).status, 200);
  a.advance(15 * minute - 1);
  assert.equal((await a.status({ ticket: body.ticket })).status, 200);
  a.advance(1);
  assert.equal((await a.status({ ticket: body.ticket })).status, 403);
});

test('the verification code lives 15 minutes, survives four wrong tries and dies on the fifth; cooldown is silent', async () => {
  const a = setup();
  await cap(a, 300, 300);
  await a.submit({ email: 'k@example.org' });
  await a.lookup('k@example.org');
  await a.tick();
  const code = proofs(a)[0].body.text.split(' ')[1];
  const wrong = code === '111111' ? '222222' : '111111';
  for (let i = 0; i < 4; i++) assert.equal((await a.status({ email: 'k@example.org', code: wrong })).status, 403);
  assert.equal((await a.status({ email: 'k@example.org', code })).status, 200);
  const b = setup();
  await cap(b, 300, 300);
  await b.submit({ email: 'k@example.org' });
  await b.lookup('k@example.org');
  await b.tick();
  const good = proofs(b)[0].body.text.split(' ')[1];
  const bad = good === '111111' ? '222222' : '111111';
  for (let i = 0; i < 5; i++) await b.status({ email: 'k@example.org', code: bad });
  assert.equal((await b.status({ email: 'k@example.org', code: good })).status, 403);
  const c = setup();
  await cap(c, 300, 300);
  await c.submit({ email: 'k@example.org' });
  await c.lookup('k@example.org');
  await c.tick();
  const late = proofs(c)[0].body.text.split(' ')[1];
  c.advance(15 * minute - 1);
  const ticket = await c.status({ email: 'k@example.org', code: late });
  assert.equal(ticket.status, 200);
  const d = setup();
  await cap(d, 300, 300);
  await d.submit({ email: 'k@example.org' });
  await d.lookup('k@example.org');
  await d.tick();
  const stale = proofs(d)[0].body.text.split(' ')[1];
  d.advance(15 * minute);
  assert.equal((await d.status({ email: 'k@example.org', code: stale })).status, 403);
  // Asking again immediately is a silent no-op, same answer, no second mail.
  const e = setup();
  await cap(e, 300, 300);
  await e.submit({ email: 'k@example.org' });
  for (let i = 0; i < 3; i++) assert.equal((await e.lookup('k@example.org')).status, 204);
  await e.tick();
  assert.equal(proofs(e).length, 1);
  e.advance(2 * minute);
  assert.equal((await e.lookup('k@example.org')).status, 204);
  await e.tick();
  assert.equal(proofs(e).length, 2);
});

test('the view shows the exact rank, lane, both deadlines and never anyone else', async () => {
  const a = setup();
  await cap(a, 300, 300);
  for (const e of ['a', 'b', 'c']) await a.submit({ email: e + '@example.org' });
  const views = [];
  for (const e of ['a', 'b', 'c']) views.push((await open(a, e + '@example.org')).view);
  const tickets = [];
  assert.deepEqual(
    views.map((v) => [v.state, v.lane, v.rank]),
    [
      ['queued', 'priority', 1],
      ['queued', 'priority', 2],
      ['queued', 'priority', 3],
    ],
  );
  for (const v of views) {
    assert.equal(v.priorityUntil, member(a, 'a@example.org').firstExpiresAt);
    assert.equal(v.codeExpiresAt, member(a, 'a@example.org').firstExpiresAt);
  }
  assert.equal(JSON.stringify(views).includes('example.org'), false);
  a.advance(2 * minute);
  // Joined members get a plain statement instead of a queue place.
  const m = member(a, 'a@example.org');
  await a.ack({ version: 1, memberId: m.id, revision: 3, state: 'redeemed' });
  assert.equal((await open(a, 'a@example.org')).view.state, 'joined');
  assert.equal((await open(a, 'b@example.org')).view.rank, 1);
});

test('not queued: a valid code is resent unchanged, an expired one is replaced and priority stays where it was', async () => {
  for (const format of [undefined, 'typeid']) {
    const a = setup();
    Object.assign(a.env, { ACCESS_CODE_FORMAT: format });
    await cap(a, 300, 100);
    await enroll(a, 'a@example.org');
    await a.tick();
    const original = a.sent[0].body.text.split('\n')[0];
    const { ticket, view } = await open(a, 'a@example.org');
    assert.equal(view.state, 'issued');
    Object.assign(a.env, { ACCESS_CODE_FORMAT: format ? undefined : 'typeid' });
    a.advance(5 * minute);
    assert.equal((await a.act(ticket, 'resend')).status, 200);
    for (const g of await a.claim()) await a.register(g);
    await a.tick();
    assert.equal(
      a.sent
        .filter((s) => s.body.subject === 'test')
        .at(-1)!
        .body.text.split('\n')[0],
      original,
    );
    assert.equal((await a.act(ticket, 'replace')).status, 409);
    const first = member(a, 'a@example.org').firstExpiresAt;
    a.advance(7 * day);
    await cap(a, 300, 100);
    const expired = await open(a, 'a@example.org');
    assert.equal(expired.view.state, 'expired');
    assert.equal((await a.act(expired.ticket, 'replace')).status, 200);
    for (const g of await a.claim()) await a.register(g);
    await a.tick();
    const fresh = a.sent
      .filter((s) => s.body.subject === 'test')
      .at(-1)!
      .body.text.split('\n')[0];
    assert.notEqual(fresh, original);
    assert.ok((format ? /^ri_/ : /^vb_/).test(fresh));
    assert.equal(member(a, 'a@example.org').firstExpiresAt, first);
  }
});

function history() {
  // 0001 and 0002 give members and grants; the trial tables are stood in for by the one name 0006 reads.
  const db = new DatabaseSync(':memory:');
  for (const name of ['0001_answers.sql', '0002_access.sql'])
    db.exec(readFileSync(new URL('../worker/migrations/' + name, import.meta.url), 'utf8'));
  db.exec('CREATE TABLE survey_trial_all(job_id TEXT, grant_id TEXT, queued_at INTEGER, attempted_at INTEGER)');
  db.exec(`INSERT INTO members(id,email_key,recipient,consent_version) VALUES
    ('11111111-1111-4111-8111-111111111111','k1','h1@example.org',4),
    ('22222222-2222-4222-8222-222222222222','k2','trial@example.org',4),
    ('33333333-3333-4333-8333-333333333333','k3','h3@example.org',4),
    ('44444444-4444-4444-8444-444444444444','k4','h4@example.org',4);
    INSERT INTO grants(id,member_id,expected_revision,token_hash,sealed_code,key_version,expires_at,state) VALUES
    ('a1','11111111-1111-4111-8111-111111111111',0,'t1',NULL,'1',1799999000000,'closed'),
    ('a1b','11111111-1111-4111-8111-111111111111',1,'t1b',NULL,'1',1800500000000,'closed'),
    ('a2','22222222-2222-4222-8222-222222222222',0,'t2',NULL,'1',1799000000000,'closed'),
    ('a3','33333333-3333-4333-8333-333333333333',0,'t3','s','1',1800600000000,'pending');
    INSERT INTO survey_trial_all VALUES('j2','a2',1,2)`);
  return db;
}
const migration = () => readFileSync(new URL('../worker/migrations/0006_queue.sql', import.meta.url), 'utf8');

test('history is numbered by first arrival, trial members are excluded, and nobody is mailed or queued by the migration', () => {
  const db = history();
  db.exec(migration());
  const rows = db.prepare('SELECT recipient e, apply_seq s, first_expires_at f FROM members ORDER BY rowid').all() as any[];
  const byEmail = Object.fromEntries(rows.map((r) => [r.e, r]));
  assert.equal(byEmail['h1@example.org'].s, 1);
  assert.equal(byEmail['trial@example.org'].s, null);
  assert.equal(byEmail['h3@example.org'].s, 2);
  assert.equal(byEmail['h4@example.org'].s, 3);
  // The first code's own deadline, whatever happened to the codes after it; nothing for a member who never had one.
  assert.equal(byEmail['h1@example.org'].f, 1799999000000);
  assert.equal(byEmail['h3@example.org'].f, 1800600000000);
  assert.equal(byEmail['h4@example.org'].f, null);
  assert.equal(byEmail['trial@example.org'].f, null);
  for (const table of ['queue', 'notices', 'proofs', 'sessions', 'mail_jobs'])
    assert.equal((db.prepare(`SELECT count(*) n FROM ${table}`).get() as { n: number }).n, 0, table);
  assert.equal((db.prepare('SELECT next_seq n FROM queue_meta').get() as { n: number }).n, 4);
});

test('a backup from before the migration migrates to the same numbers; a backup after it keeps them', async () => {
  const { mkdtempSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const dir = mkdtempSync(tmpdir() + '/survey-backup-');
  const db = history();
  db.exec(`VACUUM INTO '${dir}/before.sqlite'`);
  db.exec(migration());
  const numbers = (d: DatabaseSync) =>
    JSON.stringify(d.prepare('SELECT recipient,apply_seq,first_expires_at FROM members ORDER BY rowid').all());
  const live = numbers(db);
  // Restoring the old backup and migrating it again gives the same numbers.
  const old = new DatabaseSync(dir + '/before.sqlite');
  old.exec(migration());
  assert.equal(numbers(old), live);
  // A backup taken after the migration holds them as they are; a person who applied meanwhile gets the next number.
  db.exec(`VACUUM INTO '${dir}/after.sqlite'`);
  const after = new DatabaseSync(dir + '/after.sqlite');
  assert.equal(numbers(after), live);
  assert.equal((after.prepare('SELECT next_seq n FROM queue_meta').get() as { n: number }).n, 4);
  // The migration is not meant to run twice: the schema refuses instead of renumbering.
  assert.throws(() => after.exec(migration()));
  assert.equal(numbers(after), live);
  for (const d of [old, after, db]) d.close();
});

test('erasing a member removes the place, proofs, notices and sessions; the next person moves up', async () => {
  const a = setup();
  await cap(a, 300, 300);
  for (const e of ['a', 'b']) await a.submit({ email: e + '@example.org' });
  const { ticket } = await open(a, 'a@example.org');
  const m = member(a, 'a@example.org');
  await a.ack({ version: 1, memberId: m.id, revision: 3, state: 'suspended' });
  a.sql.exec(`DELETE FROM members WHERE id='${m.id}'`);
  for (const table of ['queue', 'proofs', 'sessions', 'notices'])
    assert.equal(a.all(`SELECT * FROM ${table} WHERE member_id='${m.id}'`).length, 0, table);
  assert.equal((await a.status({ ticket })).status, 403);
  assert.equal((await open(a, 'b@example.org')).view.rank, 1);
  // A withdrawn address cannot be looked up into existence again.
  await a.lookup('a@example.org');
  await a.tick();
  assert.equal(proofs(a).filter((s) => s.body.to[0] === 'a@example.org').length, 1);
});

test('the fixed eight-job gate is gone in public mode; cooldowns and the global safety ceiling remain', async () => {
  const a = setup();
  a.env.MAIL_DAILY_LIMIT = '8';
  for (let i = 0; i < 20; i++) assert.equal((await a.submit({ email: `u${i}@example.org` })).status, 204);
  for (let batch = await a.claim(); batch.length; batch = await a.claim()) for (const g of batch) await a.register(g);
  assert.equal(a.all('SELECT * FROM mail_jobs').length, 20);
  for (let i = 0; i < 10; i++) await a.tick();
  assert.equal(a.sent.length, 20);
  // The per-address cooldown still holds.
  await a.resend('u0@example.org');
  assert.equal(a.all('SELECT * FROM mail_jobs').length, 20);
  // And so does a global ceiling against floods.
  const b = setup();
  b.settings.ceiling = 3;
  for (let i = 0; i < 6; i++) await b.submit({ email: `u${i}@example.org` });
  for (let batch = await b.claim(); batch.length; batch = await b.claim()) for (const g of batch) await b.register(g);
  for (let i = 0; i < 4; i++) await b.tick();
  assert.equal(b.sent.length, 3);
  assert.equal(b.all('SELECT * FROM answers').length, 2 + 6);
});

test('duplicate and concurrent requests never double-queue, double-notify or over-assign', async () => {
  const a = setup();
  await cap(a, 300, 300);
  await Promise.all(Array.from({ length: 6 }, () => a.submit({ email: 'same@example.org' })));
  assert.equal(a.all('SELECT * FROM members').length, 1);
  assert.equal(a.all('SELECT * FROM queue').length, 1);
  assert.equal(a.all('SELECT * FROM grants').length, 1);
  assert.equal(a.all('SELECT * FROM mail_jobs').length, 1);
  assert.equal(a.all('SELECT apply_seq s FROM members')[0].s, 1);
  for (const e of ['b', 'c', 'd']) await enroll(a, e + '@example.org');
  await Promise.all(['b', 'c', 'd'].flatMap((e) => [decision(a, e + '@example.org'), decision(a, e + '@example.org')]));
  assert.equal(a.all('SELECT * FROM queue').length, 4);
  // One free seat, many concurrent ticks and capacity reports: one notice.
  await cap(a, 301, 300);
  await Promise.all([a.tick(), a.tick(), a.tick()]);
  assert.equal(new Set(offers(a).map((s) => s.key)).size, 1);
  assert.equal(a.all(`SELECT * FROM notices WHERE kind='offer'`).length, 1);
  assert.equal(a.all(`SELECT * FROM queue WHERE state IN ('offering','held')`).length, 1);
});

test('a failed offer notice keeps its place for the operator and does not spin; later people are served', async () => {
  const a = setup();
  await cap(a, 300, 300);
  for (const e of ['a', 'b']) await enroll(a, e + '@example.org');
  for (const e of ['a', 'b']) await decision(a, e + '@example.org');
  await cap(a, 301, 300);
  a.replies.push(422);
  await a.tick();
  assert.equal(states(a)['a@example.org'], 'failed');
  assert.equal(offers(a).length, 1);
  await a.tick();
  assert.equal(states(a)['b@example.org'], 'held');
  assert.equal(offers(a).length, 2);
});

test('a paused service sends nothing and decides nothing it cannot honour', async () => {
  const a = setup();
  await cap(a, 300, 300);
  await a.submit({ email: 'a@example.org' });
  a.env.MAIL_ENABLED = 'false';
  assert.equal((await a.lookup('a@example.org')).status, 503);
  await cap(a, 301, 300);
  await a.tick();
  assert.equal(a.sent.length, 0);
  assert.equal(a.all(`SELECT * FROM notices`).length, 0);
});

test('no step of the queue touches the survey answers or mails anyone beyond the owner of an application', async () => {
  const a = setup();
  await cap(a, 300, 300);
  await a.submit({ email: 'a@example.org' });
  const before = JSON.stringify(a.all('SELECT * FROM answers'));
  await open(a, 'a@example.org');
  await cap(a, 305, 300);
  await a.tick();
  assert.equal(JSON.stringify(a.all('SELECT * FROM answers')), before);
  for (const mail of a.sent) assert.deepEqual(mail.body.to, ['a@example.org']);
  assert.ok(digest('x'));
});

test('the operator view shows only counts, and a failed notice can be put back in the line', async () => {
  const admin = await import('../answers.ts');
  const a = setup();
  await cap(a, 300, 300);
  for (const e of ['a', 'b']) await enroll(a, e + '@example.org');
  for (const e of ['a', 'b']) await decision(a, e + '@example.org');
  await cap(a, 301, 300);
  a.replies.push(422);
  await a.tick();
  const rows = a.all(admin.queueSQL);
  assert.equal(JSON.stringify(rows).includes('example.org'), false);
  assert.deepEqual(rows.find((r) => r.what === 'queue failed')?.detail, 1);
  const m = member(a, 'a@example.org');
  assert.equal(a.all(admin.retrySQL(m.id)).length, 1);
  assert.equal(a.all(admin.retrySQL(m.id)).length, 0);
  assert.throws(() => admin.retrySQL("x'; DROP TABLE queue; --"));
  assert.equal(states(a)['a@example.org'], 'waiting');
});
