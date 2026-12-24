// An MCP server over stdio that takes a while to start, as one run through npx does: scripts/start-bench.ts puts it
// into the user's settings. Arguments: how long it takes in ms, the text its one tool answers, and a file it makes
// once claude has its tools.
import { writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

export const SLOW_TOOL = 'slow_tool';

interface Rpc {
  id?: string | number;
  method: string;
  params?: { protocolVersion?: string };
}

if (import.meta.main) {
  const [delay, text, ready] = process.argv.slice(2) as [string, string, string];
  await Bun.sleep(Number(delay));
  for await (const line of createInterface({ input: process.stdin })) {
    const rpc = JSON.parse(line) as Rpc;
    if (rpc.id === undefined) continue;
    process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: rpc.id, ...answer(rpc, text) })}\n`);
    if (rpc.method === 'tools/list') writeFileSync(ready, '');
  }
}

function answer(rpc: Rpc, text: string): object {
  switch (rpc.method) {
    case 'initialize':
      return {
        result: {
          protocolVersion: rpc.params?.protocolVersion ?? '2025-06-18',
          capabilities: { tools: {} },
          serverInfo: { name: 'slow', version: '1' },
        },
      };
    case 'tools/list':
      return {
        result: {
          tools: [{ name: SLOW_TOOL, description: 'Answers.', inputSchema: { type: 'object', properties: {} } }],
        },
      };
    case 'tools/call':
      return { result: { content: [{ type: 'text', text }] } };
    default:
      return { error: { code: -32601, message: `method not found: ${rpc.method}` } };
  }
}
