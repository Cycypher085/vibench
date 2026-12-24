import fc from 'fast-check';
import { describe, expect, it } from '@vibench/test-kit';
import { eq } from 'drizzle-orm';
import { asItems } from '../src/schema.ts';
import { claude, fail } from '../src/testing.ts';
import { DEVICE, inputItem, openSession, rig, sendInput } from './support/host.ts';
import { answer, ask, askSession, cancelled, ofKind, reply, request, requestOf, toolError } from './support/requests.ts';

import { requireNoCompetingInput } from '../src/requests.ts';
import type { RequestData } from '../src/items.ts';

/** A session that asks, whose question req-q waits detached: its process went away. */
async function detachedQuestion(r: Awaited<ReturnType<typeof rig>>, requestIds = ['req-q']) {
  const id = await askSession(r);
  for (const requestId of requestIds) ask(r, id, requestId);
  await r.settle();
  r.runner.device(DEVICE).emit(id, claude.ended('lost'));
  await r.settle();
  for (const requestId of requestIds)
    expect(requestOf(r, id, requestId)).toMatchObject({ state: 'pending', detached: true });
  return id;
}

/** The session is started again, its input delivered. */
async function backAndDelivered(r: Awaited<ReturnType<typeof rig>>, id: string) {
  r.runner.device(DEVICE).emit(id, claude.started());
  await r.settle();
}

async function detachedPermission(r: Awaited<ReturnType<typeof rig>>) {
  const id = await askSession(r);
  r.runner.next('answer', { ok: false, error: { code: 'agent_error', message: 'no' } });
  r.runner.device(DEVICE).emit(id, request('req-q', 'Write', { file_path: '/tmp/work/a' }, 'tu_w'));
  await r.settle();
  r.runner.device(DEVICE).emit(id, claude.ended('lost'));
  await r.settle();
  expect(requestOf(r, id, 'req-q')).toMatchObject({ detached: true, request: { kind: 'permission' } });
  return id;
}

describe('a later input and the permissions waiting detached', () => {
  it('an input of the user’s goes on past them: it notes them; delivered, each is cancelled as continued without a question event', async () => {
    const r = await rig();
    const id = await detachedPermission(r);
    const input = sendInput(r, id, 'never mind, do this');
    expect(inputItem(r, id, input)).toMatchObject({ continuation: { requestIds: ['req-q'], resuming: true } });
    await r.settle();
    await backAndDelivered(r, id);
    expect(inputItem(r, id, input)).toMatchObject({ delivery: 'delivered' });
    expect(requestOf(r, id, 'req-q')).toMatchObject({ state: 'cancelled', closedReason: 'continued' });
    expect(ofKind(r.taken, 'request_closed')).toEqual([]);
  });

  it('an answer to one question does not go on past the other; a plan sent back neither', async () => {
    const r = await rig();
    const id = await detachedQuestion(r, ['req-a', 'req-b']);
    const given = reply(null);
    answer(r, id, 'req-a', given);
    await r.settle();
    expect(inputItem(r, id, given.inputId)?.continuation).toBeUndefined();
    await backAndDelivered(r, id);
    expect(requestOf(r, id, 'req-a')).toMatchObject({ state: 'answered' });
    expect(requestOf(r, id, 'req-b')).toMatchObject({ state: 'pending', detached: true });
    const review = sendInput(r, id, 'change step 2', 'plan_review');
    await r.settle();
    expect(inputItem(r, id, review)).toMatchObject({ delivery: 'delivered' });
    expect(inputItem(r, id, review)?.continuation).toBeUndefined();
    expect(requestOf(r, id, 'req-b')).toMatchObject({ state: 'pending', detached: true });
  });

  it('a detached plan stays: only permissions go', async () => {
    const r = await rig();
    const id = await askSession(r);
    r.runner.device(DEVICE).emit(id, request('req-p', 'ExitPlanMode', { plan: 'p' }, 'tu_p'));
    await r.settle();
    r.runner.device(DEVICE).emit(id, claude.ended('lost'));
    await r.settle();
    sendInput(r, id, 'go on');
    await r.settle();
    await backAndDelivered(r, id);
    expect(requestOf(r, id, 'req-p')).toMatchObject({ state: 'pending', detached: true });
  });

  it('a resumed session at work on that input: gone past before its delivery is confirmed', async () => {
    const r = await rig();
    const id = await detachedPermission(r);
    r.runner.hold('send');
    const input = sendInput(r, id, 'go on');
    await backAndDelivered(r, id);
    expect(inputItem(r, id, input)).toMatchObject({ delivery: 'pending' });
    r.runner.device(DEVICE).emit(id, claude.text('on it'));
    await r.settle();
    expect(inputItem(r, id, input)).toMatchObject({ delivery: 'pending' });
    expect(requestOf(r, id, 'req-q')).toMatchObject({ state: 'cancelled', closedReason: 'continued' });
  });

  it('an input that failed goes on past nothing', async () => {
    const r = await rig();
    const id = await detachedPermission(r);
    r.runner.next('send', { ok: false, error: { code: 'agent_error', message: 'no' } });
    sendInput(r, id, 'go on');
    await r.settle();
    await backAndDelivered(r, id);
    expect(requestOf(r, id, 'req-q')).toMatchObject({ state: 'pending', detached: true });
  });

  it('while that input is on its way, the continuation guard still covers a permission', async () => {
    const r = await rig();
    const id = await detachedPermission(r);
    r.runner.hold('send');
    sendInput(r, id, 'go on');
    await backAndDelivered(r, id);
    expect(() =>
      r.db.transaction((tx) => requireNoCompetingInput(tx, id, requestOf(r, id, 'req-q') as unknown as RequestData)),
    ).toThrow(expect.objectContaining({ code: 'request_delivery_unresolved' }));
  });

  it('after the device restarted, what the history shows is done then', async () => {
    const r = await rig();
    const id = await detachedPermission(r);
    r.runner.hold('send');
    const input = sendInput(r, id, 'go on');
    await backAndDelivered(r, id);
    // Delivered as the device went down, before the rule ran (as an older device's history may be).
    const item = r.sessions.input(id, input)!.item!;
    const row = r.db.select().from(asItems).where(eq(asItems.id, item)).get()!;
    r.db
      .update(asItems)
      .set({ delivery: 'delivered', data: { ...row.data, delivery: 'delivered' } as typeof row.data })
      .where(eq(asItems.id, item))
      .run();
    expect(requestOf(r, id, 'req-q')).toMatchObject({ state: 'pending' });
    r.restart();
    await r.settle();
    expect(requestOf(r, id, 'req-q')).toMatchObject({ state: 'cancelled', closedReason: 'continued' });
  });

  it('a session that declines its requests notes nothing on its inputs', async () => {
    const r = await rig();
    const id = openSession(r);
    await r.settle();
    const input = sendInput(r, id, 'hello');
    expect(inputItem(r, id, input)?.continuation).toBeUndefined();
  });
});

const deny = { behavior: 'deny', message: 'cancel' };
type Host = Awaited<ReturnType<typeof rig>>;
function cancel(r: Host, id: string, given = reply(deny), requestId = 'req-q') {
  return r.db.transaction((tx) => r.sessions.cancelRequest(tx, id, requestId, given));
}

it('accepts a late answer while a different message is on its way and protects it from replacement', async () => {
  const r = await rig();
  const id = await detachedQuestion(r);
  r.runner.hold('send');
  sendInput(r, id, 'other');
  await r.settle();
  await backAndDelivered(r, id);
  answer(r, id, 'req-q', reply(null));
  ask(r, id, 'new');
  await r.settle();
  expect(requestOf(r, id, 'req-q')).toMatchObject({ state: 'pending', answerDelivery: 'pending' });
  expect(() => cancel(r, id)).toThrow(expect.objectContaining({ code: 'request_delivery_unresolved' }));
});

it('only supersedes detached questions, reporting their changed rows', async () => {
  const r = await rig();
  const id = await detachedQuestion(r);
  sendInput(r, id, 'resume');
  await r.settle();
  await backAndDelivered(r, id);
  const old = requestOf(r, id, 'req-q');
  const updated: number[] = [];
  r.sessions.onChange((c) => updated.push(...c.updated));
  ask(r, id, 'new');
  ask(r, id, 'later');
  await r.settle();
  expect(requestOf(r, id, 'req-q')).toMatchObject({ state: 'cancelled', closedReason: 'superseded' });
  expect(updated).toContain(old.id);
  expect(requestOf(r, id, 'new').state).toBe('pending');
});

it('records a detached cancellation once without waking or sending', async () => {
  const r = await rig();
  const id = await detachedQuestion(r);
  const intent = reply(null);
  cancel(r, id, intent);
  cancel(r, id, intent);
  await r.settle();
  expect(r.runner.of('start')).toHaveLength(1);
  expect(r.runner.of('send')).toEqual([]);
  expect(r.runner.of('answer')).toEqual([]);
  expect(ofKind(r.taken, 'request_closed')).toEqual([expect.objectContaining({ reason: 'user', input: null })]);
});

it.each(['early', 'late', 'lost'])('native cancellation, tool result %s', async (order) => {
  const r = await rig();
  const id = await askSession(r);
  ask(r, id, 'req-q');
  await r.settle();
  expect(() => cancel(r, id, reply(null))).toThrow();
  r.runner.hold('answer');
  const intent = reply(deny);
  cancel(r, id, intent);
  cancel(r, id, intent);
  await r.settle();
  expect(r.runner.of('answer').map((c) => c.payload)).toEqual([{ sessionId: id, requestId: 'req-q', response: deny }]);
  const emit = () => r.runner.device(DEVICE).emit(id, toolError('tu_req-q'));
  if (order === 'early') emit();
  if (order === 'lost') r.runner.device(DEVICE).emit(id, claude.ended('lost'));
  await r.settle();
  if (order !== 'lost')
    expect(requestOf(r, id, 'req-q')).toMatchObject({ state: 'pending', answerDelivery: 'pending' });
  r.runner.pending('answer')[0]!.resolve();
  await r.settle();
  if (order === 'late') emit();
  await r.settle();
  expect(requestOf(r, id, 'req-q')).toMatchObject({ state: 'cancelled', closedReason: 'user' });
  expect(requestOf(r, id, 'req-q').answerDelivery).toBeUndefined();
  expect(ofKind(r.taken, 'request_closed')).toEqual([
    expect.objectContaining({ reason: 'user', input: order === 'lost' ? null : intent.inputId }),
  ]);
  if (order !== 'lost')
    expect(r.sessions.items(id).items.find((i) => i.kind === 'tool_call')).toMatchObject({ state: 'done' });
});

it.each(['before', 'after'])('tool result %s the cancellation timeout confirms native delivery', async order => {
  const r = await rig();
  const id = await askSession(r);
  ask(r, id, 'req-q');
  await r.settle();
  r.runner.hold('answer');
  const intent = reply(deny);
  cancel(r, id, intent);
  await r.settle();
  const emit = () => r.runner.device(DEVICE).emit(id, toolError('tu_req-q'));
  if (order === 'before') emit();
  await r.settle();
  r.runner.pending('answer')[0]!.resolve(fail('command_timeout'));
  await r.settle();
  if (order === 'after') {
    expect(requestOf(r, id, 'req-q').answerDelivery).toBe('unknown');
    emit();
    await r.settle();
  }
  expect(requestOf(r, id, 'req-q')).toMatchObject({ state: 'cancelled', closedReason: 'user' });
  expect(requestOf(r, id, 'req-q').detached).toBeUndefined();
  expect(ofKind(r.taken, 'request_closed')).toEqual([expect.objectContaining({ reason: 'user', input: intent.inputId })]);
});

it('a turn end alone does not prove native cancellation while the process is alive', async () => {
  const r = await rig();
  const id = await askSession(r);
  ask(r, id, 'req-q');
  await r.settle();
  r.runner.hold('answer');
  const intent = reply(deny);
  cancel(r, id, intent);
  await r.settle();
  r.runner.device(DEVICE).emit(id, claude.result({ reply: 'done' }));
  await r.settle();
  r.runner.pending('answer')[0]!.resolve(fail('command_timeout'));
  await r.settle();
  expect(requestOf(r, id, 'req-q')).toMatchObject({ state: 'pending', answerDelivery: 'unknown' });
  expect(ofKind(r.taken, 'request_closed')).toEqual([]);
  r.runner.device(DEVICE).emit(id, toolError('tu_req-q'));
  await r.settle();
  expect(ofKind(r.taken, 'request_closed')).toEqual([expect.objectContaining({ reason: 'user', input: intent.inputId })]);
});

it.each(['interrupted', 'withdrawn', 'request_not_found'])('the agent takes back the callback first (%s)', async reason => {
  const r = await rig();
  const id = await askSession(r);
  ask(r, id, 'req-q');
  await r.settle();
  r.runner.hold('answer');
  cancel(r, id);
  await r.settle();
  if (reason !== 'request_not_found') r.runner.device(DEVICE).emit(id, cancelled('req-q', reason));
  await r.settle();
  r.runner.pending('answer')[0]!.resolve(fail('request_not_found'));
  await r.settle();
  expect(ofKind(r.taken, 'request_closed')).toEqual([expect.objectContaining({ reason: 'agent', input: null })]);
  const item = requestOf(r, id, 'req-q');
  expect(item.state).toBe('cancelled');
  expect(item.closedReason).toBeUndefined();
  expect(item.detached).toBeUndefined();
  expect(item.answerDelivery).toBeUndefined();
});

it('an unknown answer cannot be cancelled or superseded', async () => {
  const r = await rig();
  const id = await detachedQuestion(r);
  r.runner.next('send', { ok: false, error: { code: 'command_timeout', message: 'lost' } });
  answer(r, id, 'req-q', reply(null));
  await r.settle();
  await backAndDelivered(r, id);
  ask(r, id, 'again');
  await r.settle();
  expect(requestOf(r, id, 'req-q')).toMatchObject({ state: 'pending', answerDelivery: 'unknown' });
  expect(() => cancel(r, id)).toThrow(expect.objectContaining({ code: 'request_delivery_unresolved' }));
});

it('for every continuation origin only detached permissions expire on delivery', async () => {
  await fc.assert(fc.asyncProperty(fc.constantFrom('user', 'auto_resume', 'usage_limit_auto', 'background_timeout'), async origin => {
    const r = await rig();
    const id = await askSession(r);
    ask(r, id, 'question');
    r.runner.next('answer', { ok: false, error: { code: 'agent_error', message: 'no' } });
    r.runner.device(DEVICE).emit(id, request('permission', 'Write', { file_path: '/tmp/work/a' }, 'tu_w'));
    await r.settle();
    r.runner.device(DEVICE).emit(id, claude.ended('lost'));
    await r.settle();
    const input = sendInput(r, id, 'go', origin);
    await r.settle();
    await backAndDelivered(r, id);
    expect(inputItem(r, id, input)).toMatchObject({ delivery: 'delivered', continuation: { requestIds: ['permission'] } });
    expect(requestOf(r, id, 'question')).toMatchObject({ state: 'pending', detached: true });
    expect(requestOf(r, id, 'permission')).toMatchObject({ state: 'cancelled', closedReason: 'continued' });
  }), { seed: 1214, numRuns: 12 });
});

// Three draws a test: all 24 in one went past its five seconds on a busy machine.
it.each([0, 3, 6, 9, 12, 15, 18, 21])('from draw %i: only answer, cancel, withdrawal, stop or replacement close a released question', async from => {
  // One released blocking Claude question at a time. Each round ends with a fresh one, then
  // releases it too. This exercises chains of replacements as well as explicit closures.
  const round = fc.record({
    inputs: fc.array(fc.constantFrom('user', 'auto_resume', 'usage_limit_auto', 'background_timeout'), { maxLength: 3 }),
    action: fc.constantFrom('ask', 'answer', 'cancel', 'withdraw'),
  });
  await fc.assert(
    fc.asyncProperty(fc.array(round, { minLength: 2, maxLength: 5 }), async rounds => {
      const r = await rig();
      const id = await detachedQuestion(r);
      const device = r.runner.device(DEVICE);
      let q = 'req-q';
      const waiting = () => r.sessions.items(id).items.filter(item =>
        item.kind === 'request' && item.state === 'pending' && item.detached &&
        item.answerDelivery !== 'pending' && item.answerDelivery !== 'unknown',
      );
      for (const [index, { inputs, action }] of rounds.entries()) {
        let running = false;
        for (const origin of inputs) {
          sendInput(r, id, 'Continue.', origin);
          await r.settle();
          if (!running) await backAndDelivered(r, id);
          running = true;
          expect(waiting()).toMatchObject([{ requestId: q }]);
        }
        if (action === 'cancel') cancel(r, id, reply(null), q);
        if (action === 'answer') answer(r, id, q, reply(null));
        await r.settle();
        if (!running) {
          if (action !== 'answer') {
            sendInput(r, id, 'resume');
            await r.settle();
          }
          await backAndDelivered(r, id);
        }
        if (action === 'withdraw') device.emit(id, cancelled(q, 'withdrawn'));
        await r.settle();
        expect(requestOf(r, id, q).state).toBe(action === 'ask' ? 'pending' : action === 'answer' ? 'answered' : 'cancelled');

        const next = `req-${index}`;
        ask(r, id, next);
        await r.settle();
        expect(requestOf(r, id, next).state).toBe('pending');
        device.emit(id, claude.ended('lost'));
        await r.settle();
        expect(waiting()).toMatchObject([{ requestId: next }]);
        if (action === 'ask') expect(requestOf(r, id, q).closedReason).toBe('superseded');
        q = next;
      }
      r.db.transaction(tx => r.sessions.stop(tx, id));
      await r.settle();
      expect(requestOf(r, id, q).state).toBe('cancelled');
      expect(waiting()).toHaveLength(0);
    }),
    // A path of one number starts at that draw of the seed's.
    { seed: 1214, numRuns: 3, path: String(from) },
  );
});
