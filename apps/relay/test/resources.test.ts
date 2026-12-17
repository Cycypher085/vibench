import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { expect, it } from 'vitest';
import WebSocket from 'ws';
import { startRelay } from '../src/server.ts';
import { RELAY_SUBPROTOCOL } from '@vibench/connection/relay';

it('4 legitimate pairs transfer 100 MiB while anonymous flood and a 30-second slow reader remain bounded', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'relay-load-'));
  const runtime = await startRelay({ db: join(dir, 'relay.sqlite'), socketPath: join(dir, 'admin.sock'), port: 0,
    config: { deviceBurst: 20, deviceIpPerMinute: 200 } });
  const url = `ws://127.0.0.1:${runtime.port}/ws`; const sockets: WebSocket[] = []; let peakRss = process.memoryUsage().rss;
  let slowPump: NodeJS.Timeout | undefined;
  const sample = setInterval(() => { peakRss = Math.max(peakRss, process.memoryUsage().rss); }, 50);
  async function connect(first: unknown) {
    const ws = new WebSocket(url, RELAY_SUBPROTOCOL); sockets.push(ws); ws.on('error', () => {});
    await once(ws, 'open'); ws.send(JSON.stringify(first)); return ws;
  }
  try {
    const joined = runtime.store.redeem(runtime.store.createInvite('load').invite);
    const control = await connect({ kind: 'host', relayProtocol: 1, hostId: joined.hostId, credential: joined.credential,
      versions: { apiVersion: 1, tunnelVersion: 1, dispatcherProtocolVersion: 10, build: 'load' } });
    const tickets: any[] = []; let pongs = 0;
    control.on('message', data => {
      const message = JSON.parse(data.toString());
      if (message.kind === 'incoming') tickets.push(message);
      if (message.kind === 'ping') control.send(JSON.stringify({ kind: 'pong', nonce: message.nonce }));
      if (message.kind === 'pong') pongs++;
    });
    await expect.poll(() => runtime.relay.stats().hosts).toBe(1);
    const pairs: { device: WebSocket; host: WebSocket; received: number }[] = [];
    for (let i = 0; i < 5; i++) {
      const device = await connect({ kind: 'device', relayProtocol: 1, hostId: joined.hostId });
      await expect.poll(() => tickets.length).toBe(i + 1); const ticket = tickets[i];
      const host = await connect({ ...ticket, kind: 'attach', relayProtocol: 1, hostId: joined.hostId });
      await once(host, 'message');
      control.send(JSON.stringify({ kind: 'device_state', connectionId: ticket.connectionId, state: 'authenticated' }));
      const pair = { device, host, received: 0 }; pairs.push(pair);
      host.on('message', (data, binary) => { if (binary) pair.received += (data as Buffer).length; });
      await expect.poll(() => runtime.relay.listHosts()[0]?.devices.authenticated).toBe(i + 1);
    }
    const slow = pairs[4]!; slow.host.pause();
    let slowClosed = false; slow.device.on('close', () => { slowClosed = true; });
    const payload = Buffer.alloc(65535, 0xa5);
    // Client-side writes are also bounded; do not create a fake RSS failure in the load generator.
    slowPump = setInterval(() => { if (slow.device.readyState === WebSocket.OPEN && slow.device.bufferedAmount < 256 * 1024) slow.device.send(payload); }, 18);
    const started = performance.now();
    const target = 25 * 1024 * 1024;
    await Promise.all(pairs.slice(0, 4).map(async pair => {
      let sent = 0;
      while (sent < target) {
        const frame = payload.subarray(0, Math.min(payload.length, target - sent)); pair.device.send(frame); sent += frame.length;
        await delay(18);
      }
      await expect.poll(() => pair.received, { timeout: 5000 }).toBe(target);
    }));
    const transferMs = performance.now() - started;
    for (let i = 0; i < 64; i++) {
      const attacker = await connect({ kind: 'device', relayProtocol: 1, hostId: joined.hostId });
      attacker.on('message', () => {});
    }
    await expect.poll(() => slowClosed, { timeout: 45000, interval: 100 }).toBe(true);
    clearInterval(slowPump); slow.host.resume();
    const pingStart = performance.now(); control.send(JSON.stringify({ kind: 'ping', nonce: 'after-load' }));
    await expect.poll(() => pongs).toBe(1); const pingMs = performance.now() - pingStart;
    for (const pair of pairs.slice(0, 4)) {
      expect(pair.device.readyState).toBe(WebSocket.OPEN); expect(pair.host.readyState).toBe(WebSocket.OPEN);
      pair.device.send(Buffer.from('alive')); await expect.poll(() => pair.received).toBe(target + 5);
    }
    const stats = runtime.relay.stats();
    expect(stats.queuePeak).toBeLessThanOrEqual(64 * 1024 * 1024);
    expect(stats.queuedBytes).toBe(0); expect(peakRss).toBeLessThan(512 * 1024 * 1024);
    const report = JSON.stringify({ resourceEvidence: { legitimatePairs: 4, transferredBytes: 100 * 1024 * 1024,
      transferMs: Math.round(transferMs), throughputMiBs: Math.round(1000000 / transferMs) / 10,
      postLoadPingMs: Math.round(pingMs), queuePeak: stats.queuePeak, peakRss, slowClosed, failures: stats.failures } }, null, 2);
    if (process.env.RELAY_RESOURCE_REPORT) writeFileSync(process.env.RELAY_RESOURCE_REPORT, report + '\n');
    console.log(report);
  } finally { clearInterval(slowPump); clearInterval(sample); for (const ws of sockets) ws.terminate(); await runtime.close(); rmSync(dir, { recursive: true, force: true }); }
}, 65000);
