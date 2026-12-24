// Phase 4 (kb/plans/2026-10-29-hosted-pwa-relay/pairing-login.md) in real browsers against the real relay and
// Server: pairing from #offer= links with Chromium's virtual authenticator, logging in with a passkey
// the device already has, revocation closing open channels and push streams, disconnecting this host,
// and the local entry. No Agent; they run in `pnpm test:hosted`, the one that waits out the
// relay's 60-second limit on anonymous pairs runs with VIBENCH_E2E=1. Numbers in the describe names are
// the spec's acceptance criteria. The relay lets a host's devices from one address have two anonymous
// pairs at once (apps/relay/src/config.ts); its rate for new pairs is raised (DEVICE_RATE_RAISED).
import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { Page } from 'playwright';
import { DEVICE_RATE_RAISED, HOST_NAME, type HostedHarness, type VirtualAuthenticator } from '../src/hosted/harness.ts';
import { home } from '../src/hosted/home.ts';
import { hostedChecks } from '../src/hosted/suite.ts';
import { TunnelHarness } from '../src/tunnel/harness.ts';
import { parseOffer } from '../src/tunnel/offer.ts';
import { waitFor } from '../src/wait.ts';

const ENABLED = process.env.VIBENCH_E2E === '1';

const { start, track } = hostedChecks({ relayLimits: DEVICE_RATE_RAISED });

const SHORT = { timeout: 15_000 };
/** Reconnecting backs off (1, 2, 4… seconds). */
const LONG = { timeout: 60_000 };

const loginPage = (page: Page, options = LONG) => page.getByRole('button', { name: '用通行密钥登录' }).waitFor(options);
const unpaired = (page: Page) => page.getByRole('heading', { name: '连接你的 Mac' }).waitFor(SHORT);

/** Through the app's own navigation, not a page load: the request goes over the open tunnel. 提示词 is in the account menu. */
async function toPrompts(page: Page): Promise<void> {
  await page.getByRole('button', { name: '导航与账号' }).first().click();
  if (!new URL(page.url()).pathname.startsWith('/v1')) {
    await page.getByRole('menuitem', { name: /Signal Box/ }).click();
    await page.getByRole('button', { name: '导航与账号' }).first().click();
  }
  await page.getByRole('menuitem', { name: '提示词' }).click();
  await page.getByRole('heading', { name: '提示词' }).first().waitFor(SHORT);
}

const ADD = '添加通行密钥并连接';
const EXISTING = '已有通行密钥，直接登录';

/** Opens a link the way a person does: a visit from outside the page, not a fragment change. */
async function visit(page: Page, link: string): Promise<void> {
  await page.goto('about:blank');
  await page.goto(link);
}

/** A pairing link of this harness's origin with its JSON changed (or replaced by raw text). */
function relinked(h: HostedHarness, link: string, change: (offer: Record<string, unknown>) => unknown): string {
  const offer = parseOffer(link, h.origin) as unknown as Record<string, unknown>;
  const changed = change({ ...offer });
  const json = typeof changed === 'string' ? changed : JSON.stringify(changed);
  return `${h.origin}/#offer=${Buffer.from(json).toString('base64url')}`;
}

/** Device pairs (proxy connection numbers) with frames and no close yet. */
function openDevices(h: HostedHarness): number[] {
  const closed = new Set(h.proxy.closes.map((close) => close.connection));
  return [
    ...new Set(h.proxy.frames.filter((frame) => frame.role === 'device').map((frame) => frame.connection)),
  ].filter((connection) => !closed.has(connection));
}

/** The device pair that opened since `before` (the page's tunnel). */
function opened(h: HostedHarness, before: number[]): number {
  const fresh = openDevices(h).filter((connection) => !before.includes(connection));
  if (fresh.length !== 1) throw new Error(`expected one new device pair, got ${JSON.stringify(fresh)}`);
  return fresh[0]!;
}

/**
 * The page has a tunnel to the host again: a device pair not among `before`, still open, on which
 * the host has answered (its handshake and discovery records). While the host is away the page
 * backs off (1, 2, 4… seconds); a request in between is refused at once as 你的 Mac 现在不在线.
 */
async function reachedAgain(h: HostedHarness, before: number[]): Promise<void> {
  const answered = (connection: number) =>
    h.proxy.frames.filter((frame) => frame.connection === connection && frame.binary && frame.direction === 'down')
      .length >= 2;
  await waitFor(
    'the page to reach the host again',
    () => openDevices(h).some((connection) => !before.includes(connection) && answered(connection)),
    { timeoutMs: 60_000, everyMs: 50 },
  );
}

/** How the proxy saw that pair end: `relay` when the host (through the relay) closed it. */
const closeOf = (h: HostedHarness, connection: number) =>
  h.proxy.closes.find((close) => close.connection === connection);

/** The local entry's push stream (GET /api/stream) under a login cookie, read until it ends. */
async function localStream(h: HostedHarness, cookie: string): Promise<{ ended: () => boolean; stop: () => void }> {
  const controller = new AbortController();
  const response = await fetch(`${h.tunnel.local}/api/stream`, {
    headers: { cookie, ...h.tunnel.localVersions },
    signal: controller.signal,
  });
  expect(response.status).toBe(200);
  let ended = false;
  void (async () => {
    const reader = response.body!.getReader();
    try {
      while (!(await reader.read()).done);
    } catch {
      // Aborted by the test.
    }
    ended = true;
  })();
  return { ended: () => ended, stop: () => controller.abort() };
}

/** The hosted page's menu (desktop width): its last row is 断开这台主机. */
async function disconnectDialog(page: Page, hostName = HOST_NAME): Promise<void> {
  await page
    .getByRole('button', { name: /导航与账号|e2e/i })
    .first()
    .click();
  await page.getByRole('menuitem', { name: '断开这台主机' }).click();
  await page.getByRole('dialog', { name: `断开「${hostName}」？` }).waitFor(SHORT);
}

/** The generation counter of the page's IndexedDB slot (moves on with every pairing and disconnect). */
const generation = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<number | undefined>((done, failed) => {
        const opened = indexedDB.open('vibench-hosted', 1);
        opened.onupgradeneeded = () => opened.result.createObjectStore('state');
        opened.onerror = () => failed(opened.error);
        opened.onsuccess = () => {
          const read = opened.result.transaction('state', 'readonly').objectStore('state').get('generation');
          read.onsuccess = () => {
            opened.result.close();
            done(read.result);
          };
        };
      }),
  );

/**
 * What a person's "clear website data" removes for this origin, with the page left open; the passkeys
 * stay in the authenticator (they are the system's, not the site's). Sent on the authenticator's own
 * CDP session: detaching another session took Chromium's virtual authenticator with it.
 */
async function clearSiteData(h: HostedHarness, authenticator: VirtualAuthenticator): Promise<void> {
  await authenticator.cdp.send('Storage.clearDataForOrigin', {
    origin: h.site.url,
    storageTypes: 'cookies,indexeddb,local_storage,cache_storage,service_workers',
  });
}

describe('pairing spec 1 · pairing from an #offer= link', () => {
  it('cancelling the system verification leaves the page as it was, says nothing went wrong and uses nothing; the next try registers', async () => {
    const h = await start();
    const { page, errors } = await h.open({ pair: false });
    const authenticator = await h.authenticator(page);
    await visit(page, await h.pairingLink());
    await page.getByRole('heading', { name: `连接 ${HOST_NAME}` }).waitFor(SHORT);
    // A cancelled panel: NotAllowedError, the same as a person pressing 取消.
    await authenticator.verified(false);
    await page.getByRole('button', { name: ADD }).click();
    await expect.poll(() => page.getByRole('button', { name: ADD }).isEnabled(), SHORT).toBe(true);
    await page.waitForTimeout(1000);
    expect(await page.getByRole('alert').count()).toBe(0);
    expect(await page.getByRole('heading', { name: `连接 ${HOST_NAME}` }).count()).toBe(1);
    expect(await h.passkeys()).toEqual([]);
    expect(await h.stored(page)).toBeUndefined();
    // The same link, the same page: it was not used.
    await authenticator.verified(true);
    await page.getByRole('button', { name: ADD }).click();
    await home(page);
    expect(await h.passkeys()).toHaveLength(1);
    expect(errors).toEqual([]);
  });

  it('a link this build cannot use (another relay, a repeated key, padding, too long, another path, a short key, a bad host ID) loses its fragment at once, says so and opens no tunnel', async () => {
    const h = await start();
    const { page } = await h.open({ pair: false });
    const link = await h.pairingLink();
    const { token } = parseOffer(link, h.origin);
    const requests: string[] = [];
    page.on('request', (request) => requests.push(`${request.url()} ${request.postData() ?? ''}`));
    const json = (offer: Record<string, unknown>) => JSON.stringify(offer);
    const bad = [
      relinked(h, link, (offer) => ({ ...offer, relayUrl: 'ws://127.0.0.1:9/ws' })),
      relinked(h, link, (offer) => json(offer).replace('"token":', `"token":"${'A'.repeat(43)}","token":`)),
      `${link}=`,
      relinked(h, link, (offer) => ({ ...offer, note: 'x'.repeat(9000) })),
      link.replace(`${h.origin}/#`, `${h.origin}/issues#`),
      relinked(h, link, (offer) => ({ ...offer, hostPublicKey: (offer.hostPublicKey as string).slice(0, 42) })),
      relinked(h, link, (offer) => ({ ...offer, hostId: `rh_${'A'.repeat(42)}` })),
    ];
    for (const address of bad) {
      await visit(page, address);
      await unpaired(page);
      expect(new URL(page.url()).hash, address.slice(0, 80)).toBe('');
      await page.getByText('打开的链接用不了').first().waitFor(SHORT);
    }
    // No tunnel was ever opened, no request carried the token.
    expect(h.proxy.frames.filter((frame) => frame.role === 'device')).toEqual([]);
    expect(requests.filter((request) => request.includes(token))).toEqual([]);
    expect(await h.stored(page)).toBeUndefined();
  });

  it('a paired browser opening a new link keeps its pairing and login; the link stays unused for another browser', async () => {
    const h = await start();
    const session = await h.enrol();
    const paired = await h.open({ session });
    await home(paired.page);
    const before = await h.stored(paired.page);
    const link = await h.pairingLink();
    await visit(paired.page, link);
    expect(new URL(paired.page.url()).hash).toBe('');
    await paired.page.getByRole('heading', { name: `这台设备已经配对了 ${HOST_NAME}` }).waitFor(SHORT);
    expect(await h.stored(paired.page)).toEqual(before);
    await paired.page.getByRole('button', { name: `继续使用 ${HOST_NAME}` }).click();
    await home(paired.page);
    expect(await h.stored(paired.page)).toMatchObject({ generation: before!.generation, hostId: before!.hostId });
    // Another browser registers with the same link.
    const other = await h.open({ pair: false });
    await h.authenticator(other.page);
    await visit(other.page, link);
    await other.page.getByRole('button', { name: ADD }).click();
    await home(other.page);
    expect(await h.passkeys()).toHaveLength(2);
  });

  it('used, superseded and unknown links each say so and offer only the existing-passkey login; none of them is used up', async () => {
    const h = await start();
    const used = (await h.enrolment()).token;
    const superseded = await h.pairingLink();
    const fresh = await h.pairingLink();
    const usedLink = relinked(h, superseded, (offer) => ({ ...offer, token: used }));
    const unknownLink = relinked(h, superseded, (offer) => ({
      ...offer,
      token: randomBytes(32).toString('base64url'),
    }));
    const { page, errors } = await h.open({ pair: false });
    for (const [link, said] of [
      [usedLink, '这条配对链接已经用过了'],
      [superseded, '这条配对链接已经作废：Mac 上生成了新的链接，或者主机的中转身份变了'],
      [unknownLink, '主机不认这条配对链接'],
    ] as const) {
      await visit(page, link);
      await page.getByText(said).first().waitFor(SHORT);
      expect(await page.getByRole('button', { name: EXISTING }).isVisible(), said).toBe(true);
      expect(await page.getByRole('button', { name: ADD }).count(), said).toBe(0);
      expect(new URL(page.url()).hash).toBe('');
    }
    // The newest link is still good after all of that.
    await visit(page, fresh);
    await page.getByRole('heading', { name: `连接 ${HOST_NAME}` }).waitFor(SHORT);
    expect(await page.getByRole('button', { name: ADD }).isVisible()).toBe(true);
    expect(await h.passkeys()).toHaveLength(1);
    expect(errors).toEqual([]);
  });

  it('two tabs at the same link: the one that pairs first keeps the slot, the other ends up in the app on that pairing without writing its own', async () => {
    const h = await start();
    const first = await h.open({ pair: false });
    await h.authenticator(first.page);
    const tab = await first.context.newPage();
    const link = await h.pairingLink();
    await visit(first.page, link);
    await visit(tab, link);
    for (const page of [first.page, tab]) await page.getByRole('heading', { name: `连接 ${HOST_NAME}` }).waitFor(SHORT);
    await first.page.getByRole('button', { name: ADD }).click();
    await home(first.page);
    const kept = await h.stored(first.page);
    // The other tab hears of it and loads the app on the pairing that was kept.
    await home(tab);
    expect(await h.stored(tab)).toEqual(kept);
    expect(await generation(tab)).toBe(kept!.generation);
    expect(await h.passkeys()).toHaveLength(1);
  });
});

describe('pairing spec 2 · a device that already has a passkey for this host', () => {
  it('site data cleared: the used link finds the host and logs in with the passkey already there; nothing is registered again', async () => {
    const h = await start();
    const { page } = await h.open({ pair: false });
    const authenticator = await h.authenticator(page);
    const link = await h.pairingLink();
    await visit(page, link);
    await page.getByRole('button', { name: ADD }).click();
    await home(page);
    await clearSiteData(h, authenticator);
    await visit(page, `${h.site.url}/`);
    await unpaired(page);
    expect(await h.stored(page)).toBeUndefined();

    await visit(page, link);
    await page.getByText('这条配对链接已经用过了').first().waitFor(SHORT);
    await page.getByRole('button', { name: EXISTING }).click();
    await home(page);
    // The name comes from the host after logging in (GET /api/relay/status), not from the link.
    expect(await h.stored(page)).toMatchObject({ hostId: h.tunnel.hostId, hostName: HOST_NAME });
    expect((await h.stored(page))!.session).not.toBeNull();
    expect(await h.passkeys()).toHaveLength(1);
  });

  it("site data cleared and a new link: the authenticator already holds this host's passkey, the page says so and logs in with it; the new link stays unused", async () => {
    const h = await start();
    const { page } = await h.open({ pair: false });
    const authenticator = await h.authenticator(page);
    await visit(page, await h.pairingLink());
    await page.getByRole('button', { name: ADD }).click();
    await home(page);
    await clearSiteData(h, authenticator);
    await visit(page, `${h.site.url}/`);
    await unpaired(page);

    const link = await h.pairingLink();
    await visit(page, link);
    await page.getByRole('button', { name: ADD }).click();
    // excludeCredentials hit: InvalidStateError, said as such, not taken for a cancel.
    await page.getByText('这台设备已经有这台 Mac 的通行密钥了').first().waitFor(SHORT);
    await page.getByRole('button', { name: EXISTING }).click();
    await home(page);
    expect(await h.passkeys()).toHaveLength(1);
    // Asking for options did not use the link up: it still names the host.
    const device = await h.tunnel.device();
    const state = await device.request('/api/auth/passkey/link', 'POST', { token: parseOffer(link, h.origin).token });
    expect(state.status, state.text).toBe(200);
    expect(state.json.host.name).toBe(HOST_NAME);
    device.close();
  });

  it("the registration's response lost: the page says the result is unconfirmed, registers nothing more and logs in with the passkey it made", async () => {
    const h = await start();
    const { page, errors } = await h.open({ pair: false });
    await h.authenticator(page);
    await visit(page, await h.pairingLink());
    await page.getByRole('heading', { name: `连接 ${HOST_NAME}` }).waitFor(SHORT);
    // The registration's body is the only record up over 1000 bytes (attestation and client data):
    // the first record down after it, the host's answer, is lost with the device's leg.
    let armed: number | undefined;
    let dropped = false;
    h.proxy.fault = (frame) => {
      if (frame.role !== 'device' || dropped) return 'forward';
      if (frame.direction === 'up' && frame.bytes.length > 1000) armed = frame.connection;
      if (frame.direction === 'down' && frame.connection === armed) {
        dropped = true;
        return 'close';
      }
      return 'forward';
    };
    await page.getByRole('button', { name: ADD }).click();
    await page.getByText('结果未确认').first().waitFor(SHORT);
    expect(dropped).toBe(true);
    // The host did register it, once; the page offers no second registration.
    expect(await h.passkeys()).toHaveLength(1);
    expect(await page.getByRole('button', { name: ADD }).count()).toBe(0);
    await page.getByRole('button', { name: EXISTING }).click();
    await home(page);
    expect(await h.passkeys()).toHaveLength(1);
    expect((await h.stored(page))!.session).not.toBeNull();
    expect(errors.filter((error) => !/WebSocket|ERR_|net::/.test(error))).toEqual([]);
  });

  it('the tunnel lost between the options and the registration: a new tunnel registers with the same options (pre-auth cookie)', async () => {
    const h = await start();
    const { page } = await h.open({ pair: false });
    // No authenticator yet: the system panel waits, with the options already given.
    const authenticator = await h.authenticator(page, { add: false });
    await visit(page, await h.pairingLink());
    await page.getByRole('heading', { name: `连接 ${HOST_NAME}` }).waitFor(SHORT);
    await page.getByRole('button', { name: ADD }).click();
    const first = openDevices(h);
    expect(first).toHaveLength(1);
    // The options' answer (its body is the one record down over 500 bytes) and its end have arrived:
    // dropping earlier loses the options request itself (the page then says so and offers 添加 again).
    await waitFor(
      'the options to arrive',
      () =>
        h.proxy.frames.some(
          (frame) => frame.connection === first[0] && frame.direction === 'down' && frame.bytes.length > 500,
        ),
      { timeoutMs: 10_000, everyMs: 10 },
    );
    await page.waitForTimeout(200);
    h.proxy.setFault({ mode: 'device-drop' });
    await waitFor('the candidate tunnel to close', () => Boolean(closeOf(h, first[0]!)), {
      timeoutMs: 5000,
      everyMs: 50,
    });
    await authenticator.add();
    await home(page);
    expect(await h.passkeys()).toHaveLength(1);
    // The registration (the one record up over 1000 bytes) went over another tunnel than the options.
    const registration = h.proxy.frames.find(
      (frame) => frame.role === 'device' && frame.direction === 'up' && frame.bytes.length > 1000,
    );
    expect(registration!.connection).not.toBe(first[0]);
  });

  it('the Server restarted between the options and the registration: the old options are refused, nothing is registered, and a second try gets new ones', async () => {
    const h = await start();
    const { page } = await h.open({ pair: false });
    const authenticator = await h.authenticator(page, { add: false });
    await visit(page, await h.pairingLink());
    await page.getByRole('heading', { name: `连接 ${HOST_NAME}` }).waitFor(SHORT);
    await page.getByRole('button', { name: ADD }).click();
    const [candidate] = openDevices(h);
    await waitFor(
      'the options to arrive',
      () =>
        h.proxy.frames.some(
          (frame) => frame.connection === candidate && frame.direction === 'down' && frame.bytes.length > 500,
        ),
      { timeoutMs: 10_000, everyMs: 10 },
    );
    await h.tunnel.restartServer();
    // The registration has to reach the restarted Server, not the page's back-off while it was away.
    await reachedAgain(h, [candidate!]);
    await authenticator.add();
    // The challenge was signed by the Server before its restart: 401 passkey_failed, nothing registered.
    await page.getByText('通行密钥验证没有通过，请再试一次').first().waitFor(LONG);
    await expect.poll(() => page.getByRole('button', { name: ADD }).isEnabled(), SHORT).toBe(true);
    expect(await h.passkeys()).toEqual([]);
    expect(await h.stored(page)).toBeUndefined();
    await page.getByRole('button', { name: ADD }).click();
    await home(page);
    expect(await h.passkeys()).toHaveLength(1);
  });

  it.skipIf(!ENABLED)(
    'the relay ends the anonymous pair after 60 seconds while the system panel is open; the registration goes through a new tunnel',
    async () => {
      const h = await start();
      const { page } = await h.open({ pair: false });
      const authenticator = await h.authenticator(page, { add: false });
      await visit(page, await h.pairingLink());
      await page.getByRole('heading', { name: `连接 ${HOST_NAME}` }).waitFor(SHORT);
      const [candidate] = openDevices(h);
      // Late enough that the panel (WebAuthn's 60 s timeout) outlives the relay's limit on the pair.
      await page.waitForTimeout(20_000);
      await page.getByRole('button', { name: ADD }).click();
      await waitFor('the relay to end the anonymous pair', () => closeOf(h, candidate!)?.by === 'relay', {
        timeoutMs: 60_000,
        everyMs: 100,
      });
      await authenticator.add();
      await home(page);
      expect(await h.passkeys()).toHaveLength(1);
    },
    120_000,
  );
});

describe('pairing spec 4 · revocation closes open streams at once', () => {
  it("deleting a passkey closes every channel and push stream of its logins at once, idle ones included; another passkey's page keeps working", async () => {
    const h = await start();
    const one = await h.enrolment('key one');
    // Another device of the same synced key: its channel stays open and silent.
    const { device: silent } = await h.login(one.authenticator, { keep: true });
    // The local entry takes the password only (decision 41): this login's cookie opens no push stream
    // there. Its push stream is the page's, inside the page's tunnel below.
    const local = await fetch(`${h.tunnel.local}/api/stream`, {
      headers: { cookie: `vibench_session=${one.session.value}`, ...h.tunnel.localVersions },
    });
    expect(local.status).toBe(401);
    let before = openDevices(h);
    const first = await h.open({ session: one.session });
    await home(first.page);
    const firstPair = opened(h, before);
    const two = await h.enrolment('key two');
    before = openDevices(h);
    const second = await h.open({ session: two.session });
    await home(second.page);
    const secondPair = opened(h, before);
    const silentPair = openDevices(h).find((connection) => connection !== firstPair && connection !== secondPair)!;

    const id = (await h.passkeys()).find((passkey) => passkey.name === 'key one')!.id;
    expect((await h.tunnel.localApi('DELETE', `/api/passkeys/${id}`)).status).toBe(204);
    // Nobody asked anything: the host closed them.
    await waitFor(
      'every channel and stream of key one to close',
      () => silent!.closed && closeOf(h, firstPair)?.by === 'relay' && closeOf(h, silentPair)?.by === 'relay',
      {
        timeoutMs: 3000,
        everyMs: 20,
        describe: () => ({ silent: silent!.closed, closes: h.proxy.closes }),
      },
    );
    await loginPage(first.page);
    // The pairing stays; loading the page again does not bring the refused login back.
    expect((await h.stored(first.page))!.hostId).toBe(h.tunnel.hostId);
    await first.page.reload();
    await loginPage(first.page);
    // Key two: never closed, still answering.
    expect(closeOf(h, secondPair)).toBeUndefined();
    await toPrompts(second.page);
    expect(closeOf(h, secondPair)).toBeUndefined();
    expect((await h.passkeys()).map((passkey) => passkey.name)).toEqual(['key two']);
  });

  it('a passkey deleted while its page is open: the page is cut off, logging in with that key is refused, and 断开这台主机 lets it pair again', async () => {
    const h = await start();
    const { page } = await h.open({ pair: false });
    const authenticator = await h.authenticator(page);
    await visit(page, await h.pairingLink());
    await page.getByRole('button', { name: ADD }).click();
    await home(page);
    const id = (await h.passkeys())[0]!.id;
    expect((await h.tunnel.localApi('DELETE', `/api/passkeys/${id}`)).status).toBe(204);
    await loginPage(page);
    await page.getByRole('button', { name: '用通行密钥登录' }).click();
    // The authenticator still offers the deleted key; the host does not know it (401 passkey_unknown).
    await page
      .getByRole('alert')
      .getByText('这台设备上没有这台 Mac 能用的通行密钥。在 Mac 上生成配对链接，重新添加。')
      .waitFor(SHORT);
    // …and the page asked the system to forget it (signalUnknownCredential), which Chromium does.
    const held = async () =>
      (
        (await authenticator.cdp.send('WebAuthn.getCredentials', { authenticatorId: authenticator.id! })) as {
          credentials: unknown[];
        }
      ).credentials.length;
    await expect.poll(held, SHORT).toBe(0);
    await page.getByRole('button', { name: '断开这台主机' }).click();
    await page.getByRole('button', { name: '确认断开' }).click();
    await unpaired(page);
    // A new link registers a new key (the deleted one is not in excludeCredentials any more).
    await visit(page, await h.pairingLink());
    await page.getByRole('button', { name: ADD }).click();
    await home(page);
    expect(await h.passkeys()).toHaveLength(1);
  });

  it("logging out ends that login only: its other tab goes to the login page, the same key's other login keeps its silent channel, the pairing stays", async () => {
    const h = await start();
    const one = await h.enrolment('key one');
    const { device: silent } = await h.login(one.authenticator, { keep: true });
    const first = await h.open({ session: one.session });
    await home(first.page);
    const tab = await first.context.newPage();
    await tab.goto(`${h.site.url}/`);
    await home(tab);
    await first.page
      .getByRole('button', { name: /导航与账号|e2e/i })
      .first()
      .click();
    await first.page.getByRole('menuitem', { name: '退出登录' }).click();
    await loginPage(first.page, SHORT);
    await loginPage(tab, SHORT);
    expect(await h.stored(tab)).toMatchObject({ hostId: h.tunnel.hostId, session: null });
    await first.page.waitForTimeout(2000);
    expect(silent!.closed).toBe(false);
    expect((await silent!.request('/api/projects')).status).toBe(200);
    expect(await h.passkeys()).toHaveLength(1);
  });

  it('changing the password over the owner socket ends every login (pages, silent channels, local push) at once; passkeys stay and log in again', async () => {
    const h = await start();
    const { page } = await h.open({ pair: false });
    await h.authenticator(page);
    await visit(page, await h.pairingLink());
    await page.getByRole('button', { name: ADD }).click();
    await home(page);
    // After pairing the page loads / afresh: its tunnel is the one open now.
    const [pagePair] = openDevices(h) as [number];
    const { device: silent } = await h.enrolment('soft key', { keep: true });
    const oldCookie = h.tunnel.localCookie;
    const local = await localStream(h, oldCookie);

    await h.tunnel.setPassword('a-new-password-4');
    await waitFor('every login to end', () => silent!.closed && local.ended() && closeOf(h, pagePair)?.by === 'relay', {
      timeoutMs: 3000,
      everyMs: 20,
      describe: () => ({ silent: silent!.closed, local: local.ended(), closes: h.proxy.closes }),
    });
    await loginPage(page);
    expect((await h.tunnel.localApi('GET', '/api/projects')).status).toBe(401);
    await h.tunnel.loginLocal();
    expect((await h.tunnel.localApi('GET', '/api/projects')).status).toBe(200);
    // The passkeys were not touched: the page logs in again with its own.
    expect(await h.passkeys()).toHaveLength(2);
    await page.getByRole('button', { name: '用通行密钥登录' }).click();
    await home(page);
  });

  it('a login that runs out closes its channel and push stream with no request from the page; the page asks for a passkey', async () => {
    // Long enough for the enrolment and the page to reach home first.
    const ttl = 10_000;
    const h = await start({ loginTtlMs: ttl });
    const madeAt = Date.now();
    const session = await h.enrol();
    const before = openDevices(h);
    const { page } = await h.open({ session });
    await home(page);
    const pair = opened(h, before);
    await waitFor("the host to close the expired login's channel", () => Boolean(closeOf(h, pair)), {
      timeoutMs: ttl + 10_000,
      everyMs: 50,
    });
    const closedAfter = Date.now() - madeAt;
    expect(closeOf(h, pair)!.by).toBe('relay');
    expect(closedAfter).toBeGreaterThanOrEqual(ttl - 1000);
    await loginPage(page);
    // The expired login is not brought back by loading the page again.
    await page.reload();
    await loginPage(page);
  }, 60_000);
});

describe('pairing spec 5 · disconnecting this host', () => {
  it('from the menu: every tab forgets the pairing, the login, the drafts and the address, other settings stay; a new tab is unpaired; the passkey stays on the host', async () => {
    const h = await start();
    const session = await h.enrol();
    const first = await h.open({ session, path: '/v1/prompts' });
    await first.page.getByRole('heading', { name: '提示词' }).first().waitFor(SHORT);
    const tab = await first.context.newPage();
    await tab.goto(`${h.site.url}/`);
    await home(tab);
    for (const page of [first.page, tab])
      await page.evaluate(() => {
        sessionStorage.setItem('vibench:question-draft:ses_x:req_x', JSON.stringify({ answers: {} }));
        sessionStorage.setItem('vibench:reload-drafts', JSON.stringify({ somewhere: 'a draft' }));
        localStorage.setItem('vibench.theme.v1', 'dark');
      });
    const was = await generation(first.page);
    await disconnectDialog(first.page);
    await first.page.getByRole('button', { name: '确认断开' }).click();
    await unpaired(first.page);
    await unpaired(tab);
    // Nothing of the old host's addresses is where the next pairing starts.
    expect(new URL(first.page.url()).pathname).toBe('/');
    expect(await h.stored(first.page)).toBeUndefined();
    expect(await generation(first.page)).toBe(was! + 1);
    for (const page of [first.page, tab]) {
      const kept = await page.evaluate(() => ({
        session: Object.keys(sessionStorage),
        local: Object.keys(localStorage),
      }));
      expect(kept.session.filter((key) => key.startsWith('vibench:'))).toEqual([]);
      expect(kept.local).toContain('vibench.theme.v1');
      expect(kept.local).not.toContain('vibench-hosted-disconnect');
    }
    await waitFor('both tabs to close their tunnels', () => h.proxy.devices === 0, { timeoutMs: 5000, everyMs: 50 });
    const later = await first.context.newPage();
    await later.goto(`${h.site.url}/`);
    await unpaired(later);
    expect(await h.passkeys()).toHaveLength(1);
  });

  it('with the relay down: the page still forgets everything here within seconds', async () => {
    const h = await start();
    const { page } = await h.open({ session: await h.enrol() });
    await home(page);
    await h.tunnel.relay.stop();
    await page.getByText('连不上中转服务', { exact: true }).first().waitFor(LONG);
    await disconnectDialog(page);
    const asked = Date.now();
    await page.getByRole('button', { name: '确认断开' }).click();
    await unpaired(page);
    expect(Date.now() - asked).toBeLessThan(8000);
    expect(await h.stored(page)).toBeUndefined();
    expect(await page.evaluate(() => localStorage.getItem('vibench-hosted-disconnect'))).toBeNull();
  });

  it('two tabs disconnecting at once both end unpaired with nothing half-done; a tab opened later is unpaired', async () => {
    const h = await start();
    const first = await h.open({ session: await h.enrol() });
    await home(first.page);
    const tab = await first.context.newPage();
    await tab.goto(`${h.site.url}/`);
    await home(tab);
    const was = await generation(first.page);
    await disconnectDialog(first.page);
    await disconnectDialog(tab);
    // Both confirmations in the same instant, not one after the other has finished.
    const confirm = (page: Page) =>
      page.evaluate(() =>
        [...document.querySelectorAll('button')].find((button) => button.textContent === '确认断开')!.click(),
      );
    await Promise.all([confirm(first.page), confirm(tab)]);
    await unpaired(first.page);
    await unpaired(tab);
    expect(await h.stored(first.page)).toBeUndefined();
    expect(await generation(first.page)).toBeGreaterThan(was!);
    for (const page of [first.page, tab]) {
      expect(await page.getByText('断开没有完成').count()).toBe(0);
      expect(await page.evaluate(() => localStorage.getItem('vibench-hosted-disconnect'))).toBeNull();
    }
    const later = await first.context.newPage();
    await later.goto(`${h.site.url}/`);
    await unpaired(later);
    expect(first.errors.filter((error) => !/WebSocket|ERR_|net::/.test(error))).toEqual([]);
  });
});

describe("one RP for every host (pairing spec「风险与待定」: the system picker may offer another host's passkey)", () => {
  // A4-I finding (private archive: 2026-11-02-hosted-relay-pair-int.md「交给协调者」1), fixed in T12c/T13c:
  // the host answers passkey_other_host for a key whose user handle is not its own, the page says the
  // key is another Mac's and sends no signal (signalUnknownCredential would make Chromium remove it,
  // rpId app.vibench.dev for every host), and the person picks again.
  it("another host's passkey offered here is refused, and the browser keeps it for its own host", async () => {
    const h = await start();
    const other = await h.otherHost('Orbit');
    const { page } = await h.open({ pair: false });
    const authenticator = await h.authenticator(page);
    await visit(page, await other.pairingLink());
    await page.getByRole('heading', { name: '连接 Orbit' }).waitFor(SHORT);
    await page.getByRole('button', { name: ADD }).click();
    await home(page);
    const [theirs] = await authenticator.credentials();
    await disconnectDialog(page, 'Orbit');
    await page.getByRole('button', { name: '确认断开' }).click();
    await unpaired(page);
    await visit(page, await h.pairingLink());
    await page.getByRole('button', { name: ADD }).click();
    await home(page);
    const ours = (await authenticator.credentials()).find(
      (credential) => credential.credentialId !== theirs!.credentialId,
    )!;
    await page
      .getByRole('button', { name: /导航与账号|e2e/i })
      .first()
      .click();
    await page.getByRole('menuitem', { name: '退出登录' }).click();
    await loginPage(page, SHORT);
    // In the system picker the person takes the other host's passkey (ours is set aside so that it is the one offered).
    const setAside = await authenticator.take(ours.credentialId);
    await page.getByRole('button', { name: '用通行密钥登录' }).click();
    await page.getByRole('alert').getByText('这把通行密钥是别的 Mac 的').waitFor(SHORT);
    await page
      .getByText(`系统把所有 Mac 的通行密钥列在一起。再点一次「用通行密钥登录」，换一把 ${HOST_NAME} 的。`, { exact: false })
      .waitFor(SHORT);
    // Time for a signal the page might send; refused here is not deleted there.
    await page.waitForTimeout(1000);
    const held = async () => (await authenticator.credentials()).map((credential) => credential.credentialId);
    expect(await held()).toEqual([theirs!.credentialId]);
    // Picking again, this host's passkey (the other one set aside so that ours is offered).
    const theirsAside = await authenticator.take(theirs!.credentialId);
    await authenticator.put(setAside);
    await page.getByRole('button', { name: '用通行密钥登录' }).click();
    await home(page);
    await authenticator.put(theirsAside);
    expect(await other.passkeys()).toHaveLength(1);
    expect((await held()).sort()).toEqual([ours.credentialId, theirs!.credentialId].sort());
  });
});

describe('pairing spec 3 · the local entry', () => {
  it('password login works; forged public/tunnel/local headers grant nothing; anonymous auth/me keeps its health exemption only without a cookie', async () => {
    const t = track(new TunnelHarness());
    await t.start();
    const forged = {
      'x-vibench-ingress': 'public',
      'x-forwarded-for': '203.0.113.9',
      'x-forwarded-host': 'app.vibench.dev',
      'x-forwarded-proto': 'https',
      origin: 'https://app.vibench.dev',
    };
    const call = (path: string, init: { method?: string; headers?: Record<string, string>; body?: unknown } = {}) =>
      fetch(t.local + path, {
        method: init.method ?? 'GET',
        headers: {
          ...(init.body === undefined ? {} : { 'content-type': 'application/json' }),
          ...init.headers,
        },
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      });
    for (const ingress of ['public', 'tunnel', 'local']) {
      const headers = { ...forged, 'x-vibench-ingress': ingress, ...t.localVersions };
      // The password logs in on the local entry, whatever the headers claim.
      const login = await call('/api/auth/login', {
        method: 'POST',
        headers,
        body: { username: t.server.username, password: t.server.password },
      });
      expect(login.status, ingress).toBe(200);
      expect(await (await call('/api/auth/methods', { headers })).json(), ingress).toMatchObject({
        ingress: 'local',
        password: true,
        passkey: false,
        accountMissing: false,
      });
      for (const [path, body] of [
        ['/api/auth/passkey/link', { token: 'A'.repeat(43) }],
        ['/api/auth/passkey/register/options', { token: 'A'.repeat(43) }],
        ['/api/auth/passkey/register', { token: 'A'.repeat(43), name: 'x', response: {} }],
        ['/api/auth/passkey/login/options', {}],
        ['/api/auth/passkey/login', {}],
      ] as const) {
        const response = await call(path, { method: 'POST', headers, body });
        expect(response.status, `${ingress} ${path}`).toBe(403);
        expect(((await response.json()) as { error: { code: string } }).error.code, `${ingress} ${path}`).toBe(
          'tunnel_required',
        );
        expect(response.headers.getSetCookie(), `${ingress} ${path}`).toEqual([]);
      }
    }
    const wrong = await call('/api/auth/login', {
      method: 'POST',
      headers: t.localVersions,
      body: { username: t.server.username, password: 'not-the-password' },
    });
    expect(wrong.status).toBe(401);
    // The version gate lets a loopback health check (anonymous GET auth/me, no versions) through, by
    // the socket's address alone; with a cookie it is an ordinary call and needs its versions.
    expect((await call('/api/auth/me')).status).toBe(401);
    expect((await call('/api/auth/me', { headers: forged })).status).toBe(401);
    const withCookie = await call('/api/auth/me', { headers: { cookie: t.localCookie } });
    expect(withCookie.status).toBe(428);
    expect((await call('/api/auth/me', { headers: { cookie: t.localCookie, ...t.localVersions } })).status).toBe(200);
  });
});
