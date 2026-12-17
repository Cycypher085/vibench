// The request itself: a server that does not answer within the limit.
import { afterAll, expect, test } from 'bun:test';
import { REQUEST_TIMEOUT_MS, send, UPLOAD_TIMEOUT_MS } from '../src/client.ts';
import { CREDENTIAL } from './support/fixtures.ts';
import { fakeServer } from './support/fake-server.ts';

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
