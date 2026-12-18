// `pnpm stack up --hosted` itself, through its command line only, the way a person or an agent walks
// through it: the pairing page, a pairing link, the app over the relay; then relay kill/start and
// faults. No Agent turn, but `up` compiles the Dispatcher and the command line, so it runs with
// VIBENCH_E2E=1 like test/stack.e2e.test.ts. Its own state file: it never meets a stack the user runs.
import { type ChildProcess, execFile, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { type Browser, chromium } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { API_VERSION, API_VERSION_HEADER, TUNNEL_VERSION, TUNNEL_VERSION_HEADER } from '@vibench/connection/version';
import { home, openDeviceCount } from '../src/hosted/home.ts';
import { readPairing } from '../src/hosted/web.ts';
import { isAlive } from '../src/processes.ts';
import { parseOffer } from '../src/tunnel/offer.ts';
import { E2E_DIR } from '../src/run.ts';
import type { StackState } from '../src/stack.ts';
import { waitFor } from '../src/wait.ts';

const ENABLED = process.env.VIBENCH_E2E === '1';
const MINUTE = 60_000;
const SCRIPT = resolve(import.meta.dirname, '..', 'scripts', 'stack.ts');
const LOGS = join(E2E_DIR, 'tmp', 'stack-test');

describe.skipIf(!ENABLED)('托管模式的验证环境（pnpm stack up --hosted）', () => {
  let dir = '';
  let up: ChildProcess | undefined;
  let upExit: Promise<number | null> | undefined;
  let upOutput = '';
  let state: StackState;
  let browser: Browser;
  const env = () => ({ ...process.env, VIBENCH_STACK_STATE: join(dir, 'stack.json') });
  const stack = (...args: string[]) =>
    new Promise<{ code: number; stdout: string; stderr: string }>((done) =>
      execFile(process.execPath, [SCRIPT, ...args], { env: env(), encoding: 'utf8' }, (error, stdout, stderr) =>
        done({ code: error ? Number(error.code ?? 1) : 0, stdout, stderr }),
      ),
    );
  const hostVersion = async (apiVersion: number) => {
    const response = await fetch(`${state.serverUrl}/api/version`, {
      headers: { [API_VERSION_HEADER]: String(apiVersion), [TUNNEL_VERSION_HEADER]: String(TUNNEL_VERSION) },
    });
    return ((await response.json()) as { apiVersion: number }).apiVersion;
  };

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'vibench-stack-hosted-'));
    up = spawn(process.execPath, [SCRIPT, 'up', '--hosted', '--logs', LOGS], {
      env: env(),
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    for (const stream of [up.stdout!, up.stderr!]) stream.on('data', (chunk) => (upOutput += chunk));
    const started = up;
    upExit = new Promise((done) => started.once('exit', (code) => done(code)));
    const status = await stack('status', '--json');
    if (status.code !== 0) throw new Error(`status failed: ${status.stderr}${status.stdout}\n${upOutput}`);
    state = JSON.parse(status.stdout) as StackState;
    browser = await chromium.launch();
  }, 3 * MINUTE);

  afterAll(async () => {
    await browser?.close();
    if (up && isAlive(up.pid!)) await stack('down');
    rmSync(dir, { recursive: true, force: true });
  });

  it('status 打印托管 Web、中转和主机；静态站带 CSP，不回答 /api；配对页写入配对，passkey-link 是这台主机的配对链接', async () => {
    expect(state.hosted).toMatchObject({ relay: { running: true } });
    expect(state.hosted!.siteUrl).toMatch(/^http:\/\/localhost:\d+$/);
    expect(state.hosted!.relayUrl).toMatch(/^ws:\/\/127\.0\.0\.1:\d+\/ws$/);
    expect((await stack('status')).stdout).toContain(state.hosted!.pairUrl);
    const site = await fetch(state.hosted!.siteUrl);
    expect(site.status).toBe(200);
    expect(site.headers.get('content-security-policy')).toContain(new URL(state.hosted!.relayUrl).origin);
    expect((await fetch(`${state.hosted!.siteUrl}/api/version`)).status).toBe(404);
    // The page sandbox: another port, the shell with its own CSP, framed only by the hosted Web; not on the site.
    expect(state.hosted!.sandboxUrl).toMatch(/^http:\/\/localhost:\d+$/);
    expect(state.hosted!.sandboxUrl).not.toBe(state.hosted!.siteUrl);
    expect(site.headers.get('content-security-policy')).toContain(`frame-src blob: ${state.hosted!.sandboxUrl}`);
    const shell = await fetch(`${state.hosted!.sandboxUrl}/frame.html`);
    expect(shell.status).toBe(200);
    expect(shell.headers.get('content-security-policy')).toContain(`frame-ancestors 'self' ${state.hosted!.siteUrl}`);
    expect(shell.headers.get('x-content-type-options')).toBe('nosniff');
    expect((await fetch(`${state.hosted!.sandboxUrl}/index.html`)).status).toBe(404);
    expect((await fetch(`${state.hosted!.siteUrl}/sandbox/frame.html`)).status).toBe(404);

    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(state.hosted!.pairUrl);
    await page.getByRole('button', { name: '用通行密钥登录' }).waitFor({ timeout: 15_000 });
    expect(await page.evaluate(readPairing)).toMatchObject({
      hostId: state.hosted!.hostId,
      pinnedKey: state.hosted!.pinnedKey,
    });
    await context.close();
    const link = await stack('passkey-link');
    expect(link.code).toBe(0);
    expect(parseOffer(link.stdout.split('\n')[0]!, state.hosted!.siteUrl)).toMatchObject({
      format: 1,
      relayUrl: state.hosted!.relayUrl,
      hostId: state.hosted!.hostId,
      hostPublicKey: state.hosted!.pinnedKey,
    });
  });

  it(
    '配对链接、经中转使用；relay kill/start、wrong-key、encrypted-version 和 clear',
    async () => {
      const context = await browser.newContext();
      const page = await context.newPage();
      const cdp = await context.newCDPSession(page);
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
      const link = await stack('passkey-link');
      expect(link.code).toBe(0);
      // A browser never paired opens the link; the fragment is gone at once and the host names itself.
      await page.goto(link.stdout.split('\n')[0]!);
      expect(new URL(page.url()).hash).toBe('');
      await page.getByRole('heading', { name: '连接 Mac mini' }).waitFor({ timeout: 15_000 });
      await page.getByRole('button', { name: '添加通行密钥并连接' }).click();
      // Paired and logged in, the page loads / afresh.
      await home(page);
      expect(await page.evaluate(readPairing)).toMatchObject({
        hostId: state.hosted!.hostId,
        pinnedKey: state.hosted!.pinnedKey,
      });
      // The stack's Dispatcher is online: the home page read it over the tunnel.
      const devices = await openDeviceCount(page);
      await expect.poll(() => devices.allTextContents(), { timeout: 15_000 }).toEqual(['1 台 · 1 台在线']);
      await page.keyboard.press('Escape');

      expect((await stack('relay', 'kill')).code).toBe(0);
      await page.getByText('连不上中转服务').first().waitFor({ timeout: 30_000 });
      expect((await stack('relay', 'start')).stdout).toMatch(/主机 \d+ ms 后重新连上/);
      await page.getByText('连不上中转服务').first().waitFor({ state: 'detached', timeout: MINUTE });

      expect((await stack('relay', 'fault', 'wrong-key')).stdout).toContain('wrong-key');
      await page.reload();
      await page
        .getByText(/^无法验证.*的身份$/)
        .first()
        .waitFor({ timeout: 15_000 });
      expect((await stack('relay', 'clear')).code).toBe(0);
      expect((await page.evaluate(readPairing))!.pinnedKey).toBe(state.hosted!.pinnedKey);

      expect((await stack('relay', 'fault', 'nonsense')).code).not.toBe(0);
      expect((await stack('relay', 'fault', 'encrypted-version', '--api', String(API_VERSION + 1))).stdout).toContain(
        `接口版本 ${API_VERSION + 1}`,
      );
      expect(await hostVersion(API_VERSION + 1)).toBe(API_VERSION + 1);
      expect((await stack('relay', 'clear')).code).toBe(0);
      expect(await hostVersion(API_VERSION)).toBe(API_VERSION);
      await context.close();
    },
    5 * MINUTE,
  );

  it(
    'down：中转、代理和静态站一起结束，没有残留的进程，状态文件删除',
    async () => {
      const down = await stack('down');
      expect(down.code).toBe(0);
      expect(down.stdout).toContain('临时目录里没有残留的进程');
      expect(await upExit).toBe(0);
      expect(existsSync(join(dir, 'stack.json'))).toBe(false);
      await waitFor(
        'the site to stop',
        () =>
          fetch(state.hosted!.siteUrl).then(
            () => false,
            () => true,
          ),
        { timeoutMs: 5000, everyMs: 100 },
      );
    },
    2 * MINUTE,
  );
});
