// Real claude through the Dispatcher's own SdkDriver, with the MCP server configured as the product
// does it (a Worker: interactive false, the user's settings loaded, alwaysLoad, no timeout). --timeout
// adds the per-server `timeout` the product does not set.
//
//   cd experiments/mcp-wait && mise exec -- bun run claude.ts --label c-30-1 --out <dir> --wait 30
//
// claude goes through the proxy of ~/.vibench.dev/dispatcher.toml (claudeProxy()).
import { randomUUID } from 'node:crypto';
import { query } from '../../apps/dispatcher/node_modules/@anthropic-ai/claude-agent-sdk';
import { ClaudeGuard } from '../../apps/dispatcher/src/agents/claude/guard.ts';
import { SdkDriver } from '../../apps/dispatcher/src/agents/claude/sdk-driver.ts';
import type { AgentSession } from '../../apps/dispatcher/src/agents/interface.ts';
import { resolveClaudePath } from '../../apps/dispatcher/src/config.ts';
import { createLogger } from '../../apps/dispatcher/src/log.ts';
import { claudeProxy } from '../../apps/dispatcher/test/support/claude-proxy.ts';
import { AFTER_INTERRUPT, PROMPT, args, recorder, repo, report, serverRecords, startServer, until } from './lib.ts';

// The script usually runs inside a claude session: its variables must not reach the agent.
for (const name of Object.keys(process.env))
  if (/^(CLAUDE|ANTHROPIC_|HERDR_|MCP_)/.test(name)) delete process.env[name];
if (args.envTimeout) process.env.MCP_TOOL_TIMEOUT = args.envTimeout;

const proxy = claudeProxy();
if (proxy === 'none') throw new Error('this experiment needs the configured claude proxy');
const path = resolveClaudePath(process.env.VIBENCH_CLAUDE_PATH, process.env.PATH)!;
const factory: typeof query = (input) => {
  const server = input.options?.mcpServers?.coordinator as { timeout?: number } | undefined;
  if (server && args.timeout !== undefined) server.timeout = args.timeout;
  return query(input);
};
const guard = new ClaudeGuard();
guard.start();
const driver = new SdkDriver(() => path, createLogger('error'), 'vibench-dispatcher/mcp-wait', factory, guard, proxy);

const { events, onEvent } = recorder();
const nativeSince = (from: number) =>
  events
    .slice(from)
    .flatMap((event) => (event.type === 'message' ? [{ at: event.at, ...(event.message as any) }] : []));

/** What claude saw: its tool calls and their results, with times, and how the turn ended. */
function agentSummary(from: number) {
  const zero = Date.parse(serverRecords().find((record) => record.event === 'call')?.at ?? events[from]!.at);
  const t = (at: string) => (Date.parse(at) - zero) / 1000;
  return nativeSince(from).flatMap((message): Record<string, unknown>[] => {
    const blocks = Array.isArray(message.message?.content) ? message.message.content : [];
    if (message.type === 'assistant')
      return blocks
        .filter((block: any) => block.type === 'tool_use' || block.type === 'text')
        .map((block: any) =>
          block.type === 'text'
            ? { t: t(message.at), text: block.text }
            : { t: t(message.at), tool_use: block.name, input: block.input },
        );
    if (message.type === 'user')
      return blocks.map((block: any) => ({
        t: t(message.at),
        ...(block.type === 'tool_result'
          ? { tool_result: block.content, is_error: Boolean(block.is_error) }
          : { user: block.text }),
      }));
    if (message.type === 'result')
      return [
        {
          t: t(message.at),
          result: message.subtype,
          is_error: message.is_error,
          terminal_reason: message.terminal_reason,
        },
      ];
    if (message.type === 'system' && /task|mcp/i.test(String(message.subtype)))
      return [{ t: t(message.at), system: message.subtype, status: message.status, summary: message.summary }];
    return [];
  });
}

const results = (from: number) => nativeSince(from).filter((message) => message.type === 'result').length;
const turnLimit = args.wait * 3 + 240;

const server = await startServer();
let session: AgentSession | undefined;
try {
  session = await driver.create(
    {
      cwd: repo,
      role: 'coding',
      planMode: false,
      model: 'claude-sonnet-5',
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
    await until(() => results(0) >= 1, 60, 'the end of the interrupted turn');
    // Past the moment the server would have answered, so that whatever follows it is seen.
    await Bun.sleep(Math.max(0, args.wait * 1000 - (Date.now() - Date.parse(call.at))) + 10_000);
    const from = events.length;
    await session.send(AFTER_INTERRUPT);
    await until(() => results(from) >= 1, 120, 'the follow-up turn');
  } else {
    await until(() => results(0) >= 1, turnLimit, 'the end of the turn');
    // Quiet time: a retry or a background result after the turn would show up here.
    await Bun.sleep(15_000);
  }
  const init = nativeSince(0).find((message) => message.type === 'system' && message.subtype === 'init');
  report({ claude: init?.claude_code_version, model: init?.model, ...extra, agent: agentSummary(0) });
} catch (error) {
  report({ failed: String(error), agent: events.length ? agentSummary(0) : [] });
  process.exitCode = 1;
} finally {
  await session?.stop();
  await server.stop();
  guard.close();
}
