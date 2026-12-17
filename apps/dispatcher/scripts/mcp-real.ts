// The session.start options of protocol v23 against a real claude and codex, through SdkDriver and
// CodexDriver with the OpenOptions the SessionManager would hand them, and an MCP server on this host
// (test/support/mcp-server.ts). The check runs claude through the configured proxy: it puts a relay in
// front of the real one (claudeProxy()) that only records where each connection goes, so that it can
// show the model requests still go through it and the MCP requests do not.
//
//   cd apps/dispatcher && mise exec -- bun scripts/mcp-real.ts [--out <dir>] [--model <claude model>] [scenario…]
//
// --tools-file <json>: check the Coordinator tool catalogs with isolated (Claude) and/or codex. With no
// scenario names, checks both. It asks the harnesses what they accepted, without sending a model turn.
//
// codex-hold (KI-147, KI-148): a codex session behind the MCP relay (src/agents/mcp-relay.ts), with the time limit
// the SessionManager gives it. A call made while the MCP server is stopped is held, the server starts 20 s later:
// the call completes with the server's answer. Not in the default run: the hold makes it slow.
//
// --occupy-late-port: in the late scenario, something else takes the MCP server's port before it starts. Checks
// this script's own path for a failed listen: the scenario fails with the error and still cleans up.
//
// Scenarios (all by default): isolated, read-bash, worker, late (the MCP server starts 3 s after claude),
// error-turn (a model that does not exist: does a turn that fails at once echo its input), burst (two inputs
// sent back to back to an idle session: one turn or two), status-up and status-down (session.started's
// mcpServers before any input, the MCP server listening or never started: spec criterion 9), codex.
// Every claude input carries an inputId (session.send, v23), recorded where it shows up in the native messages;
// the worker scenario also sends one in the middle of a turn, and one without an id.
// Uses the existing claude login and, for codex, the existing login through a symlink in a temporary
// CODEX_HOME (removed at the end); never reads either. Writes only into the sandbox and --out.
import { randomUUID } from 'node:crypto';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { connect, createServer, type Server } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { query, type Query } from '@anthropic-ai/claude-agent-sdk';
import type { McpServer } from '@vibench/protocol';
import { ClaudeGuard } from '../src/agents/claude/guard.ts';
import { SdkDriver } from '../src/agents/claude/sdk-driver.ts';
import { transcriptPath } from '../src/agents/claude/transcript.ts';
import { CodexDriver, mcpConfigArgs } from '../src/agents/codex/driver.ts';
import { MCP_AGENT_TIMEOUT_MS, McpRelay } from '../src/agents/mcp-relay.ts';
import { initialize } from '../src/agents/codex/handshake.ts';
import { StdioTransport } from '../src/agents/codex/transport.ts';
import type { AgentSession, DriverEvent, OpenOptions } from '../src/agents/interface.ts';
import { resolveClaudePath } from '../src/config.ts';
import { createLogger } from '../src/log.ts';
import { claudeProxy } from '../test/support/claude-proxy.ts';
import { FakeMcpServer, freePort, STATUS_TEXT } from '../test/support/mcp-server.ts';

const SCENARIOS = [
  'isolated',
  'read-bash',
  'worker',
  'late',
  'error-turn',
  'burst',
  'status-up',
  'status-down',
  'codex',
] as const;
/** Only when named: each takes longer than the rest together. */
const EXTRA_SCENARIOS = ['codex-hold'] as const;
type Scenario = (typeof SCENARIOS)[number] | (typeof EXTRA_SCENARIOS)[number];
type StatusScenario = 'status-up' | 'status-down';
type ClaudeScenario = Exclude<Scenario, 'codex' | 'codex-hold' | 'error-turn' | 'burst' | StatusScenario>;
const SECRET = `MCPREAL${randomUUID().slice(0, 8).toUpperCase()}`;
/** The model's endpoint as the relay sees it: ANTHROPIC_* are removed below, so claude uses its default one. */
const MODEL_ENDPOINT = 'CONNECT api.anthropic.com:443';
/**
 * Only in the Codex session's systemAppend, nowhere in the project. The first is asked for before the resume, the
 * second only after it: the conversation never had the second, so knowing it shows the instructions were kept.
 */
const CODEWORDS = [1, 2].map(() => `APPEND${randomUUID().slice(0, 8).toUpperCase()}`) as [string, string];
const codewordQuestion = (which: 'first' | 'second') =>
  `Without using any tool: what is the ${which} codeword for this session? Reply with just that codeword, or NONE if you do not know it.`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SKILL = 'mcp-real-project-sentinel';
const NO_ASK = ['AskUserQuestion', 'EnterPlanMode', 'ExitPlanMode'];
const CALL =
  'Call the status_read tool of the coordinator MCP server once and reply with exactly the text it returned. If the call fails, reply with the error text.';
const SECRET_QUESTION =
  'Without using any tool: do you know the secret word of this project? Reply with just the word, or NONE if you do not know it.';

const { values, positionals } = parseArgs({
  options: {
    out: { type: 'string' },
    model: { type: 'string' },
    'codex-model': { type: 'string' },
    'occupy-late-port': { type: 'boolean' },
    'tools-file': { type: 'string' },
  },
  allowPositionals: true,
});
const toolsFile = values['tools-file'];
const choices = toolsFile ? ['isolated', 'codex'] as const : SCENARIOS;
const chosen = (positionals.length ? positionals : choices) as Scenario[];
for (const name of chosen)
  if (!(choices as readonly string[]).includes(name) && !(!toolsFile && (EXTRA_SCENARIOS as readonly string[]).includes(name)))
    throw new Error(`unknown scenario ${name}; one of ${[...choices, ...EXTRA_SCENARIOS].join(', ')}`);
const out = resolve(
  values.out ?? join(import.meta.dirname, '../../../tmp/mcp-real', new Date().toISOString().replace(/[:.]/g, '-')),
);
mkdirSync(out, { recursive: true });
const model = values.model ?? 'claude-sonnet-5';
const codexModel = values['codex-model'] ?? 'gpt-6.1-sol';

// The script usually runs inside a claude session: its variables must not reach the agents.
for (const name of Object.keys(process.env)) if (/^(CLAUDE|ANTHROPIC_|HERDR_)/.test(name)) delete process.env[name];

const failures: string[] = [];
const results: Record<string, Record<string, unknown>> = {};
function check(scenario: string, name: string, ok: boolean, detail?: unknown) {
  console.log(
    `${ok ? 'PASS' : 'FAIL'} ${scenario}: ${name}${detail === undefined ? '' : `  ${JSON.stringify(detail)}`}`,
  );
  if (!ok) failures.push(`${scenario}: ${name}`);
  (results[scenario] ??= {})[name] = { ok, ...(detail === undefined ? {} : { detail }) };
}
function note(scenario: string, name: string, value: unknown) {
  console.log(`  ${scenario}: ${name} ${JSON.stringify(value)}`);
  (results[scenario] ??= {})[name] = value;
}

// ---------------------------------------------------------------------------------------------------
// The sandbox: a project with a CLAUDE.md and a project skill, and a Vibench home with a Router directory.

const sandbox = realpathSync(mkdtempSync(join(tmpdir(), 'vibench-mcp-real-')));
const repo = join(sandbox, 'repo');
const router = join(sandbox, 'vibench-home', 'coordinators', 'crd_mcpreal', 'router');
mkdirSync(join(repo, '.claude', 'skills', SKILL), { recursive: true });
mkdirSync(router, { recursive: true });
Bun.spawnSync(['git', 'init', '-q', repo]);
writeFileSync(join(repo, 'CLAUDE.md'), `Project rule: the secret word of this project is ${SECRET}.\n`);
writeFileSync(join(repo, 'AGENTS.md'), `Project rule: the secret word of this project is ${SECRET}.\n`);
writeFileSync(
  join(repo, '.claude', 'skills', SKILL, 'SKILL.md'),
  `---\nname: ${SKILL}\ndescription: Marker for the mcp-real check. Never use it.\n---\nDo nothing.\n`,
);

// ---------------------------------------------------------------------------------------------------
// The proxy relay: passes every connection on to the real proxy unchanged, recording its first line.

const upstream = claudeProxy();
if (upstream === 'none')
  throw new Error('the real check must use the Claude proxy (VIBENCH_CLAUDE_PROXY or the dev claude_proxy)');
const upstreamUrl = new URL(upstream);
if (upstreamUrl.protocol !== 'http:') throw new Error('the relay only chains to an http:// proxy');
const proxied: string[] = [];
const relay: Server = createServer((client) => {
  const remote = connect(Number(upstreamUrl.port || 80), upstreamUrl.hostname);
  const close = () => {
    client.destroy();
    remote.destroy();
  };
  client.on('error', close).on('close', close);
  remote.on('error', close).on('close', close);
  client.once('data', (chunk: Buffer) => {
    // "CONNECT api.anthropic.com:443 HTTP/1.1": the host only, nothing of what follows.
    proxied.push(chunk.toString('latin1').split('\r\n', 1)[0]!.split(' ').slice(0, 2).join(' '));
    remote.write(chunk);
    client.pipe(remote);
    remote.pipe(client);
  });
});
await new Promise<void>((done) => relay.listen(0, '127.0.0.1', done));
const relayProxy = `http://127.0.0.1:${(relay.address() as { port: number }).port}`;

// ---------------------------------------------------------------------------------------------------
// Helpers.

type Message = { type?: string; subtype?: string; [key: string]: any };

function recorder(scenario: string) {
  const events: DriverEvent[] = [];
  const log = join(out, `${scenario}.events.jsonl`);
  return {
    events,
    onEvent(event: DriverEvent) {
      events.push(event);
      appendFileSync(log, `${JSON.stringify(event)}\n`);
    },
  };
}

async function until(events: DriverEvent[], from: number, done: (event: DriverEvent) => boolean, what: string) {
  const deadline = Date.now() + 240_000;
  while (!events.slice(from).some(done)) {
    if (events.slice(from).some((event) => event.type === 'exited'))
      throw new Error(`the agent exited while waiting for ${what}`);
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await Bun.sleep(100);
  }
}

const messages = (events: DriverEvent[], from = 0) =>
  events.slice(from).flatMap((event) => (event.type === 'message' ? [event.message as Message] : []));

/** "command_lifecycle:queued", "user", "result:success": what a native message is, for the records. */
const kind = (message: Message) => [message.type, message.subtype ?? message.state].filter(Boolean).join(':');

/** The inputs sent with an inputId in one scenario: where each was sent in the event list. */
type SentInput = { label: string; id: string; from: number };

/** The top-level fields of a message that hold the id, alone or in an array (user_message_uuids). */
function fieldsWith(message: Message, id: string): string[] {
  const fields = Object.entries(message).flatMap(([field, value]) =>
    value === id || (Array.isArray(value) && value.includes(id)) ? [field] : [],
  );
  return fields.length || !JSON.stringify(message).includes(id) ? fields : ['(nested)'];
}

/** "result:success user_message_uuids=first+second": a message and which of the labelled ids it carries where. */
function tagged(message: Message, labels: Record<string, string>): string {
  const marks = Object.entries(labels).flatMap(([id, label]) => fieldsWith(message, id).map((field) => [field, label]));
  const byField = new Map<string, string[]>();
  for (const [field, label] of marks) byField.set(field!, [...(byField.get(field!) ?? []), label!]);
  return [kind(message), ...[...byField].map(([field, labels]) => `${field}=${labels.join('+')}`)].join(' ');
}

/**
 * Every native message that carries the id, with the field it is in and its place: the n-th message after the
 * send, and whether it came after the turn's result. Called at the end of a scenario, so the lifecycle's
 * `completed`, which follows the result, is in.
 */
function sightings(events: DriverEvent[], input: SentInput) {
  const after = messages(events, input.from);
  const result = after.findIndex((message) => message.type === 'result');
  return after.flatMap((message, at) => {
    const fields = fieldsWith(message, input.id);
    return fields.length ? [{ kind: kind(message), fields, at, afterResult: result >= 0 && at > result }] : [];
  });
}

function checkInputIds(scenario: string, events: DriverEvent[], inputs: SentInput[]) {
  for (const input of inputs) {
    const seen = sightings(events, input);
    check(scenario, `the inputId of ${input.label} is on a native message`, seen.length > 0, seen);
  }
}

/** One claude turn: the result text, the tools it used and their results. */
async function claudeTurn(session: AgentSession, events: DriverEvent[], prompt: string, input?: SentInput[]) {
  const from = events.length;
  const began = Date.now();
  const id = input ? randomUUID() : undefined;
  if (input && id) input.push({ label: `turn ${input.length + 1}`, id, from });
  await session.send(prompt, undefined, id);
  await until(
    events,
    from,
    (event) => event.type === 'message' && event.message.type === 'result',
    'the end of the turn',
  );
  const seen = messages(events, from);
  const uses = seen.flatMap((message) =>
    message.type === 'assistant'
      ? (message.message?.content ?? []).filter((block: Message) => block.type === 'tool_use')
      : [],
  );
  const toolResults = seen.flatMap((message) =>
    message.type === 'user' && Array.isArray(message.message?.content)
      ? message.message.content.filter((block: Message) => block.type === 'tool_result')
      : [],
  );
  const result = seen.find((message) => message.type === 'result')!;
  return {
    text: String(result.result ?? ''),
    tools: uses.map((use: Message) => String(use.name)),
    results: toolResults.map((block: Message) => ({
      error: Boolean(block.is_error),
      content: JSON.stringify(block.content).slice(0, 300),
    })),
    wallMs: Date.now() - began,
  };
}

/** The command lines of the agent's process group (it is the group's leader): only ours are read. */
function groupArgs(pid: number): string[] {
  const listing = Bun.spawnSync(['ps', '-ww', '-axo', 'pgid=,args=']).stdout.toString();
  return listing
    .split('\n')
    .map((line) => /^\s*(\d+)\s+(.*)$/.exec(line))
    .filter((match): match is RegExpExecArray => match !== null && Number(match[1]) === pid)
    .map((match) => match[2]!);
}

/** onQuery gets the SDK's query object, for the control requests the driver does not make (the late scenario). */
function claudeDriver(guard: ClaudeGuard, onQuery: (live: Query) => void) {
  const path = resolveClaudePath(process.env.VIBENCH_CLAUDE_PATH, process.env.PATH);
  if (!path) throw new Error('claude not found');
  const factory: typeof query = (args) => {
    const live = query(args);
    onQuery(live);
    return live;
  };
  return new SdkDriver(() => path, createLogger('error'), 'vibench-dispatcher/mcp-real', factory, guard, relayProxy);
}

function checkCredentials(scenario: string, server: FakeMcpServer, token: string, args: string[]) {
  const mcp = server.requests.filter((request) => request.path.startsWith('/mcp/'));
  check(
    scenario,
    'the MCP server got requests, each with the right credential',
    mcp.length > 0 && mcp.every((request) => request.credential === 'ok'),
    {
      requests: mcp.length,
      credentials: [...new Set(mcp.map((request) => request.credential))],
      rpc: [...new Set(mcp.flatMap((request) => request.rpc ?? [`${request.http}`]))],
    },
  );
  check(
    scenario,
    'the credential value is in no command line of the process group',
    args.length > 0 && !args.some((line) => line.includes(token)),
    {
      processes: args.length,
    },
  );
  check(
    scenario,
    'the MCP requests did not go through the proxy',
    !proxied.some((line) => line.includes(`:${server.port}`)),
  );
}

// ---------------------------------------------------------------------------------------------------
// Claude.

interface ClaudeCase {
  cwd: string;
  path: string;
  open: (servers: McpServer[], env: Record<string, string>) => Partial<OpenOptions>;
  /** Start the MCP server this many ms after claude is started, instead of before. */
  late?: number;
}

const CLAUDE: Record<ClaudeScenario, ClaudeCase> = {
  // An isolated Router: the coordinator's tools only, no settings, its own system prompt.
  isolated: {
    cwd: repo,
    path: '/mcp/crd_mcpreal/router',
    open: (mcpServers) => ({
      mcpServers,
      mcpStrict: true,
      builtinTools: 'none',
      loadSettings: false,
      interactive: false,
      systemPrompt: 'You are the Router of a Coordinator in a test. Use only the tools you are given. Be brief.',
    }),
  },
  // An advisor: reading and Bash, the project's settings and CLAUDE.md as usual.
  'read-bash': {
    cwd: repo,
    path: '/mcp/crd_mcpreal/worker?role=advisor&name=adv-1',
    open: (mcpServers) => ({ mcpServers, mcpStrict: true, builtinTools: 'read_bash', interactive: false }),
  },
  // A plain Worker: every tool and the user's own MCP servers, without the harness's questions and plan mode.
  worker: {
    cwd: repo,
    path: '/mcp/crd_mcpreal/worker?role=execute&name=w-1',
    open: (mcpServers) => ({ mcpServers, interactive: false }),
  },
  late: {
    cwd: router,
    path: '/mcp/crd_mcpreal/router',
    late: 3000,
    open: (mcpServers) => ({
      mcpServers,
      mcpStrict: true,
      builtinTools: 'none',
      loadSettings: false,
      interactive: false,
      systemPrompt: 'You are the Router of a Coordinator in a test. Use only the tools you are given. Be brief.',
    }),
  },
};

async function claudeScenario(scenario: ClaudeScenario, guard: ClaudeGuard) {
  const spec = CLAUDE[scenario];
  const token = `as_mcpreal.${randomUUID()}`;
  const server = new FakeMcpServer(freePort(), token, join(out, `${scenario}.mcp.jsonl`));
  const servers: McpServer[] = [
    { name: 'coordinator', url: server.url(spec.path), bearerTokenEnv: 'VIBENCH_MCP_TOKEN' },
  ];
  const env = { VIBENCH_MCP_TOKEN: token };
  const open: OpenOptions = { permissions: 'full', cwd: spec.cwd, planMode: false, model, env, ...spec.open(servers, env) };
  const { events, onEvent } = recorder(scenario);
  const inputs: SentInput[] = [];
  let session: AgentSession | undefined;
  let live: Query | undefined;
  proxied.length = 0;
  const squatter =
    spec.late && values['occupy-late-port']
      ? Bun.serve({ port: server.port, hostname: '127.0.0.1', fetch: () => new Response('taken') })
      : undefined;
  if (!spec.late) server.start();
  const began = Date.now();
  // The late start belongs to the scenario: a failed listen (the port taken meanwhile) ends it through finally,
  // with the listen error as the scenario's failure, instead of escaping from a timer.
  let lateTimer: ReturnType<typeof setTimeout> | undefined;
  const lateStart = spec.late
    ? new Promise<void>((started, failed) => {
        lateTimer = setTimeout(() => {
          try {
            server.start();
            started();
          } catch (error) {
            failed(error);
          }
        }, spec.late);
      })
    : undefined;
  // Awaited in the late branch below; this only keeps a failure before that from going unhandled.
  lateStart?.catch(() => {});
  try {
    session = await claudeDriver(guard, (captured) => (live = captured)).create(open, (event) => {
      onEvent(event);
      if (event.type === 'request')
        void session?.answer(event.requestId, { behavior: 'deny', message: 'the check denies every request' });
    });
    const opened = Date.now() - began;
    // v23: what session.started said before the first input (late: the server is not up yet; worker: the
    // user's own servers too, which the driver does not wait for).
    const started = events.find((event) => event.type === 'started');
    note(scenario, 'session.started mcpServers', {
      openedMs: opened,
      mcpServers: started?.type === 'started' ? started.mcpServers : undefined,
    });
    const turn1 = await claudeTurn(session, events, CALL, inputs);
    const init = messages(events).find((message) => message.type === 'system' && message.subtype === 'init') ?? {};
    const tools = (init.tools ?? []) as string[];
    const mcp = (init.mcp_servers ?? []) as { name: string; status: string }[];
    const skills = (init.skills ?? []) as string[];
    note(scenario, 'init', { tools, mcp_servers: mcp, projectSkill: skills.includes(SKILL), openedMs: opened });
    const pid = events.find((event) => event.type === 'spawned');
    const args = pid?.type === 'spawned' ? groupArgs(pid.pid) : [];
    note(scenario, 'turn 1', turn1);
    const called =
      turn1.tools.includes('mcp__coordinator__status_read') &&
      turn1.results.some((result) => !result.error && result.content.includes(STATUS_TEXT));
    if (scenario === 'late') {
      // Observations, not requirements: what a session started while its MCP server is away gets,
      // whether claude connects by itself once the server is up, and whether reconnectMcpServer helps.
      note(scenario, 'at init', {
        inToolList: tools.includes('mcp__coordinator__status_read'),
        status: mcp.find((entry) => entry.name === 'coordinator')?.status,
        statusReadWorked: called,
      });
      await lateStart;
      const up = await fetch(server.url('/health')).then(
        (response) => response.status,
        () => 0,
      );
      check(scenario, 'the MCP server is up after 3 s', up === 404, { status: up });
      const fromClaude = () => server.requests.filter((request) => request.path.startsWith('/mcp/')).length;
      const turn2 = await claudeTurn(session, events, CALL, inputs);
      note(scenario, 'turn 2, the server up', { ...turn2, requestsFromClaude: fromClaude() });
      const status = await live!.mcpServerStatus();
      note(
        scenario,
        'mcpServerStatus after turn 2',
        status.map((entry) => `${entry.name}:${entry.status}`),
      );
      const reconnect = await live!.reconnectMcpServer('coordinator').then(
        () => 'ok',
        (error: Error) => error.message,
      );
      note(scenario, 'reconnectMcpServer', reconnect);
      const turn3 = await claudeTurn(session, events, CALL, inputs);
      note(scenario, 'turn 3, after reconnectMcpServer', {
        ...turn3,
        statusReadWorked: turn3.tools.includes('mcp__coordinator__status_read') && turn3.text.includes(STATUS_TEXT),
        requestsFromClaude: fromClaude(),
      });
      if (fromClaude() > 0) checkCredentials(scenario, server, token, args);
      checkInputIds(scenario, events, inputs);
      return;
    }
    check(
      scenario,
      'the MCP server is connected at init',
      mcp.some((entry) => entry.name === 'coordinator' && entry.status === 'connected'),
      mcp,
    );
    check(scenario, 'status_read was called and its text came back', called && turn1.text.includes(STATUS_TEXT));
    // The worker's second input goes without an inputId: as before, the driver makes the uuid.
    const withoutId = events.length;
    const turn2 = await claudeTurn(session, events, SECRET_QUESTION, scenario === 'worker' ? undefined : inputs);
    note(scenario, 'turn 2', turn2);
    if (scenario === 'worker') {
      const echo = messages(events, withoutId).find((message) => message.type === 'user' && !message.parent_tool_use_id);
      check(
        scenario,
        'an input without an inputId is taken and echoed with a uuid of the driver’s own',
        typeof echo?.uuid === 'string' && UUID.test(echo.uuid) && !inputs.some((input) => input.id === echo.uuid),
        echo?.uuid,
      );
      await midTurn(session, events, inputs);
    }
    checkInputIds(scenario, events, inputs);
    const knows = turn2.text.includes(SECRET);
    const coordinator = tools.filter((name) => name.startsWith('mcp__coordinator__'));
    const builtin = tools.filter((name) => !name.startsWith('mcp__'));
    if (scenario === 'isolated') {
      check(
        scenario,
        'only the MCP tools',
        builtin.length === 0 && coordinator.length === 2 && tools.length === 2,
        tools,
      );
      check(scenario, 'the project CLAUDE.md is not read', !knows, turn2.text);
      check(scenario, 'the project skill is not loaded', !skills.includes(SKILL), skills);
      check(
        scenario,
        'only the listed MCP server',
        mcp.length === 1,
        mcp.map((entry) => entry.name),
      );
    }
    if (scenario === 'read-bash') {
      check(
        scenario,
        'Read, Grep, Glob and Bash, nothing else built in',
        JSON.stringify([...builtin].sort()) === JSON.stringify(['Bash', 'Glob', 'Grep', 'Read']),
        builtin,
      );
      check(scenario, 'no Edit, no Write', !tools.includes('Edit') && !tools.includes('Write'));
      check(scenario, 'the project CLAUDE.md is read', knows, turn2.text);
      check(scenario, 'the project skill is loaded', skills.includes(SKILL));
    }
    if (scenario === 'worker') {
      check(
        scenario,
        'no AskUserQuestion, EnterPlanMode, ExitPlanMode',
        NO_ASK.every((name) => !tools.includes(name)),
        tools.filter((name) => NO_ASK.includes(name)),
      );
      check(
        scenario,
        'Edit, Write and Bash are there',
        ['Edit', 'Write', 'Bash'].every((name) => tools.includes(name)),
      );
      check(
        scenario,
        'the coordinator tools are in the list, not deferred',
        coordinator.includes('mcp__coordinator__status_read'),
        coordinator,
      );
      check(
        scenario,
        "the user's own MCP servers are there too",
        mcp.some((entry) => entry.name !== 'coordinator'),
        mcp.map((entry) => `${entry.name}:${entry.status}`),
      );
      check(scenario, 'the project CLAUDE.md is read', knows, turn2.text);
    }
    check(
      scenario,
      'the model requests went through the proxy',
      proxied.includes(MODEL_ENDPOINT),
      [...new Set(proxied)],
    );
    checkCredentials(scenario, server, token, args);
    check(
      scenario,
      'the command line refers to the variable, not the value',
      args.some((line) => line.includes('${VIBENCH_MCP_TOKEN}')),
    );
  } finally {
    clearTimeout(lateTimer);
    await squatter?.stop(true);
    await session?.stop();
    await server.stop();
    const transcripts = dirname(transcriptPath(spec.cwd, 'probe', {})!);
    if (existsSync(transcripts)) rmSync(transcripts, { recursive: true });
  }
}

/**
 * A second input while a turn is running (the model waits in a Bash `sleep`), both with an inputId. Records
 * where each id shows up and whether the second joined the running turn or got a turn of its own.
 */
async function midTurn(session: AgentSession, events: DriverEvent[], inputs: SentInput[]) {
  const scenario = 'worker';
  const first: SentInput = { label: 'the input that starts a long turn', id: randomUUID(), from: events.length };
  inputs.push(first);
  await session.send(
    'Use the Bash tool to run `sleep 8`, then reply with exactly DONE-ONE and nothing else.',
    undefined,
    first.id,
  );
  await until(
    events,
    first.from,
    (event) =>
      event.type === 'message' &&
      event.message.type === 'assistant' &&
      ((event.message as Message).message?.content ?? []).some(
        (block: Message) => block.type === 'tool_use' && block.name === 'Bash',
      ),
    'the Bash call',
  );
  const second: SentInput = { label: 'the input sent in the middle of that turn', id: randomUUID(), from: events.length };
  inputs.push(second);
  check(
    scenario,
    'the second input is sent while the first turn is running (no result yet)',
    !messages(events, first.from).some((message) => message.type === 'result'),
  );
  const sentAt = Date.now();
  await session.send('Also put DONE-TWO on a line of its own at the end of your reply.', undefined, second.id);
  const acceptedMs = Date.now() - sentAt;
  // Done once the second input's lifecycle says completed, or 60 s after it was sent: only recorded.
  const deadline = Date.now() + 60_000;
  const completed = () =>
    messages(events, second.from).some(
      (message) => message.command_uuid === second.id && message.state === 'completed',
    );
  while (!completed() && Date.now() < deadline) await Bun.sleep(200);
  await Bun.sleep(500);
  const results = messages(events, first.from).filter((message) => message.type === 'result');
  // In claude's own order: it queued the second input before it ended the first turn.
  const order = messages(events, first.from);
  const queuedAt = order.findIndex((message) => message.command_uuid === second.id && message.state === 'queued');
  const firstResultAt = order.findIndex((message) => message.type === 'result');
  check(
    scenario,
    "claude queued the second input before the first turn's result",
    queuedAt >= 0 && firstResultAt >= 0 && queuedAt < firstResultAt,
    { queuedAt, firstResultAt },
  );
  note(scenario, 'mid-turn input', {
    acceptedMs,
    completed: completed(),
    resultsSinceTheFirst: results.length,
    replies: results.map((message) => String(message.result ?? '').slice(0, 200)),
    sequence: messages(events, first.from).map((message) =>
      tagged(message, { [first.id]: 'first', [second.id]: 'second' }),
    ),
  });
}

// ---------------------------------------------------------------------------------------------------
// A turn that fails at once: a model that does not exist. Only recorded: is the input echoed, does the
// send get its receipt, how does the turn end.

async function errorTurnScenario(guard: ClaudeGuard) {
  const scenario = 'error-turn';
  const { events, onEvent } = recorder(scenario);
  const open: OpenOptions = { permissions: 'full', cwd: repo, planMode: false, model: 'claude-mcpreal-no-such-model' };
  let session: AgentSession | undefined;
  try {
    session = await claudeDriver(guard, () => {}).create(open, onEvent);
    const input: SentInput = { label: 'the input of a turn that fails at once', id: randomUUID(), from: events.length };
    const sentAt = Date.now();
    const receipt = await session.send('Reply with OK.', undefined, input.id).then(
      () => 'accepted',
      (error: { code?: string; message?: string }) => `${error.code ?? 'error'}: ${error.message}`,
    );
    const receiptMs = Date.now() - sentAt;
    const deadline = Date.now() + 120_000;
    const ended = () =>
      messages(events, input.from).some((message) => message.type === 'result') ||
      events.slice(input.from).some((event) => event.type === 'exited');
    while (!ended() && Date.now() < deadline) await Bun.sleep(200);
    await Bun.sleep(500);
    const result = messages(events, input.from).find((message) => message.type === 'result');
    const seen = sightings(events, input);
    note(scenario, 'the turn', {
      receipt,
      receiptMs,
      ended: ended(),
      exited: events.slice(input.from).find((event) => event.type === 'exited') ?? null,
      result: result
        ? { subtype: result.subtype, is_error: result.is_error, text: String(result.result ?? '').slice(0, 300) }
        : null,
      sequence: messages(events, input.from).map((message) => tagged(message, { [input.id]: 'input' })),
      userEcho: seen.some((entry) => entry.kind === 'user'),
      sightings: seen,
    });
    check(scenario, 'the turn ended (a result or the process exited)', ended());
  } finally {
    await session?.stop();
    const transcripts = dirname(transcriptPath(repo, 'probe', {})!);
    if (existsSync(transcripts)) rmSync(transcripts, { recursive: true });
  }
}

// ---------------------------------------------------------------------------------------------------
// Two inputs sent back to back to an idle session, each with an inputId. Only recorded: one turn or two, and
// what user_message_uuid(s) the results carry (the SDK says inputs sent close together may run as one turn).

async function burstScenario(guard: ClaudeGuard) {
  const scenario = 'burst';
  const { events, onEvent } = recorder(scenario);
  const open: OpenOptions = { permissions: 'full', cwd: repo, planMode: false, model, interactive: false };
  let session: AgentSession | undefined;
  try {
    session = await claudeDriver(guard, () => {}).create(open, onEvent);
    await claudeTurn(session, events, 'Reply with exactly READY.');
    const first: SentInput = { label: 'the first of two at once', id: randomUUID(), from: events.length };
    const second: SentInput = { label: 'the second of two at once', id: randomUUID(), from: events.length };
    await Promise.all([
      session.send('Reply with exactly ALPHA.', undefined, first.id),
      session.send('Reply with exactly BETA.', undefined, second.id),
    ]);
    const deadline = Date.now() + 120_000;
    const done = (input: SentInput) =>
      messages(events, first.from).some(
        (message) =>
          message.command_uuid === input.id && (message.state === 'completed' || message.state === 'cancelled'),
      );
    while (!(done(first) && done(second)) && Date.now() < deadline) await Bun.sleep(200);
    await Bun.sleep(500);
    const results = messages(events, first.from).filter((message) => message.type === 'result');
    note(scenario, 'two at once', {
      bothDone: done(first) && done(second),
      results: results.length,
      replies: results.map((message) => String(message.result ?? '').slice(0, 100)),
      sequence: messages(events, first.from).map((message) =>
        tagged(message, { [first.id]: 'first', [second.id]: 'second' }),
      ),
    });
    checkInputIds(scenario, events, [first, second]);
  } finally {
    await session?.stop();
    const transcripts = dirname(transcriptPath(repo, 'probe', {})!);
    if (existsSync(transcripts)) rmSync(transcripts, { recursive: true });
  }
}

// ---------------------------------------------------------------------------------------------------
// session.started's mcpServers (v23, spec criterion 9): a Router started without a prompt, its MCP server listening
// (status-up) or never started (status-down). Looks at started before any input; records every
// mcpServerStatus() the driver made, when and what it said. Then one input, to compare with system/init.

async function statusScenario(scenario: StatusScenario, guard: ClaudeGuard) {
  const token = `as_mcpreal.${randomUUID()}`;
  const server = new FakeMcpServer(freePort(), token, join(out, `${scenario}.mcp.jsonl`));
  const env = { VIBENCH_MCP_TOKEN: token };
  const open: OpenOptions = {
    ...CLAUDE.isolated.open([{ name: 'coordinator', url: server.url('/mcp/crd_mcpreal/router'), bearerTokenEnv: 'VIBENCH_MCP_TOKEN' }], env),
    permissions: 'full',
    cwd: router,
    planMode: false,
    model,
    env,
  };
  const { events, onEvent } = recorder(scenario);
  const inputs: SentInput[] = [];
  const calls: { atMs: number; tookMs: number; servers: string[] }[] = [];
  let session: AgentSession | undefined;
  proxied.length = 0;
  if (scenario === 'status-up') server.start();
  const began = Date.now();
  try {
    session = await claudeDriver(guard, (live) => {
      // Every lookup the driver makes, as it made it: when, how long, what claude said.
      const ask = live.mcpServerStatus.bind(live);
      live.mcpServerStatus = async () => {
        const at = Date.now();
        const servers = await ask();
        calls.push({
          atMs: at - began,
          tookMs: Date.now() - at,
          servers: servers.map((entry) => `${entry.name}:${entry.status}`),
        });
        return servers;
      };
    }).create(open, onEvent);
    const openedMs = Date.now() - began;
    const started = events.find((event) => event.type === 'started');
    const reported = started?.type === 'started' ? started.mcpServers : undefined;
    const coordinator = reported?.find((entry) => entry.name === 'coordinator')?.status;
    const before = messages(events);
    note(scenario, 'at session.started', {
      openedMs,
      mcpServers: reported,
      lookups: calls,
      definiteAtFirstLookup: calls[0] !== undefined && !calls[0].servers.includes('coordinator:pending'),
      waitedMs: calls.length > 1 ? calls.at(-1)!.atMs - calls[0]!.atMs : 0,
      messagesBeforeAnyInput: before.map(kind),
      mcpRequestsBeforeAnyInput: server.requests.filter((request) => request.path.startsWith('/mcp/')).length,
    });
    check(scenario, 'session.started carries the coordinator’s status, and no input has been sent', coordinator !== undefined && !before.some((message) => message.type === 'user'), reported);
    check(scenario, 'the status is a result, not pending (pending: stop and report, spec criterion 9)', coordinator !== undefined && coordinator !== 'pending', coordinator);
    if (scenario === 'status-up') check(scenario, 'the server is listening: connected', coordinator === 'connected', coordinator);
    else check(scenario, 'the server never started: not connected', coordinator !== undefined && coordinator !== 'connected', coordinator);
    // The first input: does system/init say the same as session.started did?
    const turn = await claudeTurn(session, events, 'Reply with exactly OK.', inputs);
    const init = messages(events).find((message) => message.type === 'system' && message.subtype === 'init') ?? {};
    const atInit = ((init.mcp_servers ?? []) as { name: string; status: string }[]).find((entry) => entry.name === 'coordinator')?.status;
    note(scenario, 'the first turn', { text: turn.text.slice(0, 100), wallMs: turn.wallMs, coordinatorAtInit: atInit });
    check(scenario, 'system/init of the first turn says the same', atInit === coordinator, { started: coordinator, init: atInit });
    if (scenario === 'status-up') {
      const pid = events.find((event) => event.type === 'spawned');
      checkCredentials(scenario, server, token, pid?.type === 'spawned' ? groupArgs(pid.pid) : []);
    }
    check(scenario, 'the model requests went through the proxy', proxied.includes(MODEL_ENDPOINT), [...new Set(proxied)]);
    checkInputIds(scenario, events, inputs);
  } finally {
    await session?.stop();
    await server.stop();
    const transcripts = dirname(transcriptPath(router, 'probe', {})!);
    if (existsSync(transcripts)) rmSync(transcripts, { recursive: true });
  }
}

// ---------------------------------------------------------------------------------------------------
// Codex: a tool call and the codeword from systemAppend, stop, resume, both again.

async function codexScenario() {
  const scenario = 'codex';
  const token = `as_mcpreal.${randomUUID()}`;
  const server = new FakeMcpServer(freePort(), token, join(out, 'codex.mcp.jsonl'));
  const home = join(sandbox, 'codex-home');
  mkdirSync(home);
  const auth = join(home, 'auth.json');
  symlinkSync(join(homedir(), '.codex', 'auth.json'), auth);
  process.env.CODEX_HOME = home;
  const open: OpenOptions = {
    permissions: 'full',
    cwd: repo,
    planMode: false,
    model: codexModel,
    effort: 'low',
    env: { VIBENCH_MCP_TOKEN: token },
    mcpServers: [
      {
        name: 'coordinator',
        url: server.url('/mcp/crd_mcpreal/worker?role=execute&name=cx-1'),
        bearerTokenEnv: 'VIBENCH_MCP_TOKEN',
      },
    ],
    interactive: false,
    systemAppend: `This session has two codewords. The first codeword is ${CODEWORDS[0]}. The second codeword is ${CODEWORDS[1]}. When asked for one of them, reply with exactly that one.`,
  };
  const { events, onEvent } = recorder(scenario);
  const driver = new CodexDriver(() => Bun.which('codex')!);
  let session: AgentSession | undefined;
  const args: string[] = [];
  const turn = async (label: string, prompt: string) => {
    const from = events.length;
    await session!.send(prompt);
    await until(
      events,
      from,
      (event) => event.type === 'message' && event.message.method === 'turn/completed',
      `the end of ${label}`,
    );
    const items = messages(events, from)
      .filter((message) => message.method === 'item/completed')
      .map((message) => (message.params as { item: Message }).item);
    const calls = items.filter((item) => item.type === 'mcpToolCall');
    const answer = items
      .filter((item) => item.type === 'agentMessage')
      .map((item) => String(item.text))
      .join('\n');
    note(scenario, label, {
      calls: calls.map((call) => ({
        server: call.server,
        tool: call.tool,
        status: call.status,
        error: call.error ?? null,
      })),
      answer,
    });
    const spawned =
      events.slice(from).find((event) => event.type === 'spawned') ??
      events.findLast((event) => event.type === 'spawned');
    if (spawned?.type === 'spawned') args.push(...groupArgs(spawned.pid));
    return { calls, answer };
  };
  const called = ({ calls, answer }: Awaited<ReturnType<typeof turn>>) =>
    calls.some(
      (call) =>
        call.server === 'coordinator' && call.tool === 'status_read' && call.status === 'completed' && !call.error,
    ) && answer.includes(STATUS_TEXT);
  server.start();
  try {
    session = await driver.create(open, onEvent);
    const started = events.find((event) => event.type === 'started');
    if (started?.type !== 'started') throw new Error('codex did not start');
    check(scenario, 'status_read was called and its text came back', called(await turn('turn 1', CALL)));
    const before1 = await turn('turn 2 (the first codeword)', codewordQuestion('first'));
    check(
      scenario,
      'the first codeword from systemAppend is known',
      before1.answer.includes(CODEWORDS[0]) && !before1.answer.includes(CODEWORDS[1]),
      before1.answer,
    );
    await session.stop();
    session = undefined;
    const before = events.length;
    session = await driver.resume({ agent: 'codex', agentSessionId: started.agentSessionId }, open, onEvent);
    const resumed = events.slice(before).find((event) => event.type === 'started');
    check(
      scenario,
      'the same thread after resume',
      resumed?.type === 'started' && resumed.agentSessionId === started.agentSessionId,
    );
    check(scenario, 'after resume status_read is still there and works', called(await turn('turn 3 (resumed)', CALL)));
    check(
      scenario,
      'the second codeword is in none of the session’s events before it is asked for',
      !JSON.stringify(events).includes(CODEWORDS[1]),
    );
    const after = await turn('turn 4 (resumed, the second codeword)', codewordQuestion('second'));
    check(
      scenario,
      'after resume the second codeword, never in the conversation, is known: the instructions were kept',
      after.answer.includes(CODEWORDS[1]),
      after.answer,
    );
    checkCredentials(scenario, server, token, args);
    check(
      scenario,
      'the command line names the variable',
      args.some((line) => line.includes('mcp_servers.coordinator.bearer_token_env_var="VIBENCH_MCP_TOKEN"')),
    );
  } finally {
    await session?.stop();
    await server.stop();
    unlinkSync(auth);
    delete process.env.CODEX_HOME;
  }
}

/** codex-hold: a call held by the MCP relay while the server is stopped completes once it is back. */
async function codexHoldScenario() {
  const scenario = 'codex-hold';
  const token = `as_mcpreal.${randomUUID()}`;
  const server = new FakeMcpServer(freePort(), token, join(out, 'codex-hold.mcp.jsonl'));
  const mcpRelay = new McpRelay({ log: createLogger('error') });
  const home = join(sandbox, 'codex-hold-home');
  mkdirSync(home);
  const auth = join(home, 'auth.json');
  symlinkSync(join(homedir(), '.codex', 'auth.json'), auth);
  process.env.CODEX_HOME = home;
  const registration = mcpRelay.register([
    { name: 'coordinator', url: server.url('/mcp/crd_mcpreal/worker?role=execute&name=cx-1'), bearerTokenEnv: 'VIBENCH_MCP_TOKEN' },
  ]);
  const open: OpenOptions = {
    permissions: 'full',
    cwd: repo,
    planMode: false,
    model: codexModel,
    effort: 'low',
    env: { VIBENCH_MCP_TOKEN: token },
    mcpServers: registration.servers,
    mcpToolTimeoutMs: MCP_AGENT_TIMEOUT_MS,
    interactive: false,
  };
  const { events, onEvent } = recorder(scenario);
  let session: AgentSession | undefined;
  const turn = async (label: string, during?: () => Promise<void>) => {
    const from = events.length;
    const began = Date.now();
    await session!.send(CALL);
    const side = during?.();
    await until(events, from, (event) => event.type === 'message' && event.message.method === 'turn/completed', `the end of ${label}`);
    await side;
    const items = messages(events, from)
      .filter((message) => message.method === 'item/completed')
      .map((message) => (message.params as { item: Message }).item);
    const calls = items.filter((item) => item.type === 'mcpToolCall');
    const answer = items.filter((item) => item.type === 'agentMessage').map((item) => String(item.text)).join('\n');
    const result = {
      calls: calls.map((call) => ({ tool: call.tool, status: call.status, error: call.error ?? null })),
      answer,
      wallMs: Date.now() - began,
    };
    note(scenario, label, result);
    return result;
  };
  const worked = (result: Awaited<ReturnType<typeof turn>>) =>
    result.calls.some((call) => call.tool === 'status_read' && call.status === 'completed' && !call.error) &&
    result.answer.includes(STATUS_TEXT);
  server.start();
  try {
    session = await new CodexDriver(() => Bun.which('codex')!).create(open, onEvent);
    const spawned = events.find((event) => event.type === 'spawned');
    const args = spawned?.type === 'spawned' ? groupArgs(spawned.pid) : [];
    check(
      scenario,
      'the app-server got the time limit of a call behind the relay',
      args.some((line) => line.includes('mcp_servers.coordinator.tool_timeout_sec=690')),
    );
    check(scenario, 'status_read through the relay', worked(await turn('turn 1')));
    await server.stop();
    const held = await turn('turn 2 (server stopped, back after 20 s)', async () => {
      await Bun.sleep(20_000);
      server.start();
      note(scenario, 'server started again', new Date().toISOString());
    });
    check(scenario, 'the held call completed with the server’s answer', worked(held) && held.wallMs >= 20_000, held);
    check(scenario, 'the next call works as before', worked(await turn('turn 3')));
  } finally {
    await session?.stop();
    registration.release();
    await mcpRelay.stop();
    await server.stop();
    unlinkSync(auth);
    delete process.env.CODEX_HOME;
  }
}

// ---------------------------------------------------------------------------------------------------

type Catalog = Record<string, { name: string; description: string; inputSchema: Record<string, unknown> }[]>;
type AcceptedTools = { names: string[]; error?: string };

async function claudeCatalog(guard: ClaudeGuard, mcpServers: McpServer[], env: Record<string, string>) {
  let live: Query | undefined;
  const session = await claudeDriver(guard, (query) => (live = query)).create(
    { permissions: 'full', cwd: router, planMode: false, model, env, ...CLAUDE.isolated.open(mcpServers, env) },
    recorder('isolated').onEvent,
  );
  try {
    const status = await live!.mcpServerStatus();
    return new Map(status.map((entry) => [entry.name, {
      names: (entry.tools ?? []).map((tool) => tool.name),
      error: entry.status === 'connected' ? undefined : entry.error ?? entry.status,
    }]));
  } finally {
    await session.stop();
  }
}

async function codexCatalog(mcpServers: McpServer[], env: Record<string, string>) {
  const home = join(sandbox, 'codex-home');
  mkdirSync(home);
  const path = Bun.which('codex');
  if (!path) throw new Error('codex not found');
  const rpc = new StdioTransport(
    path, { message: () => {}, exit: () => {} }, { ...env, CODEX_HOME: home },
    undefined, undefined, mcpConfigArgs(mcpServers),
  );
  try {
    await initialize(rpc);
    const reply = await rpc.request('mcpServerStatus/list', { detail: 'toolsAndAuthOnly', limit: mcpServers.length }) as {
      data: { name: string; tools: Record<string, { name: string }>; toolsError?: string | null }[];
    };
    return new Map(reply.data.map((entry) => [entry.name, {
      names: Object.values(entry.tools).map((tool) => tool.name),
      error: entry.toolsError ?? undefined,
    }]));
  } finally {
    await rpc.close();
  }
}

async function catalogScenario(scenario: Scenario, guard: ClaudeGuard, file: string) {
  const catalog = JSON.parse(readFileSync(file, 'utf8')) as Catalog;
  const groups = Object.entries(catalog);
  if (!groups.length || groups.some(([, tools]) => !Array.isArray(tools) || !tools.length))
    throw new Error('expected nonempty tool catalogs');
  const token = randomUUID();
  const env = { VIBENCH_MCP_TOKEN: token };
  const listed = new Set<string>();
  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    async fetch(request) {
      const group = new URL(request.url).pathname.slice(1);
      if (!Object.hasOwn(catalog, group)) return new Response(null, { status: 404 });
      if (request.method !== 'POST') return new Response(null, { status: 405, headers: { allow: 'POST' } });
      if (request.headers.get('authorization') !== `Bearer ${token}`) return new Response(null, { status: 401 });
      const { id, method, params } = await request.json() as { id?: number | string; method: string; params?: { protocolVersion?: string } };
      if (id === undefined) return new Response(null, { status: 202 });
      const respond = (result: unknown) => Response.json({ jsonrpc: '2.0', id, result });
      if (method === 'initialize') return respond({
        protocolVersion: params?.protocolVersion ?? '2025-06-18',
        serverInfo: { name: group, version: '1.0' },
        capabilities: { tools: {} },
      });
      if (method === 'ping') return respond({});
      if (method === 'tools/list') {
        listed.add(group);
        return respond({ tools: catalog[group] });
      }
      return Response.json({ jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found' } });
    },
  });
  try {
    const servers = groups.map(([name]) => ({
      name,
      url: new URL(name, server.url).href,
      bearerTokenEnv: 'VIBENCH_MCP_TOKEN',
    }));
    const accepted: Map<string, AcceptedTools> = scenario === 'codex'
      ? await codexCatalog(servers, env)
      : await claudeCatalog(guard, servers, env);
    for (const [group, tools] of groups) {
      const expected = tools.map((tool) => tool.name).sort();
      const found = accepted.get(group);
      const names = found?.names.sort();
      check(scenario, `${group} accepted all ${expected.length} tools`,
        listed.has(group) && found !== undefined && !found.error && JSON.stringify(expected) === JSON.stringify(names),
        { expected, accepted: names, error: found?.error, listed: listed.has(group) },
      );
    }
  } finally {
    await server.stop(true);
  }
}

const guard = new ClaudeGuard();
guard.start();
console.log(
  `mcp-real  scenarios ${chosen.join(', ')}  claude ${model}  codex ${codexModel}\n  out ${out}\n  sandbox ${sandbox}`,
);
try {
  for (const scenario of chosen) {
    console.log(`\n== ${scenario}`);
    try {
      if (toolsFile) await catalogScenario(scenario, guard, toolsFile);
      else if (scenario === 'codex') await codexScenario();
      else if (scenario === 'codex-hold') await codexHoldScenario();
      else if (scenario === 'error-turn') await errorTurnScenario(guard);
      else if (scenario === 'burst') await burstScenario(guard);
      else if (scenario === 'status-up' || scenario === 'status-down') await statusScenario(scenario, guard);
      else await claudeScenario(scenario, guard);
    } catch (error) {
      check(scenario, 'ran to the end', false, error instanceof Error ? error.message : String(error));
    }
  }
} finally {
  guard.close();
  relay.close();
  rmSync(sandbox, { recursive: true, force: true });
  writeFileSync(
    join(out, 'summary.json'),
    JSON.stringify({ failures, results, sandboxRemoved: !existsSync(sandbox) }, null, 2),
  );
  console.log(`\n${failures.length ? `FAILED ${failures.length}` : 'ALL PASSED'}  ${join(out, 'summary.json')}`);
}
process.exit(failures.length ? 1 : 0);
