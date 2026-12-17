import type { FakeDispatcher } from './fake-dispatcher.ts';
import { waitFor } from './wait.ts';

// A barrier before a check that nothing more happened, with no real waiting (kb/docs/reliability-checklist.md
// R3; review cb-p4-rv R8). The dispatcher asks the server for the Claude API key of a session nobody has; the
// server answers not_allowed, in order with every command it writes on that socket: once the answer is back,
// what the server sent before handling the question is here. (Until B10 the question was an event of an unknown
// session and the answer its ack.) One round trip does not cover commands written in microtasks queued by
// frames that arrived in the same chunk as the barrier, nor a chain that waits on the fake's reply to a
// command of its own (the fake answers on receipt): so the barrier goes round until two round trips in a
// row bring no new command.
//
// What it covers (review cb-p4-rv R11): only what messages and the microtasks they queue lead to. Work a
// real timer starts is not seen: the old module's queue pump debounces with a setTimeout
// (src/domain/issue-sessions/queue-pump.ts, 20 ms), settleRelease polls with one (service.ts), and the server's
// own ticks run on intervals. A check that nothing more happened after such work needs the timer driven
// by the test (a fake clock, a tick called by hand), not this barrier.

const NOBODY = 'barrier-nobody';
const ROUNDS = 20;
let asked = 0;

async function roundTrip(dispatcher: FakeDispatcher): Promise<void> {
  const requestId = `barrier-${++asked}`;
  dispatcher.send({ kind: 'sessions.claude_api.request', requestId, sessionId: NOBODY });
  await waitFor(
    () => dispatcher.sessionsMessages.find((message) => 'requestId' in message && message.requestId === requestId),
    `the answer to ${requestId}`,
  );
}

/** Returns once the server has sent the dispatcher everything that what came before leads to. */
export async function quiet(dispatcher: FakeDispatcher): Promise<void> {
  let calm = 0;
  for (let round = 0; round < ROUNDS; round++) {
    const before = dispatcher.commands.length;
    await roundTrip(dispatcher);
    calm = dispatcher.commands.length === before ? calm + 1 : 0;
    if (calm === 2) return;
  }
  throw new Error(`the server was still sending commands after ${ROUNDS} round trips`);
}
