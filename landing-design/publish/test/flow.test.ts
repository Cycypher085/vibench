import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import fixture from '../../../apps/relay/test/fixtures/admission-sync.json' with { type: 'json' };
import { setup, minute, day } from './support.ts';
import { startRelay } from '../../../apps/relay/src/server.ts';
import { syncOnce } from '../../../apps/relay/src/sync.ts';

// The finished page, the Worker on an in-memory D1, a real relay (sockets, SQLite, signed sync) and a fake mailbox.
const requireFrom = (pkg: string) => createRequire(new URL(pkg, import.meta.url));
const { chromium }: typeof import('playwright') = requireFrom('../../../apps/e2e/package.json')('playwright');
const WebSocket: typeof import('ws').default = requireFrom('../../../apps/relay/package.json')('ws');
const dist = (name: string) => readFileSync(new URL('../dist/' + name, import.meta.url), 'utf8');
const evidence = process.env.SURVEY_EVIDENCE;

type A = ReturnType<typeof setup>;
const cleanups: (() => void | Promise<void>)[] = [];
test.afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

async function relay(a: A, limit: number, seeded: number) {
  const dir = mkdtempSync(join(tmpdir(), 'survey-flow-'));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  let down = false;
  const fetcher = async (request: Request) => {
    if (down) throw new TypeError('survey site unreachable');
    const path = new URL(request.url).pathname;
    const headers = Object.fromEntries(
      ['x-access-time', 'x-access-nonce', 'x-access-signature'].map((k) => [k, request.headers.get(k) ?? '']),
    );
    return a.post(path, await request.json(), headers);
  };
  const runtime = await startRelay({
    db: join(dir, 'relay.sqlite'),
    socketPath: join(dir, 'admin.sock'),
    port: 0,
    hostLimit: limit,
    now: () => a.settings.now(),
    config: { joinBurst: 100, joinPerMinute: 100, joinGlobalPerMinute: 1000 },
    sync: { secret: fixture.secret, fetcher },
  });
  cleanups.push(() => runtime.close());
  runtime.store.sql.exec('BEGIN');
  const insert = runtime.store.sql.prepare(
    "INSERT INTO hosts(id, credentialHash, note, joinedAt) VALUES (?, 'x', 'seed', 'then')",
  );
  for (let i = 0; i < seeded; i++) insert.run(`seed${i}`);
  runtime.store.sql.exec('COMMIT');
  return {
    runtime,
    down: (value: boolean) => (down = value),
    /** What the relay's own sync loop does every ten seconds: events, claims, then the capacity report. */
    sync: () => syncOnce(runtime.store, { secret: fixture.secret, fetcher }),
    async join(code: string) {
      const ws = new WebSocket(`ws://127.0.0.1:${runtime.port}/ws`, [
        'vibench-relay-v1',
        'vibench-relay-join-outcomes-v1',
      ]);
      const messages: any[] = [];
      ws.on('message', (data) => messages.push(JSON.parse(data.toString())));
      ws.on('error', () => {});
      await once(ws, 'open');
      // The relay answers with one message and then closes: wait for the close, never for a clock.
      const closed = once(ws, 'close', { signal: AbortSignal.timeout(10000) });
      ws.send(JSON.stringify({ kind: 'join', relayProtocol: 1, invite: code }));
      await closed;
      return messages[0] as { kind: string; code?: string };
    },
  };
}

let shared: import('playwright').Browser;
test.before(async () => {
  shared = await chromium.launch();
});
test.after(() => shared.close());

async function browser(a: A, _t: unknown, width = 1100, height = 900) {
  const page = await shared.newPage({ viewport: { width, height } });
  page.setDefaultTimeout(3000);
  page.on('pageerror', (error) => assert.fail('page error: ' + error.message));
  await page.route('**/*', async (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    if (request.method() === 'GET') {
      const files: Record<string, [string, string]> = {
        '/survey': ['survey.html', 'text/html'],
        '/survey.css': ['survey.css', 'text/css'],
        '/survey.js': ['survey.js', 'text/javascript'],
      };
      const file = files[pathname];
      return file ? route.fulfill({ contentType: file[1], body: dist(file[0]) }) : route.abort();
    }
    // The browser's own origin is what the Worker checks; the harness only forwards.
    // A person needs three real seconds to fill the form; the test does not wait for them.
    const body = request.postDataJSON();
    if (pathname === '/survey/submit') body.elapsed_ms = Math.max(body.elapsed_ms, 4000);
    const response = await a.post(pathname, body);
    return route.fulfill({
      status: response.status,
      headers: Object.fromEntries(response.headers),
      body: Buffer.from(await response.arrayBuffer()),
    });
  });
  await page.goto('https://survey.invalid/survey');
  return page;
}

async function apply(page: import('playwright').Page, email: string) {
  for (const name of ['os', 'permission', 'sandbox'])
    await page
      .locator('input[name=' + name + ']')
      .first()
      .check();
  await page.locator('input[name=personal_agents][value=none]').check();
  await page.locator('input[name=personal_agent_intent][value=no]').check();
  await page.locator('[name=linux][value="1"]').check();
  await page.locator('[type=email]').fill(email);
  await page.locator('[name=consent]').check();
  await page.locator('button[type=submit]').click();
}
const shot = async (page: import('playwright').Page, name: string) => {
  if (!evidence) return;
  mkdirSync(evidence, { recursive: true });
  await page.screenshot({ path: join(evidence, name + '.png'), fullPage: true });
};
const proofCode = (a: A, email: string) =>
  a.sent
    .filter((s) => s.body.subject === 'proof' && s.body.to[0] === email)
    .at(-1)!
    .body.text.split(' ')[1] as string;
const codeMail = (a: A, email: string) =>
  a.sent
    .filter((s) => s.body.subject === 'test' && s.body.to[0] === email)
    .at(-1)!
    .body.text.split('\n')[0] as string;

async function look(page: import('playwright').Page, a: A, email: string) {
  await page.locator('#check:visible, #open-status:visible').first().click();
  await page.locator('#who').fill(email);
  await page.locator('#lookup button[type=submit]').click();
  await page.locator('#otp').waitFor();
  await a.tick();
  await page.locator('#otp').fill(proofCode(a, email));
  await page.locator('#verify button[type=submit]').click();
}

test('application to redemption: full relay, exact rank, expansion notice, join, and nobody else is told anything', async (t) => {
  const a = setup();
  const r = await relay(a, 2, 2);
  await r.sync();
  const page = await browser(a, t);
  await page.getByText('官方中转已满').waitFor();
  await shot(page, '01-survey-full-desktop');

  // First applicant: the receipt for a full relay, a place in the line, and a code that cannot join yet.
  await apply(page, 'first@example.org');
  await page.getByText('官方中转已满。符合条件的申请已排队').waitFor();
  assert.match(await page.innerText('main'), /vb_.*升级到最新版/);
  await shot(page, '02-receipt-full-desktop');
  await r.sync();
  await a.tick();
  const firstCode = codeMail(a, 'first@example.org');
  assert.equal((await r.join(firstCode)).code, 'relay_full');
  assert.equal(r.runtime.store.capacity()!.used, 2);

  // Second applicant, from another browser session of the same page.
  const page2 = await browser(a, t);
  await apply(page2, 'second@example.org');
  await page2.getByText('官方中转已满。符合条件的申请已排队').waitFor();
  await r.sync();
  await a.tick();

  // View my application: the rank comes only after the mailbox is verified.
  await look(page, a, 'first@example.org');
  await page.getByText('你排在第').waitFor();
  assert.match(await page.innerText('h1'), /第\s*1\s*位/);
  assert.match(await page.innerText('main'), /优先排队/);
  await shot(page, '03-rank-priority-desktop');
  await look(page2, a, 'second@example.org');
  await page2.getByText('你排在第').waitFor();
  assert.match(await page2.innerText('h1'), /第\s*2\s*位/);
  assert.doesNotMatch(await page2.innerText('main'), /first@example\.org/);

  // One seat is added: exactly one person is notified, the other keeps waiting.
  a.advance(minute);
  r.runtime.store.raiseLimit(2, 3);
  await r.sync();
  await a.tick();
  assert.deepEqual(
    a.sent.filter((s) => s.body.subject === 'offer').map((s) => s.body.to[0]),
    ['first@example.org'],
  );
  // The second applicant, with a perfectly valid code, still cannot take the seat reserved for the first.
  assert.equal((await r.join(codeMail(a, 'second@example.org'))).code, 'relay_waiting');
  const joined = await r.join(firstCode);
  assert.equal(joined.kind, 'joined');
  assert.equal(r.runtime.store.capacity()!.used, 3);
  await r.sync();
  assert.equal(a.all(`SELECT m.recipient e FROM queue q JOIN members m ON m.id=q.member_id`).length, 1);
  assert.equal(a.all(`SELECT relay_state s FROM members WHERE recipient='first@example.org'`)[0].s, 'redeemed');
  // The joined member sees a plain statement; the other is now first in line.
  await page.reload();
  a.advance(2 * minute);
  await look(page, a, 'first@example.org');
  await page.getByText('这台 Mac 已加入中转').waitFor();
  a.advance(2 * minute);
  await page2.reload();
  await look(page2, a, 'second@example.org');
  await page2.getByText('你排在第').waitFor();
  assert.match(await page2.innerText('h1'), /第\s*1\s*位/);
  for (const mail of a.sent) assert.equal(mail.body.to.length, 1);
});

test('the relay cannot reach the survey site: new joins pause without spending the code, and recover in order', async (t) => {
  const a = setup();
  const r = await relay(a, 5, 1);
  await r.sync();
  await a.submit({ email: 'a@example.org' });
  await r.sync();
  await a.tick();
  const code = codeMail(a, 'a@example.org');
  r.down(true);
  assert.equal((await r.join(code)).code, 'relay_checking');
  assert.equal(r.runtime.store.capacity()!.used, 1);
  r.down(false);
  // A site that answers late or twice never double-assigns the seat.
  assert.equal((await r.join(code)).kind, 'joined');
  assert.equal(r.runtime.store.capacity()!.used, 2);
  assert.equal((await r.join(code)).code, 'invite_used');
  void t;
});

test('an expired code is replaced from the page without refilling the survey and without restoring priority', async (t) => {
  const a = setup();
  const r = await relay(a, 1, 1);
  await r.sync();
  const page = await browser(a, t);
  await apply(page, 'late@example.org');
  await page.getByText('已收到申请').waitFor();
  await r.sync();
  await a.tick();
  const firstExpires = a.all(`SELECT first_expires_at f FROM members`)[0].f;
  a.advance(7 * day + minute);
  await r.sync();
  await a.tick();
  assert.equal((await r.join(codeMail(a, 'late@example.org'))).code, 'invite_expired_linked');
  await look(page, a, 'late@example.org');
  await page.getByText('你排在第').waitFor();
  assert.match(await page.innerText('main'), /普通队尾|已从优先队列转到普通队尾|旧码已失效/);
  await shot(page, '04-rank-lost-desktop');
  const before = a.sent.length;
  await page.getByRole('button', { name: '申请新准入码' }).click();
  await page.locator('#flash').getByText('已受理').waitFor();
  await r.sync();
  await a.tick();
  assert.equal(a.sent.length > before, true);
  assert.equal(a.all(`SELECT first_expires_at f FROM members`)[0].f, firstExpires);
  assert.equal(a.all(`SELECT count(*) n FROM answers WHERE email='late@example.org' COLLATE NOCASE`)[0].n, 1);
  assert.match(await page.innerText('h1'), /第\s*1\s*位/);
  assert.match(await page.innerText('main'), /普通排队/);
});

test('an old page and an old script keep working against the new Worker and are told to refresh', async (t) => {
  const a = setup();
  await a.capacity(300, 300);
  // A stale shell posting the previous questionnaire version is refused with the same refresh hint as before.
  for (const version of [5, 4]) {
    const stale = await a.submit({ version });
    assert.equal(stale.status, 400);
    assert.deepEqual(await stale.json(), { fields: ['form'] });
  }
  // The old receipt code path only ever looked at 204; the new queue hint rides in a header an old page never reads.
  const ok = await a.submit({ email: 'old@example.org' });
  assert.equal(ok.status, 204);
  assert.equal(await ok.text(), '');
  assert.equal((await a.resend('old@example.org')).status, 204);
  void t;
});

test('narrow phone width, receipts and the verification form fit without sideways scrolling', async (t) => {
  const a = setup();
  const r = await relay(a, 1, 1);
  await r.sync();
  const page = await browser(a, t, 390, 844);
  await page.getByText('官方中转已满').waitFor();
  await shot(page, '05-survey-full-mobile');
  await apply(page, 'phone@example.org');
  await page.getByText('已收到申请').waitFor();
  await shot(page, '06-receipt-full-mobile');
  await r.sync();
  await a.tick();
  await look(page, a, 'phone@example.org');
  await page.getByText('你排在第').waitFor();
  await shot(page, '07-rank-mobile');
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  assert.equal(overflow <= 0, true, 'horizontal overflow ' + overflow);
});

test('a held seat is shown with its deadline, a missed one offers to continue, and continuing queues once at the tail', async (t) => {
  for (const [width, tag] of [
    [1100, 'desktop'],
    [390, 'mobile'],
  ] as const) {
    const a = setup();
    const r = await relay(a, 1, 1);
    await r.sync();
    const page = await browser(a, t, width, 900);
    await apply(page, 'hold@example.org');
    await page.getByText('已收到申请').waitFor();
    await r.sync();
    await a.tick();
    assert.equal((await r.join(codeMail(a, 'hold@example.org'))).code, 'relay_full');
    a.advance(minute);
    r.runtime.store.raiseLimit(1, 2);
    await r.sync();
    await a.tick();
    assert.equal(a.sent.filter((s) => s.body.subject === 'offer').length, 1);
    await page.reload();
    await look(page, a, 'hold@example.org');
    await page.getByText('轮到你了').waitFor();
    const until = a.all('SELECT hold_until h FROM queue')[0].h;
    assert.match(await page.innerText('main'), /名额为你保留 48 小时/);
    await shot(page, `08-ready-${tag}`);
    // Time passes with nobody joining; the seat goes to the line and the person is offered a way back.
    a.advance(until - a.settings.now());
    await r.sync();
    await a.tick();
    await page.reload();
    a.advance(2 * minute);
    await look(page, a, 'hold@example.org');
    await page.getByText('这次名额已让给下一位').waitFor();
    await shot(page, `09-timeout-${tag}`);
    await page.getByRole('button', { name: '继续排队' }).click();
    await page.getByText('你排在第').waitFor();
    assert.equal(a.all('SELECT * FROM queue').length, 1);
    assert.equal(a.all('SELECT state FROM queue')[0].state, 'waiting');
  }
});

test('a page cached before this release posts the old questionnaire and is told to refresh, then works after it', async (t) => {
  // The previous release's real files (questionnaire v4, published as 82dea2102), running against the new Worker.
  const previousRelease = '82dea2102';
  try {
    execFileSync('git', ['cat-file', '-e', previousRelease], { cwd: new URL('../../..', import.meta.url).pathname });
  } catch {
    return t.skip('git history of the previous release is not available');
  }
  const old = (path: string) =>
    execFileSync('git', ['show', previousRelease + ':landing-design/' + path], { encoding: 'utf8', cwd: new URL('../../..', import.meta.url).pathname });
  const oldForm = JSON.parse(old('survey/form.json'));
  assert.equal(oldForm.version, 4);
  const a = setup();
  const page = await shared.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(3000);
  const seen: number[] = [];
  await page.route('**/*', async (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    if (request.method() === 'GET') {
      if (pathname === '/survey') return route.fulfill({ contentType: 'text/html', body: old('survey/src/index.html') });
      if (pathname === '/survey.css') return route.fulfill({ contentType: 'text/css', body: dist('survey.css') });
      if (pathname === '/survey.js') {
        delete oldForm.mail;
        return route.fulfill({ contentType: 'text/javascript', body: 'const form = ' + JSON.stringify(oldForm) + ';\n' + old('survey/src/page.js') });
      }
      return route.abort();
    }
    const body = request.postDataJSON();
    if (pathname === '/survey/submit') body.elapsed_ms = Math.max(body.elapsed_ms, 4000);
    const response = await a.post(pathname, body);
    seen.push(response.status);
    return route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: Buffer.from(await response.arrayBuffer()) });
  });
  await page.goto('https://survey.invalid/survey');
  await apply(page, 'stale@example.org');
  await page.getByText('调查页已更新，请刷新页面').waitFor();
  assert.deepEqual(seen, [400]);
  assert.equal(a.all('SELECT * FROM members').length, 0);
  await shot(page, '10-old-page-refresh-mobile');
  // After the refresh the new page is the one served.
  await page.unroute('**/*');
  const fresh = await browser(a, t, 390, 844);
  await apply(fresh, 'stale@example.org');
  await fresh.getByText('已收到申请').waitFor();
  assert.equal(a.all('SELECT * FROM members').length, 1);
});
