import { expect, it } from 'bun:test';
import { openSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  aeStatus,
  fullDiskAccessStatus,
  holderPath,
  localNetwork,
  request,
  parseInput,
  lifetime,
  privateRouter,
  preflight,
} from '../src/permissions/probe.ts';
import { permissionId } from '@vibench/protocol';
import { Probes } from '../src/permissions/children.ts';

it('detects Full Disk Access without a per-user TCC database on macOS 27', () => {
  const systemDb = '/Library/Application Support/com.apple.TCC/TCC.db';
  for (const error of [null, 'EPERM', 'EACCES', 'ENOENT']) {
    const status = fullDiskAccessStatus((path, flags) => {
      const code = path === systemDb ? error : 'ENOENT';
      if (code) throw Object.assign(new Error(code), { code });
      return openSync('/dev/null', flags);
    });
    expect(status).toBe(error ? 'not_determined' : 'granted');
  }
});

it('preflight never prompts on denial or a forced settings request', () => {
  for (const id of permissionId.options) {
    expect(preflight({ id, mode: 'settings' }, 'not_determined')).toBe('settings_opened');
    expect(preflight({ id }, 'denied')).toBe('settings_opened');
    expect(preflight({ id }, 'granted')).toBe(id === 'screen_recording' ? 'prompted' : 'already_granted');
  }
  expect(preflight({ id: 'automation_finder' }, 'unknown')).toBe('settings_opened');
  expect(preflight({ id: 'automation_system_events' }, 'not_determined')).toBe('prompted');
  expect(preflight({ id: 'full_disk_access' }, 'not_determined')).toBe('settings_opened');
});
it('a local network file that cannot be read is unknown', () => {
  for (const code of ['ENOENT', 'EACCES']) {
    const status = localNetwork('dev.vibench.host', () => {
      throw Object.assign(new Error(code), { code });
    });
    expect(status).toBe('unknown');
  }
});
it('a local network request connects only when there is an answer left to give', async () => {
  const settings =
    'open x-apple.systempreferences:com.apple.settings.PrivacySecurity.extension?Privacy_LocalNetwork';
  const connected = ['emit prompted', 'connect 192.168.1.1'];
  for (const { state, router = '192.168.1.1', mode, outcome, did } of [
    { state: 'granted', outcome: 'already_granted', did: [] },
    { state: 'denied', outcome: 'settings_opened', did: [settings] },
    { state: 'not_determined', outcome: undefined, did: connected },
    { state: 'not_determined', router: null, outcome: 'unavailable', did: [] },
    { state: 'not_determined', mode: 'settings', outcome: 'settings_opened', did: [settings] },
    // Nothing is known about the app: the connection still brings the prompt up.
    { state: 'unknown', outcome: undefined, did: connected },
    { state: 'unknown', router: null, outcome: 'unavailable', did: [] },
  ] as const) {
    const calls: string[] = [];
    const answer = await request({ id: 'local_network', mode }, false, {} as never, {
      holder: () => ({ path: '/Vibench.app', name: 'Vibench', bundleId: 'dev.vibench.host' }),
      localNetwork: (bundleId) => (bundleId === 'dev.vibench.host' ? state : 'unknown'),
      gateway: () => router,
      open: (...args) => void calls.push(['open', ...args].join(' ')),
      emit: (outcome) => void calls.push('emit ' + outcome),
      connect: (host) => void calls.push('connect ' + host),
    });
    expect({ state, router, mode, answer, calls }).toEqual({ state, router, mode, answer: outcome, calls: [...did] });
  }
});
it('only private IPv4 gateways can be contacted', () => {
  let seed = 66042;
  for (let i = 0; i < 1024; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const ip = [seed >>> 24, (seed >>> 16) & 255, (seed >>> 8) & 255, seed & 255].join('.');
    expect(privateRouter(ip)).toBe(seed >>> 24 === 10 || seed >>> 20 === 0xac1 || seed >>> 16 === 0xc0a8);
  }
  for (const ip of ['172.16.0.1', '172.31.255.254', '192.168.0.1']) expect(privateRouter(ip)).toBe(true);
  for (const ip of ['10.1.1.999', '172.32.0.1', '127.0.0.1', 'localhost']) expect(privateRouter(ip)).toBe(false);
});
it('AE and holder attribution', () => {
  expect([0, -1743, -1744, -600].map(aeStatus)).toEqual(['granted', 'denied', 'not_determined', 'unknown']);
  for (const app of ['Terminal', 'Vibench'])
    expect(holderPath(['/bin/probe', '/' + app + '.app/Contents/MacOS/' + app, '/bin/parent'])).toBe(
      '/' + app + '.app',
    );
  expect(holderPath(['/bin/probe', '/bin/vibench'])).toBe('/bin/vibench');
});
it('strict stdin and locked requests', async () => {
  for (const data of ['{', '{"op":"ask"}', '{"op":"check","extra":true}', '{"op":"check"}'.padEnd(4097)])
    expect(parseInput(Buffer.from(data))).toBeNull();
  expect(await request({ id: 'developer_tools' }, true)).toBe('screen_locked');
});
it('child and dispatcher have independent deadlines', () => {
  const times: number[] = [];
  lifetime(true, (ms) => times.push(ms));
  lifetime(false, (ms) => times.push(ms));
  expect(times).toEqual([120000, 125000]);
});
it('only one child per permission; first line arrives before exit', async () => {
  const probes = new Probes([
    process.execPath,
    '-e',
    'console.log(JSON.stringify({outcome:"prompted"}));setInterval(()=>{},10000)',
  ]);
  const one = probes.request({ id: 'accessibility' });
  expect(await probes.request({ id: 'accessibility' })).toEqual({ outcome: 'prompted' });
  expect(await one).toEqual({ outcome: 'prompted' });
  expect(probes.size).toBe(1);
  await probes.stop();
  expect(probes.size).toBe(0);
});
it('crash, bad JSON and timeout degrade to unknown', async () => {
  for (const script of ['process.exit(1)', 'console.log("bad")', 'setInterval(()=>{},10000)']) {
    const probes = new Probes(
      [process.execPath, '-e', script],
      script.startsWith('set')
        ? (cb) => {
            cb();
            return () => {};
          }
        : undefined,
    );
    expect((await probes.check()).items.map((i) => i.status)).toEqual(Array(7).fill('unknown'));
    await probes.stop();
  }
});
it('fake speaks the check contract', async () => {
  const p = new Probes([resolve('test/support/fake-permission-probe.ts')]);
  expect((await p.check()).holder.name).toBe('Test Terminal');
  await p.stop();
});
