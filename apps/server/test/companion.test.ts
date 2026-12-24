import { it as test, expect } from '@vibench/test-kit';
import { permitted, message, action, asset } from '../src/http/companion.ts';
test('isolated profile blocks all command paths including aliases', () => {
  for (const path of [
    '/api/stream',
    '/api/herdr/terminal/stream',
    '/api/projects',
    '/api/companion/../../api/issues',
    '/api/relay/join',
    '/api/auth/login',
    '/api/coordinators',
  ])
    expect(permitted('POST', path)).toBe(false);
  expect(permitted('GET', '/api/companion/snapshot')).toBe(true);
});
test('strict target, version, asset and answer contracts', () => {
  const x = { threadId: 'current', requestId: crypto.randomUUID(), target: 'assistant', generation: 'g', text: 'hi' };
  expect(message.safeParse(x).success).toBe(true);
  for (const extra of [
    { op: 'clear' },
    { url: 'https://external' },
    { target: 'other' },
    { text: '  ' },
    { task: 'draft', target: 'codex' },
  ])
    expect(message.safeParse({ ...x, ...extra }).success).toBe(false);
  expect(action.safeParse({ ...x, kind: 'answer' }).success).toBe(false);
  expect(asset.safeParse({ slot: '../key', offset: '0' }).success).toBe(false);
});

import { hostedServer, registerDevice } from './support/passkeys.ts';
import { TunnelClient } from './support/tunnel-client.ts';

test('requires a bound passkey, projects only the desk and denies terminal and full issue routes', async () => {
  const before = process.env.VIBENCH_MOBILE_DIR;
  process.env.VIBENCH_MOBILE_DIR = '/missing';
  try {
    const server = await hostedServer();
    const guest = new TunnelClient(server);
    expect((await guest.request('GET', '/api/companion/desk')).status).toBe(401);
    const { device } = await registerDevice(server);
    expect((await device.request('GET', '/api/companion/desk')).status).toBe(200);
    const denied = await device.request('GET', '/api/projects');
    expect(denied.status).toBe(403);
    expect(denied.headers.get('x-vibench-api-version')).toBeTruthy();
    expect((await device.request('POST', '/api/coordinators', {})).status).toBe(403);
    expect((await device.request('GET', '/api/companion/snapshot?target=assistant')).status).toBe(503);
    expect((await device.request('POST', '/api/companion/messages', { op: 'anything' })).status).toBe(400);
    expect((await server.api.get('/api/companion/desk')).status).toBe(403);
  } finally {
    if (before === undefined) delete process.env.VIBENCH_MOBILE_DIR;
    else process.env.VIBENCH_MOBILE_DIR = before;
  }
});
