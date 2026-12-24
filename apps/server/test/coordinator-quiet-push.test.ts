import { OWNER } from '@vibench/coordinator';
import { asReplicaSessions, type SessionChange } from '@vibench/sessions';
import { expect, it } from '@vibench/test-kit';
import { eq } from 'drizzle-orm';
import { attachCoordinatorPush } from '../src/domain/coordinator-push.ts';
import { coordinatorProject, started } from './support/coordinator.ts';
import { startTestServer } from './support/harness.ts';

// A change of a session nobody can see pushes nothing (kb/plans/2026-12-22-server-speed.md「戊」): claude counts its
// thinking tokens every fraction of a second, and each count used to work out and push the Coordinator's whole summary.

it('pushes a change of the session or of an item, and only those', () => {
  const waiting: (() => void)[] = [];
  let tell: ((change: SessionChange) => void) | undefined;
  const none = () => {};
  attachCoordinatorPush(
    {
      coordinators: { onChange: () => none },
      sessionOwner: () => ({ coordinatorId: 'crd' }),
      updated: () => undefined,
    } as never,
    {
      onChange: (listener: (change: SessionChange) => void) => {
        tell = listener;
        return none;
      },
      item: () => undefined,
    } as never,
    { publish: none } as never,
    { warn: none } as never,
    { run: (_name: string, work: () => void) => work() } as never,
    (flush) => {
      waiting.push(flush);
      return none;
    },
  );
  const base = { sessionId: 'ses', owner: OWNER };
  for (const session of [false, true])
    for (const created of [[], [1]])
      for (const updated of [[], [2]]) {
        tell!({ ...base, session, created, updated });
        const pushes = waiting.splice(0);
        for (const flush of pushes) flush();
        expect({ session, created, updated, pushes: pushes.length }).toEqual({
          session,
          created,
          updated,
          pushes: session || created.length || updated.length ? 1 : 0,
        });
      }
});

it('a device that still sends the thinking counts: no push for one, one for what comes after it', async () => {
  const pending = new Set<() => void>();
  const flush = () => {
    for (const callback of [...pending]) {
      pending.delete(callback);
      callback();
    }
  };
  const server = await startTestServer({}, undefined, {
    coordinatorPushSchedule: (callback: () => void) => {
      pending.add(callback);
      return () => {
        pending.delete(callback);
      };
    },
  });
  const { dispatcher, host, project, user } = await coordinatorProject(server);
  const id = await host.create(project.id, user);
  await server.api.post(`/api/coordinators/${id}/messages`, { text: 'Think it over' });
  const router = (await dispatcher.waitForCommand('session.start')).payload.sessionId;
  await started(dispatcher, router);
  await dispatcher.waitForCommand('session.send');
  const opening = dispatcher.emit('event.session.message.assistant', { sessionId: router });
  await dispatcher.waitForAck(router, opening.seq);
  flush();

  const lastSeq = () =>
    server.runtime.db
      .select({ seq: asReplicaSessions.lastSeq })
      .from(asReplicaSessions)
      .where(eq(asReplicaSessions.id, router))
      .get()!.seq;
  for (const tokens of [50, 120, 260]) {
    const count = dispatcher.emitMessage(router, {
      type: 'system',
      subtype: 'thinking_tokens',
      estimated_tokens: tokens,
      estimated_tokens_delta: 50,
    });
    await dispatcher.waitForAck(router, count.seq);
    expect(lastSeq()).toBe(count.seq);
  }
  expect(pending.size).toBe(0);

  const said = dispatcher.emitMessage(router, {
    type: 'assistant',
    parent_tool_use_id: null,
    message: { model: 'claude-sonnet-5-5', content: [{ type: 'text', text: 'Thought it over.' }] },
  });
  await dispatcher.waitForAck(router, said.seq);
  expect(pending.size).toBe(1);
});
