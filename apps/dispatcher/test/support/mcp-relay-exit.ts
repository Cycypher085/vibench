// Run by test/mcp-relay.test.ts: one call through a relay on the real clock to an upstream that answers at once,
// then both stopped. Prints the answer; the process should then end by itself, with no timer of the relay left.
import { createLogger } from '../../src/log.ts';
import { McpRelay } from '../../src/agents/mcp-relay.ts';

const upstream = Bun.serve({
  port: 0,
  hostname: '127.0.0.1',
  fetch: () => Response.json({ jsonrpc: '2.0', id: 1, result: { echo: 'tools/call' } }),
});
const relay = new McpRelay({ log: createLogger('error') });
const { servers } = relay.register([
  { name: 'coordinator', url: `http://127.0.0.1:${upstream.port}/mcp/crd_1/router` },
]);
const response = await fetch(servers[0]!.url, {
  method: 'POST',
  headers: { 'content-type': 'application/json', connection: 'close' },
  body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call' }),
});
console.log(JSON.stringify(await response.json()));
await relay.stop();
await upstream.stop(true);
