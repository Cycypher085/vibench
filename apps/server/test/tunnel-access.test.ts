import { API_VERSION, TUNNEL_VERSION } from '@vibench/connection/version';
import { Hono } from 'hono';
import { afterEach, expect, it } from '@vibench/test-kit';
import { HttpTunnel } from '../src/relay/http-tunnel.ts';
import { ChannelAuth, createTunnelDispatch, type DispatchTunnel } from '../src/relay/ingress.ts';
import { startTestServer } from './support/harness.ts';
import { waitFor } from './support/wait.ts';

// The line of a request through the tunnel: the browser entrance's access line never sees one of a phone's.

const open: HttpTunnel[] = [];
afterEach(() => {
  for (const tunnel of open.splice(0)) tunnel.close();
});

function setup(dispatch: DispatchTunnel) {
  let time = 5000;
  const lines: Record<string, unknown>[] = [];
  const sent: string[] = [];
  const context = new ChannelAuth('one', { hasRoom: () => true, bound: () => {}, close: () => {} });
  const versions = { apiVersion: API_VERSION, tunnelVersion: TUNNEL_VERSION };
  const tunnel = new HttpTunnel({
    versions: { ...versions, dispatcherProtocolVersion: 1, build: 'test' },
    dispatch,
    context,
    send: (metadata) => void sent.push(metadata.kind),
    close: () => {},
    now: () => time,
    logger: {
      info: (message, fields) => void lines.push({ message, ...fields }),
      warn() {},
      error() {},
    },
  });
  open.push(tunnel);
  let id = 0;
  return {
    lines,
    tunnel,
    /** The API has answered; the body waits for the device's credit. */
    responded: () => waitFor(() => sent.includes('response'), 'the response'),
    pass: (ms: number) => void (time += ms),
    get(path: string, method: 'GET' | 'POST' = 'GET') {
      id++;
      const headers: [string, string][] = [['accept-encoding', 'gzip']];
      tunnel.receive({ kind: 'request', id, method, path, headers, ...versions });
      tunnel.receive({ kind: 'end', id, direction: 'request' });
      return id;
    },
    credit: (id: number, bytes: number) => tunnel.receive({ kind: 'credit', id, direction: 'response', bytes }),
  };
}

function appWith(path: string, body: unknown) {
  const app = new Hono();
  app.get(path, (c) => c.json(body));
  return createTunnelDispatch((request) => app.fetch(request), 'https://app.vibench.dev');
}

it('发完一条就记一行：状态、发完用时、处理和压缩用时、压缩后的字节数', async () => {
  const s = setup(appWith('/api/coordinators/:id', { text: 'PRIVATE '.repeat(1000) }));
  const id = s.get('/api/coordinators/crd_1?have=SECRET');
  // Nothing goes out before the device gives credit, and the line waits for the end.
  await s.responded();
  expect(s.lines).toEqual([]);
  s.pass(1234);
  s.credit(id, 65536);
  const line = await waitFor(() => s.lines[0], 'the line');
  expect(line).toEqual({
    message: 'tunnel',
    access: 'GET (no route) 200 1234ms',
    handleMs: expect.any(Number),
    gzipMs: expect.any(Number),
    bytes: expect.any(Number),
  });
  expect(line.bytes).toBeGreaterThan(20);
  expect(line.bytes).toBeLessThan(1000);
  expect(JSON.stringify(s.lines)).not.toMatch(/crd_1|SECRET|PRIVATE/);
});

it('没发完就断开的标 cut，不允许的路径不写出来', async () => {
  const s = setup(appWith('/api/coordinators/:id', { text: 'x'.repeat(2000) }));
  s.get('/api/coordinators/crd_1');
  await s.responded();
  s.get('/api/auth/login?password=SECRET');
  await waitFor(() => s.lines[0], 'the line of a path that is not allowed');
  expect(s.lines[0]).toMatchObject({ access: 'GET (no route) - 0ms', bytes: 0, cut: true });
  s.tunnel.close();
  expect(s.lines[1]).toMatchObject({ access: expect.stringContaining(' 200 '), bytes: 0, cut: true });
  expect(JSON.stringify(s.lines)).not.toMatch(/SECRET|login/);
});

it('真实的接口按路由写，不带 ID 和查询参数；用量上报不记', async () => {
  const server = await startTestServer();
  const s = setup(server.runtime.tunnel.dispatch);
  s.get('/api/usage/pages', 'POST');
  const id = s.get('/api/coordinators/crd_1?have=SECRET');
  s.credit(id, 65536);
  await waitFor(() => s.lines[0], 'the line');
  s.tunnel.close();
  expect(s.lines).toHaveLength(1);
  expect(s.lines[0]).toMatchObject({ access: 'GET /api/coordinators/:id 401 0ms' });
  expect(s.lines[0]).not.toHaveProperty('cut');
});
