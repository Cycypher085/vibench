// A stateless MCP server over Streamable HTTP with one tool, submit_artifact, that answers only after
// a wait. It records every request with its time and arguments, whether the client closed the
// connection before the answer, and any notifications/cancelled.
//
// Run with Node, not Bun: no idle timeout of its own may get into the measurement.
//
//   node server.ts <port> <log.jsonl> <waitSeconds> <ok|error|drop>
//
// ok: a result after the wait.  error: an isError result after the wait, worded like the refusal of
// the design.  drop: the connection is destroyed after the wait, without a response.
import { appendFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';

const [port, logPath, waitArg, mode] = process.argv.slice(2) as [string, string, string, string];
const waitMs = Number(waitArg) * 1000;

type Rpc = { jsonrpc: '2.0'; id?: string | number; method: string; params?: Record<string, any> };

const log = (record: Record<string, unknown>) =>
  appendFileSync(logPath, `${JSON.stringify({ at: new Date().toISOString(), ...record })}\n`);

const TOOL = {
  name: 'submit_artifact',
  description: 'Submit one file as an artifact: the Server copies it from this device. Returns the artifact ID.',
  inputSchema: {
    type: 'object',
    properties: { path: { type: 'string' }, title: { type: 'string' } },
    required: ['path', 'title'],
  },
};

let calls = 0;

function plain(rpc: Rpc): unknown {
  const result = (value: unknown) => ({ jsonrpc: '2.0', id: rpc.id, result: value });
  switch (rpc.method) {
    case 'initialize':
      return result({
        protocolVersion: rpc.params?.protocolVersion ?? '2025-06-18',
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'mcp-wait', version: '0.0.1' },
      });
    case 'ping':
      return result({});
    case 'tools/list':
      return result({ tools: [TOOL] });
    default:
      return { jsonrpc: '2.0', id: rpc.id, error: { code: -32601, message: `method not found: ${rpc.method}` } };
  }
}

function json(response: ServerResponse, body: unknown) {
  response.writeHead(200, { 'content-type': 'application/json' });
  response.end(JSON.stringify(body));
}

function toolCall(request: IncomingMessage, response: ServerResponse, rpc: Rpc) {
  const call = ++calls;
  const began = Date.now();
  const elapsed = () => (Date.now() - began) / 1000;
  log({ event: 'call', call, rpcId: rpc.id, params: rpc.params, remotePort: request.socket.remotePort });
  const timer = setTimeout(() => {
    if (response.destroyed) return log({ event: 'answer-skipped', call, reason: 'connection already closed' });
    if (mode === 'drop') {
      log({ event: 'drop', call, after: elapsed() });
      return request.socket.destroy();
    }
    const refused = mode === 'error';
    json(response, {
      jsonrpc: '2.0',
      id: rpc.id,
      result: {
        ...(refused && { isError: true }),
        content: [
          {
            type: 'text',
            text: refused
              ? 'The file on the device could not be read back in time. Submit it again in a while.'
              : `Submitted as A${call}.`,
          },
        ],
      },
    });
    log({ event: 'answered', call, after: elapsed() });
  }, waitMs);
  response.on('close', () => {
    if (response.writableFinished || mode === 'drop') return;
    log({ event: 'client-closed', call, after: elapsed() });
    // The timer stays: a late answer attempt is recorded as skipped.
    void timer;
  });
}

const server = createServer((request, response) => {
  const chunks: Buffer[] = [];
  request.on('data', (chunk: Buffer) => chunks.push(chunk));
  request.on('end', () => {
    if (request.method !== 'POST') {
      log({ event: 'http', method: request.method, url: request.url });
      response.writeHead(405, { allow: 'POST' });
      return response.end();
    }
    const rpc = JSON.parse(Buffer.concat(chunks).toString()) as Rpc;
    if (rpc.method === 'tools/call') return toolCall(request, response, rpc);
    log({
      event: 'rpc',
      method: rpc.method,
      ...(rpc.method.startsWith('notifications/cancel') && { params: rpc.params }),
    });
    if (rpc.id === undefined) {
      response.writeHead(202);
      return response.end();
    }
    json(response, plain(rpc));
  });
});
server.requestTimeout = 0;
server.timeout = 0;
server.keepAliveTimeout = 600_000;
server.listen(Number(port), '127.0.0.1', () => log({ event: 'listening', waitMs, mode }));
