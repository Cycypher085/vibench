import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from '@vibench/test-kit';
import { MIGRATIONS_DIR } from '../src/db/client.ts';
import { hardware } from '../src/relay/machine.ts';
import { smoke } from '../src/smoke.ts';
import { fakeProxy } from './support/fake-proxy.ts';
import { runCli } from './support/host.ts';

// The release build's smoke talks to the Server it started on 127.0.0.1 (server-on-bun M8). Bun's fetch sends even
// that through HTTPS_PROXY / HTTP_PROXY when the process started with them; the fake proxy would answer 502. Node
// does not, so only the run under `bun test` can fail here.

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

/** A package as the release lays it out: server/drizzle, web/, bin/. */
function packageRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'vibench-smoke-proxy-'));
  cleanups.push(() => rmSync(root, { recursive: true, force: true }));
  cpSync(MIGRATIONS_DIR, join(root, 'server', 'drizzle'), { recursive: true });
  mkdirSync(join(root, 'web', 'assets'), { recursive: true });
  writeFileSync(join(root, 'web', 'index.html'), '<!doctype html><title>Vibench</title>');
  writeFileSync(join(root, 'web', 'assets', 'index-a1b2.js'), 'console.log("page");\n');
  mkdirSync(join(root, 'bin'));
  writeFileSync(join(root, 'bin', 'vibench'), 'cli', { mode: 0o755 });
  writeFileSync(join(root, 'bin', 'vibench-dispatcher'), 'dispatcher', { mode: 0o755 });
  return root;
}

it('带着代理环境变量启动时，smoke 仍直连本机，代理收不到请求', async () => {
  const proxy = await fakeProxy();
  cleanups.push(() => proxy.close());
  const url = `http://127.0.0.1:${proxy.port}`;

  const result = await runCli('smoke.ts', [packageRoot(), '--version', '0.16.0'], {
    HTTP_PROXY: url,
    HTTPS_PROXY: url,
    http_proxy: url,
    https_proxy: url,
  });

  expect(proxy.requests.map((request) => request.line)).toEqual([]);
  expect(result.code, result.stderr).toBe(0);
  expect(JSON.parse(result.stdout)).toMatchObject({ ok: true });
});

it('硬件标识读得慢，smoke 照样连得上管理套接字（只试一次，#164）', async () => {
  // However long the read or the checks take, a smoke that passes here passes; 200 ms only makes the old order fail.
  vi.spyOn(hardware, 'read').mockImplementation(() => new Promise((resolve) => setTimeout(resolve, 200, undefined)));

  const result = await smoke(packageRoot(), { version: '0.16.0' });

  expect(result.checks).toContain('server_status');
});
