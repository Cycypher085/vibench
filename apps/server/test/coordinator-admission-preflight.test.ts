import { expect, it } from '@vibench/test-kit';
import { admission } from './support/coordinator-admission.ts';
import { counts, outcomes, pauseSelection, requeue } from './support/admission.ts';
import { startedBy } from './support/engine.ts';

for (const kind of ['start', 'session', 'execute', 'merge'] as const) {
  for (const entry of ['pump', 'now'] as const) {
    it(kind + ' ' + entry + ' MCP 预检中关闭只撤一次，原请求不能消费新排队', async () => {
      const w = await admission(kind, entry);
      const { b, id, admit, before, set, first, second, snapshot } = w;
      const pause = pauseSelection(b);
      const result = admit().catch(error => error);
      await pause.reached;
      try {
        await set(first, 'done');
        await set(second, 'done');
        expect(outcomes(b, id)).toEqual([{ kind, outcome: 'dropped' }]);
        await set(second, 'open');
        requeue(w);
      } finally {
        pause.resume();
      }
      const queued = snapshot();
      const answer = await startedBy(b.server, result);
      expect(snapshot()).toEqual(queued);
      expect(counts(b)).toEqual(before);
      if (entry === 'pump') expect(answer).toBe('admitted');
      else expect(answer).toMatchObject({ code: 'not_queued' });
    });
  }
}
