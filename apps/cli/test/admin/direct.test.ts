import { afterAll, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { directCommand } from '../../src/admin/direct.ts';
import { relayCommand } from '../../src/admin/ops.ts';
import { tempDir } from '../support/run.ts';
import { fixedSystem, testContext } from './support/context.ts';
import { NODE, writeTestConfig } from './support/fake-package.ts';

const work = tempDir('vb-direct-');
afterAll(() => work.remove());
let count = 0;

const tool = join(import.meta.dirname, 'support/direct-tools.mjs');
const name = 'test-host.test-tailnet.ts.net';
const ip = '100.64.0.1';
const path = '/vibench/AbCd1234';
const url = 'wss://' + name + path;
const host443 = name + ':443';
const target = 'http://127.0.0.1:4632';
const oldTarget = 'http://127.0.0.1:4980';
const change = (value: string) => ['serve', '--bg', '--https=443', '--set-path=' + path, value];
const openStatus = { enabled: true, url, port: 4632, listening: true, error: null, devices: 2, stale: false };

function initial() {
  return {
    relay: { membership: 'joined', hostId: 'rh_AbCd1234' + 'x'.repeat(35), stale: false },
    direct: { ...openStatus, enabled: false, url: null as string | null, listening: false, devices: 0 },
    tailscale: { BackendState: 'Running', Self: { DNSName: name + '.', TailscaleIPs: [ip, 'fd7a:115c:a1e0::1'] }, CertDomains: [name] },
    serve: {
      TCP: { '443': { HTTPS: true, HTTP: false }, '9999': { TCPForward: '127.0.0.1:9998' } },
      Web: { [host443]: { Handlers: { '/elsewhere': { Proxy: 'http://127.0.0.1:9997' } } as Record<string, { Proxy?: string; Text?: string }> } },
      AllowFunnel: {} as Record<string, boolean>,
    },
    setError: '',
    clearError: '',
    leaveError: '',
    serveError: '',
    offError: '',
  };
}
type State = ReturnType<typeof initial>;

async function fixture(prepare: (state: State) => void = () => {}, options: { tailscale?: 'path' | 'app' | 'missing' } = {}) {
  const home = join(work.path, String(++count));
  const host = testContext(home);
  const { ctx } = host;
  mkdirSync(ctx.paths.current, { recursive: true });
  writeFileSync(ctx.paths.release, JSON.stringify({ version: '0.33.3' }));
  writeFileSync(ctx.paths.build, JSON.stringify({ build: 'a'.repeat(40) }));
  writeTestConfig(home, [4630, 4638]);
  ctx.runtime = { ...ctx.runtime, binary: () => [NODE, tool] };
  const location = options.tailscale ?? 'path';
  ctx.system = fixedSystem({ which: location === 'missing' ? {} : { [location === 'path' ? 'tailscale' : 'Tailscale']: tool } });
  const file = join(ctx.home, 'direct-test.json');
  const log = join(ctx.home, 'direct-test.log');
  const state = () => JSON.parse(readFileSync(file, 'utf8')) as State;
  const update = (fn: (value: State) => void, value = state()) => {
    fn(value);
    writeFileSync(file, JSON.stringify(value));
  };
  update(prepare, initial());
  const calls = (): string[][] =>
    existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').map((line) => JSON.parse(line)) : [];
  const changes = () => calls().filter((args) => args[0] === 'serve' && args[1] === '--bg');
  let now = 0;
  const network = {
    probe: async (_url: URL, _ip: string, _timeout: number) => {},
    now: () => now,
    sleep: async (ms: number) => { now += ms; },
    lookup: async (_name: string) => ip,
  };
  return { ...host, calls, changes, state, update, network, run: (action: string) => directCommand(ctx, action, network) };
}

describe('vibench direct', () => {
  test('on, status and off only touch the exact 443 route; a second on is already ready', async () => {
    const f = await fixture();
    const before = f.state().serve;
    let probes = 0;
    f.network.probe = async (address, observedIP, timeout) => {
      probes++;
      expect([address.href, observedIP, timeout]).toEqual([url, ip, 2000]);
    };
    await f.run('on');
    const firstOutput = f.io.stdout;
    await f.run('on');
    expect(f.io.stdout.slice(firstOutput.length)).toBe('已开启直连：' + url + '\n');
    await f.run('status');
    expect(f.io.stdout).toContain('已开启直连：' + url);
    expect(f.io.stdout).toContain('端口 4632：正在监听');
    expect(f.io.stdout).toContain('转发：在');
    expect(f.changes()).toEqual([change(target)]);
    expect(probes).toBe(1);
    expect(f.calls().filter((args) => args[1] === 'direct' && args[2] === 'set')).toEqual([
      ['__server-cli', 'direct', 'set', '--url', url],
    ]);
    await f.run('off');
    expect(f.changes()).toEqual([change(target), change('off')]);
    expect(f.state().serve).toEqual(before);
    expect(f.state().direct.enabled).toBe(false);
  });

  test.each([
    ['Server offline', (s: State) => { s.relay.stale = true; }, 'vibench service start server'],
    ['unjoined', (s: State) => { s.relay.membership = 'unjoined'; }, 'vibench relay join'],
    ['stopped Tailscale', (s: State) => { s.tailscale.BackendState = 'Stopped'; }, '先在 Tailscale 里登录'],
    ['no HTTPS certificates', (s: State) => { s.tailscale.CertDomains = []; }, 'HTTPS Certificates'],
    ['Funnel on 443', (s: State) => { s.serve.AllowFunnel[host443] = true; }, 'Funnel'],
    ['plain HTTP on 443', (s: State) => { s.serve.TCP['443'] = { HTTPS: false, HTTP: true }; }, '443 已有其他监听'],
    ['equivalent directory mount', (s: State) => { s.serve.Web[host443]!.Handlers[path + '/'] = { Text: 'my site' }; }, '静态内容'],
    ['foreign proxy', (s: State) => { s.serve.Web[host443]!.Handlers[path] = { Proxy: 'http://127.0.0.1:9876' }; }, 'http://127.0.0.1:9876'],
    ['static handler', (s: State) => { s.serve.Web[host443]!.Handlers[path] = { Text: 'my site' }; }, '静态内容'],
  ] as const)('%s fails before any changes', async (_case, prepare, reason) => {
    const f = await fixture(prepare);
    const before = f.state();
    await expect(f.run('on')).rejects.toThrow(reason);
    expect(f.state()).toEqual(before);
    expect(f.changes()).toEqual([]);
  });

  test('reports a missing Tailscale and finds the macOS app as a fallback', async () => {
    const missing = await fixture(undefined, { tailscale: 'missing' });
    await expect(missing.run('on')).rejects.toThrow('没有找到 tailscale 命令');
    expect(missing.changes()).toEqual([]);
    const app = await fixture(undefined, { tailscale: 'app' });
    await app.run('on');
    expect(app.changes()).toEqual([change(target)]);
  });

  test('keeps the original Tailscale error, including standard error on multiple lines', async () => {
    const message = 'permission denied\ntry running as the operator';
    const f = await fixture((s) => { s.serveError = message; });
    await expect(f.run('on')).rejects.toThrow(message);
    expect(f.changes()).toEqual([change(target)]);
    expect(f.state().direct.enabled).toBe(false);
  });

  test('can restore a missing route after the relay revoked access while the host remains registered', async () => {
    const f = await fixture((s) => {
      s.relay.membership = 'revoked';
      s.direct = { ...openStatus };
    });
    await f.run('on');
    expect(f.changes()).toEqual([change(target)]);
    expect(f.state().direct.enabled).toBe(true);
  });

  test('switches an old loopback port only for a path remembered by Vibench', async () => {
    const f = await fixture((s) => {
      s.direct = { ...openStatus };
      s.serve.Web[host443]!.Handlers[path] = { Proxy: oldTarget };
    });
    await f.run('on');
    expect(f.changes()).toEqual([change('off'), change(target)]);
    expect(f.state().serve.Web[host443]!.Handlers[path]).toEqual({ Proxy: target });
  });

  test('retries a reset and a timeout using the Tailscale IP, then warns about fake DNS', async () => {
    const f = await fixture();
    const times: number[] = [];
    f.network.probe = async (_url, observedIP) => {
      expect(observedIP).toBe(ip);
      times.push(f.network.now());
      if (times.length === 1) throw Object.assign(new Error('reset'), { code: 'ECONNRESET' });
      if (times.length === 2) throw Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' });
    };
    f.network.lookup = async () => '198.18.1.146';
    await f.run('on');
    expect(times).toEqual([0, 2000, 4000]);
    expect(f.io.stderr).toContain('198.18.1.146');
    expect(f.state().direct.enabled).toBe(true);
  });

  test('gives up at 60 seconds and rolls back only the new route', async () => {
    const f = await fixture();
    const before = f.state().serve;
    f.network.probe = async () => { throw Object.assign(new Error('reset'), { code: 'ECONNRESET' }); };
    await expect(f.run('on')).rejects.toThrow('证书还没签下来');
    expect(f.network.now()).toBe(60_000);
    expect(f.changes()).toEqual([change(target), change('off')]);
    expect(f.state().serve).toEqual(before);
  });

  test('a Server bind failure rolls back a new route and leaves a preexisting one alone', async () => {
    const f = await fixture((s) => { s.setError = 'direct_listen_failed'; });
    await expect(f.run('on')).rejects.toThrow('vibench config set server.direct_port');
    expect(f.changes()).toEqual([change(target), change('off')]);
    const existing = await fixture((s) => {
      s.setError = 'direct_listen_failed';
      s.serve.Web[host443]!.Handlers[path] = { Proxy: target };
    });
    await expect(existing.run('on')).rejects.toThrow('直连端口 4632 被占用');
    expect(existing.changes()).toEqual([]);
  });

  test('status detects a missing or wrong-port route and reports file-only state offline; off is idempotent', async () => {
    const f = await fixture((s) => { s.direct = { ...openStatus }; });
    await f.run('status');
    expect(f.io.stdout).toContain('转发：已丢失');
    expect(f.io.stdout).toContain('直连设备：2');
    expect(f.io.stdout).toContain('vibench direct on');
    f.update((s) => {
      s.direct = { ...openStatus, stale: true, listening: false, devices: 0 };
      s.serve.Web[host443]!.Handlers[path] = { Proxy: oldTarget };
    });
    await f.run('status');
    expect(f.io.stdout).toContain('从文件读取');
    expect(f.io.stdout).toContain('转发：指向 http://127.0.0.1:4980');
    await f.run('off');
    await f.run('off');
    expect(f.changes()).toEqual([change('off')]);
  });

  test('off also clears an isolated Server test URL without consulting Tailscale', async () => {
    const f = await fixture((s) => { s.direct = { ...openStatus, url: 'ws://127.0.0.1:4632' + path }; });
    await f.run('status');
    expect(f.io.stdout).toContain('转发：本机测试地址');
    await f.run('off');
    expect(f.calls().every((args) => args[0] === '__server-cli')).toBe(true);
    expect(f.state().direct.enabled).toBe(false);
  });

  test('off clears Server first and preserves a route replaced by another service', async () => {
    const f = await fixture((s) => {
      s.direct = { ...openStatus };
      s.serve.Web[host443]!.Handlers[path] = { Text: 'my site' };
    });
    await expect(f.run('off')).rejects.toThrow('静态内容');
    expect(f.calls().findIndex((args) => args[2] === 'clear')).toBeLessThan(
      f.calls().findIndex((args) => args[0] === 'serve'),
    );
    expect(f.changes()).toEqual([]);
    expect(f.state().direct.enabled).toBe(false);
  });
});

describe('relay leave', () => {
  test('a failed leave keeps direct and Serve; a successful one removes the route', async () => {
    const f = await fixture((s) => {
      s.direct = { ...openStatus };
      s.serve.Web[host443]!.Handlers[path] = { Proxy: target };
    });
    const before = f.state();
    await expect(relayCommand(f.ctx, ['leave'], { yes: false })).rejects.toThrow('confirmation_required');
    expect(f.state()).toEqual(before);
    expect(f.changes()).toEqual([]);
    f.update((s) => { s.leaveError = 'state_busy'; });
    await expect(relayCommand(f.ctx, ['leave'], { yes: true })).rejects.toThrow('state_busy');
    expect(f.changes()).toEqual([]);
    f.update((s) => { s.leaveError = ''; });
    await relayCommand(f.ctx, ['leave'], { yes: true });
    expect(f.changes()).toEqual([change('off')]);
    expect(f.state().direct.enabled).toBe(false);
  });

  test('keeps a successful leave successful and prints the manual command if removal fails', async () => {
    const f = await fixture((s) => {
      s.direct = { ...openStatus };
      s.serve.Web[host443]!.Handlers[path] = { Proxy: target };
      s.offError = 'permission denied';
    });
    await relayCommand(f.ctx, ['leave'], { yes: true });
    expect(f.state().direct.enabled).toBe(false);
    expect(f.io.stderr).toContain('permission denied');
    expect(f.io.stderr).toContain('tailscale serve --bg --https=443 --set-path=' + path + ' off');
  });
});
