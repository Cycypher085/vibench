import { expect, it } from '@vibench/test-kit';
import { API_VERSION, TUNNEL_VERSION } from '@vibench/connection/version';
import { startTestServer } from './support/harness.ts';
import { startUpdates } from '../src/domain/update-check.ts';

const manifest = {
  schema: 1,
  channel: 'stable',
  version: '1.10.0',
  notes: '更新',
  build: 'a'.repeat(40),
  contentId: 'b'.repeat(64),
  sha256: 'c'.repeat(64),
  archive: 'app.tar.gz',
  size: 123,
  apiVersion: API_VERSION + 1,
  tunnelVersion: TUNNEL_VERSION,
};
const url = 'https://example.org/release.json';

function fixture(channel = 'stable', check = true) {
  let job: (() => Promise<void>) | undefined;
  let delay = 0;
  let response = async () => Response.json(manifest);
  const requests: Request[] = [];
  const updates = startUpdates(
    { version: '1.9.0', update: { channel, check, url } },
    {
      now: () => 123,
      schedule(fn, ms) {
        job = fn;
        delay = ms;
        return () => {
          job = undefined;
        };
      },
      async request(req) {
        requests.push(req);
        return response();
      },
    },
  );
  return {
    updates,
    requests,
    delay: () => delay,
    run: () => job?.(),
    answer(fn: typeof response) {
      response = fn;
    },
  };
}

it('只在稳定版且允许时检查', async () => {
  for (const f of [fixture('local'), fixture('nightly'), fixture('dev'), fixture('stable', false)]) {
    await f.run();
    expect(f.requests).toHaveLength(0);
  }
});
it('一分钟后检查，只取公开文件，每天更新，失败保留上次成功结果', async () => {
  const f = fixture();
  expect(f.delay()).toBe(60000);
  await f.run();
  const req = f.requests[0]!;
  expect([req.method, req.url, Object.fromEntries(req.headers), req.body]).toEqual([
    'GET',
    url,
    { 'user-agent': 'vibench' },
    null,
  ]);
  expect(f.delay()).toBe(86400000);
  const latest = { version: manifest.version, notes: manifest.notes, affectsPhone: true };
  expect(f.updates.read()).toEqual({ current: '1.9.0', latest, checkedAt: 123, error: null });
  for (const fail of [
    async () => new Response('bad'),
    async () => new Response(' '.repeat(65536) + JSON.stringify(manifest)),
    async () => Response.json({ ...manifest, channel: 'local' }),
    async () => {
      throw new Error('offline');
    },
    async () => {
      throw new DOMException('timeout', 'TimeoutError');
    },
  ]) {
    f.answer(fail);
    await f.run();
    expect(f.updates.read()).toMatchObject({ latest, checkedAt: 123, error: expect.any(String) });
  }
  f.answer(async () => Response.json({ ...manifest, version: '1.9.0' }));
  await f.run();
  expect(f.updates.read()).toMatchObject({ latest: null, error: null });
  f.updates.close();
  expect(f.run()).toBeUndefined();
});
it('需要登录，开发环境不查', async () => {
  const server = await startTestServer();
  expect((await server.anonymous().get('/api/update')).status).toBe(401);
  expect((await server.api.get('/api/update')).body).toMatchObject({ latest: null, checkedAt: null, error: null });
});
