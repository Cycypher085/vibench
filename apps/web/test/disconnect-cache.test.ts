import { afterEach, expect, it, vi } from 'vitest';
import { deckExample } from '../../../packages/http/test/fixtures/deck.ts';

// 断开这台主机 with the app's own runtime, which the browser tests replace: what the home page keeps for the
// whole login (lib/deck-queries.ts) and a Coordinator read before it was opened go with the pairing.

afterEach(() => vi.unstubAllGlobals());

it('断开主机：首页一直留着的和预读在途的都不留，晚到的回答也不写回来', async () => {
  const storage = { getItem: () => null, setItem: () => undefined, removeItem: () => undefined };
  vi.stubGlobal('window', {
    history: { replaceState: () => undefined },
    localStorage: storage,
    sessionStorage: storage,
  });
  const { api, forgetHost, queryClient, sync } = await import('../src/app/runtime.ts');
  const { prefetchCoordinator } = await import('../src/app/coordinator-prefetch.ts');
  const example = deckExample();
  vi.spyOn(api, 'getDeckStats').mockResolvedValue(example.stats);
  vi.spyOn(api, 'listDeckCoordinators').mockResolvedValue(example.coordinators);
  const late = Promise.withResolvers<never>();
  const read = vi.spyOn(api, 'getCoordinator').mockReturnValue(late.promise);
  vi.spyOn(api, 'getCoordinatorThread').mockReturnValue(late.promise);

  await queryClient.prefetchQuery(sync.deck.read.stats(null));
  await queryClient.prefetchQuery(sync.deck.read.coordinators(null));
  prefetchCoordinator('c1');
  prefetchCoordinator('c1');
  expect(read).toHaveBeenCalledTimes(1);
  expect(queryClient.getQueryCache().getAll()).toHaveLength(3);

  forgetHost();
  late.reject(new Error('the tunnel is closed'));
  await new Promise((resolve) => setTimeout(resolve));
  expect(queryClient.getQueryCache().getAll()).toEqual([]);
});
