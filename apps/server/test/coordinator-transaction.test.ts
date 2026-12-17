import { expect, it, onTestFinished } from '@vibench/test-kit';
import { coordinatorProject, started } from './support/coordinator.ts';
import { startTestServer } from './support/harness.ts';

it('publishes a Coordinator with a live Router only when the host commits the stop', async () => {
  const pending = new Set<() => void>();
  function flush() {
    for (const callback of [...pending]) {
      pending.delete(callback);
      callback();
    }
  }
  const server = await startTestServer({}, undefined, {
    coordinatorPushSchedule: (callback: () => void) => {
      pending.add(callback);
      return () => {
        pending.delete(callback);
      };
    },
  });
  const { dispatcher, coordinators, host, project, user } = await coordinatorProject(server);
  const id = await host.create(project.id, user);
  coordinators.say(id, 'start');
  const router = (await dispatcher.waitForCommand('session.start')).payload.sessionId;
  await started(dispatcher, router);
  await dispatcher.waitForCommand('session.send');
  flush();
  const updates: string[] = [];
  onTestFinished(
    server.runtime.bus.subscribe((event) => {
      if (event.type === 'coordinator.updated') updates.push(event.summary.id);
    }),
  );

  function end(commit: boolean) {
    const effects: (() => void)[] = [];
    server.runtime.db.transaction((tx) => {
      coordinators.end(id, undefined, { tx, afterCommit: (fn) => effects.push(fn) });
      if (!commit) throw new Error('rollback');
    });
    for (const effect of effects) effect();
  }
  expect(() => end(false)).toThrow('rollback');
  await Promise.resolve();
  flush();
  expect(updates).toEqual([]);
  end(true);
  await Promise.resolve();
  flush();
  expect(updates).toEqual([id]);
  expect((await dispatcher.waitForCommand('session.stop')).payload.sessionId).toBe(router);

  // Replacing the interrupted Router also stops the old session. Drain the committed end first.
  flush();
  updates.length = 0;
  expect(() =>
    server.runtime.db.transaction((tx) => {
      coordinators.reopen(id, { tx, afterCommit: () => {} });
      throw new Error('rollback');
    }),
  ).toThrow('rollback');
  await Promise.resolve();
  flush();
  expect(updates).toEqual([]);
});
