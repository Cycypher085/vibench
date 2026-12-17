import { describe, expect, it } from '@vibench/test-kit';
import { claude } from '@vibench/sessions/testing';
import { entryText } from '../src/composer/batch.ts';
import { CoordinatorsError } from '../src/index.ts';
import { dies, directWorld, MIN, NAME, SETTLE, type DirectWorld } from './support/direct.ts';

const handBack = (t: DirectWorld) => t.w.coordinators.handBack(t.id, NAME, true);
const ref = (seq: number) => 'E:' + seq;

function refused(run: () => unknown) {
  try {
    run();
  } catch (error) {
    if (error instanceof CoordinatorsError) return { code: error.code, refusal: error.refusal };
    throw error;
  }
  throw new Error('not refused');
}

const header = '\n\n## Messages for you not handled yet, oldest first\n\n';
const splitInput = (text: string) => text.split(header);

describe('the user hands a Worker back to the Router (D247)', () => {
  it('between turns: sends the fixed input, ends direct talk, and wakes the Router only with the linked summary', async () => {
    const t = await directWorld();
    const user = t.sayIn('Keep the second chapter.');
    await t.reply('Understood.');
    await t.w.tick(SETTLE);
    expect(t.worker()).toMatchObject({ takeover: { talked: true }, state: { state: 'waiting_user' } });
    const attempts = t.attempts();
    const seq = handBack(t);
    expect(!!t.worker().takeover).toBe(false);
    expect(t.entry(seq)).toMatchObject({
      kind: 'system.event',
      from: 'system',
      to: 'router',
      expects: 'info',
      links: [NAME],
      content: { event: 'handed_back', worker: NAME },
      inputSession: t.session(),
    });
    await t.w.settle();
    const input = t.lastInput();
    expect(t.entry(seq).inputId).toBe(input.inputId);
    expect(t.w.sessions.input(t.session(), input.inputId)?.origin).toBe('coordinator_handback');
    expect(t.attempts()).toBe(attempts);
    await expect(entryText(t.entry(seq)) + '\n').toMatchFileSnapshot('./messages/hand-back.txt');
    await expect(input.text + '\n').toMatchFileSnapshot('./messages/hand-back-instruction.txt');

    await t.reply('We agreed on what to retain.');
    expect(t.turnEnds().at(-1)).toMatchObject({
      expects: 'reply',
      links: [NAME, ref(seq)],
      content: { reply: 'We agreed on what to retain.' },
    });
    expect(t.turnEnds().at(-2)).toMatchObject({ expects: null, links: [NAME, ref(user)] });
    expect(t.attempts()).toBe(attempts + 1);
    expect(t.w.batches(t.id).at(-1)!.text).toContain('We agreed on what to retain.');
  });

  it('during a turn: the mixed reply points to the hand back and wakes the Router', async () => {
    const t = await directWorld();
    const said = t.sent(t.sayIn('Let us talk.'));
    await t.w.settle();
    t.w.device.emitAll(t.session(), claude.taken(said));
    await t.w.settle();
    expect(t.worker()).toMatchObject({ takeover: { talked: true }, state: { state: 'working' } });
    const attempts = t.attempts();

    const seq = handBack(t);
    await t.w.settle();
    const input = t.lastInput();
    expect(input.inputId).toBe(t.sent(seq));
    expect(t.w.sessions.input(t.session(), input.inputId)?.origin).toBe('coordinator_handback');
    t.w.device.emitAll(t.session(), [
      ...claude.taken(input.inputId),
      claude.text('Here is the conclusion.'),
      claude.result({ inputs: [said, input.inputId], reply: 'Here is the conclusion.' }),
    ]);
    await t.w.settle();
    expect(t.turnEnds().at(-1)).toMatchObject({
      expects: 'reply',
      links: [NAME, ref(seq)],
      content: { userTalked: true },
    });
    expect(t.attempts()).toBe(attempts + 1);
  });

  it('without direct talk: refuses with no entry and no input', async () => {
    const t = await directWorld();
    const before = t.thread();
    const inputs = t.w.inputs(t.id, t.session());
    expect(refused(() => handBack(t))).toEqual({ code: 'not_allowed', refusal: 'nothing_to_hand_back' });
    await t.w.settle();
    expect(t.thread()).toEqual(before);
    expect(t.w.inputs(t.id, t.session())).toEqual(inputs);
  });

  it('the second click is refused immediately; the next words in the session open a new direct talk', async () => {
    const t = await directWorld();
    t.sayIn('Let us talk.');
    await t.reply('Sure.');
    const seq = handBack(t);
    expect(refused(() => handBack(t))).toEqual({ code: 'not_allowed', refusal: 'nothing_to_hand_back' });
    await t.w.settle();
    expect(t.records('handed_back').map((entry) => entry.seq)).toEqual([seq]);
    expect(t.w.inputs(t.id, t.session()).filter((input) => input.text === t.lastInput().text)).toHaveLength(1);
    await t.reply('A summary.');
    expect(t.entry(t.sayIn('One more thing.')).content).toMatchObject({ via: 'session' });
    expect(!!t.worker().takeover).toBe(true);
  });

  it('refuses a missing Worker, an archived Worker even after direct talk, and an ended Coordinator', async () => {
    const t = await directWorld();
    expect(refused(() => t.w.coordinators.handBack(t.id, 'ghost', true))).toEqual({
      code: 'not_found',
      refusal: 'worker_not_found',
    });
    t.sayIn('Let us talk.');
    await t.reply('Sure.');
    t.release();
    expect(t.w.call(t.id, 'archive_worker', { name: NAME }).ok).toBe(true);
    expect(refused(() => handBack(t))).toEqual({ code: 'not_allowed', refusal: 'nothing_to_hand_back' });
    t.w.coordinators.end(t.id);
    expect(refused(() => handBack(t))).toEqual({ code: 'not_allowed', refusal: 'coordinator_ended' });
    expect(t.records('handed_back')).toMatchObject([{ content: { summary: false } }]);
  });

  it('while an ended process has a finished turn still on its way: rolls back, leaving the talk open for retry', async () => {
    const t = await directWorld();
    const session = t.session();
    t.w.hold();
    t.sayIn('Let us talk.');
    await t.reply('Sure.');
    t.w.device.fail(session);
    await t.w.settle();
    const before = t.thread();
    const inputs = t.w.inputs(t.id, session);
    expect(refused(() => handBack(t))).toEqual({ code: 'not_allowed', refusal: 'worker_settling' });
    await t.w.settle();
    expect(t.thread()).toEqual(before);
    expect(t.w.inputs(t.id, session)).toEqual(inputs);
    expect(t.worker()).toMatchObject({ takeover: { talked: true }, replyInFlight: true, failStreak: 0 });
    await t.w.release();
    expect(t.worker().failStreak).toBe(1);
    expect(t.records('ended').at(-1)?.content.settlingRefused).toBeUndefined();
    expect(t.entry(handBack(t)).content.event).toBe('handed_back');
    expect(t.worker().failStreak).toBe(0);
  });

  it('replaces a dead session at the failure cap, clears the count, and sends the instruction after its private brief', async () => {
    const t = await directWorld({ workerFailureCap: 1 });
    t.sayIn('Keep the headings.');
    await t.reply('Which language?');
    t.sayIn('Keep them in English.');
    await t.reply('English headings, agreed.');
    const { sessionId: old, failure } = dies(t);
    await t.w.inject(old, 'recovery_failed', failure);
    expect(t.worker()).toMatchObject({ failStreak: 1, failing: true, takeover: { talked: true } });
    const seq = handBack(t);
    expect(t.worker()).toMatchObject({ failStreak: 0, failing: false, takeover: null });
    expect(t.worker().sessions.map((s) => s.endedReason)).toEqual(['dead', null]);
    expect(t.session()).not.toBe(old);
    await t.w.started(t.id, { sessionId: t.session() });
    const [first] = t.w.inputs(t.id, t.session());
    expect(t.w.sessions.input(t.session(), first!.inputId)?.origin).toBe('coordinator_brief');
    expect(t.entry(seq)).toMatchObject({ inputSession: t.session(), inputId: first!.inputId });
    const [brief, instruction, ...others] = splitInput(first!.text);
    expect(others).toEqual([]);
    for (const text of ['Keep the headings.', 'Keep them in English.', 'English headings, agreed.'])
      expect(brief).toContain(text);
    expect(brief).not.toContain(instruction!);
    await expect(instruction + '\n').toMatchFileSnapshot('./messages/hand-back-instruction.txt');
    await t.reply('The headings will stay in English.');
    expect(t.turnEnds().at(-1)).toMatchObject({ expects: 'reply', links: [NAME, ref(seq)] });
    expect(t.w.call(t.id, 'message_worker', { name: NAME, message: 'Go on.' }).ok).toBe(true);
  });

  it('uses the original instruction in the Worker’s message history after a later switch', async () => {
    const t = await directWorld({ role: 'advisor' });
    t.sayIn('First private message.');
    await t.reply('First private reply.');
    t.sayIn('Second private message.');
    await t.reply('Second private reply.');
    const seq = handBack(t);
    await t.w.settle();
    const instruction = t.lastInput().text;
    await t.reply('Summary.');
    const old = dies(t).sessionId;
    t.sayIn('One more thing.');
    expect(t.session()).not.toBe(old);
    await t.w.started(t.id, { sessionId: t.session() });
    const [brief, followup] = splitInput(t.lastInput().text);
    expect(followup).toBe('One more thing.');
    expect(brief).not.toContain(entryText(t.entry(seq)));
    const message = brief!.split(`id="${ref(seq)}"`)[1]?.split('\n')[1];
    expect(message).toBe(instruction);
    for (const text of [
      'First private message.',
      'Second private message.',
      'First private reply.',
      'Second private reply.',
    ])
      expect(brief).toContain(text);
  });

  it('rebuilds and relinks the same instruction once when the brief carrying it is lost', async () => {
    const t = await directWorld();
    t.sayIn('Let us talk.');
    await t.reply('Sure.');
    dies(t);
    const seq = handBack(t);
    const second = t.session();
    await t.w.started(t.id, { sessionId: second });
    const input = t.lastInput();
    const [, instruction] = splitInput(input.text);
    dies(t, [input.inputId], { [input.inputId]: 'failed' });
    t.w.say(t.id, '@notes And keep it short.');
    expect(t.session()).not.toBe(second);
    await t.w.started(t.id, { sessionId: t.session() });
    const first = t.lastInput();
    const [brief, carried] = splitInput(first.text);
    expect(carried?.split('\n\n---\n\n')).toEqual([instruction, '@notes And keep it short.']);
    expect(brief).not.toContain(instruction!);
    expect(t.entry(seq)).toMatchObject({ inputSession: t.session(), inputId: first.inputId });
    expect(t.w.logs.filter((log) => log.message.includes('words after a lost brief'))).toEqual([]);
    await t.reply('A short summary.');
    expect(t.turnEnds().at(-1)).toMatchObject({ expects: 'reply', links: expect.arrayContaining([ref(seq)]) });
  });

  it('counts idle time from the summary turn’s end', async () => {
    const t = await directWorld({ idleRemindMs: MIN });
    t.sayIn('Let us talk.');
    await t.reply('Sure.');
    await t.w.tick(2 * MIN);
    expect(t.records('worker_idle')).toEqual([]);
    handBack(t);
    await t.w.settle();
    await t.w.tick(2 * MIN);
    expect(t.records('worker_idle')).toEqual([]);

    const since = t.w.clock.now().toISOString();
    await t.reply('A summary.');
    await t.answer();
    await t.w.tick(MIN);
    expect(t.worker().state).toMatchObject({ state: 'idle', since });
    expect(t.records('worker_idle')).toEqual([]);
    await t.w.tick(1);
    expect(t.records('worker_idle')).toMatchObject([{ content: { worker: NAME, since } }]);
  });
});
