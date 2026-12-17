import { describe, expect, it } from '@vibench/test-kit';
import { insertEntry } from '../src/store.ts';
import { fc, runs } from './support/property.ts';
import { FakeDeviceFiles } from './support/files.ts';
import { ScriptedRouter } from './support/scripted-router.ts';
import { currentSession } from '../src/workers/sessions.ts';
import { type Scripted, scripted, seam } from './support/world.ts';

// kb/plans/coordinator/coordinator-loop.md「测试与验证」, the first property: entries arriving in any order,
// the Router replying at any point, any batch limit. Every entry to be sent goes into exactly one batch;
// with only entries for reference left no batch is made; each batch holds its entries in seq order, and
// later batches later entries.

type Op = { say: true } | { info: true } | { reply: true } | { tick: true };
const op = fc.oneof(
  fc.constant<Op>({ say: true }),
  fc.constant<Op>({ info: true }),
  fc.constant<Op>({ reply: true }),
  fc.constant<Op>({ tick: true }),
);

function info(w: Scripted, id: string, text: string) {
  insertEntry(w.db, id, {
    at: w.clock.now().toISOString(),
    kind: 'system.event',
    from: 'system',
    to: null,
    expects: 'info',
    links: [],
    content: { text },
    byBatch: null,
    byAttempt: null,
    sessionId: null,
    turn: null,
    source: null,
  });
}

const LIMITS = [1, 2, 3, 4];

/**
 * What each step reads, straight from the tables with statements prepared once (a query built anew each
 * step cost most of the run): how many batches, how many processing, whether words to answer wait.
 */
function observer(w: Scripted) {
  const batches = w.client.prepare(
    "SELECT count(*) AS made, sum(state = 'processing') AS processing FROM crd_batches WHERE coordinator_id = ?",
  );
  const wakes = w.client.prepare(
    "SELECT 1 FROM crd_entries WHERE coordinator_id = ? AND in_batch IS NULL AND expects IN ('reply', 'act') LIMIT 1",
  );
  return {
    batches: (id: string) => {
      const row = batches.get(id) as { made: number; processing: number | null };
      return { made: row.made, processing: row.processing ?? 0 };
    },
    wakes: (id: string) => wakes.get(id) !== undefined,
  };
}

describe('batches', () => {
  it('take every entry to be sent once, in seq order, and are made only when something wakes the Router', async () => {
    const worlds = new Map<number, { w: Scripted; look: ReturnType<typeof observer> }>();
    for (const limit of LIMITS) {
      const w = await scripted({ batchLimit: limit });
      worlds.set(limit, { w, look: observer(w) });
    }
    await fc.assert(
      fc.asyncProperty(fc.array(op, { maxLength: 24 }), fc.constantFrom(...LIMITS), async (ops, limit) => {
        // A coordinator of its own each run, on the world of its limit (a database each run would cost most of the time).
        const { w, look } = worlds.get(limit)!;
        const id = w.create();
        const unplayed = () => w.router.unplayed().filter((sent) => sent.coordinatorId === id);
        let n = 0;
        const step = async (action: Op) => {
          const before = { batches: look.batches(id).made, wakes: look.wakes(id) };
          if ('say' in action) w.say(id, `words ${++n}`);
          else if ('info' in action) info(w, id, `info ${++n}`);
          else if ('reply' in action) {
            const [next] = unplayed();
            if (next) w.router.play({}, next);
          } else await w.tick();
          await w.settle();
          const now = look.batches(id);
          const made = now.made - before.batches;
          expect(made).toBeLessThanOrEqual(1);
          // A batch only when something to answer was waiting, or just said.
          if (made) expect(before.wakes || 'say' in action).toBe(true);
          expect(now.processing).toBeLessThanOrEqual(1);
        };
        for (const action of ops) await step(action);
        while (unplayed().length) await step({ reply: true });
        await step({ tick: true });

        const sent = w.thread(id).filter((entry) => entry.expects !== null);
        // Nothing to answer is left behind; what is left is for reference only.
        expect(sent.filter((entry) => entry.inBatch === null && entry.expects !== 'info')).toEqual([]);
        // In seq order, batches never go back, and those not sent come after all that were.
        const order = sent.map((entry) => entry.inBatch ?? Number.POSITIVE_INFINITY);
        expect(order).toEqual([...order].sort((a, b) => a - b));
        for (const batch of w.batches(id)) {
          const members = sent.filter((entry) => entry.inBatch === batch.n);
          expect(members.length).toBeGreaterThan(0);
          expect(members.length).toBeLessThanOrEqual(limit);
          const at = members.map((entry) => batch.text.indexOf(`id="E:${entry.seq}"`));
          expect(at.every((position) => position >= 0)).toBe(true);
          expect(at).toEqual([...at].sort((a, b) => a - b));
        }
        expect(w.coordinator(id).routerState).toBe('idle');
      }),
      { numRuns: runs(60) },
    );
  });
});

it('delivers each reply once in order regardless of stat completion order and failures', async () => {
  const device = new FakeDeviceFiles();
  const router = new ScriptedRouter();
  const w = await seam({ deviceFiles: device }, router);
  await fc.assert(
    fc.asyncProperty(fc.shuffledSubarray([0, 1, 2], { minLength: 3 }), async (order) => {
      const id = w.create();
      w.say(id, 'start');
      await w.settle();
      const caller = router.unplayed()[0]!;
      const gates = order.map(() => Promise.withResolvers<void>());
      device.statFile = async (_, path) => {
        const index = Number(path.slice(-4, -3));
        await gates[index]!.promise;
        if (index === 1) throw Error('offline');
        if (index === 2) device.fail('stat', 'timeout');
        return FakeDeviceFiles.prototype.statFile.call(device, _, path);
      };
      for (const i of [0, 1, 2]) {
        const name = 'builder' + i;
        w.coordinators.callTool(caller, 'open_worker', { name, message: 'go' });
        await w.settle();
        await w.turn(id, { sessionId: currentSession(w.db, id, name)!.sessionId, reply: 'See ./file' + i + '.md' });
      }
      router.play();
      w.say(id, 'last');
      await w.settle();
      expect(w.batches(id)).toHaveLength(1);
      for (const i of order) {
        gates[i]!.resolve();
        await w.settle();
        if (router.unplayed().length) router.play();
        await w.settle();
      }
      const sent = w
        .batches(id)
        .slice(1)
        .flatMap((b) => Array.from(b.text.matchAll(/id="E:(\d+)"/g), (m) => Number(m[1])));
      expect(sent).toEqual(
        w
          .thread(id)
          .filter((e) => e.expects && e.inBatch !== 1)
          .map((e) => e.seq),
      );
    }),
    { numRuns: runs(8) },
  );
});
