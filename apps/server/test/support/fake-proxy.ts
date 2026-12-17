import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { IncomingHttpHeaders, IncomingMessage, ServerResponse } from 'node:http';
import { createServer as createTlsServer } from 'node:https';
import { type AddressInfo, type Server, type Socket, connect, createServer, isIP } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// A CONNECT proxy and an HTTPS target on 127.0.0.1, for the checks that an outbound request goes through its proxy
// (server-on-bun M1, M2, M8). The proxy tunnels every CONNECT to the local target, whatever host it names, so the
// code under test keeps its real URL. Nothing leaves this machine.

interface ProxyRequest {
  /** The request line: `CONNECT api.anthropic.com:443 HTTP/1.1`. */
  line: string;
  /** Lower-case names. */
  headers: Record<string, string>;
}

export interface FakeProxy {
  port: number;
  requests: ProxyRequest[];
  /** Connections to the proxy that have not closed yet. */
  open(): number;
  /** Resolves when the next connection to the proxy has closed. */
  closed(): Promise<void>;
  close(): Promise<void>;
}

export interface FakeProxyOptions {
  /** The local port every CONNECT is tunnelled to. */
  target?: number;
  /** Answer the CONNECT with these bytes instead of tunnelling. */
  reply?: string;
  /** Read the CONNECT and never answer it. */
  hang?: boolean;
}

export async function fakeProxy(options: FakeProxyOptions = {}): Promise<FakeProxy> {
  const requests: ProxyRequest[] = [];
  const sockets = new Set<Socket>();
  const waiting: (() => void)[] = [];
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on('error', () => {});
    socket.on('close', () => {
      sockets.delete(socket);
      waiting.shift()?.();
    });
    let head = Buffer.alloc(0);
    const read = (chunk: Buffer) => {
      head = Buffer.concat([head, chunk]);
      const end = head.indexOf('\r\n\r\n');
      if (end < 0) return;
      socket.off('data', read);
      const [line = '', ...lines] = head.subarray(0, end).toString('latin1').split('\r\n');
      requests.push({
        line,
        headers: Object.fromEntries(
          lines.map((header) => {
            const colon = header.indexOf(':');
            return [header.slice(0, colon).toLowerCase(), header.slice(colon + 1).trim()];
          }),
        ),
      });
      // Keep reading, so that the other end closing is noticed.
      if (options.hang) return void socket.resume();
      if (options.reply !== undefined) return void socket.end(options.reply);
      if (options.target === undefined || !line.startsWith('CONNECT ')) {
        return void socket.end('HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\nConnection: close\r\n\r\n');
      }
      const upstream = connect(options.target, '127.0.0.1', () => {
        socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        socket.pipe(upstream);
        upstream.pipe(socket);
      });
      upstream.on('error', () => socket.destroy());
      socket.on('close', () => upstream.destroy());
    };
    socket.on('data', read);
  });
  const port = await listen(server);
  return {
    port,
    requests,
    open: () => sockets.size,
    closed: () => new Promise((resolve) => waiting.push(resolve)),
    close: async () => {
      for (const socket of sockets) socket.destroy();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

interface TargetRequest {
  method: string;
  url: string;
  headers: IncomingHttpHeaders;
  body: string;
}

export interface FakeTarget {
  port: number;
  requests: TargetRequest[];
  close(): Promise<void>;
}

export async function fakeTarget(
  certificate: Certificate,
  answer: (request: IncomingMessage, response: ServerResponse) => void,
): Promise<FakeTarget> {
  const requests: TargetRequest[] = [];
  const server = createTlsServer({ cert: certificate.cert, key: certificate.key }, (request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      requests.push({
        method: request.method!,
        url: request.url!,
        headers: request.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      });
      answer(request, response);
    });
  });
  const port = await listen(server);
  return {
    port,
    requests,
    close: async () => {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

export interface Certificate {
  cert: string;
  key: string;
  /** The certificate as a file, for NODE_EXTRA_CA_CERTS. */
  certPath: string;
  keyPath: string;
  remove(): void;
}

/** A self-signed certificate for the given host names and addresses, valid for a day. */
export function testCertificate(names: string[]): Certificate {
  const dir = mkdtempSync(join(tmpdir(), 'vibench-fake-tls-'));
  const certPath = join(dir, 'cert.pem');
  const keyPath = join(dir, 'key.pem');
  const config = join(dir, 'openssl.cnf');
  writeFileSync(
    config,
    '[req]\nprompt=no\ndistinguished_name=dn\nx509_extensions=ext\n[dn]\nCN=vibench-test\n' +
      `[ext]\nsubjectAltName=${names.map((name) => `${isIP(name) ? 'IP' : 'DNS'}:${name}`).join(',')}\n`,
  );
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-days',
      '1',
      '-config',
      config,
      '-keyout',
      keyPath,
      '-out',
      certPath,
    ],
    { stdio: 'ignore' },
  );
  return {
    cert: readFileSync(certPath, 'utf8'),
    key: readFileSync(keyPath, 'utf8'),
    certPath,
    keyPath,
    remove: () => rmSync(dir, { recursive: true, force: true }),
  };
}

function listen(server: Server): Promise<number> {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port)));
}
