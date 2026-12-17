import { expect, it } from '@vibench/test-kit';
import { admission } from './support/coordinator-admission.ts';
import { launched } from './support/admission.ts';
import { startedBy } from './support/engine.ts';

for (const kind of ['start', 'session', 'execute', 'merge'] as const) {
  for (const entry of ['pump', 'now'] as const) {
    it(kind + ' ' + entry + ' MCP 占用后两种角色都只记拒绝，不影响准入', async () => {
      const { b, id, admit, before, set, first, second, snapshot } = await admission(kind, entry);
      const release = b.dispatcher.hold('attachment.stat');
      const result = admit().catch(error => error);
      await b.dispatcher.waitForCommand('attachment.stat', before.stats);
      try {
        const prior = snapshot();
        await set(first, 'done', true);
        await set(second, 'dropped', true);
        expect(snapshot()).toEqual(prior);
      } finally {
        release();
        await startedBy(b.server, result);
      }
      launched(b, id, before, kind, entry);
    });
  }
}
