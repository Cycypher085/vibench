// Real codex through the Dispatcher's own CodexDriver, with the MCP server given as the product does it
// (`-c mcp_servers.<name>.url=…` and bearer_token_env_var). --timeout adds `tool_timeout_sec`, which the
// product does not set.
//
//   cd experiments/mcp-wait && mise exec -- bun run codex.ts --label x-30-1 --out <dir> --wait 30
//
// The existing login through a symlink in a temporary CODEX_HOME; the credentials are never read.
import { randomUUID } from 'node:crypto';
import { mkdirSync, rmSync, symlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { CodexDriver } from '../../apps/dispatcher/src/agents/codex/driver.ts';
import { StdioTransport } from '../../apps/dispatcher/src/agents/codex/transport.ts';
import type { AgentSession } from '../../apps/dispatcher/src/agents/interface.ts';
import {
  AFTER_INTERRUPT,
  PROMPT,
  args,
  recorder,
  repo,
  report,
  sandbox,
  serverRecords,
  startServer,
  until,
} from './lib.ts';

const home = join(sandbox, 'codex-home');
mkdirSync(home);
symlinkSync(join(homedir(), '.codex', 'auth.json'), join(home, 'auth.json'));
process.env.CODEX_HOME = home;

const extraConfig =
  args.timeout === undefined ? [] : ['-c', `mcp_servers.coordinator.tool_timeout_sec=${args.timeout}`];
const driver = new CodexDriver(
  () => Bun.which('codex')!,
  (path, handlers, env, config = []) =>
    new StdioTransport(path, handlers, env, undefined, undefined, [...config, ...extraConfig]),
);

const { events, onEvent } = recorder();
const nativeSince = (from: number) =>
  events
    .slice(from)
    .flatMap((event) => (event.type === 'message' ? [{ at: event.at, ...(event.message as any) }] : []));
const turnsEnded = (from: number) => nativeSince(from).filter((message) => message.method === 'turn/completed').length;

/** What codex saw: its MCP calls and messages, with times, and how each turn ended. */
function agentSummary() {
  const zero = Date.parse(serverRecords().find((record) => record.event === 'call')?.at ?? events[0]!.at);
  const t = (at: string) => (Date.parse(at) - zero) / 1000;
  return nativeSince(0).flatMap((message): Record<string, unknown>[] => {
    if (message.method === 'turn/completed') {
      const turn = message.params.turn;
      return [{ t: t(message.at), turn: turn.status, error: turn.error ?? undefined }];
    }
    if (message.method === 'error') return [{ t: t(message.at), error: message.params }];
    if (message.method !== 'item/completed') return [];
    const item = message.params.item;
    if (item.type === 'agentMessage') return [{ t: t(message.at), text: item.text }];
    if (item.type === 'mcpToolCall')
      return [
        {
          t: t(message.at),
          mcpToolCall: item.tool,
          arguments: item.arguments,
          status: item.status,
          result: item.result?.content,
          error: item.error,
          durationMs: item.durationMs,
        },
      ];
    if (item.type === 'userMessage' || item.type === 'reasoning') return [];
    return [{ t: t(message.at), item: item.type, status: item.status, command: item.command }];
  });
}

const turnLimit = args.wait * 3 + 240;
const server = await startServer();
let session: AgentSession | undefined;
try {
  session = await driver.create(
    {
      cwd: repo,
      role: 'coding',
      planMode: false,
      model: 'gpt-6.1-sol',
      effort: 'low',
      interactive: false,
      mcpServers: [{ name: 'coordinator', url: server.url, bearerTokenEnv: 'VIBENCH_MCP_TOKEN' }],
      env: { VIBENCH_MCP_TOKEN: randomUUID() },
    },
    onEvent,
  );
  const extra: Record<string, unknown> = {};
  await session.send(PROMPT);
  if (args.interruptAfter !== undefined) {
    await until(() => serverRecords().some((record) => record.event === 'call'), 120, 'the tool call');
    await Bun.sleep(args.interruptAfter * 1000);
    const interruptedAt = Date.now();
    await session.interrupt();
    const call = serverRecords().find((record) => record.event === 'call')!;
    extra.interruptedAt = (interruptedAt - Date.parse(call.at)) / 1000;
    await until(() => turnsEnded(0) >= 1, 60, 'the end of the interrupted turn');
    await Bun.sleep(Math.max(0, args.wait * 1000 - (Date.now() - Date.parse(call.at))) + 10_000);
    const from = events.length;
    await session.send(AFTER_INTERRUPT);
    await until(() => turnsEnded(from) >= 1, 120, 'the follow-up turn');
  } else {
    await until(() => turnsEnded(0) >= 1, turnLimit, 'the end of the turn');
    await Bun.sleep(15_000);
  }
  report({ codex: Bun.spawnSync(['codex', '--version']).stdout.toString().trim(), ...extra, agent: agentSummary() });
} catch (error) {
  report({ failed: String(error), agent: events.length ? agentSummary() : [] });
  process.exitCode = 1;
} finally {
  await session?.stop();
  await server.stop();
  // The temporary CODEX_HOME holds the symlink to the login; it goes with the rest of the home.
  rmSync(home, { recursive: true, force: true });
}
