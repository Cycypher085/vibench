// Explicit single-use cloud lab only. Never opens a port or starts a real agent.
// Stop the synthetic Server first. The probe refuses every paired connection.
import { existsSync, lstatSync, readFileSync, writeFileSync, renameSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import WebSocket from 'ws-npm';
import { parseRelayText, relayServerSchema, RELAY_SUBPROTOCOL, RELAY_PROTOCOL } from '@vibench/connection/relay';
import { API_VERSION, TUNNEL_VERSION } from '@vibench/connection/version';
import { mobileAgent } from '../../src/relay/mobile-agent.ts';
import { redeemInvite } from '../../src/relay/join.ts';

const { VIBENCH_EDGE_LAB: dir, VIBENCH_RELAY_URL: url, VIBENCH_SYNTHETIC_EDGE: tag } = process.env;
assert(dir && tag && /^[a-f0-9]{10}$/.test(tag));
assert(url && /^wss:\/\/vb-relay-[a-f0-9]{10}\.[a-z0-9-]+\.workers\.dev\/ws$/.test(url));
assert.equal(new URL(url).hostname.split('.')[0], 'vb-relay-' + tag);
process.umask(0o077);
function check(file, folder = false) {
  const s = lstatSync(file);
  assert(s.uid === process.getuid() && !(s.mode & 0o077) && (folder ? s.isDirectory() : s.isFile()));
}
check(dir, true);
const reg = join(dir, 'reg');
if (process.argv[2] === '--join') {
  const invite = join(dir, 'invite');
  check(invite);
  assert(!existsSync(reg));
  const { hostId, credential } = await redeemInvite(url, readFileSync(invite, 'utf8').trim(), 12000);
  writeFileSync(reg, JSON.stringify({ relayUrl: url, hostId, credential }), { flag: 'wx' });
  unlinkSync(invite);
} else {
  assert.equal(process.argv[2], '--idle');
  check(reg);
  assert(existsSync(join(dir, 'end')), 'stop the synthetic server before measuring');
  const { relayUrl, hostId, credential } = JSON.parse(readFileSync(reg, 'utf8'));
  assert(relayUrl === url && /^rh_[\w-]{43}$/.test(hostId) && /^rc_[\w-]{43}$/.test(credential));
  const start = Date.now(),
    deadline = start + 86400000;
  assert(Number(process.env.VIBENCH_LAB_UNTIL) > deadline);
  const file = join(dir, 'idle.json');
  const stats = {
    start,
    deadline,
    observed: start,
    status: 'sampling',
    attempts: 0,
    connections: 0,
    disconnects: 0,
    sent: 0,
    pongs: 0,
    connectedMs: 0,
    longestMs: 0,
    largestObservationGapMs: 0,
  };
  writeFileSync(file, JSON.stringify(stats), { flag: 'wx' });
  let socket,
    lastTick = start,
    due = start,
    activeSince = 0,
    pingAt = 0,
    nonce = '',
    lastFlush = 0;
  function flush(now) {
    const snapshot = {
      ...stats,
      observed: now,
      longestMs: Math.max(stats.longestMs, activeSince ? now - activeSince : 0),
    };
    writeFileSync(file + '.tmp', JSON.stringify(snapshot) + '\n', { flag: 'wx' });
    renameSync(file + '.tmp', file);
    lastFlush = now;
  }
  function stop(status) {
    stats.status = status;
    clearInterval(timer);
    flush(Date.now());
    const prior = socket;
    socket = undefined;
    prior?.terminate();
  }
  function connect(now) {
    if (stats.attempts >= 64) return stop('reconnect_limit');
    stats.attempts++;
    const s = new WebSocket(url, RELAY_SUBPROTOCOL, {
      ...mobileAgent(url),
      handshakeTimeout: 9000,
      followRedirects: false,
      perMessageDeflate: false,
      maxPayload: 8192,
    });
    socket = s;
    due = now + 15000;
    s.on('error', () => s.terminate());
    s.on('close', (code) => {
      if (socket !== s) return;
      const now = Date.now();
      stats.disconnects++;
      if (activeSince) stats.longestMs = Math.max(stats.longestMs, now - activeSince);
      activeSince = 0;
      socket = undefined;
      nonce = '';
      if ([4400, 4401, 4403, 4409, 4429].includes(code)) return stop('refused');
      due = now + Math.min(300000, 5000 * 2 ** Math.min(stats.disconnects - 1, 6));
      flush(now);
    });
    s.once('open', () =>
      s.send(
        JSON.stringify({
          kind: 'host',
          relayProtocol: RELAY_PROTOCOL,
          hostId,
          credential,
          versions: {
            apiVersion: API_VERSION,
            tunnelVersion: TUNNEL_VERSION,
            dispatcherProtocolVersion: 1,
            build: 'idle-lab',
          },
        }),
      ),
    );
    s.on('message', (data, binary) => {
      if (socket !== s) return;
      if (binary) return stop('unexpected_frame');
      try {
        const f = parseRelayText(data.toString(), relayServerSchema);
        if (f.kind === 'host_ready' && !activeSince) {
          activeSince = Date.now();
          stats.connections++;
          due = activeSince + f.heartbeatMs;
          flush(activeSince);
        } else if (f.kind === 'pong' && nonce && f.nonce === nonce) {
          nonce = '';
          stats.pongs++;
          if (stats.pongs === 1 || Date.now() - lastFlush >= 60000) flush(Date.now());
        } else stop(f.kind === 'incoming' ? 'device_attempt' : 'protocol_stop');
      } catch {
        stop('protocol_stop');
      }
    });
  }
  function tick() {
    const now = Date.now(),
      elapsed = now - lastTick;
    stats.largestObservationGapMs = Math.max(stats.largestObservationGapMs, elapsed);
    if (activeSince && elapsed <= 5000) stats.connectedMs += Math.min(elapsed, now - activeSince);
    lastTick = now;
    if (existsSync(join(dir, 'stop-idle'))) return stop('stopped');
    if (now >= deadline) return stop('elapsed');
    if (stats.sent >= 4320) return stop('ping_limit');
    if (now - lastFlush >= 60000) flush(now);
    if (!socket) {
      if (now >= due) connect(now);
      return;
    }
    if (!activeSince) {
      if (now >= due) socket.terminate();
      return;
    }
    if (nonce && now - pingAt > 40000) {
      socket.terminate();
      return;
    }
    if (!nonce && now >= due && socket.readyState === WebSocket.OPEN) {
      nonce = randomUUID();
      pingAt = now;
      due = now + 20000;
      stats.sent++;
      socket.send(JSON.stringify({ kind: 'ping', nonce }));
    }
  }
  const timer = setInterval(tick, 1000);
  process.once('SIGTERM', () => stop('interrupted'));
  process.once('SIGINT', () => stop('interrupted'));
  tick();
}
