// Run by test/mcp-relay.test.ts in a process started with HTTP_PROXY pointing at a fake proxy: one call through
// the relay to a port nobody listens on (argv[2]), with a short hold. Prints the status and body it got.
// The call to the relay is written on a raw socket: Bun's fetch would send this script's own request to the proxy.
import { connect } from 'node:net';
import { createLogger } from '../../src/log.ts';
import { McpRelay } from '../../src/agents/mcp-relay.ts';

const relay = new McpRelay({ log: createLogger('error'), holdMs: 300, retryMs: 20 });
const { servers } = relay.register([
  { name: 'coordinator', url: `http://127.0.0.1:${process.argv[2]}/mcp/crd_1/router` },
]);
const url = new URL(servers[0]!.url);
const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'read_status' } });
const raw = await new Promise<string>((resolve, reject) => {
  const socket = connect({ host: url.hostname, port: Number(url.port) });
  let received = '';
  socket.on('data', (chunk) => (received += chunk.toString('utf8')));
  socket.on('end', () => resolve(received));
  socket.on('error', reject);
  socket.write(
    `POST ${url.pathname} HTTP/1.1\r\nHost: ${url.host}\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(body)}\r\nConnection: close\r\n\r\n${body}`,
  );
});
const [head, ...rest] = raw.split('\r\n\r\n');
const status = Number(head!.split(' ')[1]);
console.log(JSON.stringify({ status, body: JSON.parse(rest.join('\r\n\r\n')) }));
await relay.stop();
