// Opt-in for the isolated mobile lab. Upload these as Pages control files,
// never in the static manifest. No credentials or destinations from the client.
import assert from 'node:assert/strict';

export function gatewayFiles({ origin, relayUrl }, until) {
  const match = /^https:\/\/vb-mobile-([a-f0-9]{10})\.pages\.dev$/.exec(origin);
  assert(match && /^wss:\/\/vb-relay-[a-f0-9]{10}\.[a-z0-9-]+\.workers\.dev\/ws$/.test(relayUrl));
  assert.equal(new URL(relayUrl).hostname.split('.')[0], 'vb-relay-' + match[1]);
  assert(Number.isSafeInteger(until) && until > 0);
  const url = relayUrl.replace(/^wss:/, 'https:');
  return {
    routes: JSON.stringify({ version: 1, include: ['/ws', '/host-ws'], exclude: [] }),
    worker: `export default {
  async fetch(request, env) {
    const u = new URL(request.url);
    const host = u.pathname === '/host-ws';
    if (!host && u.pathname !== '/ws') return env.ASSETS.fetch(request);
    const origin = ${JSON.stringify(origin)};
    const protocol = 'vibench-relay-v1';
    if (Date.now() >= ${until} || u.origin !== origin || u.search ||
        request.method !== 'GET' || request.headers.get('Origin') !== (host ? null : origin) ||
        request.headers.get('Upgrade')?.toLowerCase() !== 'websocket' ||
        request.headers.get('Sec-WebSocket-Protocol') !== protocol) {
      return new Response(null, { status: 403 });
    }
    return fetch(${JSON.stringify(url)}, {
      headers: { ...(host ? {} : { Origin: origin }), Upgrade: 'websocket', 'Sec-WebSocket-Protocol': protocol },
      redirect: 'manual'
    });
  }
};`,
  };
}
