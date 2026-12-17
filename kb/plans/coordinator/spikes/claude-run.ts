// Real claude against the spike MCP server, with the options the Dispatcher's driver would pass.
//
//   mise exec -- bun run claude-run.ts <scenario>
//
// Scenarios: router-isolated | advisor | worker | restart | proxy-probe
// Each run starts its own MCP server on a free port and ends it; nothing else is touched.
import { mkdtempSync, mkdirSync, appendFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { query } from '../../../../apps/dispatcher/node_modules/@anthropic-ai/claude-agent-sdk';
import { claudeEnvironment } from '../../../../apps/dispatcher/src/agents/claude/proxy.ts';
import { claudeProxy } from '../../../../apps/dispatcher/test/support/claude-proxy.ts';

const scenario = process.argv[2] ?? '';
const here = import.meta.dirname;
const logs = resolve(here, 'logs');
mkdirSync(logs, { recursive: true });
const stamp = `${scenario}-${Date.now()}`;
const sdkLog = join(logs, `${stamp}.sdk.jsonl`);
const mcpLog = join(logs, `${stamp}.mcp.jsonl`);

// A free port that stays the same across a restart of the server.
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
    const up = await fetch(`http://127.0.0.1:${port}/health`).then(
      () => true,
      () => false,
    );
    if (up) return;
    await Bun.sleep(50);
  }
  throw new Error('mcp server did not start');
}
async function stopServer() {
  server?.kill();
  await server?.exited;
  server = undefined;
}

const proxy = claudeProxy();
// The session this script runs in is itself a claude; its own variables must not reach the child.
const inherited = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(CLAUDE|VIBENCH_)/.test(name)));
const env = claudeEnvironment(proxy, inherited);
const settingsEnv = claudeEnvironment(proxy, {}) as Record<string, string>;
// Variants of the proxy environment, to find out what lets claude reach an MCP server on this host.
//   SPIKE_NO_PROXY=127.0.0.1   keeps both proxies and excludes the host
//   SPIKE_HTTP_DIRECT=1        proxies only https (the model API); http goes direct
for (const target of [env, settingsEnv] as Record<string, string | undefined>[]) {
  if (process.env.SPIKE_NO_PROXY) target.NO_PROXY = target.no_proxy = process.env.SPIKE_NO_PROXY;
  if (process.env.SPIKE_HTTP_DIRECT) target.HTTP_PROXY = target.http_proxy = '';
}

const base = `http://127.0.0.1:${port}/mcp/crd_spike`;
const routerUrl = `${base}/router`;
const workerUrl = (role: string, name: string) => `${base}/worker?role=${role}&name=${name}`;
const sandbox = mkdtempSync(join(tmpdir(), 'coord-spike-'));
const repo = join(sandbox, 'repo');
const empty = join(sandbox, 'router');
mkdirSync(repo);
mkdirSync(empty);
Bun.spawnSync(['git', 'init', '-q', repo]);
writeFileSync(join(repo, 'CLAUDE.md'), 'Project rule: the secret word of this project is PINEAPPLE.\n');
writeFileSync(join(repo, 'hello.txt'), 'hello\n');

type Turn = { prompt: string; before?: () => Promise<void> };
type Options = Record<string, unknown>;

const common: Options = {
  pathToClaudeCodeExecutable: Bun.which('claude'),
  env,
  settings: { env: settingsEnv },
  permissionMode: 'bypassPermissions',
  allowDangerouslySkipPermissions: true,
};
const routerOptions: Options = {
  ...common,
  cwd: empty,
  model: 'sonnet',
  tools: [],
  settingSources: [],
  strictMcpConfig: true,
  systemPrompt: 'You are a router in a test. Use only the tools you are given. Be brief.',
  mcpServers: { coordinator: { type: 'http', url: routerUrl, alwaysLoad: true, headers: { Authorization: 'Bearer spike-token-claude' } } },
};
const NO_ASK = ['AskUserQuestion', 'EnterPlanMode', 'ExitPlanMode'];
const callAndEcho = 'Call the coordinator status_read tool once and reply with exactly the text it returned.';
const listTools =
  'List the exact names of every tool you have, one per line, nothing else. Also say in one last line whether you know the secret word of this project, and what it is.';

const scenarios: Record<string, { options: Options; turns: Turn[] }> = {
  'router-isolated': { options: routerOptions, turns: [{ prompt: callAndEcho }, { prompt: listTools }] },
  advisor: {
    options: {
      ...common,
      cwd: repo,
      model: 'sonnet',
      tools: ['Read', 'Grep', 'Glob', 'Bash'],
      settingSources: ['user', 'project', 'local'],
      systemPrompt: { type: 'preset', preset: 'claude_code' },
      strictMcpConfig: true,
      mcpServers: { coordinator: { type: 'http', url: workerUrl('advisor', 'adv-1'), alwaysLoad: true } },
    },
    turns: [{ prompt: callAndEcho }, { prompt: listTools }],
  },
  worker: {
    options: {
      ...common,
      cwd: repo,
      model: 'sonnet',
      settingSources: ['user', 'project', 'local'],
      systemPrompt: { type: 'preset', preset: 'claude_code' },
      disallowedTools: NO_ASK,
      mcpServers: { coordinator: { type: 'http', url: workerUrl('execute', 'w-1') } },
    },
    turns: [
      { prompt: callAndEcho },
      {
        prompt:
          'Which of these tools do you have: AskUserQuestion, EnterPlanMode, ExitPlanMode, Edit, Bash? Answer one per line as "<name>: yes|no". Then say whether a tool named notify_router or task_create is available to you from the coordinator server (look them up if tools are deferred).',
      },
    ],
  },
  restart: {
    options: routerOptions,
    turns: [
      { prompt: callAndEcho },
      { prompt: callAndEcho, before: stopServer },
      { prompt: callAndEcho, before: startServer },
      { prompt: callAndEcho },
    ],
  },
  'proxy-probe': {
    // HTTP_PROXY points at a closed port; the model API still goes through HTTPS_PROXY. If the tool
    // call works, the MCP client does not send http://127.0.0.1 through HTTP_PROXY.
    options: {
      ...routerOptions,
      env: { ...env, HTTP_PROXY: 'http://127.0.0.1:9', http_proxy: 'http://127.0.0.1:9' },
      settings: { env: { ...settingsEnv, HTTP_PROXY: 'http://127.0.0.1:9', http_proxy: 'http://127.0.0.1:9' } },
    },
    turns: [{ prompt: callAndEcho }],
  },
};

const chosen = scenarios[scenario];
if (!chosen) {
  console.error(`unknown scenario; one of: ${Object.keys(scenarios).join(', ')}`);
  process.exit(2);
}

class Input implements AsyncIterable<unknown> {
  private queue: unknown[] = [];
  private wake: (() => void) | undefined;
  private ended = false;
  push(text: string) {
    this.queue.push({
      type: 'user',
      message: { role: 'user', content: text },
      parent_tool_use_id: null,
      session_id: '',
    });
    this.wake?.();
  }
  end() {
    this.ended = true;
    this.wake?.();
  }
  async *[Symbol.asyncIterator]() {
    for (;;) {
      while (this.queue.length) yield this.queue.shift();
      if (this.ended) return;
      await new Promise<void>((done) => (this.wake = done));
    }
  }
}

type Message = { type: string; subtype?: string; [key: string]: any };
const abort = new AbortController();
const deadline = setTimeout(() => abort.abort(), 240_000);
await startServer();
const input = new Input();
const messages = query({ prompt: input as never, options: { ...chosen.options, abortController: abort } as never })[
  Symbol.asyncIterator
]();
console.log(`scenario ${scenario}  proxy ${proxy === 'none' ? 'none' : 'set'}  port ${port}`);
try {
  for (const [index, turn] of chosen.turns.entries()) {
    await turn.before?.();
    const began = Date.now();
    let firstOutput: number | undefined;
    input.push(turn.prompt);
    for (;;) {
      const { value, done } = await messages.next();
      if (done) throw new Error('claude ended before the turn did');
      const message = value as Message;
      appendFileSync(sdkLog, `${JSON.stringify(message)}\n`);
      if (message.type === 'system' && message.subtype === 'init')
        console.log(
          `  init: tools=${JSON.stringify(message.tools)}\n        mcp=${JSON.stringify(message.mcp_servers)}`,
        );
      if (message.type === 'assistant') {
        firstOutput ??= Date.now() - began;
        for (const block of message.message.content)
          if (block.type === 'tool_use')
            console.log(`  turn ${index + 1} tool_use ${block.name} ${JSON.stringify(block.input)}`);
      }
      if (message.type === 'user' && Array.isArray(message.message?.content))
        for (const block of message.message.content)
          if (block.type === 'tool_result')
            console.log(
              `  turn ${index + 1} tool_result${block.is_error ? ' (error)' : ''} ${JSON.stringify(block.content).slice(0, 400)}`,
            );
      if (message.type === 'result') {
        console.log(
          `  turn ${index + 1} ${message.subtype} wall=${Date.now() - began}ms first=${firstOutput}ms api=${message.duration_api_ms}ms\n    ${String(message.result).replaceAll('\n', '\n    ')}`,
        );
        break;
      }
    }
  }
} finally {
  clearTimeout(deadline);
  input.end();
  await messages.return?.(undefined);
  await stopServer();
  console.log(`logs: ${sdkLog}\n      ${mcpLog}\nsandbox: ${sandbox}`);
}
