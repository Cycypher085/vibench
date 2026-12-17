// mise exec -- bun scripts/codex-surface.ts [--negative] [--out=directory]
// Real app-server, loopback-only Responses and MCP endpoints. Never send a turn to a remote provider.
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, existsSync, writeFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { JsonObject } from '@vibench/protocol';
import { mcpConfigArgs } from '../src/agents/codex/driver.ts';
import { initialize, openThread } from '../src/agents/codex/handshake.ts';
import { StdioTransport } from '../src/agents/codex/transport.ts';

const root =
  process.argv.find((arg) => arg.startsWith('--out='))?.slice(6) ||
  resolve(import.meta.dir, '../../../tmp', new Date().toISOString().slice(0, 10) + '-codex-surface');
mkdirSync(root, { recursive: true });
const cwd = mkdtempSync(join(root, 'surface-'));
const marker = 'TEST_PROJECT_' + crypto.randomUUID();
writeFileSync(join(cwd, 'AGENTS.md'), marker);
const prompt = 'Surface check ' + crypto.randomUUID();
const negative = process.argv.includes('--negative');
const requests: JsonObject[] = [];
const server = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  async fetch(req) {
    const path = new URL(req.url).pathname;
    if (req.method !== 'POST') return new Response(null, { status: 405 });
    if (path === '/mcp') {
      const { method, id, params } = (await req.json()) as {
        method: string;
        id?: number;
        params: { protocolVersion: string };
      };
      if (id === undefined) return new Response(null, { status: 202 });
      const result =
        method === 'initialize'
          ? {
              protocolVersion: params.protocolVersion,
              serverInfo: { name: 'probe', version: '1' },
              capabilities: { tools: {} },
            }
          : { tools: [{ name: 'ping', description: 'Probe', inputSchema: { type: 'object', properties: {} } }] };
      return Response.json({ jsonrpc: '2.0', id, result });
    }
    if (path !== '/v1/responses') return Response.json({ data: [] });
    const bytes = new Uint8Array(await req.arrayBuffer());
    const enc = req.headers.get('content-encoding');
    requests.push(
      JSON.parse(
        new TextDecoder().decode(
          enc === 'zstd' ? Bun.zstdDecompressSync(bytes) : enc === 'gzip' ? Bun.gunzipSync(bytes) : bytes,
        ),
      ),
    );
    const id = 'resp_' + requests.length;
    const item =
      requests.length === 1
        ? {
            type: 'custom_tool_call',
            namespace: 'functions',
            name: 'exec',
            id: 'ctc_1',
            call_id: 'call_1',
            input:
              'text(await tools.apply_patch(' +
              JSON.stringify('*** Begin Patch\n*** Add File: ' + join(cwd, 'probe') + '\n+probe\n*** End Patch') +
              '))',
          }
        : { type: 'message', role: 'assistant', id: 'msg_1', content: [{ type: 'output_text', text: 'ok' }] };
    const events = [
      { type: 'response.created', response: { id } },
      { type: 'response.output_item.done', item },
      { type: 'response.completed', response: { id, usage: { input_tokens: 10, output_tokens: 1, total_tokens: 11 } } },
    ];
    return new Response(events.map((e) => 'event: ' + e.type + '\ndata: ' + JSON.stringify(e) + '\n\n').join(''), {
      headers: { 'content-type': 'text/event-stream' },
    });
  },
});
const base = 'http://127.0.0.1:' + server.port;
const servers = [{ name: 'probe', url: base + '/mcp', required: true }];
class LocalTransport extends StdioTransport {
  override request(method: string, params: JsonObject, signal?: AbortSignal) {
    if (method === 'thread/start') {
      const config = { ...(params.config as JsonObject) };
      params = { ...params, config, ephemeral: true, modelProvider: 'surface' };
      if (negative) delete params.environments;
    }
    return super.request(method, params, signal);
  }
}
type Tool = { name: string; description?: string; tools?: Tool[] };
function check(model: string) {
  const body = requests[0]!;
  const input = body.input as { type: string; role?: string; tools?: Tool[]; content?: { text: string }[] }[];
  const tools = [
    ...((body.tools ?? []) as Tool[]),
    ...input.flatMap((x) => (x.type === 'additional_tools' ? (x.tools ?? []) : [])),
  ];
  const names = tools.flatMap((t) => t.tools?.map((x) => t.name + '.' + x.name) ?? [t.name]).sort();
  console.log(model, names, 'patch wrote', existsSync(join(cwd, 'probe')));
  assert.deepEqual(
    input.filter((x) => x.role === 'developer').flatMap((x) => x.content?.map((c) => c.text) ?? []),
    [prompt],
  );
  assert(!body.instructions);
  assert(!JSON.stringify(input).includes(marker), 'project instructions leaked');
  assert(!JSON.stringify(input).includes('<skills_instructions>'), 'skill instructions leaked');
  assert(!tools.some((t) => t.tools?.some((x) => x.description?.includes('### `exec_command`'))), 'shell exposed');
  assert(!existsSync(join(cwd, 'probe')), 'nested apply_patch wrote a file');
  const output = (requests[1]?.input as { type: string; output?: string }[] | undefined)?.find(
    (i) => i.type === 'custom_tool_call_output',
  );
  console.log('patch probe', JSON.stringify(output?.output)?.slice(0, 300));
  assert(
    JSON.stringify(output?.output)?.includes('No execution environment is selected'),
    'unexpected nested tool response',
  );
  const allowed = ['functions.exec', 'functions.wait', 'mcp__probe.ping'];
  const optional = 'functions.send_message_to_user_async';
  if (names.includes(optional)) allowed.push(optional);
  assert.deepEqual(names, allowed.sort(), model + ' tool surface changed');
}
async function run(model: string) {
  requests.length = 0;
  const done = Promise.withResolvers<void>();
  const rpc = new LocalTransport(
    Bun.which('codex')!,
    {
      message(m) {
        if (m.method === 'turn/completed') done.resolve();
      },
      exit() {
        done.resolve();
      },
    },
    {},
    25000,
    undefined,
    [
      '-c',
      'model_providers.surface={name="surface",base_url="' + base + '/v1",wire_api="responses"}',
      '-c',
      'mcp_servers.unwanted.url="' + base + '/mcp"',
      ...mcpConfigArgs(servers),
    ],
  );
  try {
    await initialize(rpc);
    const opened = await openThread(rpc, {
      cwd,
      permissions: 'full',
      planMode: false,
      model,
      effort: 'medium',
      mcpStrict: true,
      mcpServers: servers,
      loadSettings: false,
      interactive: false,
      systemPrompt: prompt,
      builtinTools: 'none',
    });
    assert.equal(opened.modelProvider, 'surface');
    await rpc.request('turn/start', {
      threadId: opened.thread.id,
      input: [{ type: 'text', text: 'hello' }],
      clientUserMessageId: 'probe',
      collaborationMode: {
        mode: 'default',
        settings: { model, reasoning_effort: 'medium', developer_instructions: null },
      },
    });
    const timer = setTimeout(() => done.reject(new Error('turn timed out')), 30000);
    try {
      await done.promise;
    } finally {
      clearTimeout(timer);
    }
    check(model);
  } finally {
    await rpc.close();
  }
}
try {
  for (const model of ['gpt-6.3-astra', 'gpt-6.2-sol']) await run(model);
} finally {
  server.stop(true);
  rmSync(cwd, { recursive: true, force: true });
}
