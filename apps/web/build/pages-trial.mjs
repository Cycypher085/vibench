// Manual synthetic Pages trial. A host with a real assistant must never issue this test offer.
import { readFileSync, lstatSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { chromium, webkit, devices } from 'playwright';
const { VIBENCH_EDGE_LAB: dir, VIBENCH_WEB_ORIGIN: origin, VIBENCH_SYNTHETIC_EDGE: tag } = process.env;
assert(tag && /^[0-9a-f]{10}$/.test(tag) && dir && origin === 'https://vb-mobile-' + tag + '.pages.dev');
process.umask(0o077);
const privateFile = (p, directory = false) => {
  const st = lstatSync(p);
  assert(st.uid === process.getuid() && !(st.mode & 0o077) && (directory ? st.isDirectory() : st.isFile()));
};
privateFile(dir, true);
const route = process.env.VIBENCH_MOBILE_RELAY_PROXY;
if (route) assert(/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(route));
const options = route ? { proxy: { server: route } } : {};
const brand = process.env.VIBENCH_COMPANION_NAME;
const assistant = brand || '助手';
const n = process.argv[2];
assert(n === '--preflight' || /^(?:[1-9]|1[0-2])$/.test(n));
const LAB = join(dir, 'proof-' + n);
mkdirSync(LAB, { mode: 0o700 });
if (n === '--preflight') {
  const browser = await webkit.launch(options);
  try {
    for (const standalone of [false, true]) {
      const ctx = await browser.newContext({
        ...devices['iPhone 13'],
        locale: 'zh-CN',
        viewport: { width: 390, height: 844 },
      });
      const page = await ctx.newPage();
      await page.addInitScript((s) => Object.defineProperty(navigator, 'standalone', { get: () => s }), standalone);
      let sockets = 0;
      page.on('websocket', () => sockets++);
      const r = await page.goto(origin, { waitUntil: 'domcontentloaded', timeout: 60000 });
      assert.equal(r.status(), 200);
      await page.locator('button').first().waitFor({ timeout: 40000 });
      await page.waitForTimeout(1500);
      const t = await page.locator('body').innerText();
      console.log('WebKit', standalone ? 'standalone flag' : 'Safari flag', sockets);
      await page.screenshot({ path: LAB + '/webkit-' + standalone + '.png' });
      assert(t.includes('连接你的 Mac'));
      assert.equal(sockets, 0);
      if (brand) {
        assert.equal(await page.title(), brand);
        assert.equal(await page.locator('meta[name="apple-mobile-web-app-title"]').getAttribute('content'), brand);
        assert.doesNotMatch(t, /vibench|测试/i);
        assert.ok(t.includes(brand));
        if (process.env.VIBENCH_PAGE_RELAY === '1') {
          await page.getByRole('button', { name: '检查连接' }).click();
          await page.getByText('中转已连通', { exact: false }).waitFor({ timeout: 12000 });
          assert.equal(sockets, 1);
        }
      }
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await ctx.close();
    }
  } finally {
    await browser.close();
  }
} else {
  privateFile(join(dir, 'pair-' + n));
  privateFile(join(dir, 'synthetic-ready'));
  assert.equal(readFileSync(join(dir, 'synthetic-ready'), 'utf8'), origin);
  assert(!lstatSync(dir).isSymbolicLink());
  const link = readFileSync(dir + '/pair-' + n, 'utf8').trim();
  assert.ok(link.startsWith(origin + '/#offer='));
  const browser = await chromium.launch(options);
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  let cur = null,
    warmed = 0;
  let failed = 0,
    count = 0,
    opened = 0;
  page.on('requestfailed', (r) => {
    if (failed++ < 5) console.log('requestfail', r.resourceType(), r.failure()?.errorText);
  });
  page.on('response', (r) => {
    count++;
    if (r.status() >= 400) console.log('status', r.status(), r.request().resourceType());
  });
  page.on('websocket', (w) => {
    if (process.env.VIBENCH_PAGE_RELAY === '1' && !opened)
      assert.equal(w.url(), origin.replace('https:', 'wss:') + '/ws');
    cur = w;
    warmed = Date.now();
    const i = ++opened;
    console.log('WS open', i, Date.now());
    let a = 0,
      b = 0;
    w.on('framesent', () => a++);
    w.on('framereceived', () => b++);
    w.on('close', () => console.log('WS closed', i, Date.now(), a, b));
  });
  page.on('pageerror', (e) => console.log('error', e.name));
  const btn = (name) => page.getByRole('button', { name, exact: true }).first(),
    field = (l) => page.getByLabel(l, { exact: true }).first(),
    tab = (t) => page.locator('nav').getByText(t, { exact: true }).click();
  const settled = async () => {
    const start = Date.now();
    while (Date.now() - start < 105000) {
      if (
        cur &&
        !cur.isClosed() &&
        Date.now() - warmed > 3800 &&
        (await page.locator('header button').first().isVisible()) &&
        (await page.locator('header button').first().innerText()).match(/同步|咨询/)
      ) {
        console.log('stable', opened, Date.now() - warmed);
        return;
      }
      await page.waitForTimeout(350);
    }
    throw Error('no steady socket yet');
  };
  const snap = async (k) => {
    if (brand) assert.doesNotMatch(await page.locator('body').innerText(), /vibench|测试/i);
    await page.screenshot({ path: LAB + '/proof-' + n + '-' + k + '.png' });
  };
  const title = (t) => page.getByText(t, { exact: true }).first().waitFor({ timeout: 45000 });
  try {
    // Match Home Screen launch: paste the link in the PWA instead of opening it in Safari.
    await page.goto(origin, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await btn('通过链接配对').click();
    await field('配对链接').fill(link);
    await btn('连接').click();
    console.log('loaded', count, Date.now());
    await btn('添加通行密钥并连接').click({ timeout: 68000 });
    console.log('registration');
    await title('与 Mac 同步');
    await snap('home');
    for (const [width, height] of [
      [320, 568],
      [360, 740],
      [430, 932],
      [844, 390],
      [390, 844],
    ]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(430);
      await checkGeometry(page);
    }
    await btn('外观预览').click();
    await btn('间距 · 紧凑').click();
    await btn('间距 · 舒展').click();
    await snap('appearance');
    await checkGeometry(page);
    await btn('关闭').click();
    console.log('paired');
    await settled();
    await field('发给 ' + assistant).fill('第一次联调');
    await btn('发送给 ' + assistant).click();
    await title('已收到 · ' + assistant);
    console.log('message');
    await btn('交给 ' + assistant).click();
    await field('任务范围').fill('做一个选择');
    await settled();
    await btn('确认委派给 ' + assistant).click();
    await page.locator('.attention').waitFor({ timeout: 25000 });
    await btn('展开对话').click();
    await page.waitForTimeout(410);
    await checkGeometry(page);
    await snap('expanded');
    await page.locator('.attention').click();
    await checkGeometry(page);
    await field('我的答复').fill('向北');
    await settled();
    await btn('确认答复').click();
    await page.locator('.attention').waitFor({ state: 'hidden', timeout: 20000 });
    await page.locator('.panel').waitFor({ state: 'hidden', timeout: 28000 });
    console.log('answer');
    await field('发给 ' + assistant).fill('未发草稿');
    await btn('搜索对话').click();
    await field('查找消息').fill('第一次联调');
    assert.equal(await page.locator('.thread .row').count(), 1);
    assert.equal(await page.locator('.compose').isVisible(), false);
    await checkGeometry(page);
    await btn('关闭搜索').click();
    assert.equal(await field('发给 ' + assistant).inputValue(), '未发草稿');
    await tab('Codex');
    assert.equal(await field('发给 Codex').inputValue(), '');
    await field('发给 Codex').fill('第二次联调');
    await settled();
    await btn('发送给 Codex').click();
    await title('已收到 · Codex');
    console.log('second channel');
    await tab('协作');
    await page.locator('summary').filter({ hasText: '移动版 · 首次配对' }).first().waitFor();
    await checkGeometry(page);
    await snap('desk');
    await tab('设备');
    await title('模型与任务');
    await page.locator('summary').filter({ hasText: 'sample-assistant' }).first().waitFor();
    await checkGeometry(page);
    await snap('device');
    await tab(assistant);
    assert.equal(await field('发给 ' + assistant).inputValue(), '未发草稿');
    await page.context().setOffline(true);
    await page.waitForTimeout(500);
    assert.equal(await btn('发送给 ' + assistant).isDisabled(), true);
    await page.context().setOffline(false);
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
    await title('与 Mac 同步');
    assert.equal(await field('发给 ' + assistant).inputValue(), '未发草稿');
    assert.equal(await page.locator('article').count(), 1);
    console.log('reload and no duplicate ok');
    await snap('reload');
    await tab('设备');
    await btn('断开这台设备').click();
    await settled();
    await btn('确认断开').click();
    await page.waitForTimeout(4500);
    assert.ok(await page.evaluate(() => !Object.keys(sessionStorage).some((s) => s.startsWith('console.v1/'))));
    console.log('PASS');
  } catch (e) {
    console.error('Trial failed', e.name);
    process.exitCode = 1;
  } finally {
    console.log('requests', count, failed);
    await browser.close();
  }
}

async function checkGeometry(page) {
  const errors = await page.evaluate(() => {
    const scope = document.querySelector('dialog[open]') || document.querySelector('.mb-frame');
    const faults = [];
    if (!scope || scope.scrollWidth > scope.clientWidth + 1) return ['frame'];
    const nodes = [...scope.querySelectorAll('button,summary,select,input,textarea')].filter(
      (el) => el.getClientRects().length && !el.closest('[inert],details:not([open]) :not(summary)'),
    );
    const rects = nodes.map((node) => node.getBoundingClientRect());
    for (const [i, r] of rects.entries()) {
      if (!r.width || !r.height) continue;
      if (r.width < 43.95 || r.height < 43.95 || r.left < -1 || r.right > innerWidth + 1)
        faults.push(['size', i, r.width, r.height]);
      for (let j = 0; j < i; j++) {
        const t = rects[j];
        if (
          Math.min(r.right, t.right) > Math.max(r.left, t.left) + 1 &&
          Math.min(r.bottom, t.bottom) > Math.max(r.top, t.top) + 1
        )
          faults.push(['overlap', j, i]);
      }
    }
    const frame = document.querySelector('.mb-console.compact');
    if (!frame) faults.push('density');
    const field = scope.querySelector('.compose:not([hidden])');
    if (field && field.getBoundingClientRect().bottom > innerHeight) faults.push('composer');
    return faults;
  });
  assert.deepEqual(errors, []);
}
