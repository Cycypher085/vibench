// Q8: domain/anthropic-http.ts sends the key test through `undici`'s fetch with a ProxyAgent as dispatcher
// (Claude traffic must go through the configured proxy, kb/docs/claude-safety.md). Under Bun `undici` is Bun's
// own module: is the dispatcher honoured? The target is a local HTTPS server and the proxy is a fake that records
// the CONNECT and refuses, so nothing leaves the machine either way.
// Run: node q8/undici-proxy.ts ; bun q8/undici-proxy.ts   (run with HTTPS_PROXY unset)
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { createServer as createTcpServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const runtime = typeof Bun !== 'undefined' ? `bun ${Bun.version}` : `node ${process.version}`;
// the server's own copy of undici
const require = createRequire(join(import.meta.dirname, '../../../../apps/server/package.json'));
const undici = require('undici') as typeof import('undici');

const dir = mkdtempSync(join(tmpdir(), 'q8-undici-'));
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
const hits: string[] = [];
const target = createServer(
  { key: readFileSync(join(dir, 'k.pem')), cert: readFileSync(join(dir, 'c.pem')) },
  (req, res) => {
    hits.push(`${req.method} ${req.url}`);
    res.writeHead(200).end('{}');
  },
);
const proxyLines: string[] = [];
const proxy = createTcpServer((socket) => {
  socket.once('data', (d) => {
    proxyLines.push(String(d).split('\r\n')[0]!);
    socket.end('HTTP/1.1 407 Proxy Authentication Required\r\nContent-Length: 0\r\n\r\n');
  });
});
const listen = (s: { listen: Function; address: () => unknown }) =>
  new Promise<number>((resolve) => s.listen(0, '127.0.0.1', () => resolve((s.address() as AddressInfo).port)));
const [targetPort, proxyPort] = [await listen(target), await listen(proxy)];

const agent = new undici.ProxyAgent({
  uri: `http://127.0.0.1:${proxyPort}`,
  requestTls: { rejectUnauthorized: false },
});
let outcome: string;
try {
  const response = await undici.fetch(`https://127.0.0.1:${targetPort}/v1/messages`, {
    method: 'POST',
    body: '{}',
    dispatcher: agent,
  } as never);
  outcome = `status ${response.status}`;
} catch (error) {
  outcome = `error ${String((error as Error).cause ?? error).slice(0, 160)}`;
}
const resolved = require.resolve('undici');
console.log(
  JSON.stringify({
    runtime,
    undiciResolvedTo: resolved,
    outcome,
    targetHitDirectly: hits.length > 0,
    proxyLines,
    usedProxy: proxyLines.length > 0,
  }),
);
target.close();
proxy.close();
process.exit(0);
