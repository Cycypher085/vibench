import { expect, it } from '@vibench/test-kit';
import { admission } from './support/coordinator-admission.ts';
import { issueView } from '../src/domain/issue-views/issue.ts';
import { launched } from './support/admission.ts';
import { commandsOf, startsOnDevice } from './support/engine.ts';
import { waitFor } from './support/wait.ts';

for (const kind of ['start', 'session', 'execute', 'merge'] as const) {
  for (const entry of ['pump', 'now'] as const) {
    it(kind + ' ' + entry + ' MCP 提交后只关 Issue，执行继续', async () => {
      const { b, id, admit, before, set, first, second, service } = await admission(kind, entry);
      const result = admit();
      const { payload } = await b.dispatcher.waitForCommand('session.start', before.starts);
      try {
        // Let the replica catch up to the initial send, but withhold session.started until after both HTTP calls.
        await waitFor(() => issueView(b.db, id).run.session?.busy === true &&
          commandsOf(b.server, payload.sessionId).every(c => c.state === 'done'), 'initial send');
        expect(service['claiming'].has(id)).toBe(true);
        expect(service.isAdmitting(b.db, id)).toBe(false);
        const active = issueView(b.db, id);
        await set(first, 'dropped');
        await set(second, 'done');
        expect(issueView(b.db, id).run).toEqual(active.run);
      } finally {
        await startsOnDevice(b.server, b.dispatcher, before.starts);
        await result;
      }
      expect(issueView(b.db, id)).toMatchObject({ state: 'done', run: { status: 'running', queue: null } });
      launched(b, id, before, kind, entry);
    });
  }
}
