import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { Store, hashSecret } from '../src/store.ts';
import { Relay, type Peer } from '../src/relay.ts';
import type { RelayServer } from '@vibench/connection/relay';
const versions = { apiVersion: 1, tunnelVersion: 1, dispatcherProtocolVersion: 10, build: 'test' };
class FakePeer implements Peer {
  bufferedAmount = 0; paused = false; closed = 0; messages: RelayServer[] = []; data: Buffer[] = []; hold = false;
  callbacks: (() => void)[] = [];
  sendJson(message: RelayServer) { this.messages.push(message); }
  sendBinary(data: Uint8Array, done: (error?: Error) => void) { this.data.push(Buffer.from(data)); if (this.hold) this.callbacks.push(done); else done(); }
  pause() { this.paused = true; } resume() { this.paused = false; }
  close(code: number) { this.closed = code; }
  last() { return this.messages.at(-1) as any; }
}
const cleanups: (() => void)[] = [];
afterEach(() => { for (const cleanup of cleanups.splice(0)) cleanup(); });
function setup(config: ConstructorParameters<typeof Relay>[1] = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'relay-engine-')); let now = Date.now();
  const store = Store.open(join(dir, 'relay.sqlite'), () => now); const relay = new Relay(store, config, () => now);
  cleanups.push(() => { relay.shutdown(); store.close(); rmSync(dir, { recursive: true, force: true }); });
  const host = store.redeem(store.createInvite('host').invite);
  const connect = (message?: unknown, ip = '1', machine?: string) => { const peer = new FakePeer(); relay.accept(peer, ip, false, machine); if (message) relay.receive(peer, JSON.stringify(message), false); return peer; };
  const control = connect({ kind: 'host', relayProtocol: 1, ...host, joinedAt: undefined, versions });
  const device = (ip = '1') => connect({ kind: 'device', relayProtocol: 1, hostId: host.hostId }, ip);
  const pair = (ip = '1') => {
    const d = device(ip); const ticket = control.last();
    const h = connect({ kind: 'attach', relayProtocol: 1, hostId: host.hostId, generation: ticket.generation, connectionId: ticket.connectionId, attachToken: ticket.attachToken }, 'host');
    return { d, h, ticket };
  };
  const controlMessage = (message: unknown) => relay.receive(control, JSON.stringify(message), false);
  return { store, relay, host, control, connect, device, pair, controlMessage, advance: (ms: number) => { now += ms; relay.tick(); } };
}
describe('relay state machine and isolation', () => {
  it('forged registration and wrong credentials cannot replace an online host or disturb data', () => {
    const { relay, host, control, connect, pair } = setup(); const { d, h } = pair();
    const bad = connect({ kind: 'host', relayProtocol: 1, hostId: host.hostId, credential: `rc_${'x'.repeat(43)}`, versions });
    expect(bad.last().code).toBe('host_unauthorized'); expect(control.closed).toBe(0);
    relay.receive(d, Buffer.from([0, 255, 8]), true); expect(h.data[0]).toEqual(Buffer.from([0, 255, 8]));
    relay.receive(h, Buffer.from('reply'), true); expect(d.data[0]?.toString()).toBe('reply');
  });
  it('authenticated replacement retires old generation; late close and attach cannot remove new control', () => {
    const { relay, host, control, connect, pair } = setup(); const { d, h, ticket } = pair();
    const next = connect({ kind: 'host', relayProtocol: 1, hostId: host.hostId, credential: host.credential, versions });
    expect(control.last().code).toBe('host_replaced'); expect(d.last().code).toBe('host_offline'); expect(h.closed).toBe(4404);
    relay.disconnect(control); expect(relay.listHosts()[0]?.connected).toBe(true);
    expect(next.last().kind).toBe('host_ready');
    const stale = connect({ ...ticket, kind: 'attach', relayProtocol: 1, hostId: host.hostId });
    expect(stale.closed).not.toBe(0);
  });
  it('revocation commits before closing all peers and anonymizes offline reasons', () => {
    const { relay, store, host, control, pair, device, connect } = setup(); const { d, h } = pair();
    relay.revokeHost(host.hostId); expect(control.last().code).toBe('host_revoked');
    expect(d.last().code).toBe('host_offline'); expect(h.closed).toBe(4404);
    expect(() => store.authenticate(host.hostId, host.credential)).toThrow('host_revoked');
    expect(device().last().code).toBe('host_offline');
    expect(connect({ kind: 'device', relayProtocol: 1, hostId: `rh_${'z'.repeat(43)}` }).last().code).toBe('host_offline');
  });
  it('tickets are single-use, expire, bind host and generation; forged ticket does not consume the valid one', () => {
    const { connect, device, control, host, advance } = setup(); const d = device(); const t = control.last();
    const attach = { kind: 'attach', relayProtocol: 1, hostId: host.hostId, generation: t.generation, connectionId: t.connectionId, attachToken: t.attachToken };
    for (const changes of [{ hostId: `rh_${'z'.repeat(43)}` }, { generation: 'z'.repeat(22) }, { attachToken: 'z'.repeat(43) }]) {
      expect(connect({ ...attach, ...changes }).last().code).toBe('attach_invalid'); expect(d.closed).toBe(0);
    }
    expect(connect(attach).last().kind).toBe('paired'); expect(connect(attach).last().code).toBe('attach_invalid');
    device('2'); const late = control.last(); advance(10001);
    expect(connect({ ...attach, generation: late.generation, connectionId: late.connectionId, attachToken: late.attachToken }).last().code).toBe('attach_invalid');
  });
  it('enforces first-frame timeout, malformed/oversized JSON, role lock, pre-pair binary and post-pair text', () => {
    const { relay, connect, advance, control, pair, device } = setup(); const idle = connect(); advance(5001); expect(idle.last().code).toBe('timeout');
    const malformed = connect(); relay.receive(malformed, '{secret', false); expect(malformed.last()).toEqual({ kind: 'error', code: 'invalid_message' });
    const large = connect(); relay.receive(large, ' '.repeat(8193), false); expect(large.closed).toBe(4400);
    const pre = device(); relay.receive(pre, Buffer.from('x'), true); expect(pre.closed).toBe(4400);
    const { d, h } = pair('2'); relay.receive(d, '{}', false); expect(d.closed).toBe(4400); expect(h.closed).toBe(4400);
    relay.receive(control, JSON.stringify({ kind: 'device', relayProtocol: 1, hostId: 'bad' }), false); expect(control.closed).toBe(4400);
  });
  it('rejects handler failure, times out anonymous occupancy, and requires a matching heartbeat pong', () => {
    const { relay, control, device, pair, controlMessage, advance } = setup(); const d = device();
    controlMessage({ kind: 'reject', connectionId: control.last().connectionId, code: 'host_busy' }); expect(d.last().code).toBe('service_unavailable');
    const p = pair('2'); advance(20000); const ping = control.last(); expect(ping.kind).toBe('ping');
    controlMessage({ kind: 'pong', nonce: ping.nonce }); advance(40001); expect(p.d.closed).toBe(4408);
    controlMessage({ kind: 'pong', nonce: 'unrelated' }); advance(20000); expect(control.closed).toBe(4408);
    expect(relay.stats().pairs).toBe(0);
  });
  it('anonymous floods, oversized records and slow consumers do not displace authenticated pairs', () => {
    const { relay, control, pair, device, connect, controlMessage, advance } = setup({ anonymousPerHost: 2, anonymousPerIpHost: 1, pendingPerIp: 2 });
    const good = pair('good'); controlMessage({ kind: 'device_state', connectionId: good.ticket.connectionId, state: 'authenticated' });
    const slow = pair('slow'); slow.h.hold = true;
    relay.receive(slow.d, Buffer.alloc(65535), true); expect(relay.stats().queuedBytes).toBe(65535);
    const big = pair('big'); relay.receive(big.d, Buffer.alloc(65536), true); expect(big.d.closed).toBe(1009);
    for (let i = 0; i < 40; i++) device(`attack${i}`);
    for (let i = 0; i < 20; i++) connect(undefined, 'idle');
    advance(20000); controlMessage({ kind: 'pong', nonce: control.last().nonce }); advance(10001);
    expect(slow.d.closed).toBe(4408); expect(relay.stats().queuedBytes).toBe(0);
    relay.receive(good.d, Buffer.from('still alive'), true); expect(good.h.data.at(-1)?.toString()).toBe('still alive');
    controlMessage({ kind: 'ping', nonce: 'alive' }); expect(control.last()).toEqual({ kind: 'pong', nonce: 'alive' });
    expect(relay.stats().queuePeak).toBeLessThanOrEqual(512 * 1024);
  });
  it('queue budgets pause/resume and close only offending pair; callbacks after close cannot corrupt accounting', () => {
    const { relay, pair } = setup({ directionQueueBytes: 16, pairQueueBytes: 32, totalQueueBytes: 64, highWaterBytes: 8, lowWaterBytes: 2 });
    const p = pair(); p.h.hold = true;
    relay.receive(p.d, Buffer.alloc(8), true); expect(p.d.paused).toBe(true);
    p.h.callbacks.shift()!(); expect(p.d.paused).toBe(false);
    relay.receive(p.d, Buffer.alloc(8), true); relay.receive(p.d, Buffer.alloc(9), true); expect(p.d.closed).toBe(4429);
    p.h.callbacks.shift()!(); expect(relay.stats().queuedBytes).toBe(0);
  });
  it('promotion capacity and downgrade cannot invade independent authenticated and anonymous pools', () => {
    const { relay, pair, controlMessage } = setup({ authenticatedPerHost: 1, anonymousPerHost: 1 });
    const a = pair('a'); controlMessage({ kind: 'device_state', connectionId: a.ticket.connectionId, state: 'authenticated' });
    const b = pair('b'); controlMessage({ kind: 'device_state', connectionId: b.ticket.connectionId, state: 'authenticated' });
    expect(b.d.closed).toBe(4429); expect(a.d.closed).toBe(0);
    const c = pair('c'); controlMessage({ kind: 'device_state', connectionId: a.ticket.connectionId, state: 'anonymous' });
    expect(a.d.closed).toBe(4429); expect(c.d.closed).toBe(0); expect(relay.stats().pairs).toBe(1);
  });
  it('meters delivered payload once per direction and persists last-seen; logs exclude credentials and IP', () => {
    const logs: unknown[] = []; const { relay, host, pair, advance } = setup({ log: event => logs.push(event) }); const { d, h } = pair();
    relay.receive(d, Buffer.alloc(11), true); relay.receive(h, Buffer.alloc(17), true); advance(5001);
    expect(relay.listHosts()[0]).toMatchObject({ bytesUp: 17, bytesDown: 11, devices: { anonymous: 1, authenticated: 0, pending: 0 } });
    expect(relay.listHosts()[0]?.lastSeenAt).toBeTruthy(); expect(JSON.stringify(logs)).not.toContain(host.credential);
    expect(relay.stats().bytes).toBe(28);
  });
  it('failures are summarized once a minute, never one log line per attempt (security review D-O6)', () => {
    const logs: any[] = []; const { relay, connect, advance } = setup({ log: event => logs.push(event), heartbeatTimeoutMs: 3600000 });
    expect(logs).toEqual([{ code: 'host_ready', host: expect.any(String) }]); logs.length = 0;
    for (let i = 0; i < 200; i++) connect({ kind: 'nonsense' }, `10.0.${i}.1`);
    for (let i = 0; i < 50; i++) connect(undefined, `10.1.${i}.1`);
    advance(5000);
    expect(relay.stats().failures).toEqual({ invalid_message: 200, timeout: 50 }); expect(logs).toEqual([]);
    advance(55000);
    expect(logs).toEqual([{ code: 'failures', counts: { invalid_message: 200, timeout: 50 } }]);
    advance(60000); advance(60000);
    expect(logs).toHaveLength(1);
    connect({ kind: 'nonsense' }); advance(60000);
    expect(logs.at(-1)).toEqual({ code: 'failures', counts: { invalid_message: 1 } });
  });
  it('shutdown reports the failures of the last partial minute', () => {
    const logs: any[] = []; const { relay, connect } = setup({ log: event => logs.push(event) });
    connect({ kind: 'nonsense' }); relay.shutdown();
    expect(logs.at(-1)).toEqual({ code: 'failures', counts: { invalid_message: 1, service_unavailable: 1 } });
  });
});

it('zero-length record flooding still has a bounded queue object count', () => {
  const { relay, pair } = setup({ directionQueueRecords: 4 }); const { d, h } = pair(); h.hold = true;
  for (let i = 0; i < 10; i++) relay.receive(d, Buffer.alloc(0), true);
  expect(d.closed).toBe(4429); expect(relay.stats().queuedBytes).toBe(0);
});
it('control flood and data bandwidth overrun affect their own host/pair only', () => {
  const { relay, pair, control, controlMessage } = setup({ byteBurst: 8, bytesPerSecond: 8, controlBurst: 4 });
  // Decision 26 (D3): bandwidth overrun pauses the offending source instead of closing its pair.
  const a = pair('a'); const b = pair('b'); relay.receive(a.d, Buffer.alloc(9), true);
  expect(a.d.closed).toBe(0); expect(a.d.paused).toBe(true); expect(a.h.data[0]?.byteLength).toBe(9);
  relay.receive(b.d, Buffer.from('ok'), true); expect(b.h.data[0]?.toString()).toBe('ok'); expect(b.d.paused).toBe(false);
  for (let i = 0; i < 5; i++) controlMessage({ kind: 'ping', nonce: 'spam' }); expect(control.closed).toBe(4429);
});
it('pending and rate key budgets reject newcomers and never evict existing connections', () => {
  const { relay, control, connect, device } = setup({ pendingGlobal: 2, rateKeys: 4 });
  const a = connect(undefined, 'a'); const b = connect(undefined, 'b'); const c = connect(undefined, 'c');
  expect(a.closed).toBe(0); expect(b.closed).toBe(0); expect(c.closed).toBe(4429);
  relay.disconnect(a); relay.disconnect(b);
  for (let i = 0; i < 50; i++) device(`ip-${i}`);
  expect(relay.stats().rateKeys).toBeLessThanOrEqual(4); expect(control.closed).toBe(0);
});
it('transport oversized-frame failure closes both members with 1009', () => {
  const { relay, pair } = setup(); const { d, h } = pair(); relay.transportTooLarge(d);
  expect(d.closed).toBe(1009); expect(h.closed).toBe(1009);
});

it('reserves pair queue budgets at admission so one pair cannot exhaust another established pair', () => {
  const { relay, pair, device } = setup({ pairQueueBytes: 16, directionQueueBytes: 16, totalQueueBytes: 32 });
  const a = pair('a'); const b = pair('b');
  expect(device('c').last().code).toBe('capacity');
  a.h.hold = true; b.h.hold = true;
  relay.receive(a.d, Buffer.alloc(16), true); relay.receive(b.d, Buffer.alloc(16), true);
  expect(a.d.closed).toBe(0); expect(b.d.closed).toBe(0); expect(relay.stats().queuedBytes).toBe(32);
  relay.disconnect(a.d); expect(relay.stats().queuedBytes).toBe(16);
});

describe('pair closing races', () => {
  it('reject/device_state for a pair that closed meanwhile is ignored and counted, not a host protocol error', () => {
    const { relay, store, control, connect, device, pair, controlMessage, advance } = setup();
    // The device leaves while the host's reject is in flight.
    const rejected = device(); const t = control.last(); relay.disconnect(rejected);
    controlMessage({ kind: 'reject', connectionId: t.connectionId, code: 'host_busy' });
    // The device leaves while the host promotes or downgrades it.
    const left = pair('2'); relay.disconnect(left.d);
    controlMessage({ kind: 'device_state', connectionId: left.ticket.connectionId, state: 'authenticated' });
    controlMessage({ kind: 'device_state', connectionId: left.ticket.connectionId, state: 'anonymous' });
    // The relay itself expired the ticket before the host answered.
    device('3'); const expired = control.last(); advance(10001);
    controlMessage({ kind: 'reject', connectionId: expired.connectionId, code: 'tunnel_unavailable' });
    // Another host's pair looks the same as an unknown one and is left alone.
    const other = store.redeem(store.createInvite('other').invite);
    const otherControl = connect({ kind: 'host', relayProtocol: 1, ...other, joinedAt: undefined, versions });
    const otherDevice = connect({ kind: 'device', relayProtocol: 1, hostId: other.hostId }, '4');
    controlMessage({ kind: 'reject', connectionId: otherControl.last().connectionId, code: 'host_busy' });
    expect(otherDevice.closed).toBe(0); expect(otherControl.closed).toBe(0);
    expect(control.closed).toBe(0); expect(control.messages.some(m => m.kind === 'error')).toBe(false);
    expect(relay.stats().staleControl).toBe(5);
    const next = pair('5'); controlMessage({ kind: 'device_state', connectionId: next.ticket.connectionId, state: 'authenticated' });
    expect(relay.listHosts().find(h => h.connected && h.devices.authenticated === 1)).toBeTruthy();
    // A state for an own pair that never attached is still a host bug: the host cannot have authenticated it.
    const unattached = device('6'); controlMessage({ kind: 'device_state', connectionId: control.last().connectionId, state: 'authenticated' });
    expect(control.closed).toBe(4400); expect(unattached.last().code).toBe('host_offline');
  });
  it('a member that leaves normally gets its queued records delivered before the other end closes', () => {
    const { relay, pair } = setup(); const { d, h } = pair(); d.hold = true;
    for (const text of ['one', 'two', 'three']) relay.receive(h, Buffer.from(text), true);
    relay.disconnect(h);
    expect(d.closed).toBe(0);
    d.callbacks.shift()!(); d.callbacks.shift()!();
    expect(d.data.map(b => b.toString())).toEqual(['one', 'two', 'three']); expect(d.closed).toBe(1000);
    d.callbacks.shift()!(); expect(relay.stats()).toMatchObject({ pairs: 0, queuedBytes: 0, bytes: 11 });
  });
  it('the drain is bounded: the survivor cannot add records, and a survivor that never reads is closed on time', () => {
    const { relay, pair, control, controlMessage, advance } = setup({ closeDrainMs: 1000 });
    const { d, h, ticket } = pair(); h.hold = true;
    relay.receive(d, Buffer.from('logout'), true); relay.receive(d, Buffer.from('bye'), true);
    relay.disconnect(d);
    expect(h.closed).toBe(0); expect(relay.stats().queuedBytes).toBe(9);
    relay.receive(h, Buffer.from('to nobody'), true); expect(d.data).toEqual([]); expect(relay.stats().queuedBytes).toBe(9);
    controlMessage({ kind: 'device_state', connectionId: ticket.connectionId, state: 'authenticated' });
    expect(control.closed).toBe(0); expect(relay.stats().staleControl).toBe(1);
    advance(999); expect(h.closed).toBe(0);
    advance(1); expect(h.closed).toBe(4408); expect(relay.stats()).toMatchObject({ pairs: 0, queuedBytes: 0 });
    h.callbacks.shift()!(); expect(relay.stats().queuedBytes).toBe(0);
    // The survivor leaving too ends the drain at once.
    const second = pair('2'); second.d.hold = true;
    relay.receive(second.h, Buffer.from('a'), true); relay.receive(second.h, Buffer.from('b'), true);
    relay.disconnect(second.h); expect(second.d.closed).toBe(0);
    relay.disconnect(second.d); expect(relay.stats()).toMatchObject({ pairs: 0, queuedBytes: 0 });
  });
});

describe('WS-level pings (security review #1)', () => {
  it('an occasional ping is answered; pinging too fast or while not reading ends only that connection', () => {
    const { relay, connect, device, pair, control, controlMessage, advance } = setup({ pingPerSecond: 1, pingBurst: 3 });
    const good = pair('good'); controlMessage({ kind: 'device_state', connectionId: good.ticket.connectionId, state: 'authenticated' });
    // Every state a client can flood from: before its first message, waiting for attach, paired.
    const pending = connect(undefined, 'p'); const waiting = device('w'); const flooding = pair('f');
    for (const peer of [pending, waiting, flooding.d]) {
      expect([1, 2, 3].map(() => relay.ping(peer))).toEqual([true, true, true]);
      expect(relay.ping(peer)).toBe(false); expect(peer.closed).toBe(4429);
    }
    expect(flooding.h.closed).toBe(4429); expect(control.closed).toBe(0);
    // The bucket refills: a client that pings now and then keeps getting its pongs.
    const slow = pair('s');
    for (let i = 0; i < 6; i++) { expect(relay.ping(slow.d)).toBe(true); advance(1000); }
    // A socket that is not reading what the relay already wrote gets no pong to pile up.
    const deaf = pair('d'); deaf.d.bufferedAmount = 512 * 1024 + 1;
    expect(relay.ping(deaf.d)).toBe(false); expect(deaf.d.closed).toBe(4429);
    // A closed connection's late pings are not answered either.
    expect(relay.ping(pending)).toBe(false);
    relay.receive(good.d, Buffer.from('still alive'), true); expect(good.h.data.at(-1)?.toString()).toBe('still alive');
    controlMessage({ kind: 'ping', nonce: 'alive' }); expect(control.last()).toEqual({ kind: 'pong', nonce: 'alive' });
    expect(relay.stats()).toMatchObject({ pairs: 2, queuedBytes: 0 });
  });
  it('a host that floods WS pings loses its own control connection', () => {
    const { relay, control } = setup({ pingBurst: 2 });
    relay.ping(control); relay.ping(control); expect(control.closed).toBe(0);
    expect(relay.ping(control)).toBe(false); expect(control.closed).toBe(4429);
  });
});

describe('refused devices cannot cost the host its control connection (security review #2)', () => {
  it('answering every incoming with reject, even after the device left, never spends the control budget', () => {
    const { relay, control, device, pair, controlMessage } = setup({ devicePerMinute: 100000, deviceBurst: 100000, deviceIpPerMinute: 100000 });
    const good = pair('good'); controlMessage({ kind: 'device_state', connectionId: good.ticket.connectionId, state: 'authenticated' });
    for (let i = 0; i < 300; i++) {
      const d = device(`a${i % 50}`); const ticket = control.last(); expect(ticket.kind).toBe('incoming');
      // Half of them leave before the host's answer arrives: the reply is stale but still one the relay asked for.
      if (i % 2) relay.disconnect(d);
      controlMessage({ kind: 'reject', connectionId: ticket.connectionId, code: 'host_busy' });
    }
    expect(control.closed).toBe(0); expect(relay.stats().failures.rate_limited).toBeUndefined();
    relay.receive(good.d, Buffer.from('still alive'), true); expect(good.h.data.at(-1)?.toString()).toBe('still alive');
  });
  it('each incoming allows two answers; replies the relay never asked for still count against the control budget', () => {
    const { control, device, controlMessage } = setup({ controlBurst: 4 });
    const d = device(); const { connectionId } = control.last();
    controlMessage({ kind: 'reject', connectionId, code: 'host_busy' }); controlMessage({ kind: 'reject', connectionId, code: 'host_busy' });
    expect(d.last().code).toBe('service_unavailable');
    for (let i = 0; i < 4; i++) controlMessage({ kind: 'reject', connectionId: 'x'.repeat(22), code: 'host_busy' });
    expect(control.closed).toBe(0);
    controlMessage({ kind: 'reject', connectionId: 'x'.repeat(22), code: 'host_busy' }); expect(control.closed).toBe(4429);
  });
});

describe('admission under a few attacking addresses (security review #6)', () => {
  const attach = (connect: (message?: unknown, ip?: string) => FakePeer, hostId: string, ticket: any, ip: string) =>
    connect({ kind: 'attach', relayProtocol: 1, hostId, generation: ticket.generation, connectionId: ticket.connectionId, attachToken: ticket.attachToken }, ip);
  it('seven addresses holding every slot they can get leave room for the owner device and its attach', () => {
    const { relay, connect, device, pair, controlMessage } = setup();
    for (let a = 0; a < 7; a++) { pair(`x${a}`); device(`x${a}`); for (let i = 0; i < 8; i++) connect(undefined, `x${a}`); }
    expect(relay.listHosts()[0]?.devices).toMatchObject({ pending: 7, anonymous: 7 });
    const owner = pair('owner'); expect(owner.d.last().kind).toBe('paired'); expect(owner.h.last().kind).toBe('paired');
    controlMessage({ kind: 'device_state', connectionId: owner.ticket.connectionId, state: 'authenticated' });
    expect(relay.listHosts()[0]?.devices).toMatchObject({ pending: 7, anonymous: 7, authenticated: 1 });
  });
  it('eight addresses fill one host\'s anonymous pool (the documented threshold); established pairs stay', () => {
    const { relay, pair } = setup();
    const pairs = Array.from({ length: 8 }, (_, a) => [pair(`x${a}`), pair(`x${a}`)]).flat();
    expect(pair('owner').d.last().code).toBe('capacity');
    expect(pairs.every(p => p.d.closed === 0)).toBe(true); expect(relay.stats().pairs).toBe(16);
  });
  it('pending sockets from forty addresses keep out neither the owner device, nor its attach, nor a control reconnect', () => {
    const { relay, host, control, connect, device } = setup();
    for (let a = 0; a < 40; a++) for (let i = 0; i < 8; i++) connect(undefined, `x${a}`);
    const d = device('owner'); const ticket = control.last(); expect(ticket.kind).toBe('incoming');
    expect(attach(connect, host.hostId, ticket, 'home').last().kind).toBe('paired'); expect(d.last().kind).toBe('paired');
    relay.disconnect(control);
    expect(connect({ kind: 'host', relayProtocol: 1, hostId: host.hostId, credential: host.credential, versions }, 'home').last().kind).toBe('host_ready');
  });
  it('one address holds at most four anonymous pairs across all hosts', () => {
    const { relay, store, connect, pair } = setup();
    pair('x'); pair('x');
    const hosts = ['other', 'third'].map(note => store.redeem(store.createInvite(note).invite));
    const controls = hosts.map(h => connect({ kind: 'host', relayProtocol: 1, ...h, joinedAt: undefined, versions }, `${h.hostId}-home`));
    const device = (hostId: string, ip: string) => connect({ kind: 'device', relayProtocol: 1, hostId }, ip);
    device(hosts[0]!.hostId, 'x'); device(hosts[0]!.hostId, 'x');
    expect(device(hosts[1]!.hostId, 'x').last().code).toBe('capacity');
    expect(device(hosts[1]!.hostId, 'y').closed).toBe(0);
    expect(controls.every(c => c.closed === 0)).toBe(true); expect(relay.stats().pairs).toBe(5);
  });
  it('an IPv6 client counts as its /64; an IPv4-mapped address counts as the IPv4 address', () => {
    const { connect } = setup({ pendingPerIp: 2 });
    connect(undefined, '2001:db8:1:2::1'); connect(undefined, '2001:db8:1:2:ffff:ffff:ffff:ffff');
    expect(connect(undefined, '2001:0db8:0001:0002:0:0:0:9').closed).toBe(4429);
    expect(connect(undefined, '2001:db8:1:3::1').closed).toBe(0);
    connect(undefined, '192.0.2.7'); connect(undefined, '::ffff:192.0.2.7');
    expect(connect(undefined, '192.0.2.7').closed).toBe(4429);
  });
  it('a full limiter table keeps out new device addresses but never a host whose credential verifies', () => {
    // setup's host and one device fill the three keys: host:1, device:a, device:a:<hostId>.
    const { relay, host, control, connect, device } = setup({ rateKeys: 3 });
    device('a'); expect(relay.stats().rateKeys).toBe(3);
    expect(device('c').last().code).toBe('rate_limited');
    const bad = connect({ kind: 'host', relayProtocol: 1, hostId: host.hostId, credential: `rc_${'x'.repeat(43)}`, versions }, 'evil');
    expect(bad.last().code).toBe('host_unauthorized'); expect(control.closed).toBe(0);
    relay.disconnect(control);
    expect(connect({ kind: 'host', relayProtocol: 1, hostId: host.hostId, credential: host.credential, versions }, 'new-home').last().kind).toBe('host_ready');
  });
});

describe('per-pair rate limit is backpressure (D3)', () => {
  it('a source sending above the rate is paused, never closed; everything arrives in order and the rate holds', () => {
    const rate = 1000; const burst = 400;
    const { relay, pair, advance } = setup({ bytesPerSecond: rate, byteBurst: burst });
    const { d, h } = pair(); let sent = 0; let elapsed = 0;
    // The sender writes whenever the relay reads its socket: a paused socket is TCP backpressure.
    const pump = () => { while (!d.paused && sent < 4000) { relay.receive(d, Buffer.alloc(40, sent / 40), true); sent += 40; } };
    pump(); expect(d.paused).toBe(true); expect(sent).toBe(440);
    while (sent < 4000 && elapsed < 10000) {
      advance(100); elapsed += 100; pump();
      const delivered = h.data.reduce((sum, b) => sum + b.byteLength, 0);
      expect(delivered).toBeLessThanOrEqual(burst + rate * elapsed / 1000 + 40);
    }
    expect(d.closed).toBe(0); expect(h.closed).toBe(0); expect(sent).toBe(4000);
    expect(Buffer.concat(h.data)).toEqual(Buffer.concat(Array.from({ length: 100 }, (_, i) => Buffer.alloc(40, i))));
    expect(elapsed).toBeGreaterThanOrEqual((4000 - burst - 40) / rate * 1000);
    const stats = relay.stats(); expect(stats.failures.rate_limited).toBeUndefined(); expect(stats.throttles).toBeGreaterThan(1);
    advance(1000); expect(d.paused).toBe(false);
  });
  it('a throttled source stays paused while its queue drains, and slow-reader, queue and drain-close limits still apply', () => {
    const { relay, pair, advance } = setup({ bytesPerSecond: 100, byteBurst: 10, directionQueueBytes: 64, slowMs: 1000, closeDrainMs: 500 });
    // Queue drains to the target but the source is not resumed until the debt is repaid.
    const a = pair('a'); a.h.hold = true;
    relay.receive(a.d, Buffer.alloc(30), true); expect(a.d.paused).toBe(true);
    a.h.callbacks.shift()!(); expect(relay.stats().queuedBytes).toBe(0); expect(a.d.paused).toBe(true);
    advance(100); expect(a.d.paused).toBe(true); advance(100); expect(a.d.paused).toBe(false);
    // Records that still arrive while paused (rest of a read chunk) are queued and bounded by the queue limit.
    relay.receive(a.d, Buffer.alloc(30), true); relay.receive(a.d, Buffer.alloc(30), true); relay.receive(a.d, Buffer.alloc(30), true);
    expect(a.d.closed).toBe(4429);
    // A slow reader behind a throttled source is still closed after slowMs.
    const b = pair('b'); b.h.hold = true; relay.receive(b.d, Buffer.alloc(20), true);
    advance(1000); expect(b.d.closed).toBe(4408);
    // A throttled member that leaves still has its queued records drained to the other end.
    const c = pair('c'); c.h.hold = true;
    relay.receive(c.d, Buffer.from('x'.repeat(10)), true); relay.receive(c.d, Buffer.from('y'.repeat(10)), true);
    expect(c.d.paused).toBe(true); relay.disconnect(c.d); expect(c.h.closed).toBe(0);
    c.h.callbacks.shift()!(); c.h.callbacks.shift()?.();
    expect(c.h.data.map(b => b.toString())).toEqual(['x'.repeat(10), 'y'.repeat(10)]); expect(c.h.closed).toBe(1000);
    expect(relay.stats()).toMatchObject({ pairs: 0, queuedBytes: 0 });
  });
});

it('only successful host authentication binds a new machine, without redundant writes or leaking fingerprints', () => {
  const logs: unknown[] = [];
  const { store, relay, host, connect, advance } = setup({ log: entry => logs.push(entry) });
  const auth = (machine?: string, credential = host.credential) =>
    connect({ kind: 'host', relayProtocol: 1, hostId: host.hostId, credential, versions }, '1', machine).last();
  const a = 'x'.repeat(43), b = 'y'.repeat(43);
  const binding = () => store.sql.prepare('SELECT machineHash, updatedAt FROM host_machines').get();
  expect(relay.listHosts()[0]?.machineBound).toBe(false);
  expect(auth(a).kind).toBe('host_ready');
  const first = binding();
  expect(first).toMatchObject({ machineHash: hashSecret('machine', a) });
  advance(1);
  expect(auth(b, 'rc_' + 'z'.repeat(43)).code).toBe('host_unauthorized');
  expect(auth().kind).toBe('host_ready');
  expect(auth(a).kind).toBe('host_ready');
  expect(binding()).toEqual(first);
  expect(auth(b).kind).toBe('host_ready');
  expect(binding()).toMatchObject({ machineHash: hashSecret('machine', b) });
  expect(relay.listHosts()[0]?.machineBound).toBe(true);
  for (const secret of [a, b, hashSecret('machine', a), hashSecret('machine', b)])
    expect(JSON.stringify([logs, relay.listHosts(), relay.stats()])).not.toContain(secret);
});
