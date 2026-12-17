// Not about the harnesses: do the Server's listeners keep a request open that gets its first byte only
// after N seconds? The Server runs on Bun, where Bun.serve closes an idle connection after 10 s.
//
//   cd experiments/mcp-wait && mise exec -- bun run bun-listener.ts [seconds…]
//
// main: how apps/server/src/runtime.ts makes the main port, the one that serves /mcp.
// device: how it makes the entrance for the other Macs (without TLS); /mcp is not let through there.
// bun-serve: the control, Bun.serve with its default idleTimeout; the product does not use it. On Bun
// 1.4.2 it cuts a waiting GET after about 12 s, but not a POST with a body, so both are tried.
//
// The client is curl, so that no timeout of a Bun client gets into the measurement.
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

// @hono/node-server replaces the global Response when imported, and Bun.serve refuses that one: keep the
// native class for the control, and import the adaptor only afterwards.
const NativeResponse = Response;
const { createAdaptorServer, getRequestListener } = await import('../../apps/server/node_modules/@hono/node-server');

const holds = process.argv.slice(2).map(Number);

async function fetchAfterHold(request: Request) {
  const seconds = Number(new URL(request.url).searchParams.get('hold'));
  await request.text();
  await Bun.sleep(seconds * 1000);
  return Response.json({ held: seconds });
}

async function listen(server: Server) {
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const { timeout, requestTimeout, headersTimeout, keepAliveTimeout } = server;
  return {
    port: (server.address() as AddressInfo).port,
    settings: { timeout, requestTimeout, headersTimeout, keepAliveTimeout },
    stop: () => server.close(),
  };
}

async function bunServe() {
  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    async fetch(request) {
      const seconds = Number(new URL(request.url).searchParams.get('hold'));
      await request.text();
      await Bun.sleep(seconds * 1000);
      return NativeResponse.json({ held: seconds });
    },
  });
  return { port: server.port!, settings: 'defaults', stop: () => server.stop(true) };
}

const listeners = {
  main: await listen(createAdaptorServer({ fetch: fetchAfterHold }) as Server),
  device: await listen(createServer(getRequestListener(fetchAfterHold))),
  'bun-serve': await bunServe(),
};
console.log(`bun ${Bun.version}`);
for (const [name, listener] of Object.entries(listeners)) console.log(`${name} ${JSON.stringify(listener.settings)}`);

async function probe(name: string, port: number, hold: number, method: 'GET' | 'POST') {
  const child = Bun.spawn(
    ['curl', '-sS', '--noproxy', '*', ...(method === 'POST' ? ['-d', '{}'] : []), '-w', ' http=%{http_code} total=%{time_total}s', `http://127.0.0.1:${port}/?hold=${hold}`],
    { stdout: 'pipe', stderr: 'pipe' },
  );
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  console.log(`${name} ${method} hold=${hold}s curl exit=${code} ${stdout.trim()} ${stderr.trim()}`);
}

await Promise.all(
  Object.entries(listeners).flatMap(([name, listener]) =>
    (holds.length ? holds : [5, 15, 30, 65, 130]).flatMap((hold) =>
      (['GET', 'POST'] as const).map((method) => probe(name, listener.port, hold, method)),
    ),
  ),
);
for (const listener of Object.values(listeners)) listener.stop();
process.exit(0);
