// The request itself: a server that does not answer within the limit.
import { afterAll, expect, test } from 'bun:test';
import { join } from 'node:path';
import { REQUEST_TIMEOUT_MS, send, UPLOAD_TIMEOUT_MS } from '../src/client.ts';
import { CREDENTIAL } from './support/fixtures.ts';
import { fakeServer, recordingProxy } from './support/fake-server.ts';

const server = fakeServer({ hang: true });
afterAll(() => server.stop());

test('gives up after the limit, naming the address', async () => {
  expect(REQUEST_TIMEOUT_MS).toBe(15_000);
  expect(UPLOAD_TIMEOUT_MS).toBe(120_000);
  const started = Date.now();
  const error = await send(
    { url: server.url, session: CREDENTIAL.session, auth: CREDENTIAL.auth },
    { method: 'GET', path: '/agent/v1/issue', timeoutMs: 300 },
  ).then(
    () => null,
    (e: Error) => e,
  );
  expect(Date.now() - started).toBeLessThan(5_000);
  expect(error?.message).toContain('没有回应');
  expect(error?.message).toContain(`${server.url}/agent/v1/issue`);
});

test('only what throughProxy runs goes by the proxy of the environment', async () => {
  // In a process of its own: Bun reads the proxy variables when it starts.
  const proxy = await recordingProxy();
  const script = `import { bypassProxy, throughProxy } from ${JSON.stringify(join(import.meta.dirname, '../src/client.ts'))};
    const get = () => fetch(${JSON.stringify(server.url)} + '/none', { signal: AbortSignal.timeout(5_000) }).then((r) => r.status, () => 'proxy');
    bypassProxy();
    bypassProxy();
    console.log(JSON.stringify([await get(), await throughProxy(get), await get()]));`;
  try {
    for (const env of [{}, { NO_PROXY: '' }, { NO_PROXY: 'example.test' }]) {
      const child = Bun.spawn([process.execPath, '-e', script], {
        env: { PATH: process.env.PATH, HTTP_PROXY: proxy.url, ...env },
        stdout: 'pipe',
      });
      expect(JSON.parse(await new Response(child.stdout).text())).toEqual([404, 'proxy', 404]);
    }
    expect(proxy.connections.length).toBe(3);
  } finally {
    proxy.stop();
  }
});
