// Q8, the entry layer: the same pieces the server wires in runtime.ts, web-entry.ts and gateway.ts —
// createAdaptorServer for the app, getRequestListener + sirv for the browser entrance, ws's
// WebSocketServer({ noServer: true }).handleUpgrade on the HTTP upgrade event, getConnInfo for the peer address,
// request.socket.remoteAddress for fromThisMachine. Then ws's client against an upgrade that is refused with
// an HTTP status, as the relay connector would meet it. Prints one JSON line per check.
// Run: node q8/entry.ts ; bun q8/entry.ts
import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Duplex } from 'node:stream';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAdaptorServer, getRequestListener } from '@hono/node-server';
import { getConnInfo } from '@hono/node-server/conninfo';
import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import sirv from 'sirv';
import WebSocket, { WebSocketServer } from 'ws';

const runtime = typeof Bun !== 'undefined' ? `bun ${Bun.version}` : `node ${process.version}`;
const results: Record<string, unknown>[] = [];
const check = (name: string, ok: boolean, detail: unknown = undefined) => {
  results.push({ name, ok, detail });
};

const app = new Hono();
app.get('/api/peer', (c) =>
  c.json({ address: getConnInfo(c).remote.address ?? null, port: getConnInfo(c).remote.port ?? null }),
);
app.post('/api/echo', async (c) => {
  // the server reads bodies chunk by chunk from c.req.raw.body (http/body.ts)
  const reader = c.req.raw.body!.getReader();
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
  }
  return c.json({ size }, 201, { 'X-Version': '1' });
});
app.get('/api/sse', (c) =>
  streamSSE(c, async (stream) => {
    for (let i = 0; i < 3; i++) await stream.writeSSE({ event: 'tick', data: String(i) });
  }),
);

const listen = (server: Server) =>
  new Promise<number>((resolve) =>
    server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port)),
  );

// main port: the app + dispatcher's WebSocket on upgrade
const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 });
const main = createAdaptorServer({ fetch: app.fetch }) as Server;
main.on('upgrade', (request: IncomingMessage, socket: Duplex, head: Buffer) => {
  const { pathname } = new URL(request.url ?? '/', 'http://localhost');
  if (pathname !== '/dispatcher') {
    socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
    return;
  }
  if (request.headers.authorization !== 'Bearer good') {
    // the gateway accepts and closes with 4401: Bun's own WebSocket client cannot see an HTTP status
    wss.handleUpgrade(request, socket, head, (ws) => ws.close(4401, 'wrong secret'));
    return;
  }
  const remote = request.socket.remoteAddress;
  wss.handleUpgrade(request, socket, head, (ws) => {
    ws.send(JSON.stringify({ kind: 'welcome', remote }));
    ws.on('message', (data) => ws.send(data));
  });
});
const mainPort = await listen(main);

// browser entrance: getRequestListener for /api/, sirv for files
const dist = join(tmpdir(), `q8-entry-dist-${process.pid}`);
mkdirSync(join(dist, 'assets'), { recursive: true });
writeFileSync(join(dist, 'index.html'), '<!doctype html><title>q8</title>');
writeFileSync(join(dist, 'assets', 'app.js'), 'console.log(1)');
const api = getRequestListener(app.fetch);
const assets = sirv(dist, { etag: true, maxAge: 31_536_000, immutable: true });
const pages = sirv(dist, { etag: true, single: true, setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache') });
const web = createServer((req, res) => {
  res.setHeader('X-Frame-Options', 'DENY');
  const path = new URL(req.url ?? '/', 'http://x').pathname;
  if (path.startsWith('/api/')) return api(req, res);
  if (path.startsWith('/assets/')) return assets(req, res, () => res.writeHead(404).end());
  return pages(req, res, () => res.writeHead(404).end());
});
const webPort = await listen(web);

// a server that refuses upgrades with a status, like a relay that answers 403 or 503
const refuse = createServer((_req, res) => res.writeHead(404).end());
refuse.on('upgrade', (_request: IncomingMessage, socket: Duplex) => {
  socket.end(
    'HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Type: text/plain\r\nContent-Length: 6\r\n\r\nno way',
  );
});
const refusePort = await listen(refuse);

try {
  const peer = await (await fetch(`http://127.0.0.1:${mainPort}/api/peer`)).json();
  check(
    'getConnInfo on createAdaptorServer',
    typeof peer.address === 'string' && peer.address.includes('127.0.0.1'),
    peer,
  );

  const echo = await fetch(`http://127.0.0.1:${mainPort}/api/echo`, { method: 'POST', body: new Uint8Array(300_000) });
  check(
    'streamed request body, status and header',
    echo.status === 201 && echo.headers.get('x-version') === '1' && (await echo.json()).size === 300_000,
  );

  const sse = await (await fetch(`http://127.0.0.1:${mainPort}/api/sse`)).text();
  check('SSE through the adaptor', (sse.match(/event: tick/g) ?? []).length === 3, sse.length);

  const webPeer = await (await fetch(`http://127.0.0.1:${webPort}/api/peer`)).json();
  check(
    'getConnInfo via getRequestListener',
    typeof webPeer.address === 'string' && webPeer.address.includes('127.0.0.1'),
    webPeer,
  );
  const asset = await fetch(`http://127.0.0.1:${webPort}/assets/app.js`);
  check(
    'sirv asset with immutable cache',
    asset.status === 200 &&
      /immutable/.test(asset.headers.get('cache-control') ?? '') &&
      asset.headers.get('x-frame-options') === 'DENY',
    {
      status: asset.status,
      cacheControl: asset.headers.get('cache-control'),
      etag: asset.headers.get('etag'),
    },
  );
  const etag = asset.headers.get('etag')!;
  const again = await fetch(`http://127.0.0.1:${webPort}/assets/app.js`, { headers: { 'If-None-Match': etag } });
  check('sirv 304 on etag', again.status === 304, again.status);
  const page = await fetch(`http://127.0.0.1:${webPort}/some/route`);
  check('sirv single-page fallback', page.status === 200 && (await page.text()).includes('<title>q8'), page.status);

  // ws client to the handleUpgrade server
  const echoed = await new Promise<{ welcome: unknown; echo: string }>((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${mainPort}/dispatcher`, { headers: { authorization: 'Bearer good' } });
    let welcome: unknown;
    ws.on('message', (data) => {
      if (welcome === undefined) {
        welcome = JSON.parse(String(data));
        ws.send('ping-123');
      } else {
        resolve({ welcome, echo: String(data) });
        ws.close();
      }
    });
    ws.on('error', reject);
  });
  check('ws handleUpgrade, remoteAddress, echo', echoed.echo === 'ping-123', echoed);

  const closed = await new Promise<{ code: number; reason: string }>((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${mainPort}/dispatcher`, { headers: { authorization: 'Bearer bad' } });
    ws.on('close', (code, reason) => resolve({ code, reason: String(reason) }));
    ws.on('error', () => {});
  });
  check(
    'wrong secret: accepted then closed with 4401',
    closed.code === 4401 && closed.reason === 'wrong secret',
    closed,
  );

  const notFound = await new Promise<Record<string, unknown>>((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${mainPort}/elsewhere`);
    const seen: Record<string, unknown> = {};
    ws.on('unexpected-response', (_req, res) => {
      seen.unexpectedResponse = res.statusCode;
      ws.terminate();
    });
    ws.on('error', (error) => (seen.error = String(error)));
    ws.on('close', (code) => resolve({ ...seen, close: code }));
  });
  check('upgrade answered 404 by socket.end: status visible', notFound.unexpectedResponse === 404, notFound);

  // the relay connector's way: no unexpected-response listener, only error + close
  const refusedPlain = await new Promise<Record<string, unknown>>((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${refusePort}/relay`, 'vibench-relay', {
      handshakeTimeout: 5000,
      followRedirects: false,
      perMessageDeflate: false,
    });
    const seen: Record<string, unknown> = {};
    ws.on('error', (error) => (seen.error = String(error)));
    ws.on('close', (code, reason) => resolve({ ...seen, close: code, reason: String(reason) }));
  });
  check('refused upgrade (403), error/close only', /403/.test(String(refusedPlain.error)), refusedPlain);

  const refusedListener = await new Promise<Record<string, unknown>>((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${refusePort}/relay`, 'vibench-relay', {
      handshakeTimeout: 5000,
      followRedirects: false,
      perMessageDeflate: false,
    });
    const seen: Record<string, unknown> = {};
    ws.on('unexpected-response', (_req, res) => {
      seen.unexpectedResponse = res.statusCode;
      seen.headers = res.headers['content-type'];
      ws.terminate();
    });
    ws.on('error', (error) => (seen.error = String(error)));
    ws.on('close', (code) => resolve({ ...seen, close: code }));
  });
  check(
    'refused upgrade (403), unexpected-response listener',
    refusedListener.unexpectedResponse === 403,
    refusedListener,
  );

  const unreachable = await new Promise<Record<string, unknown>>((resolve) => {
    const ws = new WebSocket('ws://127.0.0.1:9/relay', { handshakeTimeout: 2000 });
    const seen: Record<string, unknown> = {};
    ws.on('error', (error) => (seen.error = String(error)));
    ws.on('close', (code) => resolve({ ...seen, close: code }));
  });
  check('unreachable port: error then close', typeof unreachable.error === 'string', unreachable);
} catch (error) {
  check('uncaught', false, String(error));
} finally {
  main.close();
  web.close();
  refuse.close();
  main.closeAllConnections?.();
  web.closeAllConnections?.();
}
for (const result of results) console.log(JSON.stringify({ runtime, ...result }));
const failed = results.filter((r) => !r.ok).length;
console.log(JSON.stringify({ runtime, summary: `${results.length - failed}/${results.length} ok` }));
process.exit(0);
