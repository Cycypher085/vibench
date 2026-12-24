// Which program the dispatcher fetches for itself and what of the answer it believes (download.ts). How the
// download goes on (redirects, limits) is packages/protocol/test/device-download.test.ts.
import { afterEach, expect, it } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { downloadBinary } from '../src/download.ts';
import { selfUpdate } from '../src/self-update.ts';

const servers: ReturnType<typeof Bun.serve>[] = [];
const dirs: string[] = [];
afterEach(() => {
  for (const server of servers.splice(0)) server.stop(true);
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const PROGRAM = 'the linux dispatcher';
const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

function serve(answer: (path: string) => Response): { url: string; asked: string[] } {
  const asked: string[] = [];
  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    fetch(request) {
      const { pathname } = new URL(request.url);
      asked.push(pathname);
      return answer(pathname);
    },
  });
  servers.push(server);
  return { url: `http://127.0.0.1:${server.port}`, asked };
}

const headers = { 'X-Vibench-Protocol': '8', 'X-Vibench-Version': '1.3.0', 'X-Vibench-Sha256': sha256(PROGRAM) };

it.each([
  ['darwin', 'arm64', 'darwin-arm64'],
  ['darwin', 'x64', 'darwin-x64'],
  ['linux', 'x64', 'linux-x64'],
  ['linux', 'arm64', 'linux-arm64'],
])('%s %s asks for /dispatcher/download/%s', async (platform, arch, name) => {
  const host = serve(() => new Response(PROGRAM, { headers }));
  const { bytes, version } = await downloadBinary(`${host.url.replace('http', 'ws')}/dispatcher/ws`, 8, { platform, arch });
  expect(bytes.toString()).toBe(PROGRAM);
  expect(version).toBe('1.3.0');
  expect(host.asked).toEqual([`/dispatcher/download/${name}`]);
});

it.each([['darwin', 'ia32'], ['linux', 'riscv64'], ['win32', 'x64']])('%s %s: nothing is asked for', async (platform, arch) => {
  const host = serve(() => new Response(PROGRAM, { headers }));
  await expect(downloadBinary(host.url, 8, { platform, arch })).rejects.toThrow(`no Dispatcher for ${platform}-${arch}`);
  expect(host.asked).toEqual([]);
});

it('a published program: version and checksum are the ones the server gave with its redirect', async () => {
  const published = serve(() => new Response(PROGRAM, { headers: { 'X-Vibench-Protocol': '7', 'X-Vibench-Version': '9.9.9', 'X-Vibench-Sha256': 'x' } }));
  const host = serve(() => new Response(null, { status: 302, headers: { ...headers, Location: `${published.url}/v1.3.0/file` } }));
  const { bytes, version } = await downloadBinary(host.url, 8, { platform: 'linux', arch: 'x64' });
  expect(bytes.toString()).toBe(PROGRAM);
  expect(version).toBe('1.3.0');
  expect(published.asked).toEqual(['/v1.3.0/file']);
});

it('a published program that is not the one the server vouches for, even with a checksum of its own: the installed one stays', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'vibench-download-'));
  dirs.push(dir);
  const executable = join(dir, 'vibench-dispatcher');
  writeFileSync(executable, 'installed');
  const published = serve(() => new Response('another program', { headers: { 'X-Vibench-Sha256': sha256('another program') } }));
  const host = serve(() => new Response(null, { status: 302, headers: { ...headers, Location: published.url } }));
  const update = selfUpdate({ serverUrl: host.url, reason: 'server speaks protocol version 8', executable, stateDir: join(dir, 'state') });
  await expect(update).rejects.toThrow('checksum mismatch');
  expect(readFileSync(executable, 'utf8')).toBe('installed');
  expect(readdirSync(dir).sort()).toEqual(['state', 'vibench-dispatcher']);
});
