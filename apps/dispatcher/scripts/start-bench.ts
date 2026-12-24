// How long a session takes from being opened to claude's first request, and whether the tools of an MCP server that
// connects late can still be used. A real claude, opened by SdkDriver as a Worker is, with a local API, a local
// `coordinator` MCP server and, in a user configuration made for the run, a `slow` one that takes 3 s to start.
//
//   mise exec -- bun run scripts/start-bench.ts [--reps 3] [--case <name>]... [--json]
//   mise exec -- bun run scripts/start-bench.ts --inspect [10]
//
// The first form takes about a minute. It leaves nothing behind and does not leave this machine: a made-up API key,
// CLAUDE_CONFIG_DIR in a temporary directory, everything but loopback refused (test/support/local-claude.ts). Fails,
// with exit code 1, when a case waits for the slow server and should not, or the reverse, and when its tool cannot be
// used. Run it alone: it measures time.
//
// --inspect asks the user's own claude for its account and models n times, as agent.inspect does: no model turn, but
// with the real login and through the configured proxy. Prints the time and the number of models of each; fails
// when the median is over a second or the numbers differ.
import { query, type Options } from '@anthropic-ai/claude-agent-sdk';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { ClaudeGuard } from '../src/agents/claude/guard.ts';
import { SdkDriver } from '../src/agents/claude/sdk-driver.ts';
import type { DriverEvent, OpenOptions } from '../src/agents/interface.ts';
import { resolveClaudePath } from '../src/config.ts';
import { createLogger } from '../src/log.ts';
import { claudeProxy } from '../test/support/claude-proxy.ts';
import {
  atLocalApi,
  localApi,
  refusedText,
  refusingProxy,
  type ApiRequest,
  type Block,
  type RefusingProxy,
} from '../test/support/local-claude.ts';
import { FakeMcpServer, freePort } from '../test/support/mcp-server.ts';
import { SLOW_TOOL } from '../test/support/slow-mcp.ts';

const WAIT = 'CLAUDE_CODE_MCP_STARTUP_WAIT_MS';
const SLOW_START_MS = 3000;
/**
 * From sending the input to the first request: over it claude waited, under it it did not. Well under the user's 2000,
 * because claude's wait begins with its own start, which is some time before the input under load.
 */
const WAITED_MS = 1000;
const SLOW_TEXT = 'answer of the slow server';
const TOKEN = 'start-bench-not-a-credential';
const MODEL = 'claude-sonnet-5-6';

interface Case {
  name: string;
  note: string;
  /** The user has an MCP server that takes SLOW_START_MS to start. */
  slow?: boolean;
  /** CLAUDE_CODE_MCP_STARTUP_WAIT_MS as the user has it: in the env of the user settings, or in the dispatcher's own. */
  userWait?: { settings?: string; environment?: string };
  /** As before the driver had a default: the Agent SDK's own rule. */
  sdkDefault?: boolean;
  /** Whether the first request is to wait for the slow server: its median from sending the input is over WAITED_MS. */
  waits: boolean;
}

const CASES: Case[] = [
  { name: 'own-only', note: 'no MCP server of the user', waits: false },
  { name: 'slow', note: 'the user has a slow one', slow: true, waits: false },
  {
    name: 'slow-user-settings',
    note: 'the user waits 2000 ms, in the settings',
    slow: true,
    userWait: { settings: '2000' },
    waits: true,
  },
  {
    name: 'slow-user-environment',
    note: 'the user waits 2000 ms, in the environment',
    slow: true,
    userWait: { environment: '2000' },
    waits: true,
  },
  {
    name: 'slow-sdk-default',
    note: 'for comparison: without the driver’s default',
    slow: true,
    sdkDefault: true,
    waits: true,
  },
];

/** What the model says to the nth request (from 0) that offers tools. ready: the file the slow server makes. */
type Model = (n: number, ready: string) => Block;

// ---------- one session ----------

interface Bench {
  claudePath: string;
  proxy: RefusingProxy;
  mcp: FakeMcpServer;
  root: string;
}

/** Opens a session in a user configuration of its own, sends one input and runs `use` until the session is stopped. */
async function withSession<T>(
  bench: Bench,
  spec: Pick<Case, 'slow' | 'userWait' | 'sdkDefault'>,
  model: Model,
  use: (session: {
    openedAt: number;
    sentAt: number;
    requests: ApiRequest[];
    done: Promise<DriverEvent>;
  }) => Promise<T>,
): Promise<T> {
  const home = mkdtempSync(join(bench.root, 'run-'));
  const [config, cwd, stateDir] = ['config', 'work', 'state'].map((name) => join(home, name)) as [
    string,
    string,
    string,
  ];
  for (const dir of [config, cwd, stateDir]) mkdirSync(dir);
  const ready = join(home, 'slow-is-ready');
  const slow = {
    type: 'stdio',
    command: process.execPath,
    args: [join(import.meta.dir, '../test/support/slow-mcp.ts'), String(SLOW_START_MS), SLOW_TEXT, ready],
  };
  writeFileSync(join(config, '.claude.json'), JSON.stringify({ mcpServers: spec.slow ? { slow } : {} }));
  // Tools behind the tool search, as with the real API; with another API address claude leaves it off by itself.
  const env = { ENABLE_TOOL_SEARCH: 'true', ...(spec.userWait?.settings && { [WAIT]: spec.userWait.settings }) };
  writeFileSync(join(config, 'settings.json'), JSON.stringify({ env }));

  const api = localApi((_, n) => model(n, ready));
  const factory: typeof query = ({ prompt, options }) => {
    const local: Options = { ...atLocalApi(options!, api.url), persistSession: false };
    if (spec.sdkDefault) local.env = { ...local.env, [WAIT]: undefined };
    return query({ prompt, options: local });
  };
  const log = createLogger('warn');
  const guard = new ClaudeGuard();
  const driver = new SdkDriver(
    () => bench.claudePath,
    log,
    'vibench-dispatcher/start-bench',
    factory,
    guard,
    bench.proxy.url,
    undefined,
    undefined,
    stateDir,
  );
  const done = Promise.withResolvers<DriverEvent>();
  const onEvent = (event: DriverEvent) => {
    if (event.type === 'exited' || (event.type === 'message' && event.message.type === 'result')) done.resolve(event);
  };
  const open: OpenOptions = {
    permissions: 'full',
    cwd,
    planMode: false,
    model: MODEL,
    interactive: false,
    systemAppend: 'Name: start-bench',
    claudeAuth: { mode: 'api_key', apiKey: 'sk-ant-start-bench-not-a-key' },
    env: { VIBENCH_MCP_TOKEN: TOKEN },
    mcpServers: [{ name: 'coordinator', url: bench.mcp.url('/mcp/crd_1/worker'), bearerTokenEnv: 'VIBENCH_MCP_TOKEN' }],
  };
  process.env.CLAUDE_CONFIG_DIR = config;
  if (spec.userWait?.environment) process.env[WAIT] = spec.userWait.environment;
  const openedAt = performance.now();
  try {
    const session = await driver.create(open, onEvent).finally(() => delete process.env[WAIT]);
    try {
      const sentAt = performance.now();
      await session.send('go');
      return await use({ openedAt, sentAt, requests: api.requests, done: done.promise });
    } finally {
      await session.stop();
    }
  } finally {
    await api.stop();
    rmSync(home, { recursive: true, force: true });
  }
}

/** The first request, from opening the session and from sending the input. */
function firstRequest(bench: Bench, spec: Case) {
  return withSession(
    bench,
    spec,
    () => ({ text: 'ok' }),
    async ({ openedAt, sentAt, requests, done }) => {
      const end = await within(20_000, done);
      const first = requests[0];
      if (!first) throw new Error(`${spec.name}: claude sent no request; ${JSON.stringify(end)?.slice(0, 500)}`);
      return { opened: Math.round(first.at - openedAt), sent: Math.round(first.at - sentAt) };
    },
  );
}

/** The slow server is not there for the first request. Once it is, claude finds its tool and calls it. */
function lateTool(bench: Bench): Promise<string[]> {
  const model: Model = (n, ready) =>
    [
      {
        tool: 'Bash',
        input: { command: `until [ -e '${ready}' ]; do sleep 0.05; done; sleep 0.2`, description: 'Wait' },
      },
      { tool: 'ToolSearch', input: { query: `select:mcp__slow__${SLOW_TOOL}` } },
      { tool: `mcp__slow__${SLOW_TOOL}`, input: {} },
    ][n] ?? { text: 'ok' };
  return withSession(
    bench,
    { slow: true },
    model,
    async (session) => {
      await within(20_000, session.done);
      const [first, , searched, called] = session.requests;
      const missing = [
        [!!first && !first.text.includes(SLOW_TOOL), 'the first request does not know the tool yet'],
        [
          !!searched?.tools.some(({ name }) => name === `mcp__slow__${SLOW_TOOL}`) ||
            !!searched?.text.includes('tool_reference'),
          'the tool is found by a search',
        ],
        [!!called?.text.includes(SLOW_TEXT), 'a call of it is answered'],
      ] as const;
      return missing.filter(([ok]) => !ok).map(([, what]) => what);
    },
  );
}

const within = <T>(ms: number, promise: Promise<T>): Promise<T | undefined> =>
  Promise.race([promise, Bun.sleep(ms).then(() => undefined)]);

const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!;

// ---------- the two commands ----------

async function bench(claudePath: string, names: string[] | undefined, reps: number, json: boolean): Promise<boolean> {
  const cases = names?.length ? CASES.filter(({ name }) => names.includes(name)) : CASES;
  const proxy = await refusingProxy();
  const mcp = new FakeMcpServer(freePort(), TOKEN);
  mcp.start();
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'vibench-start-bench-')));
  const context: Bench = { claudePath, proxy, mcp, root };
  const taken = new Map(cases.map(({ name }) => [name, [] as { opened: number; sent: number }[]]));
  const failures: string[] = [];
  let late: string[] | undefined;
  try {
    // One round after the other, so that whatever else the machine does meets every case alike.
    for (let rep = 0; rep < reps; rep++)
      for (const spec of cases) taken.get(spec.name)!.push(await firstRequest(context, spec));
    if (!names?.length) late = await lateTool(context);
  } finally {
    await mcp.stop();
    proxy.stop();
    rmSync(root, { recursive: true, force: true });
  }
  const rows = cases.map((spec) => {
    const runs = taken.get(spec.name)!;
    const opened = median(runs.map((run) => run.opened));
    const sent = median(runs.map((run) => run.sent));
    if (sent > WAITED_MS !== spec.waits)
      failures.push(`${spec.name}: ${sent} ms, ${spec.waits ? 'under' : 'over'} ${WAITED_MS}`);
    return { case: spec.name, opened, sent, runs: runs.map((run) => run.sent), note: spec.note };
  });
  failures.push(...(late ?? []).map((what) => `late tool: not true that ${what}`));
  if (json) console.log(JSON.stringify({ rows, late, failures, refused: Object.fromEntries(proxy.refused) }, null, 2));
  else {
    console.log('median ms until the first request, from opening the session and from sending the input');
    for (const row of rows)
      console.log(
        `${row.case.padEnd(22)} ${String(row.opened).padStart(6)} ${String(row.sent).padStart(6)}   ${row.note} (${row.runs.join(', ')})`,
      );
    if (late) console.log(`late tool: ${late.length ? 'FAIL' : 'found and called once its server had connected'}`);
    console.log(refusedText(proxy));
    for (const failure of failures) console.log(`FAIL ${failure}`);
  }
  return failures.length === 0;
}

async function inspect(claudePath: string, times: number): Promise<boolean> {
  const stateDir = mkdtempSync(join(tmpdir(), 'vibench-start-bench-'));
  const log = createLogger('info', (line) => process.stderr.write(line));
  const driver = new SdkDriver(
    () => claudePath,
    log,
    'vibench-dispatcher/start-bench',
    query,
    new ClaudeGuard(),
    claudeProxy(),
    undefined,
    undefined,
    stateDir,
  );
  const runs: { ms: number; models: number }[] = [];
  try {
    for (let n = 1; n <= times; n++) {
      const from = performance.now();
      const { models, authenticated, version } = await driver.inspect(AbortSignal.timeout(25_000));
      runs.push({ ms: Math.round(performance.now() - from), models: models.length });
      console.log(
        `${String(n).padStart(2)}  ${String(runs.at(-1)!.ms).padStart(5)} ms  ${models.length} models  ${version}${authenticated ? '' : '  not logged in'}`,
      );
    }
  } finally {
    await driver.close();
    rmSync(stateDir, { recursive: true, force: true });
  }
  const ms = median(runs.map((run) => run.ms));
  const counts = [...new Set(runs.map((run) => run.models))];
  console.log(`median ${ms} ms, models ${counts.join(', ')}`);
  if (ms > 1000) console.log('FAIL the median is over 1000 ms');
  if (counts.length > 1) console.log('FAIL the number of models differs');
  return ms <= 1000 && counts.length === 1;
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      case: { type: 'string', multiple: true },
      reps: { type: 'string', default: '3' },
      json: { type: 'boolean', default: false },
      inspect: { type: 'boolean', default: false },
    },
  });
  const unknown = values.case?.filter((name) => !CASES.some((spec) => spec.name === name)) ?? [];
  if (unknown.length)
    throw new Error(`unknown case ${unknown.join(', ')}; known: ${CASES.map(({ name }) => name).join(', ')}`);
  // As a dispatcher outside any claude session: a session hands its own settings on to what runs in it, this wait too.
  for (const name of Object.keys(process.env)) if (/^(CLAUDE|ANTHROPIC_|HERDR_)/.test(name)) delete process.env[name];
  const claudePath = resolveClaudePath(process.env.VIBENCH_CLAUDE_PATH, process.env.PATH);
  if (!claudePath) throw new Error('claude was not found in PATH');
  const ok = values.inspect
    ? await inspect(claudePath, Number(positionals[0] ?? 10))
    : await bench(claudePath, values.case, Number(values.reps), values.json);
  process.exit(ok ? 0 : 1);
}

await main();
