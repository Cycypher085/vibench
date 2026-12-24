import { expect, it } from 'vitest';
import { fc } from '../../../packages/connection/test/support/property.ts';
import { ApiError, OutcomeUnknownError } from '../src/lib/api/client.ts';
import { first, unsettled } from '../src/lib/coordinator-outbox.ts';
import type { ThreadEntry } from '../src/lib/coordinator-thread.ts';
import { entryOf, outboxWorld, type OutboxWorld } from './support/outbox.ts';

// Whatever the network, the push channel and the user do in between: the host writes each message once, in the order
// pressed, and none is lost. A request may arrive long after the page gave it up, and its answer may get lost.

const C = 'crd_1';
const GIVE_UP_MS = 120_000;

type Step =
  | { do: 'press' | 'cut' | 'back' | 'push' | 'retry' | 'reload' }
  | { do: 'take'; at: number }
  | { do: 'wait'; ms: number }
  /** One of the requests not over yet: reaches the host or not, and its answer the page or not. */
  | { do: 'request'; at: number; end: 'answered' | 'answer lost' | 'never arrived' | 'refused' };

const at = fc.nat({ max: 5 });
const step: fc.Arbitrary<Step> = fc.oneof(
  { weight: 4, arbitrary: fc.constant<Step>({ do: 'press' }) },
  {
    weight: 6,
    arbitrary: fc.record({
      do: fc.constant('request' as const),
      at,
      end: fc.constantFrom(
        'answered' as const,
        'answered' as const,
        'answer lost' as const,
        'never arrived' as const,
        'refused' as const,
      ),
    }),
  },
  {
    weight: 2,
    arbitrary: fc.record({ do: fc.constant('wait' as const), ms: fc.constantFrom(500, 3000, 16_000, 70_000) }),
  },
  { weight: 1, arbitrary: fc.record({ do: fc.constant('take' as const), at }) },
  { weight: 4, arbitrary: fc.constantFrom<Step>({ do: 'cut' }, { do: 'back' }, { do: 'push' }, { do: 'retry' }) },
  { weight: 1, arbitrary: fc.constant<Step>({ do: 'reload' }) },
);

/** The host as apps/server is: one entry for a `sendId`, however often it comes. */
function hostOf() {
  const entries: ThreadEntry[] = [];
  return {
    entries,
    write: (row: Parameters<typeof entryOf>[0]) => {
      const held = entries.find((entry) => entry.sendId === row.sendId);
      if (held) return held;
      const entry = entryOf(row, entries.length + 1);
      entries.push(entry);
      return entry;
    },
  };
}

it('任意穿插发送、断开、恢复、丢回答、推送先到、重试、放回、刷新：不重复，不丢，先后不变', async () => {
  await fc.assert(
    fc.asyncProperty(fc.boolean(), fc.array(step, { maxLength: 40 }), async (tunnel, steps) => {
      let world: OutboxWorld = outboxWorld({ tunnel });
      const host = hostOf();
      const pressed: string[] = [];
      const taken = new Set<string>();
      const over = new Set<unknown>();
      const open = () => world.calls.filter((call) => !over.has(call));

      const end = async (call: OutboxWorld['calls'][number], how: Extract<Step, { do: 'request' }>['end']) => {
        over.add(call);
        if (how === 'never arrived') return call.fail(new ApiError(0, 'network_error', '连不上主机'));
        const known = host.entries.some((entry) => entry.sendId === call.row.sendId);
        if (how === 'refused' && !known) return call.fail(new ApiError(500, 'internal_error', '服务器出错'));
        const { seq } = host.write(call.row);
        return how === 'answer lost' ? call.fail(new OutcomeUnknownError('closed')) : call.ok(seq);
      };
      const run = async (each: Step) => {
        const rows = world.outbox.rows(C);
        if (each.do === 'press') pressed.push(world.outbox.send(C, { text: '继续', attachments: [] }));
        else if (each.do === 'cut' || each.do === 'back') world.connect(each.do === 'back');
        else if (each.do === 'push') world.outbox.settle(C, host.entries);
        else if (each.do === 'wait') await world.advance(each.ms);
        else if (each.do === 'reload') world = await world.reload(1000);
        else if (each.do === 'retry') {
          const row = first(rows);
          if (row?.state === 'failed') world.outbox.retry(C, row.sendId);
        } else if (each.do === 'take') {
          const row = rows[each.at];
          if (row && world.outbox.takeBack(C, row.sendId)) taken.add(row.sendId);
        } else if (each.do === 'request') {
          const call = open()[each.at];
          if (call) await end(call, each.end);
        }
      };
      const check = () => {
        const live = world.calls.filter((call) => !over.has(call) && !call.signal.aborted);
        expect(live.length).toBeLessThanOrEqual(1);
        for (const call of world.calls) expect(call.at - call.row.at).toBeLessThan(GIVE_UP_MS);
        // What the conversation draws: the entries it read, then the list without them.
        const shown = [...host.entries, ...unsettled(world.outbox.rows(C), host.entries)].map(({ sendId }) => sendId);
        expect(new Set(shown).size).toBe(shown.length);
        for (const id of pressed) if (!taken.has(id)) expect(shown).toContain(id);
      };
      for (const each of steps) {
        await run(each);
        check();
      }

      // The network is well again and the user asks for what failed: everything not taken back gets there.
      world.connect(true);
      for (let n = 0; n < 200 && first(world.outbox.rows(C)); n += 1) {
        await run({ do: 'retry' });
        const call = open().find((each) => !each.signal.aborted);
        if (call) await end(call, 'answered');
        else await world.advance(8000);
      }
      const written = host.entries.map((entry) => entry.sendId!);
      expect(new Set(written).size).toBe(written.length);
      expect(written.filter((id) => !taken.has(id))).toEqual(pressed.filter((id) => !taken.has(id)));
      world.outbox.settle(C, host.entries);
      expect(world.outbox.rows(C)).toEqual([]);
    }),
  );
});
