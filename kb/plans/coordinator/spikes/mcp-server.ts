// A stateless MCP server over Streamable HTTP, written without the MCP SDK, to learn the smallest
// surface the two harness clients need. It keeps no connection state: every call is identified by its
// address alone (foundation/04-mcp.md).
//
//   mise exec -- bun run mcp-server.ts <port> <log.jsonl>
//
// Addresses:  /mcp/<coordinator>/router      /mcp/<coordinator>/worker?role=<role>&name=<name>
import { appendFileSync } from 'node:fs';

const port = Number(process.argv[2]);
const logPath = process.argv[3]!;
const bootedAt = new Date().toISOString();

type Rpc = { jsonrpc: '2.0'; id?: string | number; method: string; params?: Record<string, unknown> };
type Caller = { coordinator: string; side: 'router' | 'worker'; role?: string; name?: string };

const tool = (
  name: string,
  description: string,
  properties: Record<string, unknown> = {},
  required: string[] = [],
) => ({
  name,
  description,
  inputSchema: { type: 'object', properties, required },
});

function toolsFor(caller: Caller) {
  if (caller.side === 'router')
    return [
      tool('status_read', 'Read the Status of this Coordinator.'),
      tool(
        'worker_open',
        'Open a Worker. Returns at once; the result arrives later as an input.',
        {
          name: { type: 'string' },
          charter: { type: 'string' },
          message: { type: 'string' },
        },
        ['name', 'charter', 'message'],
      ),
    ];
  const tools = [
    tool('status_read', 'Read the Status of this Coordinator.'),
    tool('notify_router', 'Tell the Router something while you keep working.', { message: { type: 'string' } }, [
      'message',
    ]),
  ];
  if (caller.role === 'advisor')
    tools.push(
      tool('task_create', 'Create a Task.', { title: { type: 'string' }, content: { type: 'string' } }, [
        'title',
        'content',
      ]),
    );
  return tools;
}

function callerOf(url: URL): Caller | undefined {
  const match = /^\/mcp\/([^/]+)\/(router|worker)$/.exec(url.pathname);
  if (!match) return undefined;
  return {
    coordinator: match[1]!,
    side: match[2] as Caller['side'],
    role: url.searchParams.get('role') ?? undefined,
    name: url.searchParams.get('name') ?? undefined,
  };
}

function handle(rpc: Rpc, caller: Caller): unknown {
  const result = (value: unknown) => ({ jsonrpc: '2.0', id: rpc.id, result: value });
  switch (rpc.method) {
    case 'initialize':
      return result({
        protocolVersion: (rpc.params?.protocolVersion as string | undefined) ?? '2025-06-18',
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'coordinator-spike', version: '0.0.1' },
      });
    case 'ping':
      return result({});
    case 'tools/list':
      return result({ tools: toolsFor(caller) });
    case 'tools/call': {
      const name = rpc.params?.name as string;
      if (!toolsFor(caller).some((entry) => entry.name === name))
        return result({ isError: true, content: [{ type: 'text', text: `no such tool for this address: ${name}` }] });
      const text = JSON.stringify({
        tool: name,
        caller,
        arguments: rpc.params?.arguments ?? {},
        serverBootedAt: bootedAt,
      });
      return result({ content: [{ type: 'text', text }] });
    }
    default:
      return { jsonrpc: '2.0', id: rpc.id, error: { code: -32601, message: `method not found: ${rpc.method}` } };
  }
}

const interesting = [
  'accept',
  'content-type',
  'mcp-session-id',
  'mcp-protocol-version',
  'authorization',
  'user-agent',
  'via',
  'proxy-connection',
  'last-event-id',
];

Bun.serve({
  port,
  hostname: '127.0.0.1',
  async fetch(request) {
    const url = new URL(request.url);
    const headers = Object.fromEntries(
      interesting.flatMap((name) => (request.headers.has(name) ? [[name, request.headers.get(name)]] : [])),
    );
    const record: Record<string, unknown> = {
      at: new Date().toISOString(),
      http: request.method,
      path: url.pathname + url.search,
      headers,
    };
    const finish = (response: Response, extra: Record<string, unknown> = {}) => {
      appendFileSync(logPath, `${JSON.stringify({ ...record, ...extra, status: response.status })}\n`);
      return response;
    };
    const caller = callerOf(url);
    if (!caller) return finish(new Response('not found', { status: 404 }));
    if (request.method !== 'POST') return finish(new Response(null, { status: 405, headers: { allow: 'POST' } }));
    const body = (await request.json()) as Rpc | Rpc[];
    const calls = Array.isArray(body) ? body : [body];
    record.rpc = calls.map((call) =>
      call.method === 'tools/call' ? `tools/call:${call.params?.name as string}` : call.method,
    );
    const responses = calls.filter((call) => call.id !== undefined).map((call) => handle(call, caller));
    if (responses.length === 0) return finish(new Response(null, { status: 202 }));
    return finish(Response.json(Array.isArray(body) ? responses : responses[0]));
  },
});
appendFileSync(logPath, `${JSON.stringify({ at: bootedAt, boot: true, port })}\n`);
console.log(`mcp spike server on 127.0.0.1:${port}, log ${logPath}`);
