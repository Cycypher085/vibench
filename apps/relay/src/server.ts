import { createServer, type Server } from 'node:http';
import { isIP } from 'node:net';
import WebSocket, { WebSocketServer } from 'ws';
import { RELAY_MACHINE_HEADER, isRelayMachine, RELAY_SUBPROTOCOL, RELAY_JOIN_OUTCOMES, RELAY_RECORD_MAX_BYTES, type RelayServer } from '@vibench/connection/relay';
import { Store } from './store.ts';
import { Relay, type Peer } from './relay.ts';
import type { RelayConfig } from './config.ts';
import { startAdmin } from './admin.ts';
import { createChecker, startSync, type SyncOptions } from './sync.ts';

/** The subprotocols a client offered: the relay protocol alone, or with the join outcomes; anything else is refused. */
function offered(header: string | undefined) {
  const tokens = header?.split(',').map(token => token.trim()) ?? [];
  if (new Set(tokens).size !== tokens.length || !tokens.includes(RELAY_SUBPROTOCOL)) return undefined;
  if (tokens.some(token => token !== RELAY_SUBPROTOCOL && token !== RELAY_JOIN_OUTCOMES)) return undefined;
  return { outcomes: tokens.includes(RELAY_JOIN_OUTCOMES) };
}

class SocketPeer implements Peer {
  private closing = false;
  readonly ws: WebSocket;
  constructor(ws: WebSocket) { this.ws = ws; }
  get bufferedAmount() { return this.ws.bufferedAmount; }
  sendJson(message: RelayServer) {
    if (this.ws.readyState !== WebSocket.OPEN || this.closing) return;
    if (this.ws.bufferedAmount > 256 * 1024) { this.ws.terminate(); return; }
    this.ws.send(JSON.stringify(message));
  }
  pong(data: Buffer) { if (this.ws.readyState === WebSocket.OPEN && !this.closing) this.ws.pong(data, false, () => {}); }
  sendBinary(data: Uint8Array, done: (error?: Error) => void) {
    if (this.ws.readyState !== WebSocket.OPEN || this.closing) { done(new Error('closed')); return; }
    this.ws.send(data, { binary: true }, done);
  }
  pause() { this.ws.pause(); }
  resume() { this.ws.resume(); }
  close(code: number, reason: string) {
    if (this.closing) return; this.closing = true; this.ws.resume();
    this.ws.close(code, reason);
    const timer = setTimeout(() => this.ws.terminate(), 1000); timer.unref();
    this.ws.once('close', () => clearTimeout(timer));
  }
}
export interface StartOptions {
  db: string; socketPath: string; port?: number;
  origins?: string[]; config?: RelayConfig;
  /** Only enable behind the dedicated loopback Caddy vhost that OVERWRITES X-Real-IP. */
  trustProxy?: boolean;
  onFatal?: () => void;
  now?: () => number;
  sync?: SyncOptions;
  /** Official instance: seeds the hard limit on unrevoked hosts when the database has none. The stored value wins from then on. */
  hostLimit?: number;
}
export async function startRelay(options: StartOptions) {
  const store = Store.open(options.db, options.now);
  let relay: Relay;
  try {
    if (options.hostLimit !== undefined) store.seedLimit(options.hostLimit);
    relay = new Relay(store, options.config, options.now, options.sync && createChecker(store, options.sync));
  } catch (error) { store.close(); throw error; }
  let stopSync: (() => void) | undefined;
  // autoPong off: an unread pong piles up in memory, so the relay decides per ping (Relay.ping, security review #1).
  const wss = new WebSocketServer({ noServer: true, perMessageDeflate: false, maxPayload: RELAY_RECORD_MAX_BYTES, autoPong: false,
    handleProtocols: protocols => protocols.has(RELAY_SUBPROTOCOL) ? RELAY_SUBPROTOCOL : false });
  const server = createServer({ maxHeaderSize: 8192, requestTimeout: 5000, headersTimeout: 5000 }, (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (req.url === '/healthz' && req.method === 'GET') { res.setHeader('Content-Type', 'application/json'); res.end('{"ok":true}'); }
    else res.writeHead(404).end();
  });
  server.timeout = 5000; server.maxConnections = relay.config.socketGlobal;
  let admin: Server | undefined; let timer: NodeJS.Timeout | undefined; let closed = false;
  const close = async () => {
    if (closed) return; closed = true; clearInterval(timer); stopSync?.();
    let failed = false;
    try { relay.shutdown(); } catch { failed = true; }
    for (const ws of wss.clients) ws.terminate(); wss.close();
    await Promise.all([server, admin].filter((s): s is Server => !!s).map(s => new Promise<void>(resolve => { s.closeAllConnections(); s.close(() => resolve()); })));
    store.close();
    if (failed) throw new Error('relay_shutdown_failed');
  };
  try {
    server.on('upgrade', (req, socket, head) => {
      if (wss.clients.size >= relay.config.socketGlobal) {
        socket.end('HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\nContent-Length: 0\r\n\r\n'); return;
      }
      const origin = req.headers.origin;
      const protocols = offered(req.headers['sec-websocket-protocol']);
      if (req.url !== '/ws' || !protocols || (origin && !(options.origins ?? ['https://app.vibench.dev']).includes(origin))) {
        socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n'); return;
      }
      const remote = req.socket.remoteAddress ?? 'unknown'; let ip = remote;
      if (options.trustProxy) {
        const real = req.headers['x-real-ip'];
        if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(remote) || typeof real !== 'string' || !isIP(real)) {
          socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n'); return;
        }
        ip = real;
      }
      wss.handleUpgrade(req, socket, head, ws => {
        const peer = new SocketPeer(ws);
        ws.on('error', (error: Error & { code?: string }) => {
          if (error.code === 'WS_ERR_UNSUPPORTED_MESSAGE_LENGTH') relay.transportTooLarge(peer); else relay.disconnect(peer);
        });
        ws.on('close', () => relay.disconnect(peer));
        ws.on('message', (data, binary) => relay.receive(peer, Buffer.from(data as Buffer), binary));
        ws.on('ping', data => { if (relay.ping(peer)) peer.pong(data); });
        const machine = req.headers[RELAY_MACHINE_HEADER.toLowerCase()];
        relay.accept(peer, ip, protocols.outcomes, isRelayMachine(machine) ? machine : undefined);
      });
    });
    admin = await startAdmin(options.socketPath, store, relay);
    await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(options.port ?? 4640, '127.0.0.1', () => { server.off('error', reject); resolve(); }); });
    // Top-level timer boundary: persistence failures stop the service, never continue with stale revocations/counters.
    timer = setInterval(() => { try { relay.tick(); } catch { options.onFatal?.(); void close().catch(() => {}); } }, 100); timer.unref();
    const address = server.address(); if (!address || typeof address === 'string') throw new Error('listen_failed');
    if (options.sync) stopSync = startSync(store, options.sync);
    return { port: address.port, relay, store, close };
  } catch (error) { await close(); throw error; }
}
