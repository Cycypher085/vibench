import { expect, it } from '@vibench/test-kit';
import { claude } from '../src/testing.ts';
import { DEVICE, openSession, rig } from './support/host.ts';

it('when a single event completes every call, retain the last result in that event', async () => {
  const r = await rig();
  const id = openSession(r);
  await r.settle();
  const device = r.runner.device(DEVICE);
  device.emitAll(id, [
    claude.started(),
    claude.toolCall('a', 'Bash', { command: 'build' }),
    claude.toolCall('b', 'Bash', { command: 'test' }),
    {
      name: 'session.message',
      payload: {
        message: {
          type: 'user',
          parent_tool_use_id: null,
          message: {
            role: 'user',
            content: ['b', 'a'].map((tool_use_id) => ({ type: 'tool_result', tool_use_id, content: 'ok' })),
          },
        },
      },
    },
  ]);
  await r.settle();
  expect(r.sessions.get(id)?.activity).toBe('Bash build');
});

it('Codex polling counts as activity and completed tools reveal the newest running command', async () => {
  const r = await rig();
  const id = openSession(r, { agent: 'codex' });
  await r.settle();
  const device = r.runner.device(DEVICE);
  device.emit(id, { name: 'session.started', payload: { agentSessionId: 'main', cwd: '/tmp/work' } });
  await r.settle();
  const emit = async (method: string, params: Record<string, unknown>) => {
    device.emit(id, {
      name: 'session.message',
      payload: { message: { method, params: { threadId: 'main', ...params } } },
    });
    await r.settle();
  };
  await emit('turn/started', {});
  const item = (id: string, done = false) =>
    emit(done ? 'item/completed' : 'item/started', {
      item:
        id === 'note'
          ? { id, type: 'mcpToolCall', tool: 'add_task_note' }
          : { id, type: 'commandExecution', command: id },
    });
  await item('build');
  await item('pnpm typecheck');
  await item('note');
  await item('note', true);
  await emit('item/completed', { item: { id: 'words', type: 'agentMessage', text: 'Waiting' } });
  for (let i = 0; i < 2; i++) {
    await r.tick(300_000);
    await emit('item/commandExecution/terminalInteraction', { itemId: 'pnpm typecheck', stdin: '' });
    expect(r.sessions.get(id)).toMatchObject({
      lastOutputAt: r.clock.now().toISOString(),
      activity: 'commandExecution pnpm typecheck',
    });
  }
  await item('pnpm typecheck', true);
  expect(r.sessions.get(id)?.activity).toBe('commandExecution build');
  await item('build', true);
  expect(r.sessions.get(id)?.activity).toBe('commandExecution build');
});
