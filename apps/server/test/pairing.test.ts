import { createHash } from 'node:crypto';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from '@vibench/test-kit';
import { acquireOwner } from '../src/relay/state.ts';
import { callManagement } from '../src/relay/rpc.ts';
import { startTestServer, SECRET, type TestServer } from './support/harness.ts';
import {
  HOST_ID,
  OTHER_HOST_ID,
  UNREACHABLE_RELAY,
  hostPublicKey,
  joinedHost,
  offerOf,
  runCli,
  stateDir,
  tokenOf,
  writeRegistration,
} from './support/host.ts';
import { HOST_NAME, ORIGIN, PASSKEY, count, hostedServer, makeLink, registerDevice } from './support/passkeys.ts';
import { SoftAuthenticator } from './support/soft-authenticator.ts';
import { TunnelClient } from './support/tunnel-client.ts';

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

describe('配对链接的格式', () => {
  it('<web origin>/#offer=：canonical base64url 的 JSON 只有 format、relayUrl、hostId、hostPublicKey、token；库里只存哈希和主机快照', async () => {
    const dir = joinedHost();
    const server = await hostedServer({ relayStateDir: dir });
    const before = server.clock.now().getTime();
    const result = await server.api.post('/api/passkey-links');
    expect(result.status).toBe(200);
    expect(Object.keys(result.body).sort()).toEqual(['expiresAt', 'url']);
    const url = new URL(result.body.url);
    expect([url.origin, url.pathname, url.search, url.username, url.password]).toEqual([ORIGIN, '/', '', '', '']);
    const offer = offerOf(result.body.url);
    expect(Object.keys(offer)).toEqual(['format', 'relayUrl', 'hostId', 'hostPublicKey', 'token']);
    expect(offer).toMatchObject({
      format: 1,
      relayUrl: UNREACHABLE_RELAY,
      hostId: HOST_ID,
      hostPublicKey: hostPublicKey(dir),
    });
    const token = offer.token as string;
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(token, 'base64url')).toHaveLength(32);
    expect(Date.parse(result.body.expiresAt) - before).toBeGreaterThanOrEqual(15 * 60_000);
    expect(Date.parse(result.body.expiresAt) - before).toBeLessThan(15 * 60_000 + 5000);
    const rows = server.runtime.db.$client.prepare('SELECT * FROM passkey_links').all();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      tokenHash: sha256(token),
      hostId: HOST_ID,
      hostPublicKey: hostPublicKey(dir),
      usedAt: null,
      revokedAt: null,
    });
    expect(JSON.stringify(rows)).not.toContain(token);
  });

  it('有效 token 才返回主机自己报的名字和身份；无效 token 什么都不说', async () => {
    const dir = joinedHost();
    const server = await hostedServer({ relayStateDir: dir });
    const token = await makeLink(server);
    const device = new TunnelClient(server);
    const state = await device.json('POST', `${PASSKEY}/link`, { token });
    expect(state.status).toBe(200);
    expect(state.body).toEqual({
      expiresAt: expect.any(String),
      host: { id: HOST_ID, name: HOST_NAME, publicKey: hostPublicKey(dir) },
    });
    for (const bad of ['A'.repeat(43), token.slice(1), token + 'A', '']) {
      const refused = await device.json('POST', `${PASSKEY}/link`, { token: bad });
      expect(refused.status).toBe(404);
      expect(refused.body.error.code).toBe('passkey_link_invalid');
      expect(JSON.stringify(refused.body)).not.toContain(HOST_NAME);
    }
    expect(device.bound).toBe(0);
  });

  it('主机名缺省是系统主机名，去掉 .local', async () => {
    const { hostname } = await import('node:os');
    const { loadConfig } = await import('../src/config.ts');
    const config = loadConfig({ VIBENCH_DISPATCHER_SECRET: 'x' });
    expect(config.hostName).toBe(hostname().replace(/\.local$/, ''));
    expect(loadConfig({ VIBENCH_DISPATCHER_SECRET: 'x', VIBENCH_HOST_NAME: ' 书房 Mac ' }).hostName).toBe(' 书房 Mac ');
    expect(() => loadConfig({ VIBENCH_DISPATCHER_SECRET: 'x', VIBENCH_HOST_NAME: 'x'.repeat(61) })).toThrow();
  });
});

describe('能不能生成：HTTP、状态接口和命令行用同一个判断', () => {
  const cases: Array<[string, () => Partial<Parameters<typeof startTestServer>[0]>, number, string]> = [
    ['还没加入中转', () => ({ relayStateDir: stateDir() }), 409, 'relay_unjoined'],
    [
      '资格被撤销',
      () => ({ relayStateDir: joinedHost({ membership: 'revoked', lastError: 'host_revoked' }) }),
      409,
      'relay_revoked',
    ],
    ['中转开关关着', () => ({ relayStateDir: joinedHost({ enabled: false }) }), 409, 'relay_disabled'],
    ['没有 web origin', () => ({ webOrigin: undefined }), 503, 'web_origin_missing'],
    ['主机身份文件坏了', () => ({ relayStateDir: brokenIdentity() }), 503, 'host_identity_unavailable'],
    ['注册文件坏了（不当作没加入）', () => ({ relayStateDir: brokenRegistration() }), 503, 'host_identity_unavailable'],
  ];
  it.each(cases)('%s：生成被拒，不写库；状态接口报同一原因', async (_name, overrides, status, code) => {
    const server = await hostedServer(overrides());
    const result = await server.api.post('/api/passkey-links');
    expect(result.status).toBe(status);
    expect(result.body.error.code).toBe(code);
    expect(count(server, 'passkey_links')).toBe(0);
    const relay = await server.api.get('/api/relay/status');
    expect(relay.status).toBe(200);
    expect(relay.body.pairing).toEqual({ available: false, reason: code });
  });

  it('控制连接暂时连不上不算资格问题：仍是 joined，可以生成', async () => {
    const server = await hostedServer();
    const relay = await server.api.get('/api/relay/status');
    expect(relay.body).toEqual({
      host: { id: HOST_ID, name: HOST_NAME },
      direct: null,
      membership: 'joined',
      enabled: true,
      connection: expect.stringMatching(/^(connecting|error)$/),
      pairing: { available: true, reason: null },
    });
    expect((await server.api.post('/api/passkey-links')).status).toBe(200);
  });

  it('状态接口要登录，字段固定，不含凭据、密钥和 token', async () => {
    const dir = joinedHost();
    const server = await hostedServer({ relayStateDir: dir });
    expect((await server.anonymous().get('/api/relay/status')).status).toBe(401);
    const token = await makeLink(server);
    const relay = await server.api.get('/api/relay/status');
    expect(Object.keys(relay.body).sort()).toEqual(['connection', 'direct', 'enabled', 'host', 'membership', 'pairing']);
    expect(Object.keys(relay.body.host).sort()).toEqual(['id', 'name']);
    const text = JSON.stringify(relay.body);
    for (const secret of ['rc_', hostPublicKey(dir), token, 'privateKey']) expect(text).not.toContain(secret);
  });

  it('设备通道里的通行密钥登录也能生成链接、读主机状态', async () => {
    const server = await hostedServer();
    const { device } = await registerDevice(server);
    const result = await device.json('POST', '/api/passkey-links');
    expect(result.status).toBe(200);
    expect(offerOf(result.body.url)).toMatchObject({ hostId: HOST_ID });
    expect((await device.json('GET', '/api/relay/status')).body).toMatchObject({ host: { id: HOST_ID, name: HOST_NAME }, pairing: { available: true } });
  });

  it('没有中转状态目录（只在内存里的 Server）当作未加入', async () => {
    const server = await startTestServer({ webOrigin: ORIGIN });
    expect((await server.api.get('/api/relay/status')).body).toMatchObject({
      host: { id: null },
      membership: 'unjoined',
      pairing: { available: false, reason: 'relay_unjoined' },
    });
  });
});

describe('主机身份变了，旧链接作废', () => {
  it.each([
    ['重新加入后主机 ID 变了', (dir: string) => writeRegistration(dir, { hostId: OTHER_HOST_ID })],
    [
      'Noise 密钥换了',
      (dir: string) => {
        rmSync(join(dir, 'noise-key.json'));
        rmSync(join(dir, 'noise-identity-established'));
      },
    ],
  ])('%s：兑换、取选项、注册都是 410 passkey_link_revoked，不建通行密钥', async (_name, change) => {
    const dir = joinedHost();
    const dbPath = join(stateDir(), 'db.sqlite');
    const first = await hostedServer({ relayStateDir: dir, dbPath });
    const token = await makeLink(first);
    const options = await new TunnelClient(first).json('POST', `${PASSKEY}/register/options`, { token });
    expect(options.status).toBe(200);
    await first.close();
    change(dir);
    const server = await hostedServer({ relayStateDir: dir, dbPath });
    const device = new TunnelClient(server);
    const response = new SoftAuthenticator().register(options.body);
    for (const [path, body] of [
      ['link', { token }],
      ['register/options', { token }],
      ['register', { token, name: 'phone', response }],
    ] as const) {
      const result = await device.json('POST', `${PASSKEY}/${path}`, body);
      expect(result.status).toBe(410);
      expect(result.body.error.code).toBe('passkey_link_revoked');
    }
    expect(count(server, 'passkeys')).toBe(0);
  });

  it('生成后中转开关被关：兑换和注册报同一个资格错误', async () => {
    const dir = joinedHost();
    const server = await hostedServer({ relayStateDir: dir });
    const token = await makeLink(server);
    await callManagement(dir, { command: 'off' });
    const result = await new TunnelClient(server).json('POST', `${PASSKEY}/link`, { token });
    expect(result.status).toBe(409);
    expect(result.body.error.code).toBe('relay_disabled');
  });
});

describe('命令行 relay pair-link', () => {
  function env(dir: string, dbPath: string, extra: Record<string, string> = {}) {
    return {
      VIBENCH_RELAY_STATE_DIR: dir,
      VIBENCH_DB_PATH: dbPath,
      VIBENCH_DISPATCHER_SECRET: SECRET,
      VIBENCH_WEB_ORIGIN: ORIGIN,
      VIBENCH_HOST_NAME: HOST_NAME,
      ...extra,
    };
  }

  async function running(): Promise<{ server: TestServer; dir: string; dbPath: string }> {
    const dir = joinedHost();
    const dbPath = join(stateDir(), 'db.sqlite');
    return { server: await hostedServer({ relayStateDir: dir, dbPath }), dir, dbPath };
  }

  it('Server 运行时经它的 owner socket 生成，旧链接作废；只需要状态目录', async () => {
    const { server, dir } = await running();
    await makeLink(server);
    const result = await runCli('relay.ts', ['pair-link'], { VIBENCH_RELAY_STATE_DIR: dir });
    expect(result.code, result.stderr).toBe(0);
    const url = result.stdout.split('\n').find((line) => line.startsWith(`${ORIGIN}/#offer=`))!;
    expect(offerOf(url)).toMatchObject({ hostId: HOST_ID, hostPublicKey: hostPublicKey(dir) });
    const rows = server.runtime.db.$client.prepare('SELECT * FROM passkey_links ORDER BY createdAt, rowid').all();
    expect(rows).toHaveLength(2);
    expect(rows[0]!.revokedAt).not.toBeNull();
    expect(rows[1]).toMatchObject({ tokenHash: sha256(tokenOf(url)), revokedAt: null });
    expect(result.stderr).not.toContain(tokenOf(url));
  });

  it('Server 停着时拿 owner 锁和数据库自己做；锁被占且 socket 不在就报错，不写库', async () => {
    const { server, dir, dbPath } = await running();
    await server.close();
    const offline = await runCli('relay.ts', ['pair-link'], env(dir, dbPath));
    expect(offline.code, offline.stderr).toBe(0);
    expect(offerOf(offline.stdout.split('\n').find((line) => line.startsWith(ORIGIN))!)).toMatchObject({
      hostId: HOST_ID,
    });
    const lock = acquireOwner(dir);
    try {
      const busy = await runCli('relay.ts', ['pair-link'], env(dir, dbPath));
      expect(busy.code).toBe(1);
      expect(busy.stderr).toContain('state_busy');
    } finally {
      lock.close();
    }
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(dbPath);
    expect(db.prepare('SELECT COUNT(*) AS n FROM passkey_links').get()?.n).toBe(1);
    db.close();
  });

  it('不能用命令行绕过资格：未加入、被撤销、关着都失败，说明原因', async () => {
    // The three hosts are independent: their command lines run side by side (each start takes about half a second).
    const cases = [
      [undefined, 'relay_unjoined'],
      [{ membership: 'revoked' as const, lastError: 'host_revoked' as const }, 'relay_revoked'],
      [{ enabled: false }, 'relay_disabled'],
    ] as const;
    await Promise.all(cases.map(async ([registration, code]) => {
      const dir = registration ? joinedHost(registration) : stateDir();
      const dbPath = join(stateDir(), 'db.sqlite');
      const server = await hostedServer({ relayStateDir: dir, dbPath });
      const online = await runCli('relay.ts', ['pair-link'], { VIBENCH_RELAY_STATE_DIR: dir });
      expect(online.code, code).toBe(1);
      expect(online.stderr).toContain(code);
      await server.close();
      const offline = await runCli('relay.ts', ['pair-link'], env(dir, dbPath));
      expect(offline.code, code).toBe(1);
      expect(offline.stderr).toContain(code);
    }));
  });

  it('passkey-link 是同一个命令的别名，输出新格式', async () => {
    const { dir } = await running();
    const result = await runCli('passkey-link.ts', [], {
      VIBENCH_RELAY_STATE_DIR: dir,
      VIBENCH_DISPATCHER_SECRET: SECRET,
    });
    expect(result.code, result.stderr).toBe(0);
    expect(result.stdout).toContain(`${ORIGIN}/#offer=`);
  });
});

/** A relay state directory whose Noise key cannot be used: the connector reports configuration_error. */
function brokenIdentity(): string {
  const dir = joinedHost();
  writeFileSync(join(dir, 'noise-key.json'), '{"schema":1}', { mode: 0o600 });
  return dir;
}

/** A registration file that does not parse: the host's state is unknown, not "never joined". */
function brokenRegistration(): string {
  const dir = stateDir();
  writeFileSync(join(dir, 'registration.json'), '{"schema":1,"hostId":"x"}', { mode: 0o600 });
  return dir;
}
