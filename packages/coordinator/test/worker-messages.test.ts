import { expect, it } from '@vibench/test-kit';
import { currentSession } from '../src/workers/sessions.ts';
import { seam } from './support/world.ts';

for (const busy of [false, true]) {
  for (const failure of [null, busy ? 'input_unknown' : 'input_failed'])
    it('queues a peer input, busy=' + busy + ', failure=' + failure, async () => {
      const w = await seam();
      const id = w.create();
      w.say(id, 'go');
      await w.settle();
      await w.started(id);
      for (const name of ['alice', 'bob']) {
        expect(w.call(id, 'open_worker', { name, message: 'inspect' }).ok).toBe(true);
      }
      await w.turn(id);
      const [alice, bob] = ['alice', 'bob'].map((name) => currentSession(w.db, id, name)!.sessionId) as [
        string,
        string,
      ];
      await w.started(id, { sessionId: alice });
      await w.started(id, { sessionId: bob });
      if (!busy) {
        await w.turn(id, { sessionId: bob });
        await w.turn(id);
      }
      const count = w.batches(id).length;
      const spans = () => w.coordinators.workReport(id)!.workers.find((x) => x.name === 'bob')!.spans;
      const prior = spans().length;
      w.clock.advance(10);
      const before = w.thread(id).length;
      const send = (name: string, extra = {}) =>
        w.call(id, 'message_worker', { name, message: '  shared  ', ...extra }, alice);
      for (const result of [send('alice'), send('missing'), send('bob', { task: 'T1' })]) expect(result.ok).toBe(false);
      expect(w.thread(id)).toHaveLength(before);
      expect(send('bob')).toMatchObject({ ok: true });
      await w.settle();
      const entry = w.thread(id)[before]!;
      expect(entry).toMatchObject({
        kind: 'worker.message',
        from: 'alice',
        to: 'bob',
        expects: 'info',
        links: ['alice', 'bob'],
        inputSession: bob,
      });
      expect(spans()).toHaveLength(prior + (busy ? 0 : 1));
      if (!busy) expect(spans().at(-1)!.from).toBe(entry.at);
      const input = w.inputs(id, bob).at(-1)!;
      expect(w.sessions.input(bob, input.inputId)?.origin).toBe('coordinator_worker');
      expect(input).toMatchObject({
        text: expect.stringMatching(/^Message from Worker alice.*\n  shared  $/),
      });
      expect(w.batches(id)).toHaveLength(count);
      if (failure) {
        await w.inject(bob, failure, { input: input.inputId, at: entry.at, error: { message: 'failed' } });
        const event = w.thread(id).find((row) => row.content.event === failure)!;
        expect(event).toMatchObject({ expects: 'act', content: { from: 'alice' } });
        expect(event.links).toContain('E:' + entry.seq);
        expect(w.batches(id)[count]!.text).toContain('The message from alice');
        return;
      }
      if (!busy) await w.started(id, { sessionId: bob });
      await w.turn(id, { sessionId: bob, reply: 'done' });
      expect(w.batches(id)[count]!.text).toContain('to="bob"');
      expect(w.batches(id)[count]!.text).not.toContain('Sent mid-turn');
      expect(w.thread(id).at(-1)!.links).toContain('E:' + entry.seq);
      expect(spans().at(-1)!.to).toBe(w.thread(id).at(-1)!.at);
    });
}
for (const notify_router of [false, true]) {
  for (const worker_messages of [false, true]) {
    it('gates both Worker tools independently ' + JSON.stringify({ notify_router, worker_messages }), async () => {
      const w = await seam();
      const id = w.create({ features: { notify_router, worker_messages } });
      w.say(id, 'go');
      await w.settle();
      await w.started(id);
      expect(w.call(id, 'open_worker', { name: 'alice', message: 'inspect' }).ok).toBe(true);
      await w.turn(id);
      const sessionId = currentSession(w.db, id, 'alice')!.sessionId;
      await w.started(id, { sessionId });
      const tools = w.coordinators.toolsFor({ coordinatorId: id, sessionId });
      const notification = tools.find((t) => t.name === 'notify_router');
      expect(!!notification).toBe(notify_router);
      if (notification) expect(notification.description.includes('another Worker yourself')).toBe(worker_messages);
      expect(tools.some((t) => t.name === 'message_worker')).toBe(worker_messages);
      const result = w.call(id, 'message_worker', { name: 'alice', message: 'inspect' }, sessionId);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.reason.includes('yourself')).toBe(worker_messages);
      expect(w.inputs(id, sessionId)[0]!.text).not.toContain('notify_router');
    });
  }
}
