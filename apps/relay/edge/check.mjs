import { writeFileSync, lstatSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { createHash, randomBytes } from 'node:crypto';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { WebSocket } from 'ws';
import { createInitiator, createResponder } from '../../../packages/noise/src/index.ts';
import { parseRelayText, relayServerSchema, RELAY_SUBPROTOCOL } from '@vibench/connection/relay';
const { x25519 } = createRequire(new URL('../../../packages/noise/package.json', import.meta.url))(
  '@noble/curves/ed25519.js',
);
const { Miniflare, convertV4MiniflareOptions } = createRequire(process.env.EDGE_TOOLS || import.meta.url)('miniflare');
const script = (
  await build({
    entryPoints: [new URL('index.ts', import.meta.url).pathname],
    bundle: true,
    write: false,
    format: 'esm',
    external: ['cloudflare:workers', 'node:crypto'],
  })
).outputFiles[0].text;
const token = () => randomBytes(32).toString('base64url');
const lab = process.argv.includes('--lab') ? process.env.VIBENCH_EDGE_LAB : undefined;
if (lab) {
  const st = lstatSync(lab);
  assert.ok(st.isDirectory() && st.uid === process.getuid() && !(st.mode & 0o077));
}
const origin = lab ? 'http://localhost:4623' : 'https://client.example',
  invite = 'ri_' + token();
const bindings = {
  WEB_ORIGIN: origin,
  ...(lab ? {} : { LAB_UNTIL: String(Date.now() + 120000) }),
  INVITE_HASH: createHash('sha256')
    .update('vibench-relay:invite:v1\0' + invite)
    .digest('hex'),
  INVITE_UNTIL: String(Date.now() + 120000),
};
const makeOptions = (bindings) =>
  convertV4MiniflareOptions({
    ...(lab ? { host: '127.0.0.1', port: 15987 } : {}),
    modules: true,
    compatibilityFlags: ['nodejs_compat'],
    script,
    bindings,
    compatibilityDate: '2026-12-01',
    durableObjects: { ROOM: { className: 'Room', useSQLite: true } },
  });
const mf = new Miniflare(makeOptions(bindings));
const sockets = [];
try {
  const url = new URL('/ws', await mf.ready);
  url.protocol = 'ws:';
  const open = async (browser = false) => {
    const ws = new WebSocket(url, RELAY_SUBPROTOCOL, browser ? { origin } : {});
    sockets.push(ws);
    const queue = [],
      pending = [];
    ws.on('message', (bytes, binary) => {
      const v = binary ? bytes : parseRelayText(bytes.toString(), relayServerSchema);
      if (pending.length) pending.shift()(v);
      else queue.push(v);
    });
    await new Promise((ok, no) => {
      ws.once('open', ok);
      ws.once('error', no);
    });
    return {
      ws,
      send: (m) => ws.send(m instanceof Uint8Array ? m : JSON.stringify({ relayProtocol: 1, ...m })),
      read: async () =>
        queue.length
          ? queue.shift()
          : new Promise((ok, no) => {
              const t = setTimeout(() => no(Error('read deadline')), 3500);
              pending.push((x) => {
                clearTimeout(t);
                ok(x);
              });
            }),
    };
  };
  const bad = new WebSocket(url, RELAY_SUBPROTOCOL, { origin: 'https://other.example' });
  assert.equal(
    await new Promise((ok) =>
      bad.once('unexpected-response', (_, r) => {
        r.resume();
        ok(r.statusCode);
      }),
    ),
    403,
  );
  const control = await open();
  control.send({ kind: 'join', invite });
  const { hostId, credential, kind } = await control.read();
  assert.equal(kind, 'joined');
  const replay = await open();
  replay.send({ kind: 'join', invite });
  assert.equal((await replay.read()).code, 'invite_used');
  if (lab) {
    writeFileSync(join(lab, 'reg'), JSON.stringify({ relayUrl: url.href, hostId, credential }), {
      mode: 0o600,
      flag: 'wx',
    });
    console.log('loopback relay ready');
    const ns = await mf.getDurableObjectNamespace('ROOM'),
      stub = ns.get(ns.idFromName('personal-v1'));
    const report = async () => {
      const r = await stub.fetch('http://internal/usage');
      console.log('aggregate', await r.json());
    };
    process.on('SIGUSR2', report);
    await new Promise((done) => {
      process.once('SIGINT', done);
      process.once('SIGTERM', done);
    });
    await report();
  } else {
    const versions = { apiVersion: 1, tunnelVersion: 1, dispatcherProtocolVersion: 1, build: 'test' };
    const login = { kind: 'host', hostId, credential, versions };
    const f = await open(true);
    f.send(login);
    assert.equal((await f.read()).kind, 'error');
    let host = await open();
    host.send(login);
    assert.equal((await host.read()).kind, 'host_ready');
    host.ws.send(JSON.stringify({ kind: 'ping', nonce: 'abc' }));
    assert.equal((await host.read()).kind, 'pong');
    const pair = async () => {
      const mobile = await open(true);
      mobile.send({ kind: 'device', hostId });
      const { connectionId, generation, attachToken } = await host.read();
      const join = { kind: 'attach', hostId, connectionId, generation, attachToken };
      const attach = await open();
      attach.send(join);
      assert.equal((await attach.read()).kind, 'paired');
      assert.equal((await mobile.read()).connectionId, connectionId);
      const old = await open();
      old.send(join);
      assert.equal((await old.read()).code, 'attach_invalid');
      return { mobile, attach, connectionId };
    };
    const { mobile, attach } = await pair();
    const k = randomBytes(32),
      init = createInitiator(x25519.getPublicKey(k)),
      resp = createResponder(k);
    mobile.send(init.start());
    const { reply, transport } = resp.accept(await attach.read());
    attach.send(reply);
    const ct = init.finish(await mobile.read());
    const body = Buffer.from('only-endpoints-can-read');
    mobile.send(ct.seal(body));
    assert.deepEqual(Buffer.from(transport.open(await attach.read())), body);
    attach.send(transport.seal(body));
    assert.deepEqual(Buffer.from(ct.open(await mobile.read())), body);
    const ns = await mf.getDurableObjectNamespace('ROOM'),
      stub = ns.get(ns.idFromName('personal-v1'));
    const stats = await (await stub.fetch('http://internal/usage')).json();
    assert.ok(stats.bytes > 0);
    assert.ok(!JSON.stringify(stats).includes(credential));
    mobile.send(new Uint8Array(65536));
    assert.equal(await new Promise((ok) => mobile.ws.once('close', ok)), 4400);
    // Replace the deployment twice without replacing the binding, object name or host.
    // New data sockets must still require a fresh attach and prove the pinned key.
    for (const expiry of [Date.now() + 240000, Number(bindings.LAB_UNTIL)]) {
      await mf.setOptions(makeOptions({ ...bindings, LAB_UNTIL: String(expiry) }));
      url.host = (await mf.ready).host;
      host = await open();
      host.send(login);
      assert.equal((await host.read()).kind,'host_ready');
      const socket = await pair();
      const phone = createInitiator(x25519.getPublicKey(k));
      socket.mobile.send(phone.start());
      const server = createResponder(k).accept(await socket.attach.read());
      socket.attach.send(server.reply);
      socket.mobile.send(phone.finish(await socket.mobile.read()).seal(body));
      assert.deepEqual(Buffer.from(server.transport.open(await socket.attach.read())), body);
    }
    const again = await open();
    again.send(login);
    assert.equal((await again.read()).kind, 'host_ready');
    host = again;
    const p = await pair();
    const closed = new Promise((ok) => p.mobile.ws.once('close', ok));
    const current = await mf.getDurableObjectNamespace('ROOM');
    await current.get(current.idFromName('personal-v1')).fetch('http://internal/revoke', { method: 'POST' });
    assert.equal(await closed, 4403);
    await mf.setOptions(makeOptions(bindings));
    url.host = (await mf.ready).host;
    const stale = await open();
    stale.send(login);
    assert.equal((await stale.read()).code, 'host_revoked');

    // Expired or malformed deployments cannot accept even a correct Origin.
    for (const value of [String(Date.now() - 1000), 'invalid']) {
      await mf.setOptions(makeOptions({ ...bindings, LAB_UNTIL: value }));
      const nextUrl = new URL('/ws', await mf.ready);
      nextUrl.protocol = 'ws:';
      const client = new WebSocket(nextUrl, RELAY_SUBPROTOCOL, { origin });
      sockets.push(client);
      assert.equal(
        await new Promise((ok, fail) => {
          client.on('error', fail);
          client.once('open', () => ok(101));
          client.once('unexpected-response', (_, res) => {
            res.resume();
            ok(res.statusCode);
          });
        }),
        403,
      );
    }
    console.log('origin, credentials, one-use attach, Noise, oversize, reconnect, revoke, expiry OK', stats);
  }
} finally {
  for (const ws of sockets) ws.terminate();
  await mf.dispose();
}
