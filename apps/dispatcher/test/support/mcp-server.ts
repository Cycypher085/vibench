// A stateless MCP server over Streamable HTTP for the real checks (scripts/mcp-real.ts, scripts/e2e-real.ts),
// after kb/plans/coordinator/spikes/mcp-server.ts: POST only, JSON responses, no session id, GET gets 405.
// In process, so that a check can start it late. Its records say whether each request carried the
// expected credential, never the value.
//
// Addresses:  /mcp/<coordinator>/router      /mcp/<coordinator>/worker?role=<role>&name=<name>
import { appendFileSync } from 'node:fs';

type Rpc = { jsonrpc: '2.0'; id?: string | number; method: string; params?: Record<string, unknown> };

export interface McpRequestRecord {
  at: string;
  http: string;
  path: string;
  /** The JSON-RPC methods of the body, tools/call with the tool's name. */
  rpc?: string[];
  credential: 'ok' | 'missing' | 'wrong';
  status: number;
}

/** What status_read answers, so that a check can see the model echo the tool's result. */
export const STATUS_TEXT = 'coordinator status: all quiet';

const tool = (name: string, description: string) => ({
  name,
  description,
  inputSchema: { type: 'object', properties: {}, required: [] },
});

function toolsFor(path: string, role: string | null) {
  const tools = [tool('status_read', 'Read the Status of this Coordinator.')];
  if (path.endsWith('/router')) tools.push(tool('worker_open', 'Open a Worker.'));
  else tools.push(tool('notify_router', 'Tell the Router something while you keep working.'));
  if (role === 'advisor') tools.push(tool('task_create', 'Create a Task.'));
  return tools;
}

export class FakeMcpServer {
  readonly requests: McpRequestRecord[] = [];
  private server?: ReturnType<typeof Bun.serve>;

  constructor(
    readonly port: number,
    private readonly token: string,
    private readonly logPath?: string,
  ) {}

  url(path: string): string {
    return `http://127.0.0.1:${this.port}${path}`;
  }

  start(): void {
    this.server = Bun.serve({ port: this.port, hostname: '127.0.0.1', fetch: (request) => this.handle(request) });
  }

  async stop(): Promise<void> {
    await this.server?.stop(true);
    this.server = undefined;
  }

  private async handle(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const authorization = request.headers.get('authorization');
    const record: McpRequestRecord = {
      at: new Date().toISOString(),
      http: request.method,
      path: url.pathname + url.search,
      credential: authorization === null ? 'missing' : authorization === `Bearer ${this.token}` ? 'ok' : 'wrong',
      status: 0,
    };
    const finish = (response: Response) => {
      record.status = response.status;
      this.requests.push(record);
      if (this.logPath) appendFileSync(this.logPath, `${JSON.stringify(record)}\n`);
      return response;
    };
    if (!/^\/mcp\/[^/]+\/(router|worker)$/.test(url.pathname))
      return finish(new Response('not found', { status: 404 }));
    if (request.method !== 'POST') return finish(new Response(null, { status: 405, headers: { allow: 'POST' } }));
    const body = (await request.json()) as Rpc | Rpc[];
    const calls = Array.isArray(body) ? body : [body];
    record.rpc = calls.map((call) =>
      call.method === 'tools/call' ? `tools/call:${String(call.params?.name)}` : call.method,
    );
    const tools = toolsFor(url.pathname, url.searchParams.get('role'));
    const responses = calls.filter((call) => call.id !== undefined).map((call) => answer(call, tools));
    if (responses.length === 0) return finish(new Response(null, { status: 202 }));
    return finish(Response.json(Array.isArray(body) ? responses : responses[0]));
  }
}

function answer(rpc: Rpc, tools: ReturnType<typeof toolsFor>): unknown {
  const result = (value: unknown) => ({ jsonrpc: '2.0', id: rpc.id, result: value });
  switch (rpc.method) {
    case 'initialize':
      return result({
        protocolVersion: (rpc.params?.protocolVersion as string | undefined) ?? '2025-06-18',
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'vibench-mcp-check', version: '0.0.1' },
      });
    case 'ping':
      return result({});
    case 'tools/list':
      return result({ tools });
    case 'tools/call': {
      const name = String(rpc.params?.name);
      if (!tools.some((entry) => entry.name === name))
        return result({ isError: true, content: [{ type: 'text', text: `no such tool for this address: ${name}` }] });
      return result({ content: [{ type: 'text', text: name === 'status_read' ? STATUS_TEXT : `${name}: done` }] });
    }
    default:
      return { jsonrpc: '2.0', id: rpc.id, error: { code: -32601, message: `method not found: ${rpc.method}` } };
  }
}

/** A port nothing listens on now, for a server that starts later. */
export function freePort(): number {
  const probe = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: () => new Response('') });
  const port = probe.port!;
  probe.stop(true);
  return port;
}
