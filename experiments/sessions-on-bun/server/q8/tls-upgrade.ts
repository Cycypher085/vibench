// Q8: runtime.ts decides a protected device entrance from the upgrade request's socket:
// `request.socket instanceof TLSSocket && request.socket.encrypted && request.socket.localAddress === bind`.
// Does that hold on an node:https server's upgrade in this runtime? And on a plain request?
// Run: node q8/tls-upgrade.ts ; bun q8/tls-upgrade.ts
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { createServer } from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TLSSocket } from 'node:tls';
import WebSocket, { WebSocketServer } from 'ws';

const runtime = typeof Bun !== 'undefined' ? `bun ${Bun.version}` : `node ${process.version}`;
const dir = mkdtempSync(join(tmpdir(), 'q8-tls-'));
execFileSync(
  'openssl',
  [
    'req',
    '-x509',
    '-newkey',
    'ec',
    '-pkeyopt',
    'ec_paramgen_curve:prime256v1',
    '-nodes',
    '-keyout',
    join(dir, 'k.pem'),
    '-out',
    join(dir, 'c.pem'),
    '-days',
    '1',
    '-subj',
    '/CN=127.0.0.1',
  ],
  { stdio: 'ignore' },
);
const describe = (socket: unknown) => {
  const s = socket as TLSSocket;
  return {
    instanceofTLSSocket: s instanceof TLSSocket,
    encrypted: s.encrypted ?? null,
    localAddress: s.localAddress ?? null,
    remoteAddress: s.remoteAddress ?? null,
  };
};
const seen: Record<string, unknown> = {};
const wss = new WebSocketServer({ noServer: true });
const server = createServer(
  { key: readFileSync(join(dir, 'k.pem')), cert: readFileSync(join(dir, 'c.pem')) },
  (req, res) => {
    seen.request = describe(req.socket);
    res.writeHead(204).end();
  },
);
server.on('upgrade', (req, socket, head) => {
  seen.upgrade = describe(req.socket);
  seen.upgradeSocketArgSame = req.socket === socket;
  wss.handleUpgrade(req, socket, head, (ws) => ws.close(1000, 'ok'));
});
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = (server.address() as AddressInfo).port;
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
await fetch(`https://127.0.0.1:${port}/`, { tls: { rejectUnauthorized: false } } as never).catch(
  (e) => (seen.fetchError = String(e)),
);
await new Promise<void>((resolve) => {
  const ws = new WebSocket(`wss://127.0.0.1:${port}/dispatcher`, { rejectUnauthorized: false });
  ws.on('close', (code) => {
    seen.wsClose = code;
    resolve();
  });
  ws.on('error', (e) => (seen.wsError = String(e)));
});
console.log(JSON.stringify({ runtime, ...seen }));
server.close();
process.exit(0);
