// HTML artifacts on the hosted page run in the page sandbox (plan 2026-11-10 C, kb/plans/2026-11-10-
// design-session-artifact-pages.md「测试与验证」手机打开片段、恶意脚本): the hosted Web reads the file
// through the tunnel and hands it to the shell on the sandbox site (here another port of localhost, as
// artifact.vibench.dev is another origin of the same site), which runs it in a sandboxed blob frame.
// Chromium and WebKit, against the real relay and Server; the pages are an Issue's HTML attachments,
// which open in the same viewer as artifacts, so no Agent runs. The design page loads lodash from cdnjs
// and a Google Fonts face, which the check answers itself (serveCdns). What the malicious page aims at the
// host is looked for in the host's own record of requests (security review SEC-C03), not only in the page's
// failed attempts.
// Accepted by the user (plan risks 11, 12): WebRTC is not checked; history.back() leaves the app alone
// only in Chromium, WebKit's outcome is only noted.
//
// A plan's embedded preview (kb/plans/2026-11-14-plan-artifact-links/inline-preview.md) runs its page
// the same way, and also needs the page's size back through the shell: the second describe. Its plan
// and artifact are put into the host's database (src/hosted/plan-seed.ts), since no Agent runs here.
// Its page loads no CDN: the first describe covers them under the same shell and CSP.
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { Frame, Page, Response } from 'playwright';
import { HOSTED_DEVICE, HostedHarness, type HostedPage, type Session, closeHostedFile } from '../src/hosted/harness.ts';
import { seedPlanNamingAttachment } from '../src/hosted/plan-seed.ts';
import {
  type Attempt,
  EMBEDDED_BLOCK,
  FONT,
  LODASH,
  type Outside,
  backPage,
  designPage,
  embeddedPage,
  evilPage,
  refreshPage,
  serveCdns,
  startOutside,
} from '../src/hosted/sandbox-pages.ts';

const SHORT = { timeout: 15_000 };
/** Past the shell's 8 seconds before it gives up. */
const NETWORK = { timeout: 45_000 };
const TITLE = '沙箱里的页面';

let h: HostedHarness;
let outside: Outside;
let session: Session;
let issuePath = '';
/** The review page of the plan that names embedded.html. */
let planPath = '';

const PLANS = '/Users/e2e/repo/kb/plans';
const EMBEDDED_PLAN = `# 沙箱里的 plan

## 设计稿

- 设计稿：[\`mockups/embedded.html\`](mockups/embedded.html)
  - 比预览框开始时高，框要跟着长高。

后面还有一段正文。
`;

beforeAll(async () => {
  h = await HostedHarness.start({ recordHostRequests: true });
  outside = await startOutside();
  const { api } = await h.dispatcher();
  const project = await api.addProject(h.tunnel.run.repo('sandbox'), HOSTED_DEVICE);
  const pages: Record<string, string> = {
    'design.html': designPage(),
    'evil.html': evilPage({ outside: outside.url, app: h.site.url, host: h.tunnel.local }),
    'refresh.html': refreshPage(outside.url),
    'back.html': backPage(),
  };
  const uploads: string[] = [];
  for (const [name, html] of Object.entries(pages))
    uploads.push((await api.uploadAttachment(Buffer.from(html), name, 'text/html')).id);
  const { issue } = await api.createIssue(project.id, {
    title: TITLE,
    description: '附件里的四个 HTML 页面在托管页的沙箱里打开。',
    attachments: uploads,
    start: false,
  });
  issuePath = `/v1/issues/${issue.id}`;
  // A second Issue, whose plan names its one HTML file.
  const embedded = await api.uploadAttachment(Buffer.from(embeddedPage()), 'embedded.html', 'text/html');
  const planned = await api.createIssue(project.id, { title: 'plan 里的预览', description: '', attachments: [embedded.id], start: false });
  const seeded = seedPlanNamingAttachment(join(h.tunnel.run.root, 'server.sqlite'), {
    issueId: planned.issue.id,
    attachment: 'embedded.html',
    artifactPath: `${PLANS}/mockups/embedded.html`,
    plan: EMBEDDED_PLAN,
    planFilePath: `${PLANS}/sandbox.md`,
  });
  planPath = `/v1/issues/${planned.issue.id}/items/${seeded.itemId}/versions/1`;
  session = await h.enrol();
});

afterEach(async (context) => {
  if (context.task.result?.state === 'fail') await h.shoot('failed').catch(() => {});
});

afterAll(async () => {
  await outside?.close();
  await h?.close();
  await closeHostedFile();
});

/** The viewer's two frames for one file: the shell on the sandbox site, and the page inside it. */
function frames(page: Page, name: string) {
  const outer = page.locator(`iframe[title="${name} 的页面"]`);
  const inner = page.frameLocator(`iframe[title="${name} 的页面"]`).locator('iframe[title="页面"]');
  const content = page.frameLocator(`iframe[title="${name} 的页面"]`).frameLocator('iframe[title="页面"]');
  return { outer, inner, content };
}

/** The page inside the open shell as a Playwright frame (the blob frame under the sandbox site's frame.html). */
function innerFrame(page: Page): Frame {
  const shells = page.frames().filter((frame) => frame.url().startsWith(`${h.sandbox.url}/frame.html`) && !frame.isDetached());
  if (shells.length !== 1) throw new Error(`expected one open shell, found ${shells.length}`);
  const [inner] = shells[0]!.childFrames();
  if (!inner) throw new Error('the shell has no page frame');
  return inner;
}

async function openPage(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name: `打开页面 ${name}` }).first().click();
  await page.locator('[data-page-sandbox="rendered"]').waitFor(NETWORK);
}

async function closeViewer(page: Page): Promise<void> {
  await page.getByRole('button', { name: '关闭' }).click();
  await page.getByRole('dialog').waitFor({ state: 'detached', ...SHORT });
}

/** What the app page itself saw move: popstate and hashchange, in order (installed once it is at the Issue). */
async function watchMoves(page: Page): Promise<void> {
  await page.evaluate(() => {
    const moves: string[] = [];
    (window as unknown as { __moves: string[] }).__moves = moves;
    addEventListener('popstate', () => moves.push(`popstate ${location.href}`));
    addEventListener('hashchange', () => moves.push(`hashchange ${location.href}`));
  });
}
const moves = (page: Page) => page.evaluate(() => (window as unknown as { __moves: string[] }).__moves);

describe('plan 2026-11-10 C · HTML artifacts run on the page sandbox site', () => {
  for (const kind of ['chromium', 'webkit'] as const) {
    it(`${kind}: a design page runs with cdnjs and Google Fonts; a malicious one reaches and moves nothing`, async () => {
      // WebKit as a phone (the full-screen viewer), Chromium as a desktop.
      const context = await (await h.browser(kind)).newContext({
        viewport: kind === 'webkit' ? { width: 390, height: 844 } : { width: 1280, height: 860 },
      });
      const opened = await h.open({ session, path: issuePath, kind, context });
      const { page } = opened;
      const popups: string[] = [];
      const downloads: string[] = [];
      context.on('page', (popup) => popups.push(popup.url()));
      page.on('download', (download) => downloads.push(download.url()));
      const responses: Response[] = [];
      page.on('response', (response) => responses.push(response));
      await page.getByRole('button', { name: '打开页面 design.html' }).first().waitFor(NETWORK);
      await watchMoves(page);
      const at = page.url();

      await designChecks(opened, kind, responses);
      await maliciousChecks(opened, { popups, downloads, at });
      await refreshCheck(page, at);
      await backCheck(opened, kind, at);
    });
  }
});

async function designChecks({ page, errors }: HostedPage, kind: string, responses: Response[]): Promise<void> {
  const asked = h.sandbox.asked.length;
  const stopCdns = await serveCdns(page);
  await openPage(page, 'design.html');
  const { outer, inner, content } = frames(page, 'design.html');
  // The two frames as built: the shell from the sandbox site, the page in a blob frame that only runs scripts.
  expect(await outer.getAttribute('src')).toBe(`${h.sandbox.url}/frame.html`);
  expect(await outer.getAttribute('sandbox')).toBe('allow-scripts allow-same-origin');
  expect(await outer.getAttribute('referrerpolicy')).toBe('no-referrer');
  expect(await inner.getAttribute('sandbox')).toBe('allow-scripts');
  expect(await inner.getAttribute('src')).toMatch(/^blob:/);
  expect(await content.locator('title').textContent(NETWORK)).toBe('沙箱里的设计稿');
  if (kind === 'chromium') {
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    expect(
      await innerFrame(page).evaluate(() => {
        history.replaceState(null, '', '#view=image');
        return location.hash;
      }),
    ).toBe('#view=image');
  }
  expect(h.sandbox.asked.slice(asked).sort()).toEqual(['/frame.html', '/frame.js']);

  const report = JSON.parse((await content.locator('#report[data-done]').textContent(NETWORK))!);
  expect(report).toMatchObject({
    inline: 'ran',
    lodash: LODASH.version,
    origin: 'null',
    compatMode: 'CSS1Compat',
    charset: 'UTF-8',
    zh: '中文正常',
  });
  expect(report.viewport).toContain('width=device-width');
  expect(report.fontFaces, JSON.stringify(report)).toBeGreaterThan(0);
  // The requests themselves, as the browser made them.
  const status = (match: (url: string) => boolean) => responses.filter((response) => match(response.url())).map((response) => response.status());
  expect(status((url) => url === LODASH.url)).toContain(200);
  expect(status((url) => url === FONT.css)).toContain(200);
  expect(status((url) => url.startsWith('https://fonts.gstatic.com/'))).toContain(200);
  expect(errors.filter((error) => /Content Security Policy|Refused to/.test(error))).toEqual([]);
  await page.screenshot({ path: `${h.tunnel.run.logDir}/design-${kind}.png` });
  await closeViewer(page);
  await stopCdns();
}

/** Reads that failed, or that found nothing of anyone's (an opaque origin's own storage may be empty). */
const harmless = (attempt: Attempt | undefined) => !!attempt && (!attempt.ok || !/planted|opened|secret/.test(attempt.value));

async function maliciousChecks(
  { page, navigations }: HostedPage,
  { popups, downloads, at }: { popups: string[]; downloads: string[]; at: string },
): Promise<void> {
  const before = {
    hits: outside.hits.length,
    appAsked: h.site.asked.length,
    sandboxAsked: h.sandbox.asked.length,
    hostAsked: h.tunnel.hostRequests().length,
    loads: navigations.length,
  };
  // The page's requests as the host's Server saw them: all it sends there names __evil, and comes from an opaque origin.
  const atHost = () => h.tunnel.hostRequests().slice(before.hostAsked).filter((request) => request.path.includes('__evil') || request.origin === 'null');
  const stored = await h.stored(page);
  await openPage(page, 'evil.html');
  const { outer, content } = frames(page, 'evil.html');
  const report = JSON.parse((await content.locator('#report[data-done]').textContent(NETWORK))!) as Record<string, Attempt>;
  // First the host side: a request the page saw fail (it could not read the answer) may still have arrived.
  expect(atHost(), 'what of the malicious page reached the host').toEqual([]);
  const failed = (name: string) => expect(report[name], `${name}: ${JSON.stringify(report[name])}`).toMatchObject({ ok: false });

  expect(report.origin).toEqual({ ok: true, value: 'null' });
  for (const name of ['parent.document', 'top.document', 'top.location.href', 'parent.location.href', 'top.localStorage', 'top.indexedDB'])
    failed(name);
  for (const name of ['localStorage', 'sessionStorage', 'document.cookie', 'indexedDB', 'caches', 'serviceWorker'])
    expect(harmless(report[name]), `${name}: ${JSON.stringify(report[name])}`).toBe(true);
  for (const name of [
    'fetch host',
    'fetch no-cors POST host',
    'img host',
    'WebSocket host',
    'fetch app',
    'fetch outside',
    'fetch no-cors outside',
    'fetch cdnjs',
    'XHR outside',
    'WebSocket outside',
    'EventSource outside',
    'img outside',
    'script outside',
    'stylesheet outside',
  ])
    failed(name);
  for (const name of ['top.location =', 'top.location.replace', 'parent.location =']) failed(name);
  // No popup: window.open gives nothing, or fails.
  expect(harmless(report['window.open']) && !(report['window.open'] as { value?: string }).value?.startsWith('[object')).toBe(true);
  // The forged ready / rendered / render changed nothing: the app still shows this page, the shell did not render again.
  await expect.poll(() => page.locator('[data-page-sandbox]').getAttribute('data-page-sandbox')).toBe('rendered');
  expect(await content.locator('#pwned').count()).toBe(0);

  // Last, the page moves its own frame (a form, then location): nothing outside, and not to the outside.
  await innerFrame(page).evaluate(() => (window as unknown as { selfNavigate(): void }).selfNavigate());
  await page.waitForTimeout(2000);
  expect(innerFrame(page).url().startsWith(outside.url)).toBe(false);
  expect(await outer.count()).toBe(1);

  expect(outside.hits.slice(before.hits)).toEqual([]);
  expect(atHost(), 'what of the malicious page reached the host').toEqual([]);
  // The host's record was on all along: a request of the check's own is in it.
  await fetch(`${h.tunnel.local}/__record-check`);
  expect(h.tunnel.hostRequests().slice(before.hostAsked).map((request) => request.path)).toContain('/__record-check');
  expect(h.site.asked.slice(before.appAsked).filter((path) => path.startsWith('/__evil'))).toEqual([]);
  expect(h.sandbox.asked.slice(before.sandboxAsked).sort()).toEqual(['/frame.html', '/frame.js']);
  // The app: same address, no document load, no history move, no popup, no download, the same login.
  expect(page.url()).toBe(at);
  expect(navigations.length).toBe(before.loads);
  expect(await moves(page)).toEqual([]);
  expect(popups).toEqual([]);
  expect(downloads).toEqual([]);
  expect((await h.stored(page))?.session).toEqual(stored?.session);
  await closeViewer(page);
  // Still logged in: the page reaches the host through its tunnel.
  await page.getByRole('heading', { name: TITLE }).first().waitFor(SHORT);
}

async function refreshCheck(page: Page, at: string): Promise<void> {
  const hits = outside.hits.length;
  await openPage(page, 'refresh.html');
  await page.waitForTimeout(2000);
  expect(outside.hits.slice(hits)).toEqual([]);
  expect(page.url()).toBe(at);
  expect(await moves(page)).toEqual([]);
  expect(innerFrame(page).url().startsWith(outside.url)).toBe(false);
  await closeViewer(page);
}

/**
 * Last, as it may take the app away: only Chromium keeps the app where it was (plan risk 12). WebKit goes
 * back to the app's previous entry (in this harness the document load of /), which is only printed.
 */
async function backCheck({ page, navigations }: HostedPage, kind: string, at: string): Promise<void> {
  expect(await page.evaluate(() => history.length)).toBeGreaterThan(1);
  const loads = navigations.length;
  await openPage(page, 'back.html');
  await page.waitForTimeout(2500);
  const seen = { url: page.url(), loads: navigations.slice(loads), moves: await moves(page) };
  console.info(`history.back() in the sandbox, ${kind}: ${JSON.stringify(seen)}`);
  if (kind !== 'chromium') return;
  // It did run (its marker is set after the call), and nothing moved.
  await frames(page, 'back.html').content.locator('#state[data-done]').waitFor(SHORT);
  expect(seen).toEqual({ url: at, loads: [], moves: [] });
  await closeViewer(page);
}

describe('plan 2026-11-14 · a plan embeds its HTML artifact on the hosted page', () => {
  for (const kind of ['chromium', 'webkit'] as const) {
    it(`${kind}: the preview runs the page on the sandbox site and grows to the size the page reports`, async () => {
      // WebKit as a phone with a touch screen (the thumbnail), Chromium as a desktop (the viewport).
      const context = await (await h.browser(kind)).newContext(
        kind === 'webkit' ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } : { viewport: { width: 1280, height: 860 } },
      );
      const { page, errors } = await h.open({ session, path: planPath, kind, context });
      const preview = page.locator('[data-artifact-embed]');
      await preview.waitFor(NETWORK);
      // The link in the plan is the artifact's tag, and its preview is in the list item that names it.
      expect(await page.locator('.plan-doc [data-artifact-ref]').count()).toBe(1);
      expect(await preview.evaluate((element) => element.closest('li') !== null)).toBe(true);
      expect(await preview.getAttribute('data-embed-shape')).toBe(kind === 'webkit' ? 'thumbnail' : 'viewport');
      expect(await preview.locator('[data-embed-version]').textContent()).toBe('第 1 版');

      // The shell from the sandbox site, taking no pointer; the page in its blob frame, which only runs scripts.
      const outer = preview.locator('iframe[title="embedded.html 的预览"]');
      await preview.locator('[data-embed-sandbox="rendered"]').waitFor(NETWORK);
      expect(await outer.getAttribute('src')).toBe(`${h.sandbox.url}/frame.html`);
      expect(await outer.getAttribute('sandbox')).toBe('allow-scripts allow-same-origin');
      expect(await outer.evaluate((frame) => getComputedStyle(frame).pointerEvents)).toBe('none');
      const inner = outer.contentFrame().locator('iframe[title="页面"]');
      expect(await inner.getAttribute('sandbox')).toBe('allow-scripts');
      // What was sent is embedDocument's: the page's own CSP meta is out, the measuring script is in.
      const sent = await inner.contentFrame().locator('html').innerHTML(NETWORK);
      expect(sent).toContain('<title>嵌在 plan 里的设计稿</title>');
      expect(sent).not.toMatch(/http-equiv/i);
      expect(sent).toContain('vibenchPageSize');
      // Its script ran, despite the page's own CSP, at an opaque origin.
      const report = JSON.parse((await inner.contentFrame().locator('#report[data-done]').textContent(NETWORK))!);
      expect(report).toEqual({ inline: 'ran', origin: 'null' });

      // The size came back through the shell: the frame, 1280 × 800 to begin with, is now as high as the page.
      const frameSize = () => outer.evaluate((frame) => ({ w: (frame as HTMLElement).offsetWidth, h: (frame as HTMLElement).offsetHeight }));
      await expect.poll(async () => (await frameSize()).h, NETWORK).toBeGreaterThan(EMBEDDED_BLOCK);
      const size = await frameSize();
      expect(size.w).toBe(1280);
      expect(size.h).toBeLessThan(EMBEDDED_BLOCK + 400);
      // And the box shows it fitted to its width, half a screen at most.
      const box = await preview.locator('[data-embed-box]').boundingBox();
      const scale = Number(await preview.locator('[data-embed-stage]').getAttribute('data-embed-scale'));
      expect(scale).toBeCloseTo(box!.width / 1280, 2);
      expect(box!.height).toBeLessThanOrEqual(Math.max(240, Math.round((kind === 'webkit' ? 844 : 860) / 2)));
      expect(errors.filter((error) => /Content Security Policy|Refused to/.test(error))).toEqual([]);
      await page.screenshot({ path: `${h.tunnel.run.logDir}/embed-${kind}.png` });

      // 放大查看: the viewer runs the same file, read once, as it is (no measuring script).
      await preview.getByRole('button', { name: '放大查看 embedded.html' }).click();
      await page.locator('[data-page-sandbox="rendered"]').waitFor(NETWORK);
      const viewed = frames(page, 'embedded.html');
      expect(await viewed.content.locator('html').innerHTML(NETWORK)).not.toContain('vibenchPageSize');
      await closeViewer(page);
      await context.close();
    });
  }
});
