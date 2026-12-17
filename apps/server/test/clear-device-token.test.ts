import { mkdirSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from '@vibench/test-kit';
import { openDatabase } from '../src/db/client.ts';
import { callManagement } from '../src/relay/rpc.ts';
import { acquireOwner } from '../src/relay/state.ts';
import { FakeDispatcher } from './support/fake-dispatcher.ts';
import { SECRET, createProject, startTestServer, removeAfter } from './support/harness.ts';
import { runCli } from './support/host.ts';

// The way back from the live switch (kb/plans/2026-11-13-release-install/live-switch.md, S5): adopting live's device gave its row
// a token, and from then on the shared secret of the old form is refused for it (allowDevice). Going back clears that
// token with the stopped package's db-tools, so the old form connects as the same device again and everything written
// since the switch stays. Only with the Server stopped: the command holds the owner lock a running Server holds.

const machine = { name: 'Host Mac', version: '0.18.0', os: 'darwin', arch: 'arm64' };

/** An installed home: the database in data/vibench.sqlite, the Server's relay state (its owner lock) in relay/. */
function installedHome() {
  const home = mkdtempSync(join(tmpdir(), 'vibench-clear-token-'));
  removeAfter(home);
  mkdirSync(join(home, 'data'));
  return { home, dbPath: join(home, 'data', 'vibench.sqlite'), relay: join(home, 'relay') };
}

function devicesIn(dbPath: string): Record<string, unknown>[] {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    return db.prepare('SELECT * FROM devices ORDER BY id').all();
  } finally {
    db.close();
  }
}

function errorOf(result: { stderr: string }): Record<string, unknown> {
  return JSON.parse(result.stderr.trim().split('\n').at(-1)!);
}

describe('db-tools clear-device-token', () => {
  it('领养过的设备：Server 在运行时拒绝；停了之后只清令牌，再起来共享密钥又能以同一设备连上', async () => {
    const { dbPath, relay } = installedHome();
    const server = await startTestServer({ dbPath, relayStateDir: relay });
    await server.connectDispatcher();
    const project = await createProject(server);
    const [device] = (await server.api.get('/api/devices')).body.devices;
    const { code } = (await callManagement(relay, { command: 'pair_code', adoptDeviceId: device.id })) as any;
    const adopted = await fetch(`${server.url}/dispatcher/pair`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code, ...machine }),
    });
    expect(adopted.status).toBe(200);
    const shared = await FakeDispatcher.open({ url: server.wsUrl, secret: SECRET });
    shared.sendHello({ dispatcher: { ...machine, id: device.id } });
    expect((await shared.waitForClose()).code).toBe(4401);

    const running = await runCli('db-tools.ts', ['clear-device-token', dbPath, device.id], {});
    expect(running.code).toBe(1);
    expect(running.stdout).toBe('');
    expect(errorOf(running)).toMatchObject({ error: 'server_running' });

    await server.close();
    const [before] = devicesIn(dbPath);
    expect(before).toMatchObject({ id: device.id, tokenHash: expect.any(String), removedAt: null });

    const cleared = await runCli('db-tools.ts', ['clear-device-token', dbPath, device.id], {});
    expect(cleared.code, cleared.stderr).toBe(0);
    expect(JSON.parse(cleared.stdout)).toEqual({ deviceId: device.id, changed: 1 });
    expect(devicesIn(dbPath)).toEqual([{ ...before, tokenHash: null }]);

    const again = await startTestServer({ dbPath, relayStateDir: relay });
    await again.connectDispatcher({ hello: { dispatcher: { ...machine, id: device.id } } });
    expect((await again.api.get('/api/devices')).body.devices).toMatchObject([{ id: device.id, online: true }]);
    expect((await again.api.get(`/api/projects/${project.id}`)).body.project.deviceId).toBe(device.id);
  });

  it('设备不存在、令牌本来就空、找不到 owner 锁、少参数：退出码非零，各有原因，库不动、不建锁', async () => {
    const { dbPath, relay } = installedHome();
    const db = openDatabase(dbPath, { logger: { info() {}, warn() {}, error() {} }, backup: false });
    db.$client.exec(
      "INSERT INTO devices (id, name, version, os, arch, createdAt) VALUES ('dsp_shared', 'Mac', '0.18.0', 'darwin', 'arm64', '2026-11-14T00:00:00Z')",
    );
    db.$client.close();
    acquireOwner(relay).close();
    const elsewhere = mkdtempSync(join(tmpdir(), 'vibench-clear-token-'));
    removeAfter(elsewhere);
    const before = devicesIn(dbPath);

    // The two that take the owner lock run one after the other: together, the second finds it held (busy_timeout 0)
    // and fails with server_running.
    const missing = await runCli('db-tools.ts', ['clear-device-token', dbPath, 'dsp_nobody'], {});
    const empty = await runCli('db-tools.ts', ['clear-device-token', dbPath, 'dsp_shared'], {});
    const [noLock, usage] = await Promise.all([
      runCli('db-tools.ts', ['clear-device-token', dbPath, 'dsp_shared', '--state-dir', elsewhere], {}),
      runCli('db-tools.ts', ['clear-device-token', dbPath], {}),
    ]);
    for (const result of [missing, empty, noLock, usage]) {
      expect(result.code).toBe(1);
      expect(result.stdout).toBe('');
    }
    expect(errorOf(missing)).toMatchObject({
      error: 'device_not_found',
      message: expect.stringContaining('dsp_nobody'),
    });
    expect(errorOf(empty)).toMatchObject({ error: 'no_token', message: expect.stringContaining('dsp_shared') });
    expect(errorOf(noLock)).toMatchObject({ error: 'no_owner_lock', message: expect.stringContaining(elsewhere) });
    expect(errorOf(usage)).toMatchObject({ error: 'usage' });
    expect(devicesIn(dbPath)).toEqual(before);
    expect(readdirSync(elsewhere)).toEqual([]);
  });
});
