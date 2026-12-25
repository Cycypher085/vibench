import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gatewayFiles } from './pages-gateway.mjs';

test('relay path is isolated, fixed, credential-free, and expires', async (t) => {
  const origin = 'https://vb-mobile-b001cafe01.pages.dev';
  const relayUrl = 'wss://vb-relay-b001cafe01.example.workers.dev/ws';
  const lab = { origin, relayUrl };
  const files = gatewayFiles(lab, Date.now() + 60000);
  const load = async (code) => (await import('data:text/javascript,' + encodeURIComponent(code))).default;
  const worker = await load(files.worker);
  assert.deepEqual(JSON.parse(files.routes).include, ['/ws', '/host-ws']);
  assert.throws(() => gatewayFiles({ origin, relayUrl: relayUrl.replace('01.', '02.') }, 1));
  assert.throws(() => gatewayFiles({ origin, relayUrl: relayUrl + '?to=bad' }, 1));
  const upstream = t.mock.method(globalThis, 'fetch', () => new Response('forwarded'));
  const headers = {
    Origin: origin,
    Upgrade: 'websocket',
    'Sec-WebSocket-Protocol': 'vibench-relay-v1',
    Cookie: 'private',
    Authorization: 'private',
  };
  const req = (changes = {}, suffix = '', method = 'GET') =>
    new Request(origin + '/ws' + suffix, { method, headers: { ...headers, ...changes } });
  for (const r of [
    req({ Origin: '' }),
    req({ Origin: 'https://other.example' }),
    req({ Upgrade: '' }),
    req({ 'Sec-WebSocket-Protocol': 'unknown' }),
    req({}, '?host=x'),
    req({}, '', 'POST'),
  ])
    assert.equal((await worker.fetch(r)).status, 403);
  const expired = await load(gatewayFiles(lab, 1).worker);
  assert.equal((await expired.fetch(req())).status, 403);
  const host = () =>
    new Request(origin + '/host-ws', {
      headers: { Upgrade: 'websocket', 'Sec-WebSocket-Protocol': 'vibench-relay-v1' },
    });
  assert.equal((await worker.fetch(new Request(origin + '/host-ws', { headers }))).status, 403);
  assert.equal((await worker.fetch(new Request(origin + '/ws', { headers: host().headers }))).status, 403);
  assert.equal((await expired.fetch(host())).status, 403);
  assert.equal(upstream.mock.callCount(), 0);
  assert.equal(await (await worker.fetch(req())).text(), 'forwarded');
  assert.equal(upstream.mock.callCount(), 1);
  const [target, init] = upstream.mock.calls[0].arguments;
  assert.equal(target, relayUrl.replace('wss:', 'https:'));
  assert.equal(init.redirect, 'manual');
  assert.deepEqual(Object.keys(init.headers).sort(), ['Origin', 'Sec-WebSocket-Protocol', 'Upgrade']);
  assert.equal(await (await worker.fetch(host())).text(), 'forwarded');
  const [other, opts] = upstream.mock.calls[1].arguments;
  assert.equal(other, target);
  assert.deepEqual(Object.keys(opts.headers).sort(), ['Sec-WebSocket-Protocol', 'Upgrade']);
});
