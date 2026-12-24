import { DurableObject } from 'cloudflare:workers';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  parseRelayText,
  relayControlSchema,
  relayFirstSchema,
  relayCloseCodes,
  RELAY_SUBPROTOCOL,
  RELAY_RECORD_MAX_BYTES,
  type RelayErrorCode,
  type RelayServer,
  type RelayFirst,
} from '@vibench/connection/relay';

interface Config {
  WEB_ORIGIN: string;
  LAB_UNTIL?: string;
  INVITE_HASH: string;
  INVITE_UNTIL: string;
  ROOM: DurableObjectNamespace<Room>;
}
type Host = Extract<RelayFirst, { kind: 'host' }>;
type Meta = {
  role: 'new' | 'host' | 'waiting' | 'device' | 'attach';
  browser: boolean;
  start: number;
  last: number;
  count: number;
  bytes: number;
  window: number;
  generation?: string;
  id?: string;
  token?: string;
  versions?: Host['versions'];
  auth?: boolean;
};
const secret = (kind: string, value: string) =>
  createHash('sha256')
    .update('vibench-relay:' + kind + ':v1\0')
    .update(value)
    .digest('hex');
const same = (a: string, b: string) =>
  a.length === 64 && /^[a-f0-9]{64}$/.test(b) && timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
const token = (n = 32) => randomBytes(n).toString('base64url');
const meta = (s: WebSocket): Meta => s.deserializeAttachment();
const send = (s: WebSocket, m: RelayServer) => s.send(JSON.stringify(m));
// Limit a temporary deployment to a fixed deadline and a small, conservative
// ingress budget. The Worker cannot meter requests rejected by the platform.
function deadline(env: Config) {
  if (env.LAB_UNTIL === undefined) return Infinity;
  return /^\d{13}$/.test(env.LAB_UNTIL) ? Number(env.LAB_UNTIL) : 0;
}
const dailyLimit = (env: Config) => (env.LAB_UNTIL === undefined ? 80000 : 8000);
const denied = () => new Response(null, { status: 403 });
export default {
  fetch(req: Request, env: Config) {
    const u = new URL(req.url),
      origin = req.headers.get('Origin');
    if (
      Date.now() >= deadline(env) ||
      u.pathname != '/ws' ||
      u.search ||
      req.method !== 'GET' ||
      req.headers.get('upgrade')?.toLowerCase() !== 'websocket' ||
      !env.WEB_ORIGIN ||
      (origin !== null && origin !== env.WEB_ORIGIN) ||
      !req.headers
        .get('sec-websocket-protocol')
        ?.split(',')
        .map((x) => x.trim())
        .includes(RELAY_SUBPROTOCOL)
    )
      return denied();
    return env.ROOM.getByName('personal-v1').fetch(req);
  },
} satisfies ExportedHandler<Config>;

export class Room extends DurableObject<Config> {
  sql = this.ctx.storage.sql;
  constructor(ctx: DurableObjectState, env: Config) {
    super(ctx, env);
    this.sql.exec('CREATE TABLE IF NOT EXISTS host (id INTEGER PRIMARY KEY,host TEXT,credential TEXT,revoked INTEGER)');
    this.sql.exec(
      'CREATE TABLE IF NOT EXISTS daily (day INTEGER PRIMARY KEY, upgrades INTEGER,messages INTEGER,bytes INTEGER)',
    );
  }
  current() {
    return this.sql
      .exec<{
        host: string;
        credential: string;
        revoked: number;
      }>('SELECT host,credential,revoked FROM host WHERE id=1')
      .toArray()[0];
  }
  all() {
    return this.ctx.getWebSockets().filter((s) => s.readyState === 1);
  }
  close(s: WebSocket, code: RelayErrorCode) {
    if (s.readyState !== 1) return;
    const m = meta(s);
    if (m.role === 'new' || m.role === 'host' || m.role === 'waiting') send(s, { kind: 'error', code });
    s.close(relayCloseCodes[code], code);
    this.detach(m, relayCloseCodes[code]);
  }
  detach(m: Meta, code = 4000) {
    for (const other of this.all()) {
      const peer = meta(other);
      if ((m.role === 'host' && m.generation === peer.generation) || (m.id && m.id === peer.id))
        other.close(code, 'disconnected');
    }
  }
  meter(up: number, bytes: number) {
    const day = Math.floor(Date.now() / 86400000);
    const old = this.sql
      .exec<{ upgrades: number; messages: number }>('SELECT upgrades,messages FROM daily WHERE day=?', day)
      .toArray()[0];
    if (old && old.upgrades + old.messages >= dailyLimit(this.env)) return false;
    this.sql.exec(
      'INSERT INTO daily VALUES(?,?,?,?) ON CONFLICT(day) DO UPDATE SET upgrades=upgrades+excluded.upgrades,messages=messages+excluded.messages,bytes=bytes+excluded.bytes',
      day,
      up,
      1 - up,
      bytes,
    );
    if (!old) this.sql.exec('DELETE FROM daily WHERE day<?', day - 13);
    return true;
  }
  fetch(req: Request) {
    // Only a binding can reach management. Public entry never forwards these paths.
    const url = new URL(req.url);
    if (url.hostname === 'internal' && url.pathname === '/usage') {
      const stats = this.sql
        .exec<{ upgrades: number; messages: number }>('SELECT * FROM daily ORDER BY day DESC LIMIT 1')
        .toArray()[0];
      const ratio = stats ? (stats.upgrades + stats.messages) / dailyLimit(this.env) : 0;
      return Response.json({
        ...stats,
        level: ratio >= 1 ? 'stop' : ratio >= 0.9 ? 'reduce' : ratio >= 0.7 ? 'warn' : 'normal',
      });
    }
    if (url.hostname === 'internal' && url.pathname === '/revoke' && req.method === 'POST') {
      this.sql.exec('UPDATE host SET revoked=1 WHERE id=1');
      for (const s of this.all()) this.close(s, 'host_revoked');
      return new Response(null, { status: 204 });
    }
    if (Date.now() >= deadline(this.env)) return denied();
    if (url.pathname != '/ws' || req.headers.get('upgrade')?.toLowerCase() !== 'websocket') return denied();
    this.sweep();
    const current = this.all();
    if (current.length >= 40 || current.filter((s) => meta(s).role === 'new').length >= 8 || !this.meter(1, 0))
      return new Response(null, { status: 429 });
    const [client, s] = Object.values(new WebSocketPair());
    const now = Date.now();
    this.ctx.acceptWebSocket(s);
    s.serializeAttachment({
      role: 'new',
      browser: req.headers.has('origin'),
      start: now,
      last: now,
      window: now,
      count: 0,
      bytes: 0,
    } satisfies Meta);
    this.schedule(Math.min(now + 5000, deadline(this.env)));
    return new Response(null, {
      status: 101,
      webSocket: client,
      headers: { 'Sec-WebSocket-Protocol': RELAY_SUBPROTOCOL },
    });
  }
  schedule(at: number) {
    const t = this.ctx.storage.getAlarm();
    this.ctx.waitUntil(
      t.then(async (old) => {
        if (!old || old > at) await this.ctx.storage.setAlarm(at);
      }),
    );
  }
  sweep() {
    const now = Date.now();
    let next = Infinity;
    for (const s of this.all()) {
      const m = meta(s);
      const at =
        m.role === 'new'
          ? m.start + 5000
          : m.role === 'host'
            ? m.last + 60000
            : m.role === 'waiting'
              ? m.start + 10000
              : m.auth
                ? Infinity
                : m.start + 60000;
      const expires = Math.min(at, deadline(this.env));
      if (expires <= now) this.close(s, 'timeout');
      else next = Math.min(expires, next);
    }
    return next;
  }
  async alarm() {
    const t = this.sweep();
    if (Number.isFinite(t)) await this.ctx.storage.setAlarm(t);
  }
  webSocketClose(s: WebSocket) {
    this.detach(meta(s));
  }
  webSocketError(s: WebSocket) {
    this.detach(meta(s));
    if (s.readyState === 1) s.close(4503, 'unavailable');
  }
  webSocketMessage(s: WebSocket, data: string | ArrayBuffer) {
    try {
      this.sweep();
      if (s.readyState !== 1) return;
      const m = meta(s),
        now = Date.now(),
        size = typeof data === 'string' ? new TextEncoder().encode(data).length : data.byteLength;
      if (now - m.window >= 1000) {
        m.window = now;
        m.count = m.bytes = 0;
      }
      if (++m.count > 128 || (m.bytes += size) > 1024 * 1024 || !this.meter(0, size))
        return this.close(s, 'rate_limited');
      m.last = now;
      s.serializeAttachment(m);
      const row = this.current();
      if (row?.revoked) return this.close(s, 'host_revoked');
      if (m.role === 'new') {
        if (typeof data !== 'string') return this.close(s, 'invalid_message');
        const f = parseRelayText(data, relayFirstSchema);
        if (m.browser !== (f.kind === 'device')) return this.close(s, 'invalid_message');
        if (f.kind === 'join') {
          if (!same(secret('invite', f.invite), this.env.INVITE_HASH || '')) return this.close(s, 'invite_invalid');
          if (!(+this.env.INVITE_UNTIL > now)) return this.close(s, 'invite_expired');
          if (row) return this.close(s, 'invite_used');
          const hostId = 'rh_' + token(),
            credential = 'rc_' + token();
          this.sql.exec('INSERT INTO host VALUES(1,?,?,0)', hostId, secret('credential', credential));
          send(s, { kind: 'joined', hostId, credential, joinedAt: new Date().toISOString() });
          s.close(1000);
          return;
        }
        if (f.kind === 'host') {
          if (!row || row.host !== f.hostId || !same(secret('credential', f.credential), row.credential))
            return this.close(s, 'host_unauthorized');
          for (const old of this.all()) if (meta(old).role === 'host') this.close(old, 'host_replaced');
          const generation = token(16);
          s.serializeAttachment({ ...m, role: 'host', generation, versions: f.versions });
          send(s, { kind: 'host_ready', generation, heartbeatMs: 20000 });
          return;
        }
        const host = this.all().find((x) => meta(x).role === 'host');
        if (!host || row?.host !== f.hostId) return this.close(s, 'host_offline');
        const h = meta(host),
          generation = h.generation!;
        if (f.kind === 'device') {
          if (this.all().filter((x) => ['device', 'waiting'].includes(meta(x).role) && !meta(x).auth).length >= 4)
            return this.close(s, 'capacity');
          const id = token(16),
            attachToken = token();
          s.serializeAttachment({ ...m, role: 'waiting', generation, id, token: secret('attach', attachToken) });
          send(host, { kind: 'incoming', generation, connectionId: id, attachToken });
          return;
        }
        const device = this.all().find((x) => meta(x).role === 'waiting' && meta(x).id === f.connectionId);
        if (
          !device ||
          generation !== f.generation ||
          meta(device).generation !== generation ||
          !same(secret('attach', f.attachToken), meta(device).token!)
        )
          return this.close(s, 'attach_invalid');
        const id = f.connectionId;
        device.serializeAttachment({ ...meta(device), role: 'device', token: undefined });
        s.serializeAttachment({ ...m, role: 'attach', generation, id });
        for (const peer of [s, device]) send(peer, { kind: 'paired', connectionId: id, versions: h.versions! });
        return;
      }
      if (m.role === 'host' && typeof data === 'string') {
        const f = parseRelayText(data, relayControlSchema);
        if (f.kind === 'ping') {
          send(s, { kind: 'pong', nonce: f.nonce });
          return;
        }
        if (f.kind === 'pong') return;
        for (const peer of this.all()) {
          const a = meta(peer);
          if (a.id !== f.connectionId || a.generation !== m.generation) continue;
          if (f.kind === 'reject') {
            this.close(peer, 'service_unavailable');
            return;
          }
          if (a.role === 'device' || a.role === 'attach')
            peer.serializeAttachment({ ...a, auth: f.state === 'authenticated', start: now });
        }
        return;
      }
      if (
        (m.role !== 'device' && m.role !== 'attach') ||
        typeof data === 'string' ||
        size < 16 ||
        size > RELAY_RECORD_MAX_BYTES
      )
        return this.close(s, 'invalid_message');
      const peer = this.all().find((x) => meta(x).id === m.id && meta(x).generation === m.generation && x !== s);
      if (!peer) return this.close(s, 'service_unavailable');
      if ((Reflect.get(peer, 'bufferedAmount') ?? 0) > 262144) return this.close(s, 'capacity');
      peer.send(data);
    } catch (e) {
      this.close(
        s,
        e instanceof Error && e.message === 'unsupported_relay_protocol'
          ? 'unsupported_relay_protocol'
          : 'invalid_message',
      );
    }
  }
}
