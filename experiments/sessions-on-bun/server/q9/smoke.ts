// Q9: does a compiled binary actually run the server? Starts it on free ports in a temporary home, then:
// /api/version answers, the migrations ran (count), the browser entrance serves index.html and an asset,
// the dispatcher WebSocket answers a wrong secret with 4401; then SIGTERM. Also runs the cli and dispatcher
// entries of the multi-entry binaries with --help-like arguments.
// Run: bun q9/smoke.ts <out dir from build.sh> <web dist dir>
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Database } from 'bun:sqlite';

const [out, webDist] = process.argv.slice(2);
if (!out || !webDist) throw new Error('usage: smoke.ts <out> <web dist>');
const stage = join(out, 'stage');
const asset = readdirSync(join(webDist, 'assets')).find((f) => f.endsWith('.js'))!;

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = createServer();
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address() as AddressInfo;
      s.close(() => resolve(port));
    });
  });

const env = (home: string, port: number, webPort: number, resources: string, web: string) => {
  const e: Record<string, string> = {
    PATH: process.env.PATH ?? '',
    HOME: process.env.HOME ?? '',
    VIBENCH_HOME: home,
    VIBENCH_DB_PATH: join(home, 'data', 'vibench.sqlite'),
    VIBENCH_PORT: String(port),
    VIBENCH_WEB_PORT: String(webPort),
    VIBENCH_WEB_DIST: web,
    VIBENCH_RESOURCE_DIR: resources,
    VIBENCH_DISPATCHER_SECRET: 'smoke-secret',
    VIBENCH_RELAY_STATE_DIR: join(home, 'relay'),
  };
  return e;
};

async function server(label: string, binary: string, args: string[], resources: string, web: string) {
  const home = mkdtempSync(join(tmpdir(), `q9-${label}-`));
  const [port, webPort] = [await freePort(), await freePort()];
  const child = spawn(binary, args, {
    env: env(home, port, webPort, resources, web),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  let exited: { code: number | null; signal: string | null } | undefined;
  const exitedPromise = new Promise<{ code: number | null; signal: string | null }>((resolve) =>
    child.on('exit', (code, signal) => resolve((exited = { code, signal }))),
  );
  child.stdout.on('data', (d) => (log += d));
  child.stderr.on('data', (d) => (log += d));
  const result: Record<string, unknown> = { label, binary: binary.split('/').at(-1), args, resources, web };
  const t0 = performance.now();
  let version: Response | undefined;
  for (let i = 0; i < 150 && !version; i++) {
    version = await fetch(`http://127.0.0.1:${port}/api/version`, { signal: AbortSignal.timeout(2000) }).catch(() => undefined);
    if (!version) await Bun.sleep(100);
  }
  result.startMs = Math.round(performance.now() - t0);
  console.error(label, 'started', result.startMs);
  result.version = version ? { status: version.status, body: await version.json().catch(() => null) } : 'no answer';
  const get = async (path: string) => {
    const r = await fetch(`http://127.0.0.1:${webPort}${path}`, { signal: AbortSignal.timeout(5000) }).catch((e) => String(e));
    return typeof r === 'string' ? r : { status: r.status, bytes: (await r.arrayBuffer()).byteLength };
  };
  result.webIndex = await get('/');
  console.error(label, 'web index', JSON.stringify(result.webIndex));
  result.webAsset = await get(`/assets/${asset}`);
  result.ws = await new Promise((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/dispatcher/ws`, {
      headers: { authorization: 'Bearer wrong' },
    } as never);
    ws.onclose = (event) => resolve({ code: event.code, reason: event.reason });
    setTimeout(() => resolve('timeout'), 5000);
  });
  child.kill('SIGTERM');
  result.exitedBeforeStop = exited ?? null;
  const kill = setTimeout(() => child.kill('SIGKILL'), 10_000);
  const exit = await exitedPromise;
  clearTimeout(kill);
  result.exit = exit;
  console.error(label, 'exited', JSON.stringify(exit));
  try {
    const db = new Database(join(home, 'data', 'vibench.sqlite'), { readonly: true });
    result.migrations = (db.query('select count(*) as n from __drizzle_migrations').get() as { n: number }).n;
    db.close();
  } catch (error) {
    result.migrations = String(error);
  }
  result.logTail = log
    .split('\n')
    .filter((l) => /error|could not|listening|ENOENT/i.test(l))
    .slice(-3)
    .map((l) => l.slice(0, 200));
  console.log(JSON.stringify(result));
}

function command(label: string, binary: string, args: string[]) {
  const home = mkdtempSync(join(tmpdir(), `q9-${label}-`));
  const r = spawnSync(binary, args, {
    env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', VIBENCH_HOME: home },
    encoding: 'utf8',
    timeout: 20_000,
  });
  console.log(
    JSON.stringify({
      label,
      binary: binary.split('/').at(-1),
      args,
      status: r.status,
      firstLine: (r.stdout || r.stderr).split('\n')[0]!.slice(0, 120),
    }),
  );
}

const bin = (name: string) => join(out, name);
await server('server-disk', bin('server'), [], stage, join(stage, 'web'));
await server('server-embedded', bin('server-embedded'), [], '/$bunfs/root', '/$bunfs/root/web');
await server('server-embedded-web-on-disk', bin('server-embedded'), [], '/$bunfs/root', join(stage, 'web'));
await server('multi-embedded', bin('multi-embedded'), ['__server'], '/$bunfs/root', join(stage, 'web'));
await server('server-cli-embedded', bin('server-cli-embedded'), ['__server'], '/$bunfs/root', join(stage, 'web'));
command('multi cli', bin('multi'), ['--help']);
command('multi dispatcher', bin('multi'), ['__dispatcher', '--help']);
command('server-cli cli', bin('server-cli'), ['--help']);
command('dispatcher', bin('dispatcher'), ['--help']);
command('cli', bin('cli'), ['--help']);
