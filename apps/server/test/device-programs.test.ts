import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from '@vibench/test-kit';
import { DEVICE_PLATFORMS, PROTOCOL_VERSION } from '@vibench/protocol';
import { loadConfig } from '../src/config.ts';
import { removeAfter, startTestServer } from './support/harness.ts';

// The programs of a device of another platform than the host's (kb/plans/2026-12-22-device-pack.md, D3): the file on
// this machine, else a redirect to the release the package's devices.json vouches for, else a 404 that says why.
// The host's own platform is in cli-install.test.ts, server-version.test.ts and binary-download.test.ts.

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');
const BASE = 'https://downloads.example/releases';
const LISTED = {
  schema: 1,
  platforms: { 'linux-x64': { dispatcher: { sha256: 'a'.repeat(64), size: 111 }, cli: { sha256: 'b'.repeat(64), size: 222 } } },
};

/** A host with package files under one temporary directory; `local`: <platform>/<file> → content. */
async function host(options: { version?: string; channel?: string; manifest?: unknown; local?: Record<string, string> } = {}) {
  const root = removeAfter(mkdtempSync(join(tmpdir(), 'vibench-device-programs-')));
  mkdirSync(join(root, 'package/server'), { recursive: true });
  if (options.manifest !== undefined) writeFileSync(join(root, 'package/devices.json'), JSON.stringify(options.manifest));
  for (const [path, content] of Object.entries(options.local ?? {})) {
    mkdirSync(join(root, 'local', path, '..'), { recursive: true });
    writeFileSync(join(root, 'local', path), content);
  }
  // Its own programs are there in every case: they must never go out for another platform.
  for (const name of ['vibench-dispatcher', 'vibench']) writeFileSync(join(root, name), `${name} of the host`);
  return startTestServer({
    version: options.version ?? '1.3.0',
    update: { channel: options.channel ?? 'stable', check: false, url: 'https://app.vibench.dev/release.json' },
    devicesManifest: join(root, 'package/devices.json'),
    deviceBinariesDir: join(root, 'local'),
    deviceDownloadBase: BASE,
    dispatcherBinary: join(root, 'vibench-dispatcher'),
    cliBinary: join(root, 'vibench'),
  });
}

const DISPATCHER = '/dispatcher/download/';
const CLI = '/cli/download/';
const get = (url: string, method = 'GET') => fetch(url, { method, redirect: 'manual' });
const error = async (response: Response) => ((await response.json()) as { error: { code: string; message: string } }).error;

describe('GET /dispatcher/download/:platform, /cli/download/:platform', () => {
  it('本机有这个平台的文件：直接发，头和主机自己平台的一样齐全', async () => {
    const server = await host({
      channel: 'local',
      version: '1.3.0-local.202612230100',
      local: { 'linux-arm64/vibench-dispatcher': 'arm dispatcher', 'linux-arm64/vibench': 'arm cli' },
    });
    const dispatcher = await get(`${server.url}${DISPATCHER}linux-arm64`);
    expect(dispatcher.status).toBe(200);
    expect(await dispatcher.text()).toBe('arm dispatcher');
    expect(Object.fromEntries(dispatcher.headers)).toMatchObject({
      'x-vibench-sha256': sha256('arm dispatcher'),
      'x-vibench-version': '1.3.0-local.202612230100',
      'x-vibench-protocol': String(PROTOCOL_VERSION),
      'cache-control': 'no-store',
    });
    const cli = await get(`${server.url}${CLI}linux-arm64`);
    expect(await cli.text()).toBe('arm cli');
    expect(cli.headers.get('x-vibench-sha256')).toBe(sha256('arm cli'));
    expect(cli.headers.get('x-vibench-cli-version')).toBe('1.3.0-local.202612230100');
  });

  it('本机的文件优先于清单', async () => {
    const server = await host({ manifest: LISTED, local: { 'linux-x64/vibench-dispatcher': 'local' } });
    expect(await (await get(`${server.url}${DISPATCHER}linux-x64`)).text()).toBe('local');
    expect((await get(`${server.url}${CLI}linux-x64`)).status).toBe(302);
  });

  it.each(['GET', 'HEAD'])('稳定版、清单里有：%s 跳转到 Release 上的文件，版本和校验值由主机给', async (method) => {
    const server = await host({ manifest: LISTED });
    const dispatcher = await get(`${server.url}${DISPATCHER}linux-x64`, method);
    expect(dispatcher.status).toBe(302);
    expect(Object.fromEntries(dispatcher.headers)).toMatchObject({
      location: `${BASE}/v1.3.0/vibench-dispatcher-1.3.0-linux-x64`,
      'x-vibench-sha256': 'a'.repeat(64),
      'x-vibench-version': '1.3.0',
      'x-vibench-protocol': String(PROTOCOL_VERSION),
      'cache-control': 'no-store',
    });
    const cli = await get(`${server.url}${CLI}linux-x64`, method);
    expect(cli.status).toBe(302);
    expect(Object.fromEntries(cli.headers)).toMatchObject({
      location: `${BASE}/v1.3.0/vibench-cli-1.3.0-linux-x64`,
      'x-vibench-sha256': 'b'.repeat(64),
      'x-vibench-cli-version': '1.3.0',
    });
  });

  it('稳定版、清单里没有这个平台，或者没有清单：404，说明这个版本没有', async () => {
    for (const manifest of [LISTED, undefined]) {
      const server = await host({ manifest });
      for (const path of [DISPATCHER, CLI]) {
        const response = await get(`${server.url}${path}linux-arm64`);
        expect(response.status).toBe(404);
        expect(await error(response)).toMatchObject({
          code: 'device_binary_missing',
          message: expect.stringContaining('1.3.0'),
        });
      }
    }
  });

  it('本地构建的主机：GitHub 上没有它的文件，清单里有也不跳转', async () => {
    const server = await host({ channel: 'local', version: '1.3.0-local.202612230100', manifest: LISTED });
    const response = await get(`${server.url}${DISPATCHER}linux-x64`);
    expect(response.status).toBe(404);
    expect(await error(response)).toMatchObject({
      code: 'device_binary_missing',
      message: expect.stringContaining('本地构建'),
    });
  });

  it.each(['darwin-ia32', 'linux-ia32', 'windows-x64', '..%2Fvibench', '__proto__'])('名单外的平台 %s：404 platform_unsupported', async (platform) => {
    const server = await host({ manifest: LISTED });
    for (const path of [DISPATCHER, CLI]) {
      const response = await get(`${server.url}${path}${platform}`);
      expect(response.status).toBe(404);
      const { code, message } = await error(response);
      expect(code).toBe('platform_unsupported');
      for (const known of DEVICE_PLATFORMS) expect(message).toContain(known);
    }
  });

  it('主机自己的平台不受这些影响：发的还是它自己的两个程序', async () => {
    const server = await host({ manifest: LISTED, local: { 'darwin-arm64/vibench-dispatcher': 'not this one' } });
    expect(await (await get(`${server.url}${DISPATCHER}darwin-arm64`)).text()).toBe('vibench-dispatcher of the host');
    expect(await (await get(`${server.url}${CLI}darwin-arm64`)).text()).toBe('vibench of the host');
  });
});

describe('配置', () => {
  const env = { VIBENCH_AGENT_KEY: 'k' };

  it('默认从 GitHub Release 取，没有本机的设备程序；清单在包的根目录', () => {
    const config = loadConfig({ ...env, VIBENCH_RESOURCE_DIR: '/Users/me/.vibench/current/server' });
    expect(config.deviceDownloadBase).toBe('https://github.com/reorx/vibench/releases/download');
    expect(config.deviceBinariesDir).toBeUndefined();
    expect(config.devicesManifest).toBe('/Users/me/.vibench/current/devices.json');
    expect(loadConfig(env).devicesManifest).toBeUndefined();
  });

  it('两个变量可以换掉它们；下载地址只能是 HTTPS 或本机', () => {
    const config = loadConfig({ ...env, VIBENCH_DEVICE_BINARIES_DIR: '/opt/devices', VIBENCH_DEVICE_DOWNLOAD_BASE: 'http://127.0.0.1:9000/files/' });
    expect(config.deviceBinariesDir).toBe('/opt/devices');
    expect(config.deviceDownloadBase).toBe('http://127.0.0.1:9000/files');
    for (const base of ['http://example.com/files', 'ftp://127.0.0.1/', 'files'])
      expect(() => loadConfig({ ...env, VIBENCH_DEVICE_DOWNLOAD_BASE: base }), base).toThrow('VIBENCH_DEVICE_DOWNLOAD_BASE');
    expect(() => loadConfig({ ...env, VIBENCH_DEVICE_BINARIES_DIR: 'devices' })).toThrow('VIBENCH_DEVICE_BINARIES_DIR');
  });
});
