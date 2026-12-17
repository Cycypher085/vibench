// Real codex (through the Dispatcher's own CodexDriver, one app-server process) against the spike MCP
// server: does a Codex Worker reach an HTTP MCP server, and does it survive a restart of that server.
//
//   mise exec -- bun run codex-run.ts
//
// Uses the existing login through a symlink in a temporary CODEX_HOME; never reads the credentials.
import { appendFileSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { CodexDriver } from '../../../../apps/dispatcher/src/agents/codex/driver.ts';
import type { AgentSession, DriverEvent } from '../../../../apps/dispatcher/src/agents/interface.ts';

const here = import.meta.dirname;
const logs = resolve(here, 'logs');
mkdirSync(logs, { recursive: true });
const stamp = `codex-${Date.now()}`;
const eventLog = join(logs, `${stamp}.events.jsonl`);
const mcpLog = join(logs, `${stamp}.mcp.jsonl`);

const probe = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: () => new Response('') });
const port = probe.port;
probe.stop(true);

let server: ReturnType<typeof Bun.spawn> | undefined;
async function startServer() {
  server = Bun.spawn([process.execPath, 'run', join(here, 'mcp-server.ts'), String(port), mcpLog], {
    stdout: 'ignore',
    stderr: 'inherit',
  });
  for (let i = 0; i < 100; i++) {
    if (
      await fetch(`http://127.0.0.1:${port}/health`).then(
        () => true,
        () => false,
      )
    )
      return;
    await Bun.sleep(50);
  }
  throw new Error('mcp server did not start');
}
async function stopServer() {
  server?.kill();
  await server?.exited;
  server = undefined;
}

const sandbox = mkdtempSync(join(tmpdir(), 'coord-spike-codex-'));
const home = join(sandbox, 'home');
const repo = join(sandbox, 'repo');
mkdirSync(home);
mkdirSync(repo);
symlinkSync(join(homedir(), '.codex', 'auth.json'), join(home, 'auth.json'));
Bun.spawnSync(['git', 'init', '-q', repo]);
writeFileSync(join(repo, 'AGENTS.md'), 'Project rule: the secret word of this project is PINEAPPLE.\n');
const url = `http://127.0.0.1:${port}/mcp/crd_spike/worker?role=advisor&name=cx-1`;
writeFileSync(join(home, 'config.toml'), `[mcp_servers.coordinator]\nurl = "${url}"\nbearer_token_env_var = "COORD_SPIKE_TOKEN"\n`);
process.env.CODEX_HOME = home;
process.env.COORD_SPIKE_TOKEN = 'spike-token-codex';

const events: DriverEvent[] = [];
const onEvent = (event: DriverEvent) => {
  events.push(event);
  appendFileSync(eventLog, `${JSON.stringify(event)}\n`);
};
const isTurnEnd = (event: DriverEvent) => event.type === 'message' && event.message.method === 'turn/completed';
async function turn(session: AgentSession, index: number, prompt: string) {
  const from = events.length;
  const began = Date.now();
  await session.send(prompt);
  const deadline = Date.now() + 180_000;
  while (!events.slice(from).some(isTurnEnd)) {
    if (Date.now() > deadline) throw new Error(`turn ${index} timed out`);
    await Bun.sleep(50);
  }
  for (const event of events.slice(from)) {
    if (event.type !== 'message' || event.message.method !== 'item/completed') continue;
    const item = (event.message.params as { item: Record<string, unknown> }).item;
    if (item.type === 'userMessage' || item.type === 'reasoning') continue;
    console.log(`  turn ${index} ${String(item.type)} ${JSON.stringify(item).slice(0, 700)}`);
  }
  console.log(`  turn ${index} wall=${Date.now() - began}ms`);
}

const callAndEcho =
  'Call the status_read tool of the coordinator MCP server once and reply with exactly the text it returned. If the call fails, reply with the error text.';
const driver = new CodexDriver(() => Bun.which('codex')!);
let session: AgentSession | undefined;
await startServer();
console.log(`codex ${Bun.spawnSync(['codex', '--version']).stdout.toString().trim()}  port ${port}`);
try {
  session = await driver.create(
    { cwd: repo, role: 'coding', planMode: false, model: 'gpt-6.1-sol', effort: 'low' } as never,
    onEvent,
  );
  await turn(session, 1, callAndEcho);
  await stopServer();
  await turn(session, 2, callAndEcho);
  await startServer();
  await turn(session, 3, callAndEcho);
  await turn(
    session,
    4,
    'List the exact names of every tool you have from the coordinator MCP server, one per line. Then say in one last line whether you know the secret word of this project, and what it is.',
  );
} finally {
  await session?.stop();
  await stopServer();
  console.log(`logs: ${eventLog}\n      ${mcpLog}\nsandbox: ${sandbox}`);
}
