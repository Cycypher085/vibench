import { expectTypeOf, it } from '@vibench/test-kit';
import type { Item, ItemWithDetail, PushEvent } from '../src/index.ts';

it('exposes the persisted turn on page items, detail items and item events while allowing Issue items to omit it', () => {
  expectTypeOf<Pick<Item, 'turn'>>().toEqualTypeOf<{ turn?: number | null }>();
  expectTypeOf<ItemWithDetail['turn']>().toEqualTypeOf<number | null | undefined>();
  type ItemEvent = Extract<PushEvent, { type: 'session.item.created' | 'session.item.updated' }>;
  expectTypeOf<ItemEvent['item']['turn']>().toEqualTypeOf<number | null | undefined>();
});
