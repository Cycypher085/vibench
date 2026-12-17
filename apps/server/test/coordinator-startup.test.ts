import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from '@vibench/test-kit';
import { loadConfig } from '../src/config.ts';
import { createRuntime, startRuntime } from '../src/runtime.ts';
import { coordinatorProject, hello, reportedHome, started } from './support/coordinator.ts';
import { memoryDatabase, SECRET, startFileTestServer } from './support/harness.ts';

it('recovers both session modules and then the Coordinator before opening a listener', async () => {
  const runtime = createRuntime(
    {
      ...loadConfig({ VIBENCH_DISPATCHER_SECRET: SECRET }),
      dbPath: ':memory:',
      relayStateDir: undefined,
    },
    { openDatabase: memoryDatabase },
  );
  const calls: string[] = [];
  vi.spyOn(runtime.issueSessions, 'recoverAfterRestart').mockImplementation(() => {
    calls.push('issue');
  });
  vi.spyOn(runtime.agentSessions.sessions, 'recoverAfterRestart').mockImplementation(() => {
    calls.push('agent');
  });
  vi.spyOn(runtime.coordinator.coordinators, 'recover').mockImplementation(() => {
    calls.push('coordinator');
  });
  vi.spyOn(runtime, 'listen').mockImplementation(async () => {
    calls.push('listen');
    return { port: 4630 };
  });
  try {
    expect(await startRuntime(runtime)).toEqual({ port: 4630 });
    expect(calls).toEqual(['issue', 'agent', 'coordinator', 'listen']);
  } finally {
    await runtime.close();
  }
});

it('reopens a file snapshot, sends the pending batch when the Dispatcher connects and records no device-wait entries', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'vibench-coordinator-test-'));
  try {
    const original = await startFileTestServer(join(dir, 'original.sqlite'), {}, undefined, {
      agentSessions: { tickMs: 0 },
    });
    const { host, coordinators, project, user } = await coordinatorProject(original);
    const id = await host.create(project.id, user);
    coordinators.say(id, 'pending across a restart');
    const snapshot = join(dir, 'restart.sqlite');
    original.runtime.db.$client.prepare('VACUUM INTO ?').run(snapshot);
    await original.close();

    const next = await startFileTestServer(snapshot, {}, undefined, { agentSessions: { tickMs: 0 } });
    const restored = next.runtime.coordinator.coordinators;
    expect(restored.thread(id).map(({ kind, content }) => ({ kind, content }))).toEqual([
      { kind: 'user.message', content: { text: 'pending across a restart' } },
    ]);
    const dispatcher = await next.connectDispatcher({
      hello: { dispatcher: { ...hello.dispatcher, vibenchHome: reportedHome } },
      prepare: (d) => d.ignore('device.check'),
    });
    const start = await dispatcher.waitForCommand('session.start');
    expect(start.payload.cwd).toBe(`${reportedHome}/coordinators/${id}/router`);
    await started(dispatcher, start.payload.sessionId);
    const input = await dispatcher.waitForCommand('session.send');
    expect(input.payload).toMatchObject({
      sessionId: start.payload.sessionId,
      text: expect.stringContaining('pending across a restart'),
    });
    expect(dispatcher.commandsNamed('session.send')).toHaveLength(1);
    expect(restored.thread(id).map(({ kind }) => kind)).toEqual(['user.message']);
    await next.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
