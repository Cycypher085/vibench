import { describe, expect, it } from '@vibench/test-kit';
import { asc, eq } from 'drizzle-orm';
import { claudeViewAdapter } from '../src/index.ts';
import { asEvents } from '../src/schema.ts';
import { claude, type NativeEvent } from '../src/testing.ts';
import { fixtureEvents, loadFixture, messageOf } from './support/fixtures.ts';
import { eventsOf, running, sent, starts, turn } from './support/flow.ts';
import { AUTO, DEVICE, rig, sendInput, type Rig } from './support/host.ts';
import { play, turnsOf } from './support/play.ts';

// The empty turn of claude's own (claude-code-behavior.md D7): told that a background task ended, claude may open
// a turn and close it at once, with nothing said and no input handled. Always so when a session comes back whose
// process had tasks running, before it takes the input it came back for. It is no turn of the session's.

const FIXTURE = loadFixture('claude-resume-lost-task');
const RECORDED = FIXTURE.steps.flatMap((step) => ('send' in step ? [step.inputId!] : []))[0]!;
const REPLY = 'The lost task is running again.';

const events: NativeEvent[] = fixtureEvents(FIXTURE).map(({ name, payload }) => ({ name, payload }) as NativeEvent);
const messages = fixtureEvents(FIXTURE).map(messageOf);
/** The recording's empty result, and where it is. */
const EMPTY_AT = messages.findIndex((message) => message.type === 'result');
const EMPTY = messages[EMPTY_AT]!;
const NOTICE_AT = messages.findIndex((message) => message.subtype === 'task_notification');

const turnEnds = (r: Rig, id: string) => r.sessions.items(id).items.filter((item) => item.kind === 'turn_end');

/** A session whose process goes with `lost` background tasks, brought back: its start is out, not answered. */
async function broughtBack(
  lost: number,
  options: { router?: string; policy?: { statusItems: true } },
): Promise<{ r: Rig; id: string }> {
  const r = await rig();
  const id = await running(r, { autoInput: AUTO, ...(options.policy ? { policy: options.policy } : {}) });
  await turn(r, id, 'one', { background: lost });
  const device = r.runner.device(DEVICE);
  if (options.router) {
    device.disconnect();
    sendInput(r, id, options.router, 'router');
    await r.settle();
  }
  device.crash();
  device.connect(r.sessions);
  await r.settle();
  expect(starts(r, id)).toHaveLength(2);
  return { r, id };
}

/** Plays the recording's events from one to another, the task's notice once for each lost task, with the input's id as given now. */
async function replay(r: Rig, id: string, lost: number, from: number, to: number): Promise<void> {
  for (const [at, event] of events.entries()) {
    if (at < from || at >= to) continue;
    const ours = sent(r, id).length > 1 ? r.runner.inputId(id, sent(r, id)[1]!) : RECORDED;
    const mine = {
      ...event,
      payload: JSON.parse(JSON.stringify(event.payload).replaceAll(RECORDED, ours)),
    } as NativeEvent;
    for (let again = 0; again < (at === NOTICE_AT ? lost : 1); again++) r.runner.device(DEVICE).emit(id, mine);
    await r.settle();
  }
}

describe('brought back with background tasks lost, as recorded', () => {
  const cases = [1, 4].flatMap((lost) => [
    { lost, by: 'the resume words', text: `go on; ${lost} background tasks were lost` },
    { lost, by: 'the router’s words', router: 'look at the logs', text: 'look at the logs' },
    {
      lost,
      by: 'the resume words, an Issue’s session',
      policy: { statusItems: true } as const,
      text: `go on; ${lost} background tasks were lost`,
    },
  ]);

  for (const { lost, by, text, ...options } of cases)
    it(`${lost} lost, by ${by}: one turn, handed over once with its reply, the input its own`, async () => {
      const { r, id } = await broughtBack(lost, options);
      await replay(r, id, lost, 0, EMPTY_AT + 1);
      expect(sent(r, id)).toEqual(['one', text]);
      // The empty turn has ended: nothing is handed over or counted, and the input is still to be handled.
      expect(eventsOf(r, 'turn_ended')).toHaveLength(1);
      expect(turnEnds(r, id)).toHaveLength(1);
      expect(r.sessions.get(id)).toMatchObject({ turnCount: 1, working: true, inTurn: false });
      const input = r.runner.inputId(id, text);
      expect(r.sessions.input(id, input)).toMatchObject({ turn: null });

      await replay(r, id, lost, EMPTY_AT + 1, events.length);
      expect(eventsOf(r, 'turn_ended')).toHaveLength(2);
      expect(eventsOf(r, 'turn_ended')[1]).toMatchObject({
        turn: 2,
        inputs: [input],
        inferred: [],
        unattributed: [],
        outcome: 'completed',
        reply: REPLY,
        hasReply: true,
      });
      expect(turnEnds(r, id)).toHaveLength(2);
      expect(r.sessions.get(id)).toMatchObject({ turnCount: 2, inTurn: false });
      await r.tick(5_000);
      expect(r.sessions.get(id)).toMatchObject({ working: false });
    });
});

describe('the empty turn with nothing to follow', () => {
  it('a task ends and claude has nothing to say: the session is quiet, and settles once', async () => {
    const r = await rig();
    const id = await running(r);
    await turn(r, id, 'one', { background: 1 });
    expect(r.sessions.get(id)).toMatchObject({ working: true });
    r.runner.device(DEVICE).emitAll(id, [claude.background(0), claude.emptyResult()]);
    await r.settle();
    await r.tick(5_000);
    expect(r.sessions.get(id)).toMatchObject({ working: false, inTurn: false, turnCount: 1 });
    expect(eventsOf(r, 'turn_ended')).toHaveLength(1);
    expect(eventsOf(r, 'settled')).toHaveLength(1);
    // The raw event is kept.
    const stored = r.db.select().from(asEvents).where(eq(asEvents.sessionId, id)).orderBy(asc(asEvents.seq)).all();
    expect(stored.at(-1)!.payload).toMatchObject({ message: { type: 'result', num_turns: 0 } });
  });
});

describe('what stays a turn', () => {
  const endOf = (message: Record<string, unknown>, interruptPending = false) => {
    const event = {
      kind: 'event',
      name: 'session.message',
      sessionId: 's',
      seq: 1,
      ts: '2026-12-22T00:00:00.000Z',
      payload: { message },
    } as const;
    const view = claudeViewAdapter.deriveView(event, { interruptPending, resumed: true });
    expect(view.turnActive).toBe(false);
    return view.items.map(({ data }) => (data.kind === 'turn_end' ? data.outcome : data.kind));
  };

  it('the recorded empty result is none', () => {
    expect(EMPTY).toMatchObject({ num_turns: 0, result: '', origin: { kind: 'task-notification' } });
    expect(endOf(EMPTY)).toEqual([]);
  });

  const { origin: _, ...unattributed } = EMPTY;
  const others: [string, Record<string, unknown>, string][] = [
    ['it lists an input (/compact, /clear)', { ...EMPTY, user_message_uuids: ['input'] }, 'completed'],
    ['it is not said to be claude’s own', unattributed, 'completed'],
    ['the model was asked, and said nothing at the end', { ...EMPTY, num_turns: 2 }, 'completed'],
    ['it has a reply', { ...EMPTY, result: 'done' }, 'completed'],
    ['it failed', { ...EMPTY, is_error: true }, 'error'],
    ['it hit the usage limit', { ...EMPTY, is_error: true, api_error: 'usage_limit_reached' }, 'usage_limit'],
    ['it was interrupted', { ...EMPTY, subtype: 'error_during_execution', is_error: true }, 'interrupted'],
  ];
  for (const [why, message, outcome] of others)
    it(`the same result, but ${why}`, () => {
      expect(endOf(message, outcome === 'interrupted')).toEqual([outcome]);
    });

  it('a manual compaction, as recorded: num_turns is 0, and its turn ends', async () => {
    const r = await rig();
    await play(r, 'claude-compact');
    expect(turnsOf(r.taken).map((end) => [end.turn, end.outcome, end.compact])).toEqual([
      [1, 'completed', false],
      [2, 'completed', true],
    ]);
  });

  it('the turn claude opens for a task that ended, as recorded: handed over with its reply', async () => {
    const r = await rig();
    await play(r, 'claude-background');
    expect(turnsOf(r.taken).map((end) => [end.turn, end.inputs.length, end.reply])).toEqual([
      [1, 1, 'STARTED'],
      [2, 0, 'Background task finished (BG-DONE).'],
    ]);
  });
});
