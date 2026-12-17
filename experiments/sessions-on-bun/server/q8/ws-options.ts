// Q8: the ws options and calls the server relies on (gateway.ts, relay/connector.ts, data.ts, join.ts).
// Under Bun, `import 'ws'` is Bun's own implementation, not the npm package; check each one behaves the same.
// Run: node q8/ws-options.ts ; bun q8/ws-options.ts
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { createServer as createTcpServer, type AddressInfo } from 'node:net';
import type { Duplex } from 'node:stream';
import WebSocket, { WebSocketServer } from 'ws';

const runtime = typeof Bun !== 'undefined' ? `bun ${Bun.version}` : `node ${process.version}`;
const out = (name: string, ok: boolean, detail?: unknown) => console.log(JSON.stringify({ runtime, name, ok, detail }));
const withTimeout = <T>(p: Promise<T>, ms: number, label: string) =>
  Promise.race([p, new Promise<T>((_, reject) => setTimeout(() => reject(new Error(`timeout: ${label}`)), ms))]);

const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 });
const serverSide: Record<string, unknown> = {};
const http = createServer();
http.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) =>
  wss.handleUpgrade(req, socket, head, (ws) => {
    ws.on('close', (code) => (serverSide.lastClose = code));
    ws.on('error', (e) => (serverSide.error = String((e as Error).message ?? e)));
    ws.on('message', (data) => (serverSide.lastMessageBytes = String(data).length));
    ws.on('ping', () => (serverSide.ping = true));
    ws.on('message', (data) => {
      const text = String(data);
      if (text === 'big') ws.send('x'.repeat(4096));
      if (text === 'ping-me') ws.ping();
    });
  }),
);
await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve));
const url = `ws://127.0.0.1:${(http.address() as AddressInfo).port}/`;
const open = (options: WebSocket.ClientOptions = {}) =>
  new Promise<WebSocket>((resolve, reject) => {
    const ws = new WebSocket(url, options);
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
  });

try {
  // server maxPayload: a client frame over the limit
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
    out('server maxPayload closes an oversized client frame', code === 1009, {
      clientSawClose: code,
      server: { ...serverSide },
    });
    ws.terminate();
  }
  // client maxPayload: a server frame over the client's limit
  {
    const ws = await open({ maxPayload: 1024 });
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
    // npm ws closes with 1006 after the error; what matters is that the frame is not delivered
    out(
      'client maxPayload rejects an oversized server frame',
      typeof code === 'number' && seen.messageBytes === undefined,
      {
        code,
        ...seen,
      },
    );
    ws.terminate();
  }
  // ping from the client, ping from the server, pong events
  {
    const ws = await open();
    const pong = withTimeout(new Promise<boolean>((resolve) => ws.once('pong', () => resolve(true))), 2000, 'pong');
    ws.ping();
    const gotPong = await pong.catch(() => false);
    const pingFromServer = withTimeout(
      new Promise<boolean>((resolve) => ws.once('ping', () => resolve(true))),
      2000,
      'ping',
    ).catch(() => false);
    ws.send('ping-me');
    out(
      'client ping → pong event; server ping → client ping event',
      gotPong && (await pingFromServer) && serverSide.ping === true,
      { gotPong, serverSawPing: serverSide.ping },
    );
    out('bufferedAmount is a number', typeof ws.bufferedAmount === 'number', ws.bufferedAmount);
    const closed = withTimeout(
      new Promise<number>((resolve) => ws.once('close', (c) => resolve(c))),
      2000,
      'terminate close',
    );
    ws.terminate();
    const code = await closed.catch((e) => String(e));
    out('terminate → close 1006', code === 1006, { code, readyState: ws.readyState });
  }
  // handshakeTimeout: TCP accepted, no HTTP answer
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
      5000,
      'handshakeTimeout',
    ).catch((e) => ({ timedOut: String(e), ms: Date.now() - start }));
    out(
      'handshakeTimeout 500 ms gives up on a silent server',
      typeof result.ms === 'number' && result.ms < 1500 && !('timedOut' in result),
      result,
    );
    silent.close();
  }
  // a subprotocol (the relay's) is offered and agreed
  {
    const ws = await new Promise<WebSocket>((resolve, reject) => {
      const s = new WebSocket(url, 'vibench-relay');
      s.once('open', () => resolve(s));
      s.once('error', reject);
    });
    out('subprotocol agreed', ws.protocol === 'vibench-relay', ws.protocol);
    ws.close();
  }
} catch (error) {
  out('uncaught', false, String(error));
}
http.close();
process.exit(0);
