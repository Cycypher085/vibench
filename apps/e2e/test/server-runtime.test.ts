// The Server of the checks runs on Bun, like the product (src/server.ts), and the test-only hooks
// (src/hosted/*-hook.ts) still take effect there. A hook that Bun does not load fails silently: the
// Server just keeps its real versions and timings, so each is observed here by what it changes.
// No Dispatcher, relay, Agent or Web.
import { execFile, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { API_VERSION, API_VERSION_HEADER, TUNNEL_VERSION, TUNNEL_VERSION_HEADER } from '@vibench/connection/version';
import { E2E_DIR, Run, childEnv } from '../src/run.ts';
import { type ServerHandle, startServer } from '../src/server.ts';
import { serverHooks } from '../src/tunnel/harness.ts';

const SERVER_SRC = resolve(E2E_DIR, '..', 'server', 'src');
const CONNECTION_VERSION = resolve(E2E_DIR, '..', '..', 'packages', 'connection', 'src', 'version.ts');

/** The Bun that mise.toml pins. */
function bun(): string {
  return spawnSync('mise', ['which', 'bun'], { cwd: E2E_DIR, encoding: 'utf8' }).stdout.trim();
}

/** Prints what each rewritten module holds once it is loaded, and sends one Web Push. */
const PROBE = `
const [src, version] = process.argv.slice(-2);
const { API_VERSION } = await import(version);
const { loadConfig } = await import(src + '/config.ts');
const { PASSKEY_VERIFICATION_WINDOW_MS } = await import(src + '/auth/service.ts');
const { DATA_LIMITS } = await import(src + '/relay/data.ts');
const { DIRECT_LIMITS } = await import(src + '/relay/direct.ts');
const { webPushSender } = await import(src + '/domain/push.ts');
const config = loadConfig({ VIBENCH_DISPATCHER_SECRET: 'probe-secret' });
const pushed = await webPushSender({ endpoint: 'https://push.invalid/x', keys: { p256dh: 'k', auth: 'a' } }, 'payload', {
  TTL: 7, vapidDetails: { subject: 'mailto:e2e@vibench.test', publicKey: 'pk', privateKey: 'sk' },
});
console.log(JSON.stringify({
  bun: process.versions.bun !== undefined,
  apiVersion: API_VERSION,
  loginTtlMs: config.loginTtlMs,
  passkeyLoginTtlMs: config.passkeyLoginTtlMs,
  streamPingMs: config.streamPingMs,
  verifyWindowMs: PASSKEY_VERIFICATION_WINDOW_MS,
  lingerMs: DATA_LIMITS.lingerMs,
  directAnonymousMs: DIRECT_LIMITS.anonymousMs,
  pushed: pushed.statusCode,
}));
`;

describe('Server 的测试钩子在 Bun 里生效', () => {
  it('每个改写源码的钩子都改到了它的模块，同一个模块的两个钩子叠加', async () => {
    const received: { payload: string }[] = [];
    const sink = createServer((request, response) => {
      let body = '';
      request.on('data', (chunk) => (body += chunk));
      request.on('end', () => {
        received.push(JSON.parse(body) as { payload: string });
        response.end(JSON.stringify({ status: 201 }));
      });
    });
    await new Promise<void>((done) => sink.listen(0, '127.0.0.1', done));
    try {
      const hooks = serverHooks({
        apiVersion: API_VERSION + 1,
        loginTtlMs: 90_000,
        verifyWindowMs: 1234,
        recheckMs: 250,
        lingerMs: 321,
        directAnonymousMs: 456,
        push: { sink: `http://127.0.0.1:${(sink.address() as AddressInfo).port}/` },
      });
      const { stdout } = await promisify(execFile)(bun(), ['-e', PROBE, '--', SERVER_SRC, CONNECTION_VERSION], {
        env: childEnv({ NO_PROXY: '127.0.0.1', ...hooks }),
      });
      expect(JSON.parse(stdout.trim())).toEqual({
        bun: true,
        apiVersion: API_VERSION + 1,
        loginTtlMs: 90_000,
        passkeyLoginTtlMs: 90_000,
        streamPingMs: 250,
        verifyWindowMs: 1234,
        lingerMs: 321,
        directAnonymousMs: 456,
        pushed: 201,
      });
      expect(received.map((push) => push.payload)).toEqual(['payload']);
    } finally {
      sink.close();
    }
  });
});

describe('检查起的 Server', () => {
  let run: Run;
  let server: ServerHandle;
  let requestLog: string;
  beforeAll(async () => {
    run = new Run({ prefix: 'vibench-rt-', logsIn: join(E2E_DIR, 'tmp', 'server-runtime') });
    requestLog = join(run.logDir, 'host-requests.jsonl');
    server = await startServer(run, 'e2e', undefined, serverHooks({ apiVersion: API_VERSION + 1, requestLog }));
  });
  afterAll(async () => {
    if (!run) return;
    const cleanup = await run.stopAll();
    run.remove();
    expect(cleanup.remaining).toEqual([]);
  });

  it('是一个 Bun 进程', () => {
    const command = spawnSync('ps', ['-o', 'command=', '-p', String(server.child.pid)], {
      encoding: 'utf8',
    }).stdout.trim();
    expect(command).toMatch(/\/bun \S*apps\/server\/src\/main\.ts$/);
  });

  it('带着钩子：报告另一个 API 版本，记下收到的请求', async () => {
    const response = await fetch(`${server.url}/api/auth/login`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        [API_VERSION_HEADER]: String(API_VERSION + 1),
        [TUNNEL_VERSION_HEADER]: String(TUNNEL_VERSION),
      },
      body: JSON.stringify({ username: server.username, password: server.password }),
    });
    expect(response.status).toBe(200);
    expect(response.headers.get(API_VERSION_HEADER)).toBe(String(API_VERSION + 1));
    expect(readFileSync(requestLog, 'utf8')).toContain('"path":"/api/auth/login"');
  });
});
