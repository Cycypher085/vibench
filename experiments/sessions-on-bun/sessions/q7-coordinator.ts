// Q7: the Coordinator package, the sessions package and the real Claude driver in one Bun process, no
// Server and no Dispatcher: open a Coordinator, say one line, wait for the Router's reply. Everything this
// file had to bring from apps/server or apps/dispatcher, or stand in for, is marked BROUGHT / STAND-IN;
// that list is Q7's answer.
//
// Also Q3's spot check against a real claude (the risk that FakeDriver differs from the real driver):
// `bun q7-coordinator.ts plain` opens one plain session, sends one input, waits for turn_ended, stops.
//
// Safety: Claude goes through the dev Dispatcher's proxy (claude-proxy.ts reads VIBENCH_CLAUDE_PROXY or
// ~/.vibench.dev/dispatcher.toml, read only); the Vibench home is a temporary directory under this task's
// tmp; the Router runs on Sonnet; only the processes this script starts are stopped (by the driver).
import { randomUUID } from 'node:crypto';
import { appendFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Hono } from '../../../apps/server/node_modules/hono/dist/index.js';
import { SdkDriver } from '../../../apps/dispatcher/src/agents/claude/sdk-driver.ts';
import { ClaudeGuard } from '../../../apps/dispatcher/src/agents/claude/guard.ts';
import { sessionEnvironment } from '../../../apps/dispatcher/src/agents/environment.ts';
import { createLogger } from '../../../apps/dispatcher/src/log.ts';
import { claudeProxy } from '../../../apps/dispatcher/test/support/claude-proxy.ts';
import { createCoordinators, type Coordinators } from '../../../packages/coordinator/src/index.ts';
import { schemaStatements } from '../../../packages/coordinator/test/support/db.ts';
import { composeReply } from '../../../packages/prompts/src/index.ts';
import { createSessions, type Sessions, type SessionsDb } from '../../../packages/sessions/src/index.ts';
import { LocalRunner } from './lib/local-runner.ts';
import { EVIDENCE } from './lib/paths.ts';

const mode = process.argv[2] === 'plain' ? 'plain' : 'coordinator';
const run = `${mode}-${new Date().toISOString().replace(/[:.]/g, '-')}`;
const dir = join(EVIDENCE, 'q7', run);
const home = join(dir, 'home');
mkdirSync(join(home, 'state'), { recursive: true });
const project = join(dir, 'project');
mkdirSync(project, { recursive: true });
const logFile = join(dir, 'log.txt');
const log = (line: string) => {
  appendFileSync(logFile, `${new Date().toISOString()} ${line}\n`);
  console.log(line);
};
const DEVICE = 'local';
const MODEL = 'claude-sonnet-5-5';

// --- the database: both packages' tables on bun:sqlite (Q1), in a file for inspection afterwards.
const { Database } = await import('bun:sqlite');
const { drizzle } = await import('../../../packages/sessions/node_modules/drizzle-orm/bun-sqlite/index.js');
const client = new Database(join(dir, 'q7.sqlite'));
client.exec('PRAGMA journal_mode = WAL');
client.exec('PRAGMA busy_timeout = 5000');
client.exec('PRAGMA foreign_keys = ON');
for (const statement of await schemaStatements()) client.exec(statement);
const db = drizzle({ client }) as unknown as SessionsDb;

// --- the device side: the real Claude driver, the Dispatcher's guard, the proxy.
const proxy = claudeProxy();
log(`proxy: ${proxy}`);
if (proxy === 'none') throw new Error('refusing to run claude without the configured proxy (kb/docs/claude-safety.md)');
const guard = new ClaudeGuard();
const dispatcherLog = createLogger('info', (line) => appendFileSync(join(dir, 'dispatcher.log'), line));
const driver = new SdkDriver(
  () => Bun.which('claude') ?? undefined,
  dispatcherLog,
  'vibench-q7-experiment',
  undefined,
  guard,
  proxy,
  undefined,
  undefined,
  join(home, 'state'),
);
const runner = new LocalRunner(DEVICE, [driver], {
  logLevel: 'info',
  // One event-loop hop between the driver's emit and the package (Q3's race: sync delivery loses the first input).
  deliver: (process.env.LOCAL_DELIVER as 'sync' | 'microtask' | 'macrotask' | undefined) || 'macrotask',
  place: { vibenchHome: home, serverHost: '127.0.0.1' },
  // BROUGHT (dispatcher.ts): the device's own home in the session's environment.
  startPayload: (payload) => ({ ...payload, env: sessionEnvironment(payload.env, home) }),
});

// --- the HTTP side: the MCP route the Router's claude calls (apps/server/src/http/mcp.ts, trimmed).
let coordinators: Coordinators | undefined;
let sessions: Sessions;
const app = new Hono();
const mcp = async (request: Request, id: string, path: { who: 'router' } | { who: 'worker'; name: string }) => {
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } });
  const token = /^Bearer ([^\s]+)$/i.exec(request.headers.get('authorization') ?? '')?.[1];
  const sessionId = token && sessions.verifyCredential(token);
  // STAND-IN for AppError(401) and the server's error response.
  if (!sessionId) return Response.json({ error: { code: 'unauthorized' } }, { status: 401 });
  // STAND-IN for readBodyText (no size limit here).
  const text = await request.text();
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return Response.json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
  }
  const response = coordinators!.mcp(id, path, sessionId, body);
  log(`mcp ${path.who} ${JSON.stringify(body).slice(0, 160)}`);
  if (response === null) return new Response(null, { status: 202 });
  return Response.json(response);
};
app.all('/mcp/:coordinatorId/router', (c) => mcp(c.req.raw, c.req.param('coordinatorId'), { who: 'router' }));
app.all('/mcp/:coordinatorId/worker', (c) =>
  mcp(c.req.raw, c.req.param('coordinatorId'), { who: 'worker', name: c.req.query('name') ?? '' }),
);
const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: app.fetch });
log(`mcp server on ${server.url}`);

// --- the sessions package's host.
const sessionsLog = {
  info: (message: string, fields?: Record<string, unknown>) =>
    log(`sessions info ${message} ${JSON.stringify(fields ?? {})}`),
  warn: (message: string, fields?: Record<string, unknown>) =>
    log(`sessions WARN ${message} ${JSON.stringify(fields ?? {})}`),
  error: (message: string, fields?: Record<string, unknown>) =>
    log(`sessions ERROR ${message} ${JSON.stringify(fields ?? {})}`),
};
sessions = createSessions({
  db,
  now: () => new Date(),
  newId: () => `as_${randomUUID().replaceAll('-', '').slice(0, 20)}`,
  newUuid: () => randomUUID(),
  // STAND-IN: the server's agent key (config); any secret this process keeps.
  secret: randomUUID(),
  runner,
  // The address the device reaches "the server" at: this process's own port.
  serverUrl: () => `http://127.0.0.1:${server.port}`,
  // STAND-IN for claudeIsBlocked(db, deviceId) (the server reads the guard snapshot the hello carried): the guard itself.
  claudeBlocked: () => guard.snapshot.state !== 'clear',
  // STAND-IN for recordQuota (writes the server's quota tables): dropped.
  recordQuota: () => {},
  // BROUGHT in part (declineResponse in agent-sessions.ts needs the server's adapter registry): Claude's deny
  // with the prompts package's words.
  declineRequest: (_agent, _request) => ({ behavior: 'deny', message: composeReply({ kind: 'permission_denied' }) }),
  // STAND-IN for apps/server/src/agents/codex/requests.ts declined (Codex is not used here).
  codexDeclined: () => 'declined',
  autoResume: true,
  idleTimeoutMs: 0,
  log: sessionsLog,
});
sessions.recoverAfterRestart();
runner.attach(sessions);
const ticker = setInterval(() => {
  sessions.tick();
  coordinators?.tick();
}, 1_000);

async function until(what: string, done: () => boolean, ms: number): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < ms) {
    if (done()) return true;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  log(`timed out waiting for ${what}`);
  return false;
}

const report: Record<string, unknown> = { mode, run, proxy, model: MODEL, deliver: runner.deliver, startedAt: new Date().toISOString() };
try {
  if (mode === 'plain') {
    const taken: { kind: string; [key: string]: unknown }[] = [];
    sessions.onEvent('q3', (event) => {
      db.transaction((tx) => {
        if (sessions.consume(tx, event.id)) taken.push(event as never);
      });
      log(`event ${event.kind}`);
    });
    const sessionId = db.transaction((tx) =>
      sessions.open(tx, {
        owner: 'q3',
        deviceId: DEVICE,
        cwd: project,
        agent: 'claude',
        model: MODEL,
        observeGit: false,
      }),
    );
    db.transaction((tx) =>
      sessions.send(tx, sessionId, 'Reply with exactly PLAIN-OK and nothing else. Do not use any tools.'),
    );
    const ok = await until('turn_ended', () => taken.some((event) => event.kind === 'turn_ended'), 180_000);
    report.turnEnded = ok;
    db.transaction((tx) => sessions.stop(tx, sessionId));
    await until('ended', () => taken.some((event) => event.kind === 'ended'), 60_000);
    report.events = taken;
    report.items = sessions.items(sessionId, { limit: 1000 }).items;
    report.session = sessions.get(sessionId);
  } else {
    coordinators = createCoordinators({
      db,
      now: () => new Date(),
      random: Math.random,
      newId: () => `crd_${randomUUID().replaceAll('-', '').slice(0, 20)}`,
      sessions,
      // BROUGHT (coordinators.ts + @vibench/home's layout): <home>/coordinators/<id>/router.
      routerDir: (_deviceId, id) => join(home, 'coordinators', id, 'router'),
      planDir: (_deviceId, id) => join(home, 'coordinators', id, 'plans'),
      // STAND-IN for accountClaudeRuntime (the account's Claude runtime in the server's tables): none.
      claudeRuntime: () => undefined,
      log: {
        info: (message, fields) => log(`coordinator info ${message} ${JSON.stringify(fields ?? {})}`),
        warn: (message, fields) => log(`coordinator WARN ${message} ${JSON.stringify(fields ?? {})}`),
        error: (message, fields) => log(`coordinator ERROR ${message} ${JSON.stringify(fields ?? {})}`),
      },
    });
    coordinators.recover();
    const sonnet = { agent: 'claude' as const, model: MODEL, effort: null };
    const id = coordinators.create({
      hostTag: 'q7',
      createdBy: 'q7-user',
      deviceId: DEVICE,
      cwd: project,
      routerMode: 'isolated',
      defaults: { router: sonnet, default: sonnet },
    });
    report.coordinatorId = id;
    coordinators.say(id, 'This is a connectivity test. Reply with exactly: Q7-ROUTER-OK');
    const replied = () =>
      coordinators!.thread(id, { limit: 100 }).some((entry: { kind: string }) => entry.kind === 'router.turn_end');
    const stopped = () => coordinators!.get(id)?.routerState === 'stopped';
    await until('the Router reply (or its stop)', () => replied() || stopped(), 240_000);
    report.replied = replied();
    report.thread = coordinators.thread(id, { limit: 100 });
    report.coordinator = coordinators.get(id);
    report.status = coordinators.status(id);
    // End: stops the Router's session.
    coordinators.end(id);
    await until('every session ended', () => sessions.runningCount(DEVICE) === 0, 60_000);
    const rows = client.query('SELECT id, status, end_reason FROM as_sessions').all();
    report.sessions = rows;
    report.routerItems = rows.map((row) => sessions.items((row as { id: string }).id, { limit: 1000 }).items);
  }
} catch (error) {
  report.error = error instanceof Error ? (error.stack ?? error.message) : String(error);
  log(`FAILED ${report.error}`);
} finally {
  clearInterval(ticker);
  await runner.manager.shutdownAll().catch((error) => log(`shutdownAll: ${String(error)}`));
  coordinators?.close();
  sessions.close();
  server.stop(true);
  report.finishedAt = new Date().toISOString();
  writeFileSync(join(dir, 'report.json'), JSON.stringify(report, null, 1));
  client.close();
  // The temporary Vibench home's credentials directory and state are this run's only: keep the report, drop the home.
  rmSync(join(home, 'state'), { recursive: true, force: true });
  log(`report: ${join(dir, 'report.json')}`);
}
