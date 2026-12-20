import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import fixture from '../../../landing-design/publish/test/access-sync.json' with { type: 'json' };
import { Store } from '../src/store.ts';
import { syncOnce, startSync } from '../src/sync.ts';

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const fn of cleanups.splice(0).reverse()) fn();
  vi.useRealTimers();
});
function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'relay-sync-'));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  return () => {
    const store = Store.open(join(dir, 'db'), () => fixture.timestamp);
    cleanups.push(() => store.close());
    return store;
  };
}
const grant = fixture.claim.response.grants[0]!;
it('reproduces Worker signatures and safely recovers a lost ack lease, then retries events after restart', async () => {
  const open = setup();
  const store = open();
  const nonces = [fixture.claim.nonce, fixture.ack.nonce];
  const posts: Request[] = [];
  const fetcher = async (req: Request) => {
    posts.push(req);
    if (req.url.endsWith('/claim')) return Response.json(fixture.claim.response);
    return new Response(null, { status: 503 });
  };
  const options = { secret: fixture.secret, fetcher, nonce: () => nonces.shift()! };
  await expect(syncOnce(store, options)).rejects.toThrow();
  for (const [i, sample] of [fixture.claim, fixture.ack].entries()) {
    const req = posts[i]!;
    expect(req.method).toBe('POST');
    expect(req.url).toBe('https://vibench.dev/access/' + (i ? 'ack' : 'claim'));
    expect(req.redirect).toBe('error');
    expect(req.headers.get('X-Access-Signature')).toBe(sample.signature);
    expect(await req.json()).toEqual(sample.body);
  }
  const bodies: unknown[] = [];
  const retry = {
    secret: fixture.secret,
    fetcher: async (req: Request) => {
      if (req.url.endsWith('/claim'))
        return Response.json({ version: 1, grants: [{ ...grant, leaseId: grant.memberId }] });
      bodies.push(await req.json());
      return new Response(null, { status: 204 });
    },
  };
  await syncOnce(store, retry);
  expect(bodies.shift()).toEqual({ ...fixture.ack.body, leaseId: grant.memberId });
  expect(store.listInvites()).toHaveLength(1);
  store.redeem(fixture.code);
  await expect(syncOnce(store, { secret: fixture.secret, fetcher })).rejects.toThrow();
  store.close();
  const next = open();
  await syncOnce(next, retry);
  expect(bodies).toEqual([fixture.events[0], { ...fixture.rejected, revision: 2, leaseId: grant.memberId }]);
  expect(next.pendingEvents()).toEqual([]);
});

it('rejects malformed batches before any write, including every non-hex character at a seeded position', async () => {
  const store = setup()();
  let seed = 1901;
  const invalid = Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZ!@-/ +\n', (c) => {
    seed = (1664525 * seed + 1013904223) >>> 0;
    const i = seed % 64;
    return { ...grant, tokenHash: grant.tokenHash.slice(0, i) + c + grant.tokenHash.slice(i + 1) };
  });
  for (const last of [...invalid, { ...grant, email: 'test@example.invalid' }, { ...grant, expiresAt: 'tomorrow' }]) {
    await expect(
      syncOnce(store, {
        secret: fixture.secret,
        fetcher: async () => Response.json({ version: 1, grants: [grant, last] }),
      }),
    ).rejects.toThrow();
  }
  expect(store.listInvites()).toEqual([]);
});

it('serializes polls and ignores a late claim after shutdown', async () => {
  vi.useFakeTimers();
  const store = setup()();
  const reply = Promise.withResolvers<Response>();
  const fetcher = vi.fn(() => reply.promise);
  const stop = startSync(store, { secret: fixture.secret, fetcher });
  await vi.advanceTimersByTimeAsync(60000);
  expect(fetcher).toHaveBeenCalledTimes(1);
  stop();
  reply.resolve(Response.json(fixture.claim.response));
  await vi.advanceTimersByTimeAsync(60000);
  expect(store.listInvites()).toEqual([]);
  expect(fetcher).toHaveBeenCalledTimes(1);
});
