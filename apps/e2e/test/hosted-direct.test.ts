// The built hosted Web, a real relay and the host's loopback direct listener. No Tailscale or Agent.
import type { Page } from 'playwright';
import { expect, it } from 'vitest';
import { DEVICE_RATE_RAISED, HOST_NAME, type HostedHarness } from '../src/hosted/harness.ts';
import { home } from '../src/hosted/home.ts';
import { hostedChecks } from '../src/hosted/suite.ts';

const { start } = hostedChecks({ direct: true, relayLimits: DEVICE_RATE_RAISED });
const WAIT = { timeout: 15_000 };
const NOTICE = '[aria-label="连接提示"]';
const menu = (page: Page) => page.getByRole('button', { name: '导航与账号' }).first();
const via = (page: Page, path: '直连' | '经中转') =>
  page.getByRole('menuitem', { name: `连接方式 ${HOST_NAME} · ${path}` });
const choice = (page: Page, path: '直连' | '中转') => page.getByRole('radio', { name: path, exact: true });
const pushConnected = (page: Page) =>
  page.locator('dt:text-is("推送通道") + dd').getByText('已连接', { exact: true }).waitFor(WAIT);
const login = (page: Page) => page.getByRole('button', { name: '用通行密钥登录' });

type Trace = { notices: string[]; idleCloses: string[] };
declare global {
  interface Window {
    directTrace: Trace;
    directHandshake: { hold: boolean; replies: Array<() => void> };
  }
}

async function watchPage(page: Page): Promise<void> {
  await page.addInitScript((selector) => {
    if (location.protocol !== 'http:') return;
    // Pairing reloads the document. Keep its notices and those of the new document together.
    const noticesKey = 'hosted-direct-test-notices';
    const trace: Trace = { notices: JSON.parse(sessionStorage.getItem(noticesKey) ?? '[]'), idleCloses: [] };
    Object.assign(window, { directTrace: trace });
    new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (!(node instanceof Element)) continue;
          const notice = node.matches(selector) ? node : node.querySelector(selector);
          if (notice) {
            trace.notices.push(notice.textContent ?? '');
            sessionStorage.setItem(noticesKey, JSON.stringify(trace.notices));
          }
        }
      }
    }).observe(document, { subtree: true, childList: true });
    const NativeSocket = window.WebSocket;
    window.WebSocket = class extends NativeSocket {
      constructor(url: string | URL, protocols?: string | string[]) {
        super(url, protocols);
        this.addEventListener('close', (event) => {
          if (event.code === 4408) trace.idleCloses.push(this.url);
        });
      }
    };
  }, NOTICE);
}

async function traceOf(page: Page): Promise<Trace> {
  return page.evaluate(() => window.directTrace);
}

function directAttempts(page: Page, onAttempt?: () => void): string[] {
  const attempts: string[] = [];
  page.on('websocket', (ws) => {
    if (!new URL(ws.url()).pathname.startsWith('/vibench/')) return;
    attempts.push(ws.url());
    onAttempt?.();
  });
  return attempts;
}

function relayedAttempts(h: HostedHarness): number {
  // The first text frame from every browser device is its hello to this run's relay.
  return h.proxy.frames.filter((frame) => frame.role === 'device' && frame.direction === 'up' && !frame.binary).length;
}

async function pairInBrowser(h: HostedHarness, page: Page): Promise<void> {
  await h.authenticator(page);
  const link = await h.pairingLink();
  await page.goto('about:blank');
  await page.goto(link);
  await page.getByRole('heading', { name: `连接 ${HOST_NAME}` }).waitFor(WAIT);
  await page.getByRole('button', { name: '添加通行密钥并连接' }).click();
  await home(page);
}

async function openConnection(page: Page, path: '直连' | '经中转'): Promise<void> {
  await menu(page).click();
  await via(page, path).click(WAIT);
  await page.getByText('连接方式', { exact: true }).waitFor(WAIT);
}

async function selected(page: Page, path: '直连' | '中转'): Promise<void> {
  await choice(page, path).and(page.locator('[aria-checked="true"]')).waitFor(WAIT);
  await page.getByText(/^正在切换到/).waitFor({ state: 'hidden', ...WAIT });
  await pushConnected(page);
}

it('a new pairing automatically goes direct and moves its push channel without a notice or another relay connection', async () => {
  const h = await start();
  const url = await h.setDirect();
  const { page } = await h.open({ pair: false });
  await watchPage(page);
  let relayedAtProbe = 0;
  const attempts = directAttempts(page, () => {
    relayedAtProbe = relayedAttempts(h);
  });
  await pairInBrowser(h, page);
  await openConnection(page, '直连');
  await selected(page, '直连');
  await h.devices((count) => count === 0, 'the old browser tunnel to drain');

  // An account update from the local entry reaches this page through the new push channel.
  const colors = page.locator('#vibench-signals');
  await colors.waitFor({ state: 'attached', ...WAIT });
  const before = await colors.textContent();
  const reply = await h.tunnel.localApi('PUT', '/api/appearance', {
    settings: { preset: 'contrast', colors: {}, reasons: {} },
  });
  expect(reply.status).toBe(200);
  await expect.poll(() => colors.textContent(), WAIT).not.toBe(before);

  await page.clock.install();
  await page.clock.runFor(3_000);
  expect(relayedAtProbe).toBeGreaterThan(0);
  expect(relayedAttempts(h)).toBe(relayedAtProbe);
  expect(attempts).toEqual([url]);
  expect((await traceOf(page)).notices).toEqual([]);
});

it('clearing direct keeps the page disconnected until 改用中转; re-enabling it allows switching without a reload', async () => {
  const h = await start();
  const url = await h.setDirect();
  const { page, navigations } = await h.open({ session: await h.enrol() });
  await home(page);
  await menu(page).click();
  await via(page, '直连').waitFor(WAIT);
  await page.keyboard.press('Escape');
  await h.devices((count) => count === 0, 'the old browser tunnel to drain');
  const relayed = relayedAttempts(h);
  const loads = navigations.length;

  await h.clearDirect();
  const notice = page.locator(NOTICE);
  await notice.getByText(`直连连不上 ${HOST_NAME}`, { exact: true }).waitFor(WAIT);
  await notice.getByText('这台设备到不了 Mac 的 Tailscale 地址。', { exact: false }).waitFor(WAIT);
  await page.clock.install();
  await page.clock.runFor(3_000);
  expect(relayedAttempts(h)).toBe(relayed);
  await notice.getByRole('button', { name: '改用中转' }).click(WAIT);
  await notice.waitFor({ state: 'hidden', ...WAIT });
  await openConnection(page, '经中转');
  await selected(page, '中转');
  expect(relayedAttempts(h)).toBeGreaterThan(relayed);

  await page.goBack();
  await home(page);
  expect(await h.setDirect()).toBe(url);
  await openConnection(page, '经中转');
  await choice(page, '直连').click(WAIT);
  await selected(page, '直连');
  await h.devices((count) => count === 0, 'the browser to leave the relay again');
  expect(navigations).toHaveLength(loads);
});

it('with no direct offer, the page stays with the relay and disables 直连', async () => {
  const h = await start();
  const { page } = await h.open({ pair: false });
  const attempts = directAttempts(page);
  await pairInBrowser(h, page);
  await openConnection(page, '经中转');
  await selected(page, '中转');
  await choice(page, '直连').and(page.locator(':disabled')).waitFor(WAIT);
  await page.getByText('这台 Mac 还没开启直连。', { exact: false }).waitFor(WAIT);
  expect(attempts).toEqual([]);
});

it('two already-open tabs follow each other’s choice without a reload or a focus change', async () => {
  const h = await start();
  await h.setDirect();
  const first = await h.open({ session: await h.enrol() });
  await home(first.page);
  await openConnection(first.page, '直连');
  await selected(first.page, '直连');
  const second = await first.context.newPage();
  await second.goto(`${h.site.url}/connection`);
  await selected(second, '直连');
  await h.devices((count) => count === 0, 'both tabs to be direct');

  await choice(first.page, '中转').click(WAIT);
  await selected(first.page, '中转');
  await selected(second, '中转');
  await h.devices((count) => count === 2, 'both tabs to use the relay');

  await choice(second, '直连').click(WAIT);
  await selected(second, '直连');
  await selected(first.page, '直连');
  await h.devices((count) => count === 0, 'both tabs to leave the relay');
});

it('a manual switch shows 正在切换 and uses its old tunnel until the new handshake finishes', async () => {
  const h = await start();
  const url = await h.setDirect();
  const context = await (await h.browser()).newContext();
  await context.addInitScript((directUrl) => {
    const gate: Window['directHandshake'] = { hold: false, replies: [] };
    window.directHandshake = gate;
    const NativeSocket = window.WebSocket;
    window.WebSocket = class extends NativeSocket {
      constructor(url: string | URL, protocols?: string | string[]) {
        super(url, protocols);
        if (this.url !== directUrl) return;
        this.addEventListener('message', (event) => {
          if (!gate.hold) return;
          event.stopImmediatePropagation();
          gate.replies.push(() => this.dispatchEvent(new MessageEvent('message', { data: event.data })));
        });
      }
    };
  }, url);
  const { page } = await h.open({ context, session: await h.enrol() });
  await home(page);
  await openConnection(page, '直连');
  await selected(page, '直连');
  await choice(page, '中转').click(WAIT);
  await selected(page, '中转');

  // Hold the direct replies in order. The host can send discovery right after the Noise reply.
  await page.evaluate(() => {
    window.directHandshake.hold = true;
  });
  try {
    await choice(page, '直连').click(WAIT);
    await page.getByText('正在切换到直连，连上后自动换过去', { exact: true }).waitFor(WAIT);
    await expect
      .poll(() => page.evaluate(() => window.directHandshake.replies.length), WAIT)
      .toBeGreaterThan(0);
    await pushConnected(page);
    await menu(page).click();
    await via(page, '经中转').waitFor(WAIT);
    await page.getByRole('menuitem', { name: /Signal Box/ }).click(WAIT);
    await menu(page).click();
    await page.getByRole('menuitem', { name: '提示词' }).click(WAIT);
    await page.locator('main a[href^="/v1/prompts/"]').first().waitFor(WAIT);
    expect(h.proxy.devices).toBe(1);
  } finally {
    await page.evaluate(() => {
      const gate = window.directHandshake;
      gate.hold = false;
      for (const reply of gate.replies.splice(0)) reply();
    });
  }
  // The prompts page is in Signal Box, whose menu still shows the connection status.
  await menu(page).click();
  await page.getByRole('menuitem', { name: /^直连 · 已连接/ }).click(WAIT);
  await page.getByText('连接方式', { exact: true }).waitFor(WAIT);
  await selected(page, '直连');
  await h.devices((count) => count === 0, 'the old tunnel to drain after the direct handshake');
});

it('the host expires an anonymous direct tunnel on the login page without a notice or a reconnect', async () => {
  const h = await start({ directAnonymousMs: 2_000 });
  const url = await h.setDirect();
  const { page } = await h.open({ pair: false });
  await watchPage(page);
  await pairInBrowser(h, page);
  await menu(page).click();
  await via(page, '直连').waitFor(WAIT);
  await page.getByRole('menuitem', { name: '退出登录' }).click();
  await login(page).waitFor(WAIT);
  await page.clock.install();
  const attempts = directAttempts(page);
  await page.reload();
  await login(page).waitFor(WAIT);
  await expect.poll(async () => (await traceOf(page)).idleCloses, { timeout: WAIT.timeout }).toEqual([url]);
  await page.clock.runFor(3_000);
  expect(attempts).toEqual([url]);
  expect((await traceOf(page)).notices).toEqual([]);
  expect(await login(page).isEnabled()).toBe(true);
  await login(page).click();
  await home(page);
  await openConnection(page, '直连');
  await selected(page, '直连');
  expect(attempts).toEqual([url, url]);
});
