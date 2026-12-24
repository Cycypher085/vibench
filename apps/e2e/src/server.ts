// The real server, started as a child process on Bun the way `pnpm start` would, minus the .env
// file: all settings come from the environment. Its port is picked once, before the first start, and
// kept: a server that is killed and started again is the same server to the dispatcher, the relay
// and the web, with the same database, secret and user.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { type AddressInfo, createServer } from 'node:net';
import { join, resolve } from 'node:path';
import { type Child, E2E_DIR, type Exit, type Run, childEnv } from './run.ts';
import { waitFor } from './wait.ts';

const SERVER_DIR = resolve(E2E_DIR, '..', 'server');

let bunPath: string | undefined;

/**
 * The Bun that mise.toml pins, which runs the Server's code (this package itself stays on Node).
 * Resolved to its path here, in the repository: the processes of a run work in a temporary directory,
 * where mise would not find the pinned version.
 */
export function serverBun(): string {
  if (bunPath) return bunPath;
  const found = spawnSync('mise', ['which', 'bun'], { cwd: SERVER_DIR, encoding: 'utf8' });
  if (found.status !== 0) throw new Error(`mise has no bun for ${SERVER_DIR}: ${found.stderr ?? found.error}`);
  return (bunPath = found.stdout.trim());
}

export const USERNAME = 'e2e';

export interface ServerHandle {
  /** The process that runs now, or the last one. Replaced by relaunchServer(). */
  child: Child;
  url: string;
  port: number;
  secret: string;
  username: string;
  password: string;
  /** What every start of this server gets. */
  env: Record<string, string>;
  /** The apps/server it runs from. */
  serverDir: string;
}

/** `cliBinary`: the vibench command line the server hands out at /cli/download (src/cli.ts). */
/** `extra`: more environment for every start, e.g. the hosted Web origin and relay state dir of the tunnel harness. */
/** `serverDir`: apps/server of another checkout. A database already in the run directory is used, its user renamed. */
export async function startServer(
  run: Run,
  username = USERNAME,
  cliBinary?: string,
  extra: Record<string, string> = {},
  serverDir = SERVER_DIR,
): Promise<ServerHandle> {
  const secret = randomBytes(24).toString('base64url');
  const password = randomBytes(12).toString('base64url');
  const port = await freePort();
  const env = childEnv({
    VIBENCH_DISPATCHER_SECRET: secret,
    VIBENCH_HOST: '127.0.0.1',
    VIBENCH_PORT: String(port),
    VIBENCH_DB_PATH: join(run.root, 'server.sqlite'),
    VIBENCH_COOKIE_SECURE: 'false',
    ...(cliBinary ? { VIBENCH_CLI_BINARY: cliBinary } : {}),
    // A machine added to this run comes in through an SSH forward of the same port.
    ...(extra.VIBENCH_DEVICE_BINARIES_DIR ? { VIBENCH_PUBLIC_URL: `http://127.0.0.1:${port}` } : {}),
    ...extra,
  });

  const setUser = (...options: string[]) => {
    const set = spawnSync(serverBun(), [join(serverDir, 'src', 'cli', 'set-user.ts'), username, ...options], {
      cwd: run.root,
      env,
      input: `${password}\n`,
      encoding: 'utf8',
    });
    if (set.status !== 0) throw new Error(`could not create the user: ${set.stderr}${set.stdout}`);
  };
  // A database that is there already is migrated by the Server, which can be told to make no backup of it first.
  const existing = existsSync(join(run.root, 'server.sqlite'));
  if (!existing) setUser();
  const child = await launch(run, env, port, serverDir);
  if (existing) setUser('--rename');
  return { child, url: `http://127.0.0.1:${port}`, port, secret, username, password, env, serverDir };
}

/** Ends the server process at once (SIGKILL): nothing is flushed, no connection is closed in order. */
export function killServer(server: ServerHandle): Promise<Exit> {
  return server.child.stop('SIGKILL');
}

/**
 * Starts the server again after it was stopped or killed: the same port, database, secret and
 * user. Resolves once it listens. Logins stay valid, they are in the database.
 */
export async function relaunchServer(run: Run, server: ServerHandle): Promise<void> {
  if (server.child.running) throw new Error('the server is still running');
  server.child = await launch(run, server.env, server.port, server.serverDir);
}

async function launch(run: Run, env: Record<string, string>, port: number, serverDir: string): Promise<Child> {
  const child = run.spawn('server', serverBun(), [join(serverDir, 'src', 'main.ts')], env);
  await waitFor('the server to listen', () => listeningPort(child) === port || (!child.running && fail(child)), {
    timeoutMs: 30_000,
  });
  return child;
}

/** The server logs one JSON object per line; the listening line carries the port. */
function listeningPort(child: Child): number | undefined {
  for (const line of child.output().split('\n')) {
    if (!line.startsWith('{')) continue;
    const entry = JSON.parse(line) as { message?: string; port?: number };
    if (entry.message === 'vibench server is listening') return entry.port;
  }
  return undefined;
}

function fail(child: Child): never {
  throw new Error(`the server exited before listening:\n${child.output()}`);
}

/** A port nothing listens on right now. */
export async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address() as AddressInfo;
  await new Promise<void>((done) => server.close(() => done()));
  return port;
}
