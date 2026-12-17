import { expect, it } from '@vibench/test-kit';
import { codex } from '@vibench/sessions/testing';
import { updateCoordinator } from '../src/store.ts';
import { DEFAULTS, seam } from './support/world.ts';

it('credits a Codex userMessage echo to exactly one batch attempt', async () => {
  const w = await seam();
  const id = w.create();
  // Exercise the harness independently of which agents are currently enabled for creation.
  w.db.transaction((tx) =>
    updateCoordinator(tx, id, {
      defaults: { ...DEFAULTS, router: { agent: 'codex', model: 'gpt-6.2-sol', effort: 'medium' } },
    }),
  );
  w.say(id, 'hello');
  await w.settle();
  const session = w.current(id);
  w.device.emit(session, codex.started());
  await w.settle();
  const clientId = w.inputs(id)[0]!.inputId;
  w.device.emit(session, codex.turnStarted());
  const item = {
    type: 'userMessage',
    id: 'native-id',
    clientId,
    content: [{ type: 'text', text: 'hello', text_elements: [] }],
  };
  for (const method of ['item/started', 'item/completed']) {
    const params = { threadId: 'codex-thread', turnId: 'turn-1', item };
    w.device.emit(session, { name: 'session.message', payload: { message: { method, params } } });
  }
  w.device.emitAll(session, [codex.agentMessage('done', 'final_answer'), codex.turnCompleted()]);
  await w.settle();
  expect(w.attempts(id)).toEqual([expect.objectContaining({ outcome: 'replied' })]);
  expect(w.inputs(id)).toHaveLength(1);
});
