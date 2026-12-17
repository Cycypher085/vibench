// Q8: a process started with HTTPS_PROXY / HTTP_PROXY in its environment (no NO_PROXY): do node:https.request
// (what web-push uses) and fetch go through the proxy, even to 127.0.0.1? The proxy is a fake of our own that
// records the first line and refuses; nothing leaves the machine.
// Run: node q8/proxy-env.ts ; bun q8/proxy-env.ts
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { Agent, createServer, request } from 'node:https';
import { createServer as createHttpServer } from 'node:http';
import { createServer as createTcpServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const runtime = typeof Bun !== 'undefined' ? `bun ${Bun.version}` : `node ${process.version}`;

if (process.argv[2] === '--child') {
  const [httpsUrl, httpUrl] = process.argv.slice(3);
  const viaHttps = await new Promise<string>((resolve) => {
    const req = request(httpsUrl!, { agent: new Agent({ rejectUnauthorized: false }) }, (res) =>
      resolve(`status ${res.statusCode}`),
    );
    req.on('error', (error) => resolve(`error ${String(error).slice(0, 120)}`));
    req.end();
  });
  const viaFetch = await fetch(httpUrl!).then(
    (res) => `status ${res.status}`,
    (error) => `error ${String(error).slice(0, 120)}`,
  );
  console.log(JSON.stringify({ viaHttps, viaFetch }));
  process.exit(0);
}

const dir = mkdtempSync(join(tmpdir(), 'q8-proxy-'));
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
const https = createServer(
  { key: readFileSync(join(dir, 'k.pem')), cert: readFileSync(join(dir, 'c.pem')) },
  (req, res) => {
    hits.push(`https ${req.url}`);
    res.writeHead(204).end();
  },
);
const http = createHttpServer((req, res) => {
  hits.push(`http ${req.url}`);
  res.writeHead(204).end();
});
const proxyLines: string[] = [];
const proxy = createTcpServer((socket) => {
  socket.once('data', (d) => {
    proxyLines.push(String(d).split('\r\n')[0]!);
    socket.end('HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\n\r\n');
  });
});
const listen = (s: { listen: Function; address: () => unknown }) =>
  new Promise<number>((resolve) => s.listen(0, '127.0.0.1', () => resolve((s.address() as AddressInfo).port)));
const [httpsPort, httpPort, proxyPort] = [await listen(https), await listen(http), await listen(proxy)];
const env = {
  ...process.env,
  HTTPS_PROXY: `http://127.0.0.1:${proxyPort}`,
  HTTP_PROXY: `http://127.0.0.1:${proxyPort}`,
};
delete env.NO_PROXY;
delete env.no_proxy;
delete env.https_proxy;
delete env.http_proxy;
const child = spawn(
  process.execPath,
  [import.meta.filename, '--child', `https://127.0.0.1:${httpsPort}/a`, `http://127.0.0.1:${httpPort}/b`],
  { env, stdio: ['ignore', 'pipe', 'inherit'] },
);
let out = '';
child.stdout.on('data', (d) => (out += d));
await new Promise((resolve) => child.on('exit', resolve));
console.log(JSON.stringify({ runtime, child: JSON.parse(out || '{}'), receiverHits: hits, proxyLines }));
https.close();
http.close();
proxy.close();
process.exit(0);
