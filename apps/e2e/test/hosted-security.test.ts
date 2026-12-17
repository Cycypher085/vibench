// The security review's fixes (kb/reviews/2026-11-02-hosted-relay-security-review.md, T19 and T20)
// where only a real hosted stack shows them: logging out with the host online and offline, the
// periodic recheck of open channels, request bodies over their limits, and the identity failure page.
// Same harness as test/hosted.test.ts; no Agent; they run in `pnpm test:hosted`.
import { describe, expect, it } from 'vitest';
import type { Page } from 'playwright';
import { DEVICE_RATE_RAISED, HOST_NAME, type HostedHarness, type Session } from '../src/hosted/harness.ts';
import { home } from '../src/hosted/home.ts';
import { hostedChecks } from '../src/hosted/suite.ts';
import type { TestDevice } from '../src/tunnel/device.ts';
import { waitFor } from '../src/wait.ts';

const { start } = hostedChecks({ relayLimits: DEVICE_RATE_RAISED });

const SHORT = { timeout: 15_000 };
const LONG = { timeout: 60_000 };

const loginPage = (page: Page, options = LONG) => page.getByRole('button', { name: '用通行密钥登录' }).waitFor(options);
const banner = (page: Page, title: string) => page.getByText(title, { exact: true }).first();

async function logout(page: Page): Promise<void> {
  await page
    .getByRole('button', { name: /导航与账号|e2e/i })
    .first()
    .click();
  await page.getByRole('menuitem', { name: '退出登录' }).click();
  await loginPage(page, SHORT);
}

/**
 * A reference device on a channel of its own. The relay lets one address have two anonymous pairs at
 * once (apps/relay/src/config.ts): a refusal is waited out.
 */
async function device(h: HostedHarness): Promise<TestDevice> {
  for (let tries = 0; ; tries++) {
    try {
      return await h.tunnel.device();
    } catch (error) {
      if (!['rate_limited', 'capacity'].includes((error as Error).message) || tries === 5) throw error;
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
  }
}

/** GET /api/auth/me with a login cookie, on a channel of its own: is that login still alive on the host? */
async function alive(h: HostedHarness, session: Session): Promise<number> {
  const probe = await device(h);
  probe.cookies.set('vibench_session', session.value);
  const me = await probe.request('/api/auth/me');
  probe.close();
  return me.status;
}

describe('security review 5 · logging out of the hosted page', () => {
  it('host online: the login is gone here and on the host, with nothing to say; the other tab follows', async () => {
    const h = await start();
    const { session } = await h.enrolment('phone');
    const first = await h.open({ session });
    await home(first.page);
    const second = await first.context.newPage();
    await second.goto(`${h.site.url}/`);
    await home(second);
    const revision = (await h.stored(first.page))!.loginRevision as number;
    await logout(first.page);
    expect(await first.page.getByText('已在这台设备上退出').count()).toBe(0);
    expect(await h.stored(first.page)).toMatchObject({ session: null, loginRevision: revision + 1 });
    await loginPage(second);
    // Two login pages hold the two anonymous pairs one address may have (the relay's limit): let them go.
    await first.context.close();
    expect(await alive(h, session)).toBe(401);
  });

  it('host offline: the page still logs out here and says the Mac did not get it; that login stays valid on the Mac until it runs out', async () => {
    const h = await start();
    const { session } = await h.enrolment('phone');
    const { page } = await h.open({ session });
    await home(page);
    await h.tunnel.hostCli(['off']);
    await banner(page, `${HOST_NAME} 现在不在线`).waitFor(LONG);
    await page
      .getByRole('button', { name: /导航与账号|e2e/i })
      .first()
      .click();
    await page.getByRole('menuitem', { name: '退出登录' }).click();
    // The login page; with the host offline it cannot read the login methods yet: one line says when
    // logging in can happen, no fault box with network_error under the notice that already says why.
    await page.getByText('已在这台设备上退出').first().waitFor(SHORT);
    expect(new URL(page.url()).pathname).toBe('/login');
    await page
      .getByText(/Mac 没有收到退出请求/)
      .first()
      .waitFor(SHORT);
    await page.getByText(`${HOST_NAME} 回来后才能登录`, { exact: false }).waitFor(LONG);
    expect(await page.getByText('读不到登录方式').count()).toBe(0);
    expect(await page.getByText('network_error').count()).toBe(0);
    expect((await h.stored(page))!.session).toBeNull();
    await h.tunnel.hostCli(['on']);
    await h.tunnel.connected();
    // Back: the page reads the methods again by itself, no reload, no press.
    await loginPage(page);
    expect(await page.getByText(/回来后才能登录/).count()).toBe(0);
    // Expected: the Mac never heard of the logout (private archive: 2026-11-02-hosted-relay-sec-fix-web.md 决定 3).
    expect(await alive(h, session)).toBe(200);
    // This browser does not hold it any more: a reload asks for a passkey.
    await page.reload();
    await loginPage(page);
  });
});

/** The local entry's push stream (GET /api/stream) under its password login, read until it ends. */
async function localStream(h: HostedHarness): Promise<{ ended: () => boolean }> {
  const response = await fetch(`${h.tunnel.local}/api/stream`, { headers: { cookie: h.tunnel.localCookie, ...h.tunnel.localVersions } });
  expect(response.status).toBe(200);
  let ended = false;
  void (async () => {
    const reader = response.body!.getReader();
    try {
      while (!(await reader.read()).done);
    } catch {
      // Cut off.
    }
    ended = true;
  })();
  return { ended: () => ended };
}

describe('security review 13 · open channels are checked again', () => {
  it("a password changed by the command line's offline path ends the open streams within one recheck (15 s, here 1 s), and the hosted page's login", async () => {
    const h = await start({ recheckMs: 1000 });
    const { session } = await h.enrolment('phone');
    const { page } = await h.open({ session });
    await home(page);
    // An open push stream of the local entry: only the recheck ends it (the page's own requests would
    // find the login gone by themselves).
    const stream = await localStream(h);
    const changed = Date.now();
    await h.tunnel.setPassword('changed-offline-1', { offline: true });
    // Rechecked every second: well before 15 s, unless nothing but the page's own requests ever noticed.
    await waitFor('the local push stream to be closed', () => stream.ended(), { timeoutMs: 10_000, everyMs: 100 });
    expect(Date.now() - changed).toBeLessThan(10_000);
    await loginPage(page, { timeout: 15_000 });
    expect(await alive(h, session)).toBe(401);
  });
});

describe('security review 3 · request bodies have limits', () => {
  it('a body over 64 KiB without a login and over 16 MiB with one is refused with 413; the first request of a new channel may be a large write', async () => {
    const h = await start();
    const { session } = await h.enrolment('phone');
    const anonymous = await device(h);
    const tooLarge = await anonymous.request('/api/auth/passkey/login', 'POST', { pad: 'x'.repeat(64 * 1024) });
    expect(tooLarge.status).toBe(413);
    expect(tooLarge.json.error.code).toBe('request_too_large');
    anonymous.close();

    // A new channel whose first request is a 100 KiB write under a login: the host takes the login's
    // limit when it reads the body, so this is no anonymous request.
    const fresh = await device(h);
    fresh.cookies.set('vibench_session', session.value);
    const content = '正文'.repeat(50 * 1024);
    const saved = await fresh.request('/api/session-templates', 'POST', {
      title: '大模板',
      sessionName: 'big',
      content,
    });
    expect(saved.status).toBe(201);
    expect(saved.json.template.content).toBe(content);
    const huge = await fresh.request(
      '/api/session-templates',
      'POST',
      { title: '太大的模板', sessionName: 'huge', content: 'x'.repeat(16 * 1024 * 1024) },
      [],
      { timeoutMs: 60_000 },
    );
    expect(huge.status).toBe(413);
    expect(huge.json.error.code).toBe('request_too_large');
    fresh.close();
    expect(
      (await h.tunnel.localApi('GET', '/api/session-templates')).json.templates.map((t: { title: string }) => t.title),
    ).toContain('大模板');
  });
});

describe('security review C-O4 · the identity failure page', () => {
  it('trying the pinned key again opens a new connection and lands on the same page while the key is wrong, and connects once it is right; disconnecting asks first', async () => {
    const h = await start();
    const session = await h.enrol();
    h.proxy.setFault({ mode: 'wrong-key' });
    const { page } = await h.open({ session });
    await banner(page, `无法验证 ${HOST_NAME} 的身份`).waitFor(SHORT);
    const hellos = () =>
      h.proxy.frames.filter((frame) => frame.role === 'device' && !frame.binary && frame.direction === 'up').length;
    const before = hellos();
    await page.getByRole('button', { name: '用原来的公钥再试一次' }).click();
    await waitFor('a new connection', () => hellos() > before, { timeoutMs: 10_000, everyMs: 50 });
    await banner(page, `无法验证 ${HOST_NAME} 的身份`).waitFor(SHORT);
    // The second way out is a disconnect, and it asks first.
    await page.getByRole('button', { name: '断开并重新配对' }).click();
    await page.getByRole('dialog', { name: `断开「${HOST_NAME}」？` }).waitFor(SHORT);
    await page.keyboard.press('Escape');
    expect((await h.stored(page))!.pinnedKey).toBe(h.pairing().pinnedKey);
    h.proxy.clearFault();
    await page.getByRole('button', { name: '用原来的公钥再试一次' }).click();
    await home(page);
  });
});

describe('security review B-O1 · a sensitive operation after the verification ran out', () => {
  it('the account page asks for the passkey once: cancelled in the system sheet it stays, verified it makes the pairing link; another one within the window goes straight through', async () => {
    // Long enough for verifying, making the link and making another one within it on a loaded machine.
    const windowMs = 6000;
    const h = await start({ verifyWindowMs: windowMs });
    const { page } = await h.open({ pair: false });
    const authenticator = await h.authenticator(page);
    await page.goto('about:blank');
    await page.goto(await h.pairingLink());
    await page.getByRole('button', { name: '添加通行密钥并连接' }).click();
    await home(page);
    // Registering counted as the verification: let it run out.
    const registeredAt = Date.now();
    await page.goto(`${h.site.url}/account`);
    const make = page.getByRole('button', { name: '连接新设备' });
    await make.waitFor(SHORT);
    await page.waitForTimeout(Math.max(0, registeredAt + windowMs + 1000 - Date.now()));
    await make.click();

    const sheet = page.getByRole('dialog', { name: '用通行密钥确认' });
    await sheet.waitFor(SHORT);
    const verify = sheet.getByRole('button', { name: '用通行密钥验证' });
    await verify.waitFor(SHORT);
    // 取消 in the system's sheet (no user verification): the confirmation stays and says nothing.
    await authenticator.verified(false);
    await verify.click();
    await page.waitForTimeout(1500);
    expect(await sheet.isVisible()).toBe(true);
    expect(await sheet.getByRole('alert').count()).toBe(0);
    expect(await page.getByRole('region', { name: '配对链接' }).count()).toBe(0);
    // Face ID: verified, and the link the press asked for is made.
    await authenticator.verified(true);
    await verify.click();
    const link = page.getByRole('region', { name: '配对链接' });
    await link.waitFor(SHORT);
    expect(await sheet.count()).toBe(0);
    const first = await link.getByLabel('配对链接', { exact: true }).textContent();
    expect(first).toMatch(/#offer=/);
    // Within the window: a new link without asking again.
    await link.getByRole('button', { name: '重新生成' }).click();
    await expect.poll(() => link.getByLabel('配对链接', { exact: true }).textContent(), SHORT).not.toBe(first);
    expect(await page.getByRole('dialog', { name: '用通行密钥确认' }).count()).toBe(0);
  }, 90_000);
});
