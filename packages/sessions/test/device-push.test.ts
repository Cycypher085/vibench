import fc from 'fast-check';
import { describe, expect, it } from '@vibench/test-kit';
import { claude } from '../src/testing.ts';
import { deviceRows, input, replicaRows, started, world, type World } from './support/device.ts';

// The pushes of the device sync under writes that do not wait for them (step 5's review S4, sessions-on-device.md
// D12, D13): the package goes on writing while a batch is on its way and its acknowledgement comes late; turns'
// ends and lost processes update many rows at once; a transaction that is rolled back leaves nothing to push.
// The connection breaks now and then. Whatever happened, once all is acknowledged the server's copy is the
// device's rows, and each event got to the server once, in order, never before the copy was as new as it.

type Op = 'text' | 'input' | 'turn' | 'lose' | 'rollback' | 'hold' | 'release' | 'settle' | 'reconnect';

const OPS: Op[] = ['text', 'input', 'turn', 'lose', 'rollback', 'hold', 'release', 'settle', 'reconnect'];
const SESSIONS = ['as_1', 'as_2'];

/** Inputs sent and not yet answered by a turn, per session. */
type Open = Map<string, string[]>;

async function apply(w: World, op: Op, sessionId: string, open: Open): Promise<void> {
  const pending = open.get(sessionId)!;
  switch (op) {
    case 'text':
      w.emit(sessionId, [claude.text(`${op} ${w.clock.at}`), claude.text('and more')]);
      return;
    case 'input': {
      const inputId = w.uuid();
      if (input(w, sessionId, inputId).ok) pending.push(inputId);
      return;
    }
    case 'turn':
      // A turn that takes every input sent so far: their delivery and turn change together.
      await w.settle();
      w.emit(sessionId, claude.turn({ inputs: pending.splice(0), reply: 'ok' }));
      return;
    case 'lose':
      // The process dies: the handed inputs are closed at once (closeHanded), the session comes back.
      await w.settle();
      w.emit(sessionId, [claude.ended('failed', { exitCode: 137 })]);
      pending.splice(0);
      await w.settle();
      w.emit(sessionId, [claude.started()]);
      return;
    case 'rollback':
      try {
        w.store.db.transaction((tx) => {
          w.device.sessions.send(tx, sessionId, 'never', { inputId: w.uuid() });
          throw new Error('rolled back');
        });
      } catch {
        // as meant
      }
      return;
    case 'hold':
      w.server.delayReplies = true;
      return;
    case 'release':
      w.server.release();
      return;
    case 'settle':
      await w.settle();
      return;
    case 'reconnect':
      w.device.disconnect();
      w.server.release();
      w.connect();
      return;
  }
}

describe('pushing while the store goes on changing', () => {
  // Four draws a test: all forty in one went past its five seconds on a busy machine.
  const firsts = Array.from({ length: 10 }, (_, nth) => nth * 4);
  it.each(firsts)('from draw %i: writes during a batch, late acknowledgements, many rows at once, rolled back writes, breaks: the copy is the store in the end (fixed seed)', async (from) => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.tuple(fc.constantFrom(...OPS), fc.constantFrom(...SESSIONS)), { minLength: 5, maxLength: 40 }),
        async (steps) => {
          const w = await world();
          w.connect();
          await w.settle();
          for (const id of SESSIONS) await started(w, id);
          const open: Open = new Map(SESSIONS.map((id) => [id, []]));
          for (const [op, sessionId] of steps) await apply(w, op, sessionId, open);
          w.server.release();
          if (!w.device.connected) w.connect();
          await w.settle();
          await w.tick(5_000);
          await w.tick(5_000);
          expect(w.server.violations).toEqual([]);
          expect(w.device.sync.settled()).toBe(true);
          for (const id of SESSIONS) {
            expect(replicaRows(w, id)).toEqual(deviceRows(w.store.db, id));
            const consumed = w.store.client
              .prepare(
                `SELECT u.uid FROM as_outbox o JOIN as_outbox_uid u ON u.outbox_id = o.id
                 WHERE o.session_id = ? AND o.state = 'consumed' ORDER BY o.id`,
              )
              .all(id)
              .map((row) => (row as { uid: string }).uid);
            const ready = w.store.client
              .prepare(`SELECT count(*) AS n FROM as_outbox WHERE session_id = ? AND state = 'ready'`)
              .get(id) as { n: number };
            expect(ready.n).toBe(0);
            expect(w.server.events.filter((event) => event.sessionId === id).map((event) => event.uid)).toEqual(
              consumed,
            );
          }
        },
      ),
      // A path of one number starts at that draw of the seed's.
      { seed: 20261209, numRuns: 4, path: String(from) },
    );
  });
});
