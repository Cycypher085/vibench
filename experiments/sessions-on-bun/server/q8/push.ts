// Q8, Web Push: web-push (the server's sender, domain/push.ts, same options) sends one notification to a fake
// push service on 127.0.0.1 (HTTPS, self-signed). The receiver records the request, checks the VAPID JWT's
// signature and decrypts the aes128gcm body (RFC 8291) with the subscription's private key.
// A second send goes with HTTPS_PROXY pointing at a fake proxy of our own: does node:https in this runtime
// route the request through a proxy from the environment? Nothing leaves this machine.
// Run: node q8/push.ts <work dir> ; bun q8/push.ts <work dir>   (run with HTTPS_PROXY / NO_PROXY unset)
import { execFileSync } from 'node:child_process';
import { createECDH, createHmac, createDecipheriv, createPublicKey, randomBytes, verify } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { Agent, createServer } from 'node:https';
import { createServer as createTcpServer, type AddressInfo } from 'node:net';
import { join } from 'node:path';
import webPush from 'web-push';

const dir = process.argv[2];
if (!dir) throw new Error('usage: push.ts <work dir>');
const runtime = typeof Bun !== 'undefined' ? `bun ${Bun.version}` : `node ${process.version}`;
mkdirSync(dir, { recursive: true });
const key = join(dir, 'key.pem');
const cert = join(dir, 'cert.pem');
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
    key,
    '-out',
    cert,
    '-days',
    '1',
    '-subj',
    '/CN=127.0.0.1',
  ],
  { stdio: 'ignore' },
);

const b64u = (b: Buffer) => b.toString('base64url');
// the browser's side of the subscription
const ua = createECDH('prime256v1');
ua.generateKeys();
const auth = randomBytes(16);
const vapid = webPush.generateVAPIDKeys();

interface Seen {
  method: string;
  path: string;
  headers: Record<string, string | string[] | undefined>;
  bodyBytes: number;
  body: Buffer;
}
const seen: Seen[] = [];
const server = createServer({ key: readFileSync(key), cert: readFileSync(cert) }, (req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const body = Buffer.concat(chunks);
    seen.push({ method: req.method!, path: req.url!, headers: req.headers, bodyBytes: body.length, body });
    res.writeHead(201, { Location: '/m/1' }).end();
  });
});
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = (server.address() as AddressInfo).port;

const subscription = {
  endpoint: `https://127.0.0.1:${port}/push/abc`,
  keys: { p256dh: b64u(ua.getPublicKey()), auth: b64u(auth) },
};
const payload = JSON.stringify({ v: 1, notice: { kind: 'attention', issue: { id: 'iss_1', title: '中文标题 ✓' } } });
const options = {
  vapidDetails: { subject: 'mailto:test@example.invalid', publicKey: vapid.publicKey, privateKey: vapid.privateKey },
  TTL: 86400,
  urgency: 'high' as const,
  topic: 'abcdefghijklmnopqrstuvwxyz012345'.slice(0, 32),
  agent: new Agent({ rejectUnauthorized: false }),
};

function decrypt(body: Buffer): string {
  const salt = body.subarray(0, 16);
  const idlen = body[20]!;
  const asPublic = body.subarray(21, 21 + idlen);
  const ciphertext = body.subarray(21 + idlen);
  const secret = ua.computeSecret(asPublic);
  const hmac = (k: Buffer, d: Buffer) => createHmac('sha256', k).update(d).digest();
  const prkKey = hmac(auth, secret);
  const ikm = hmac(
    prkKey,
    Buffer.concat([Buffer.from('WebPush: info\0'), ua.getPublicKey(), asPublic, Buffer.from([1])]),
  );
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.from('Content-Encoding: aes128gcm\0\x01')).subarray(0, 16);
  const nonce = hmac(prk, Buffer.from('Content-Encoding: nonce\0\x01')).subarray(0, 12);
  const decipher = createDecipheriv('aes-128-gcm', cek, nonce);
  decipher.setAuthTag(ciphertext.subarray(ciphertext.length - 16));
  const plain = Buffer.concat([decipher.update(ciphertext.subarray(0, ciphertext.length - 16)), decipher.final()]);
  let end = plain.length - 1;
  while (end >= 0 && plain[end] === 0) end--;
  if (plain[end] !== 2) throw new Error('bad padding delimiter');
  return plain.subarray(0, end).toString('utf8');
}

function checkVapid(authorization: string): boolean {
  const match = /^vapid t=([^,]+), k=(.+)$/.exec(authorization);
  if (!match) return false;
  const [header, claims, signature] = match[1]!.split('.');
  if (match[2] !== vapid.publicKey) return false;
  const publicKey = createPublicKey({
    key: Buffer.concat([
      Buffer.from([
        0x30, 0x59, 0x30, 0x13, 0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01, 0x06, 0x08, 0x2a, 0x86, 0x48,
        0xce, 0x3d, 0x03, 0x01, 0x07, 0x03, 0x42, 0x00,
      ]),
      Buffer.from(match[2]!, 'base64url'),
    ]),
    format: 'der',
    type: 'spki',
  });
  return verify(
    'sha256',
    Buffer.from(`${header}.${claims}`),
    { key: publicKey, dsaEncoding: 'ieee-p1363' },
    Buffer.from(signature!, 'base64url'),
  );
}

const result: Record<string, unknown> = { runtime };
try {
  const response = await webPush.sendNotification(subscription, payload, options);
  const got = seen[0]!;
  const h = got.headers;
  result.direct = {
    statusCode: response.statusCode,
    method: got.method,
    path: got.path,
    headers: Object.fromEntries(
      ['ttl', 'urgency', 'topic', 'content-encoding', 'content-type', 'content-length'].map((n) => [n, h[n]]),
    ),
    headerNames: Object.keys(h).sort(),
    bodyBytes: got.bodyBytes,
    vapidSignatureValid: checkVapid(String(h.authorization)),
    decryptedMatches: decrypt(got.body) === payload,
  };
} catch (error) {
  result.direct = { error: String(error) };
}

// the proxy question: a fake proxy that records the first line it is sent, then hangs up
const proxyLines: string[] = [];
const proxy = createTcpServer((socket) => {
  socket.once('data', (d) => {
    proxyLines.push(String(d).split('\r\n')[0]!);
    socket.end('HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\n\r\n');
  });
});
await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', resolve));
process.env.HTTPS_PROXY = `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`;
const before = seen.length;
try {
  const response = await webPush.sendNotification(subscription, payload, options);
  result.withProxyEnv = { statusCode: response.statusCode, reachedReceiver: seen.length > before, proxyLines };
} catch (error) {
  result.withProxyEnv = { error: String(error).slice(0, 200), reachedReceiver: seen.length > before, proxyLines };
}
delete process.env.HTTPS_PROXY;
console.log(JSON.stringify(result));
server.close();
proxy.close();
process.exit(0);
