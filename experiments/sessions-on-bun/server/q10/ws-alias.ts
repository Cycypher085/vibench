// Q10: Bun swaps the bare `ws` import for its own implementation (q8/ws-options.ts). The Dispatcher already loads
// the npm package under an alias (`ws-unix`, apps/dispatcher/src/connection.ts). Does the same alias give the
// Server the npm behaviour for every ws feature it uses: maxPayload (server and client), handshakeTimeout,
// createConnection (the owner socket of the tests), followRedirects: false, the refused-upgrade status code, and
// WebSocketServer.handleUpgrade on a node:http server?
// Run: bun q10/ws-alias.ts builtin|alias ; node q10/ws-alias.ts alias   (one JSON line per check)
import { createServer, type IncomingMessage } from 'node:http';
import { createServer as createTcpServer, connect, type AddressInfo } from 'node:net';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Duplex } from 'node:stream';

const which = process.argv[2] === 'builtin' ? 'builtin' : 'alias';
const mod = which === 'builtin' ? await import('ws') : await import('ws-real');
const WebSocket = mod.default as typeof import('ws').default;
const WebSocketServer = (mod.WebSocketServer ?? (mod.default as any).Server) as typeof import('ws').WebSocketServer;

const runtime = typeof Bun !== 'undefined' ? `bun ${Bun.version}` : `node ${process.version}`;
const out = (name: string, ok: boolean, detail?: unknown) =>
  console.log(JSON.stringify({ runtime, which, name, ok, detail }));
const withTimeout = <T>(p: Promise<T>, ms: number, label: string) =>
  Promise.race([p, new Promise<T>((_, reject) => setTimeout(() => reject(new Error(`timeout: ${label}`)), ms))]);

out('implementation', true, { client: WebSocket.name, hasServer: typeof WebSocketServer === 'function' });

const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 });
const serverSide: Record<string, unknown> = {};
const handler = (req: IncomingMessage, socket: Duplex, head: Buffer) => {
  if (req.url === '/refuse') {
    socket.end('HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n');
    return;
  }
  if (req.url === '/redirect') {
    socket.end('HTTP/1.1 302 Found\r\nLocation: /elsewhere\r\nContent-Length: 0\r\n\r\n');
    return;
  }
  if (req.url === '/elsewhere') serverSide.followedRedirect = true;
  wss.handleUpgrade(req, socket, head, (ws) => {
    ws.on('close', (code) => (serverSide.lastClose = code));
    ws.on('error', (e) => (serverSide.error = String((e as Error).message ?? e)));
    ws.on('message', (data) => {
      serverSide.lastMessageBytes = String(data).length;
      if (String(data) === 'big') ws.send('x'.repeat(4096));
      if (String(data) === 'echo') ws.send(`echo ${req.socket.remoteAddress ?? 'unix'}`);
    });
  });
};
const http = createServer();
http.on('upgrade', handler);
await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve));
const url = `ws://127.0.0.1:${(http.address() as AddressInfo).port}`;
const dir = mkdtempSync(join(tmpdir(), 'ws-alias-'));
const unixPath = join(dir, 'owner.sock');
const unixHttp = createServer();
unixHttp.on('upgrade', (req, socket, head) => {
  serverSide.unixUpgrade = true;
  handler(req, socket, head);
});
await new Promise<void>((resolve) => unixHttp.listen(unixPath, resolve));

const open = (path = '/', options: import('ws').ClientOptions = {}) =>
  new Promise<import('ws').default>((resolve, reject) => {
    const ws = new WebSocket(url + path, options);
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
  });

try {
  {
    const ws = await open();
    const code = await withTimeout(
      new Promise<number>((resolve) => {
        ws.on('close', (c) => resolve(c));
        ws.send('y'.repeat(4096));
      }),
      3000,
      'server maxPayload',
    ).catch((e) => String(e));
    out('server maxPayload closes an oversized client frame (1009)', code === 1009, {
      clientSawClose: code,
      serverGotBytes: serverSide.lastMessageBytes,
    });
    ws.terminate();
  }
  {
    const ws = await open('/', { maxPayload: 1024 });
    const seen: Record<string, unknown> = {};
    ws.on('message', (d) => (seen.messageBytes = String(d).length));
    ws.on('error', (e) => (seen.error = String((e as Error).message ?? e)));
    const code = await withTimeout(
      new Promise<number>((resolve) => {
        ws.on('close', (c) => resolve(c));
        ws.send('big');
      }),
      3000,
      'client maxPayload',
    ).catch((e) => String(e));
    out('client maxPayload drops an oversized server frame', seen.messageBytes === undefined, { code, ...seen });
    ws.terminate();
  }
  {
    const silent = createTcpServer(() => {});
    await new Promise<void>((resolve) => silent.listen(0, '127.0.0.1', resolve));
    const start = Date.now();
    const result = await withTimeout(
      new Promise<Record<string, unknown>>((resolve) => {
        const ws = new WebSocket(`ws://127.0.0.1:${(silent.address() as AddressInfo).port}/`, {
          handshakeTimeout: 500,
        });
        const seen: Record<string, unknown> = {};
        ws.on('error', (e) => (seen.error = String((e as Error).message ?? e)));
        ws.on('close', (code) => resolve({ ...seen, code, ms: Date.now() - start }));
      }),
      4000,
      'handshakeTimeout',
    ).catch((e) => ({ timedOut: String(e), ms: Date.now() - start }));
    out(
      'handshakeTimeout 500 ms gives up on a silent server',
      !('timedOut' in result) && Number(result.ms) < 1500,
      result,
    );
    silent.close();
  }
  {
    // terminate() while CONNECTING (M6): the attempt ends with close, no open afterwards
    const silent = createTcpServer(() => {});
    await new Promise<void>((resolve) => silent.listen(0, '127.0.0.1', resolve));
    const seen: Record<string, unknown> = {};
    const ws = new WebSocket(`ws://127.0.0.1:${(silent.address() as AddressInfo).port}/`);
    ws.on('open', () => (seen.opened = true));
    ws.on('error', (e) => (seen.error = String((e as Error).message ?? e)));
    const closed = withTimeout(new Promise<number>((resolve) => ws.on('close', resolve)), 2000, 'close');
    setTimeout(() => ws.terminate(), 200);
    const code = await closed.catch((e) => String(e));
    out('terminate() while CONNECTING ends the attempt', typeof code === 'number' && !seen.opened, { code, ...seen });
    silent.close();
  }
  {
    const result = await withTimeout(
      new Promise<Record<string, unknown>>((resolve) => {
        const ws = new WebSocket(`${url}/refuse`);
        const seen: Record<string, unknown> = {};
        ws.on('unexpected-response', (_req, res) => {
          seen.status = res.statusCode;
          ws.terminate();
        });
        ws.on('error', (e) => (seen.error = String((e as Error).message ?? e)));
        ws.on('close', (code) => resolve({ ...seen, code }));
      }),
      3000,
      'refused',
    ).catch((e) => ({ timedOut: String(e) }));
    out('refused upgrade: unexpected-response sees 403', result.status === 403, result);
  }
  {
    delete serverSide.followedRedirect;
    const result = await withTimeout(
      new Promise<Record<string, unknown>>((resolve) => {
        const ws = new WebSocket(`${url}/redirect`, { followRedirects: false });
        const seen: Record<string, unknown> = {};
        ws.on('open', () => (seen.opened = true));
        ws.on('unexpected-response', (_req, res) => {
          seen.status = res.statusCode;
          ws.terminate();
        });
        ws.on('error', (e) => (seen.error = String((e as Error).message ?? e)));
        ws.on('close', (code) => resolve({ ...seen, code }));
      }),
      3000,
      'redirect',
    ).catch((e) => ({ timedOut: String(e) }));
    out('followRedirects: false does not follow a 302', !result.opened && !serverSide.followedRedirect, {
      ...result,
      followed: serverSide.followedRedirect ?? false,
    });
  }
  {
    delete serverSide.unixUpgrade;
    const result = await withTimeout(
      new Promise<Record<string, unknown>>((resolve) => {
        const ws = new WebSocket(`${url}/`, { createConnection: () => connect(unixPath) } as any);
        const seen: Record<string, unknown> = {};
        ws.on('open', () => ws.send('echo'));
        ws.on('message', (d) => {
          seen.reply = String(d);
          ws.close();
        });
        ws.on('error', (e) => (seen.error = String((e as Error).message ?? e)));
        ws.on('close', (code) => resolve({ ...seen, code }));
      }),
      3000,
      'createConnection',
    ).catch((e) => ({ timedOut: String(e) }));
    out('createConnection: the upgrade goes over the unix socket', serverSide.unixUpgrade === true, {
      ...result,
      unixUpgrade: serverSide.unixUpgrade ?? false,
    });
  }
  {
    // how many 'error' events a failed connection emits (fake-dispatcher listens with once)
    const result = await withTimeout(
      new Promise<Record<string, unknown>>((resolve) => {
        const ws = new WebSocket('wss://127.0.0.1:1/');
        let errors = 0;
        ws.on('error', () => errors++);
        ws.on('close', (code) => setTimeout(() => resolve({ errors, code }), 100));
      }),
      3000,
      'errors',
    ).catch((e) => ({ timedOut: String(e) }));
    out('a failed connection emits one error event', result.errors === 1, result);
  }
} catch (error) {
  out('uncaught', false, String(error));
}
http.close();
unixHttp.close();
rmSync(dir, { recursive: true, force: true });
process.exit(0);
