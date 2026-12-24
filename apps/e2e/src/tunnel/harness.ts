// The transport checks without Dispatcher or Agent: the real relay and the real Server as child
// processes, joined through a recording proxy, with their own state on random loopback ports.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { type Child, E2E_DIR, Run, childEnv } from '../run.ts';
import { type ServerHandle, freePort, killServer, relaunchServer, serverBun, startServer } from '../server.ts';
import { API_VERSION, API_VERSION_HEADER, TUNNEL_VERSION, TUNNEL_VERSION_HEADER } from '@vibench/connection/version';
import { waitFor } from '../wait.ts';
import { RecordingProxy } from './proxy.ts';
import { TestDevice, type VersionInfo } from './device.ts';
import type { HostRequest } from '../hosted/request-log-hook.ts';

const RELAY_DIR = resolve(E2E_DIR, '..', 'relay');
const SERVER_DIR = resolve(E2E_DIR, '..', 'server');
/** The hosted Web origin the Server is configured with by default; the soft authenticator signs for it. */
export const WEB_ORIGIN = 'https://app.vibench.dev';
export const RP_ID = 'app.vibench.dev';
const VERSION_HOOK = join(E2E_DIR, 'src', 'hosted', 'version-hook.ts');
const LOGIN_TTL_HOOK = join(E2E_DIR, 'src', 'hosted', 'login-ttl-hook.ts');
const VERIFY_WINDOW_HOOK = join(E2E_DIR, 'src', 'hosted', 'verify-window-hook.ts');
const TIMING_HOOK = join(E2E_DIR, 'src', 'hosted', 'server-timing-hook.ts');
const PUSH_HOOK = join(E2E_DIR, 'src', 'hosted', 'push-hook.ts');
const RELAY_LIMITS_HOOK = join(E2E_DIR, 'src', 'hosted', 'relay-limits-hook.ts');
const REQUEST_LOG_HOOK = join(E2E_DIR, 'src', 'hosted', 'request-log-hook.ts');
const HOOK_ENV = [
  'BUN_OPTIONS',
  'VIBENCH_E2E_API_VERSION',
  'VIBENCH_E2E_LOGIN_TTL_MS',
  'VIBENCH_E2E_VERIFY_WINDOW_MS',
  'VIBENCH_E2E_RECHECK_MS',
  'VIBENCH_E2E_LINGER_MS',
  'VIBENCH_E2E_DIRECT_ANONYMOUS_MS',
  'VIBENCH_E2E_PUSH_SINK',
  'VIBENCH_E2E_PUSH_RETRY_MS',
  'VIBENCH_E2E_REQUEST_LOG',
];

/** Where the Server's Web Push goes instead of a push service (src/hosted/push-hook.ts, push-sink.ts). */
export interface PushHook {
  sink: string;
  /** The one retry after a failed push waits this long instead of 30 seconds. */
  retryMs?: number;
}

/** Server environment that makes it report another API version (src/hosted/version-hook.ts); none for its own. */
export function hostVersionEnv(apiVersion?: number): Record<string, string> {
  return serverHooks({ apiVersion });
}

/**
 * The test-only load hooks of a Server process: another API version (src/hosted/version-hook.ts),
 * logins that last milliseconds (src/hosted/login-ttl-hook.ts), a user verification that counts for
 * milliseconds (src/hosted/verify-window-hook.ts), open streams pinged and their logins checked again, and
 * channels left open after a logout closed, sooner (src/hosted/server-timing-hook.ts), Web Push to a
 * check's sink (src/hosted/push-hook.ts),
 * a record of every request that reaches it (src/hosted/request-log-hook.ts, written to `requestLog`).
 * Nothing when none is asked for.
 */
export function serverHooks({
  apiVersion,
  loginTtlMs,
  verifyWindowMs,
  recheckMs,
  lingerMs,
  directAnonymousMs,
  push,
  requestLog,
}: {
  apiVersion?: number;
  loginTtlMs?: number;
  verifyWindowMs?: number;
  recheckMs?: number;
  lingerMs?: number;
  directAnonymousMs?: number;
  push?: PushHook;
  requestLog?: string;
}): Record<string, string> {
  const imports = [
    ...(apiVersion ? [VERSION_HOOK] : []),
    ...(loginTtlMs ? [LOGIN_TTL_HOOK] : []),
    ...(verifyWindowMs ? [VERIFY_WINDOW_HOOK] : []),
    ...(recheckMs || lingerMs || directAnonymousMs ? [TIMING_HOOK] : []),
    ...(push ? [PUSH_HOOK] : []),
    ...(requestLog ? [REQUEST_LOG_HOOK] : []),
  ];
  return {
    ...(imports.length ? { BUN_OPTIONS: imports.map((hook) => `--preload=${hook}`).join(' ') } : {}),
    ...(apiVersion ? { VIBENCH_E2E_API_VERSION: String(apiVersion) } : {}),
    ...(loginTtlMs ? { VIBENCH_E2E_LOGIN_TTL_MS: String(loginTtlMs) } : {}),
    ...(verifyWindowMs ? { VIBENCH_E2E_VERIFY_WINDOW_MS: String(verifyWindowMs) } : {}),
    ...(recheckMs ? { VIBENCH_E2E_RECHECK_MS: String(recheckMs) } : {}),
    ...(lingerMs ? { VIBENCH_E2E_LINGER_MS: String(lingerMs) } : {}),
    ...(directAnonymousMs ? { VIBENCH_E2E_DIRECT_ANONYMOUS_MS: String(directAnonymousMs) } : {}),
    ...(push ? { VIBENCH_E2E_PUSH_SINK: push.sink } : {}),
    ...(push?.retryMs ? { VIBENCH_E2E_PUSH_RETRY_MS: String(push.retryMs) } : {}),
    ...(requestLog ? { VIBENCH_E2E_REQUEST_LOG: requestLog } : {}),
  };
}

export interface TunnelOptions {
  /** Another API version for the Server than this checkout's (src/hosted/version-hook.ts). */
  hostApiVersion?: number;
  /** The hosted Web's origin the Server trusts (VIBENCH_WEB_ORIGIN); its hostname is the RP ID. */
  webOrigin?: string;
  /** The name the Server gives a valid pairing link and its passkeys (VIBENCH_HOST_NAME). */
  hostName?: string;
  /** Logins that last this many milliseconds instead of days (src/hosted/login-ttl-hook.ts). */
  loginTtlMs?: number;
  /** A user verification counts this many milliseconds instead of five minutes (src/hosted/verify-window-hook.ts). */
  verifyWindowMs?: number;
  /** Open streams are pinged, and their logins checked again, this often instead of every 15 seconds (src/hosted/server-timing-hook.ts). */
  recheckMs?: number;
  /** After a logout or a version mismatch the host closes a channel left open after this long instead of 5 seconds (src/hosted/server-timing-hook.ts). */
  lingerMs?: number;
  /** Web Push to a sink instead of a push service (src/hosted/push-hook.ts). */
  push?: PushHook;
  /** Relay limits other than its defaults (src/hosted/relay-limits-hook.ts), e.g. per-address ones raised. */
  relayLimits?: Record<string, number>;
  /** The Server records every request that reaches it (src/hosted/request-log-hook.ts), for hostRequests(). */
  recordRequests?: boolean;
  /** The recording proxy listens here (a hosted build has the relay's address baked in); a free port when absent. */
  proxyPort?: number;
  /** Give the host a free loopback port for direct set/clear. */
  direct?: boolean;
  /** Close an anonymous direct connection this soon instead of after one minute. */
  directAnonymousMs?: number;
  logsIn?: string;
  /** The Server of another checkout (its root), instead of this one's. */
  checkout?: string;
  /** A database file the Server starts on, moved into the run directory; its user becomes the harness's. */
  database?: string;
  /** More environment for the Server. */
  serverEnv?: Record<string, string>;
  /** Logs go with the run, nothing of it is kept (RunOptions.keepNothing). */
  keepNothing?: boolean;
}

export interface HostStatus {
  membership: string;
  enabled: boolean;
  connection: string;
  hostId: string | null;
  devices: number;
  lastError: string | null;
}

export class TunnelHarness {
  readonly run: Run;
  readonly proxy = new RecordingProxy();
  readonly webOrigin: string;
  readonly hostName: string;
  /** What the Server reports now; the local entry's requests carry it, as the local Web served with it would. */
  hostApiVersion: number;
  readonly loginTtlMs?: number;
  readonly verifyWindowMs?: number;
  readonly recheckMs?: number;
  readonly lingerMs?: number;
  readonly push?: PushHook;
  readonly relayLimits?: Record<string, number>;
  /** With recordRequests: the Server's record of what reached it, in the run's log directory. */
  readonly requestLog?: string;
  private readonly proxyPort?: number;
  private readonly direct: boolean;
  private readonly directAnonymousMs?: number;
  private readonly given: Pick<TunnelOptions, 'checkout' | 'database' | 'serverEnv'>;
  private directPort?: number;
  relay!: Child;
  relayPort = 0;
  server!: ServerHandle;
  url = '';
  hostId = '';
  pin = new Uint8Array();
  private devices: TestDevice[] = [];
  private cookie = '';

  constructor({
    webOrigin = WEB_ORIGIN,
    hostName = 'e2e host',
    hostApiVersion,
    loginTtlMs,
    verifyWindowMs,
    recheckMs,
    lingerMs,
    push,
    relayLimits,
    recordRequests,
    proxyPort,
    direct = false,
    directAnonymousMs,
    logsIn = join(E2E_DIR, 'tmp', 'tunnel'),
    checkout,
    database,
    serverEnv,
    keepNothing,
  }: TunnelOptions = {}) {
    this.run = new Run({ prefix: 'vibench-tunnel-', logsIn, keepNothing });
    this.given = { checkout, database, serverEnv };
    this.webOrigin = webOrigin;
    this.hostName = hostName;
    this.hostApiVersion = hostApiVersion ?? API_VERSION;
    this.loginTtlMs = loginTtlMs;
    this.verifyWindowMs = verifyWindowMs;
    this.recheckMs = recheckMs;
    this.lingerMs = lingerMs;
    this.push = push;
    this.relayLimits = relayLimits;
    this.proxyPort = proxyPort;
    this.direct = direct;
    this.directAnonymousMs = directAnonymousMs;
    if (recordRequests) this.requestLog = join(this.run.logDir, 'host-requests.jsonl');
  }

  /** The version headers of the local entry: the host's own versions. */
  get localVersions(): Record<string, string> {
    return { [API_VERSION_HEADER]: String(this.hostApiVersion), [TUNNEL_VERSION_HEADER]: String(TUNNEL_VERSION) };
  }

  get stateDir(): string {
    return join(this.run.root, 'host');
  }
  get local(): string {
    return this.server.url;
  }

  /** The relay, the proxy and the Server start side by side; the host joins once all three are up. */
  async start(): Promise<this> {
    this.relayPort = await freePort();
    if (this.direct) this.directPort = await freePort();
    const { checkout, database, serverEnv } = this.given;
    if (database) renameSync(database, join(this.run.root, 'server.sqlite'));
    const [, url, server] = await Promise.all([
      this.startRelay(),
      this.proxy.start(`ws://127.0.0.1:${this.relayPort}/ws`, this.proxyPort),
      startServer(this.run, 'e2e', undefined, {
        VIBENCH_WEB_ORIGIN: this.webOrigin,
        VIBENCH_HOST_NAME: this.hostName,
        VIBENCH_RELAY_STATE_DIR: this.stateDir,
        ...(this.directPort ? { VIBENCH_DIRECT_PORT: String(this.directPort) } : {}),
        ...serverHooks({
          apiVersion: this.hostApiVersion === API_VERSION ? undefined : this.hostApiVersion,
          loginTtlMs: this.loginTtlMs,
          verifyWindowMs: this.verifyWindowMs,
          recheckMs: this.recheckMs,
          lingerMs: this.lingerMs,
          directAnonymousMs: this.directAnonymousMs,
          push: this.push,
          requestLog: this.requestLog,
        }),
        ...serverEnv,
      }, checkout && join(checkout, 'apps', 'server')),
    ]);
    this.url = url;
    this.server = server;
    // Another checkout has a version of its own; nothing here knows it before its Server is up.
    if (checkout) this.hostApiVersion = ((await (await fetch(`${server.url}/api/version`)).json()) as VersionInfo).apiVersion;
    this.hostId = await joinRelay(this.run, this.stateDir, this.url);
    await Promise.all([this.relayTookHost(), this.loginLocal()]);
    this.pin = new Uint8Array(Buffer.from(hostPublicKey(this.stateDir), 'base64url'));
    return this;
  }

  /**
   * The relay told the host it is in (host_ready), seen in passing at the proxy: quicker than asking the
   * host's command line until it says connected, which connected() does for every later reconnect.
   */
  private async relayTookHost(): Promise<void> {
    const ready = (frame: { role: string; direction: string; binary: boolean; bytes: Uint8Array }) =>
      frame.role === 'host' && frame.direction === 'down' && !frame.binary && Buffer.from(frame.bytes).toString().includes('"kind":"host_ready"');
    await waitFor('the relay to take the host', () => this.proxy.frames.some(ready), { timeoutMs: 20000, everyMs: 20 });
  }

  /**
   * Every HTTP request and WebSocket upgrade that reached the Server so far, in order, as the Server
   * itself saw it (src/hosted/request-log-hook.ts); only with recordRequests.
   */
  hostRequests(): HostRequest[] {
    if (!this.requestLog) throw new Error('this harness does not record what reaches the host (recordRequests)');
    if (!existsSync(this.requestLog)) return [];
    return readFileSync(this.requestLog, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as HostRequest);
  }

  /** Logs the local entry in with the user's password (again), for localApi. */
  async loginLocal(): Promise<void> {
    const login = await fetch(`${this.local}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...this.localVersions },
      body: JSON.stringify({ username: this.server.username, password: this.server.password }),
    });
    if (login.status !== 200) throw new Error(`local login failed: ${login.status}`);
    this.cookie = login.headers.getSetCookie()[0]!.split(';')[0]!;
  }

  /** The local entry's login cookie (`vibench_session=…`) that localApi sends. */
  get localCookie(): string {
    return this.cookie;
  }

  /**
   * `pnpm user:set <user>` while the Server runs: over its owner socket, so every login ends and its
   * open streams close (kb/plans/2026-10-29-hosted-pwa-relay/pairing-login.md「撤销与存量流」); with `offline`,
   * the command's offline path instead. localApi keeps the old cookie until loginLocal(); the new
   * password is the one loginLocal() uses.
   */
  async setPassword(password: string, { offline = false }: { offline?: boolean } = {}): Promise<void> {
    // offline: run with a state dir other than the Server's, so set-user finds no owner socket and
    // writes the database itself; the Server learns of it only from its own periodic recheck.
    // A short path: a Unix socket path has a length limit the run directory may already exceed.
    const elsewhere = join('/tmp', `vibench-e2e-${randomBytes(4).toString('hex')}`);
    const env = offline ? { ...this.server.env, VIBENCH_RELAY_STATE_DIR: elsewhere } : this.server.env;
    const result = await command(serverBun(), [join(SERVER_DIR, 'src', 'cli', 'set-user.ts'), this.server.username], env, `${password}\n`);
    rmSync(elsewhere, { recursive: true, force: true });
    if (result.code !== 0) throw new Error(`set-user failed: ${result.stderr}${result.stdout}`);
    this.server.password = password;
  }

  async startRelay(): Promise<void> {
    this.relay = await startRelay(this.run, this.relayPort, this.relayLimits);
  }

  /** The relay's admin command line over its private socket. */
  relayAdmin(...args: string[]): Promise<unknown> {
    return relayAdmin(this.run, ...args);
  }

  /** The host's relay command line; see hostCli below. */
  hostCli(args: string[], input = ''): Promise<HostStatus> {
    return hostCli(this.run, this.stateDir, args, input);
  }

  /** Advertise and start the real direct listener, using this test's host and loopback port. */
  async setDirect(): Promise<string> {
    if (!this.directPort) throw new Error('the harness has no direct port');
    const url = `ws://127.0.0.1:${this.directPort}/vibench/${this.hostId.slice(3, 11)}`;
    await this.directCommand(['set', '--url', url]);
    return url;
  }

  async clearDirect(): Promise<void> {
    await this.directCommand(['clear']);
  }

  private async directCommand(args: string[]): Promise<void> {
    const result = await command(
      serverBun(),
      [join(SERVER_DIR, 'src', 'cli', 'direct.ts'), ...args],
      childEnv({ VIBENCH_RELAY_STATE_DIR: this.stateDir }),
    );
    if (result.code !== 0) throw new Error(`direct ${args[0]} failed: ${result.stderr}`);
  }

  async connected(): Promise<void> {
    await hostConnected(this.run, this.stateDir);
  }

  /** Devices the relay sees on this host. */
  async relayDevices(): Promise<{ anonymous: number; authenticated: number }> {
    const hosts = await this.relayAdmin('host', 'list') as { id: string; devices: { anonymous: number; authenticated: number } }[];
    return hosts.find((host) => host.id === this.hostId)?.devices ?? { anonymous: 0, authenticated: 0 };
  }

  /**
   * Starts the Server again on the same port, database and relay state, reporting `apiVersion` (its own
   * when absent): the host after an upgrade or a downgrade. Returns once it listens, and is back on the
   * relay unless told not to wait for that.
   */
  async restartServer(apiVersion?: number, { waitForRelay = true } = {}): Promise<void> {
    await killServer(this.server);
    for (const name of HOOK_ENV) delete this.server.env[name];
    Object.assign(
      this.server.env,
      serverHooks({
        apiVersion,
        loginTtlMs: this.loginTtlMs,
        verifyWindowMs: this.verifyWindowMs,
        recheckMs: this.recheckMs,
        lingerMs: this.lingerMs,
        directAnonymousMs: this.directAnonymousMs,
        push: this.push,
        requestLog: this.requestLog,
      }),
    );
    this.hostApiVersion = apiVersion ?? API_VERSION;
    await relaunchServer(this.run, this.server);
    if (waitForRelay) await this.connected();
  }

  async device(pin: Uint8Array = this.pin, ownVersions?: VersionInfo): Promise<TestDevice> {
    const device = new TestDevice(this.url, this.hostId, pin, ownVersions);
    this.devices.push(device);
    await device.ready;
    return device;
  }

  /** A logged-in request on the local entry, as the local Web would make it. */
  async localApi(method: string, path: string, body?: unknown): Promise<{ status: number; json: any }> {
    const response = await fetch(this.local + path, {
      method,
      headers: {
        cookie: this.cookie,
        ...this.localVersions,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    return { status: response.status, json: text ? JSON.parse(text) : undefined };
  }

  async close(): Promise<void> {
    for (const device of this.devices) device.close();
    await this.proxy.close();
    // The Server and the relay at once; stopAll then finds nothing running and checks for leftovers.
    await Promise.all([this.server?.child.stop(), this.relay?.stop()]);
    const cleanup = await this.run.stopAll();
    this.run.remove();
    if (cleanup.remaining.length) throw new Error(`processes left behind: ${JSON.stringify(cleanup.remaining)}`);
  }
}

/**
 * The relay (apps/relay) on 127.0.0.1:<port>, with its database and admin socket in the run directory;
 * with `limits`, some of its defaults changed at load (src/hosted/relay-limits-hook.ts).
 */
export async function startRelay(run: Run, port: number, limits?: Record<string, number>): Promise<Child> {
  const relay = run.spawn(
    'relay',
    process.execPath,
    [
      join(RELAY_DIR, 'src', 'main.ts'),
      '--db',
      join(run.root, 'relay.sqlite'),
      '--socket',
      join(run.root, 'relay-admin.sock'),
      '--port',
      String(port),
    ],
    childEnv(
      limits
        ? { NODE_OPTIONS: `--import=${RELAY_LIMITS_HOOK}`, VIBENCH_E2E_RELAY_LIMITS: JSON.stringify(limits) }
        : {},
    ),
  );
  await waitFor('the relay to listen', () => relay.output().includes('"code":"listening"') || (!relay.running && fail(relay)), {
    timeoutMs: 15000,
    everyMs: 50,
  });
  return relay;
}

/** The relay's admin command line over its private socket. */
async function relayAdmin(run: Run, ...args: string[]): Promise<unknown> {
  const result = await command(process.execPath, [join(RELAY_DIR, 'src', 'cli.ts'), ...args, '--socket', join(run.root, 'relay-admin.sock')], childEnv({}));
  if (result.code !== 0) throw new Error(`relay admin ${args.join(' ')} failed: ${result.stderr}`);
  return JSON.parse(result.stdout);
}

/**
 * The host's relay command line (the same one `vibench relay` wraps). Asynchronous on purpose:
 * the recording proxy lives in this process and must keep serving while the command runs.
 */
export async function hostCli(run: Run, stateDir: string, args: string[], input = ''): Promise<HostStatus> {
  const result = await command(
    serverBun(),
    [join(SERVER_DIR, 'src', 'cli', 'relay.ts'), ...args],
    childEnv({ VIBENCH_RELAY_STATE_DIR: stateDir, VIBENCH_DB_PATH: join(run.root, 'server.sqlite') }),
    input,
  );
  if (result.code !== 0) throw new Error(`relay ${args[0]} failed: ${result.stderr}`);
  return JSON.parse(result.stdout) as HostStatus;
}

/** An invite from the relay's admin, used by the host's real `relay join`; returns the host ID. */
export async function joinRelay(run: Run, stateDir: string, relayUrl: string): Promise<string> {
  const invite = (await relayAdmin(run, 'invite', 'create', '--note', 'e2e host')) as { invite: string };
  const joined = await hostCli(run, stateDir, ['join', '--url', relayUrl, '--invite-stdin'], `${invite.invite}\n`);
  return joined.hostId!;
}

export async function hostConnected(run: Run, stateDir: string, timeoutMs = 20000): Promise<void> {
  await waitFor('the host to connect to the relay', async () => (await hostCli(run, stateDir, ['status'])).connection === 'connected', {
    timeoutMs,
    everyMs: 100,
  });
}

/** Only the public half of the host's Noise identity: what a paired device pins. */
export function hostPublicKey(stateDir: string): string {
  return (JSON.parse(readFileSync(join(stateDir, 'noise-key.json'), 'utf8')) as { publicKey: string }).publicKey;
}

function fail(child: Child): never {
  throw new Error(`${child.name} exited early:\n${child.output()}`);
}

/** Runs a command line of the relay (Node) or of the Server (Bun) to its end. */
function command(runtime: string, args: string[], env: Record<string, string>, input = ''): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(runtime, args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => { stdout += chunk; });
    child.stderr.on('data', (chunk: Buffer) => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', code => resolve({ code, stdout, stderr }));
    child.stdin.end(input);
  });
}
