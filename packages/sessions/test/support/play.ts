import type { LaunchOptions, SessionPolicy, SessionsEvent } from '../../src/index.ts';
import { type Fixture, type FixtureName, loadFixture } from './fixtures.ts';
import { DEVICE, type Rig, inputItem, openSession, sendInput } from './host.ts';

// Plays a recorded sequence through the package: its sends and interrupts are the package's calls, the
// results of those commands come where the recording got them, and the events are the device's. The
// recorded input ids are claude's copies of the ids the Dispatcher was given; the package gives its own,
// so the recorded ones are swapped for them in every later event.

export interface Played {
  sessionId: string;
  /** Input item ids by the fixture's label. */
  inputs: Record<string, string>;
  /** What each interrupt returned. */
  interrupts: string[];
  fixture: Fixture;
}

export async function play(
  r: Rig,
  name: FixtureName,
  options: { observeGit?: boolean; until?: (step: number) => boolean; launch?: LaunchOptions; policy?: Partial<SessionPolicy> } = {},
): Promise<Played> {
  const fixture = loadFixture(name);
  const sessionId = openSession(r, {
    agent: fixture.agent,
    observeGit: options.observeGit ?? false,
    ...(options.launch ? { launch: options.launch } : {}),
    ...(options.policy ? { policy: options.policy } : {}),
  });
  await r.settle();
  r.runner.hold('send');
  r.runner.hold('interrupt');
  const device = r.runner.device(DEVICE);
  const inputs: Record<string, string> = {};
  const swaps = new Map<string, string>();
  const interrupts: string[] = [];
  let answers = 0;
  for (const [at, step] of fixture.steps.entries()) {
    if (options.until?.(at)) break;
    if ('send' in step) {
      inputs[step.send] = sendInput(r, sessionId, step.text);
      await r.settle();
      const ours = inputItem(r, sessionId, inputs[step.send]!) as { text: string };
      if (step.inputId) swaps.set(step.inputId, r.runner.inputId(sessionId, ours.text));
    } else if ('receipt' in step) {
      const text = (inputItem(r, sessionId, inputs[step.receipt]!) as { text: string }).text;
      r.runner.pending('send').find((command) => (command.payload as { text: string }).text === text)?.resolve();
    } else if ('interrupt' in step) {
      interrupts.push(r.db.transaction((tx) => r.sessions.interrupt(tx, sessionId)));
    } else if ('interruptReceipt' in step) {
      r.runner.pending('interrupt')[0]?.resolve();
    } else if ('answer' in step) {
      // The recorded native reply, as the session's user's answer (a permission the device allowed already stays so).
      answers += 1;
      const inputId = `22222222-2222-4222-8222-${String(answers).padStart(12, '0')}`;
      const reply = { inputId, native: step.response, message: { text: 'as recorded', origin: 'plan_review', interrupt: false }, submission: {} };
      r.db.transaction((tx) => r.sessions.answer(tx, sessionId, step.answer, reply));
    } else if ('stop' in step) {
      r.db.transaction((tx) => r.sessions.stop(tx, sessionId));
    } else if ('compact' in step) {
      r.db.transaction((tx) => r.sessions.compact(tx, sessionId));
    } else if (!('event' in step)) {
      // The results of the answers and stops (they answer at once) and of compactions, and stopped tasks: not here yet.
    } else {
      let payload = JSON.stringify(step.event.payload);
      for (const [recorded, mine] of swaps) payload = payload.replaceAll(recorded, mine);
      device.emit(sessionId, { name: step.event.name, payload: JSON.parse(payload) as Record<string, unknown> });
    }
    await r.settle();
  }
  return { sessionId, inputs, interrupts, fixture };
}

export const turnsOf = (events: SessionsEvent[]) =>
  events.flatMap((event) => (event.kind === 'turn_ended' ? [event] : []));
