import { expect, it } from '@vibench/test-kit';
import fc from 'fast-check';
import { agyViewAdapter, mcpServer } from '../src/index.ts';
import { rig, openSession, DEVICE } from './support/host.ts';
import { claude } from '../src/testing.ts';

const tool = (name: string, rawInput: Record<string, unknown>) => ({
  name: 'session.message' as const,
  payload: {
    message: {
      method: 'session/update',
      params: { sessionId: 's', update: { sessionUpdate: 'tool_call', toolCallId: 'c', name, rawInput } },
    },
  },
});
it.each(['completed', 'failed'])('stores a read_file result sent on the first tool_call (%s)', async (status) => {
  const r = await rig();
  const id = openSession(r, { agent: 'agy' });
  await r.settle();
  const d = r.runner.device(DEVICE);
  d.emit(id, claude.started());
  const event = tool('read_file', { Path: '/tmp/fact-0.txt' });
  Object.assign(event.payload.message.params.update, { status, rawOutput: 'seven lamps' });
  d.emit(id, event);
  await r.settle();
  const item = r.sessions.items(id).items.find((item) => item.kind === 'tool_call')!;
  expect(r.sessions.item(id, item.id as number)).toMatchObject({
    name: 'read_file',
    state: status === 'completed' ? 'done' : 'error',
    detail: { input: { Path: '/tmp/fact-0.txt' }, result: { text: 'seven lamps' } },
  });
});

it('normalizes a direct tool from the launch snapshot on the stored timeline', async () => {
  const r = await rig();
  const id = openSession(r, { agent: 'agy', launch: { mcpServers: [{ name: 'my_server', path: '/mcp' }] } });
  await r.settle();
  const d = r.runner.device(DEVICE);
  d.emit(id, claude.started());
  d.emit(id, tool('mcp_my_server_read_status', { x: 1 }));
  await r.settle();
  const item = r.sessions.items(id).items.find((item) => item.kind === 'tool_call')!;
  const full = r.sessions.item(id, item.id as number)!;
  expect(full).toMatchObject({
    name: 'call_mcp_tool',
    summary: 'my_server read_status',
    detail: { input: { ServerName: 'my_server', ToolName: 'read_status', Arguments: { x: 1 } } },
  });
  expect(mcpServer('agy', full)).toBe('my_server');
});
it('direct and wrapped calls agree even with underscores and overlapping server names', () => {
  const word = fc.string({ unit: fc.constantFrom('a', 'b', '_'), minLength: 1, maxLength: 20 });
  fc.assert(
    fc.property(word, word, (suffix, toolName) => {
      const server = 'a_' + suffix;
      const view = (name: string, input: Record<string, unknown>) =>
        agyViewAdapter.deriveView(
          { kind: 'event', ts: '2026-12-17T00:00:00Z', seq: 1, sessionId: 'as_x', ...tool(name, input) },
          { interruptPending: false, resumed: false, mcpServers: [{ name: 'a' }, { name: server }] },
        ).items[0]!;
      const args = { ServerName: 'untrusted', value: 1 };
      const direct = view('mcp_' + server + '_' + toolName, args);
      expect(direct).toEqual(view('call_mcp_tool', { ServerName: server, ToolName: toolName, Arguments: args }));
      expect(mcpServer('agy', { ...direct.data, detail: direct.detail })).toBe(server);
    }),
    { seed: 731 },
  );
  for (const name of ['read_file', 'run_command', 'mcp_unknown_read', 'mcp_a_'])
    expect(mcpServer('agy', { name, detail: { input: { ServerName: 'fake' } } })).toBeUndefined();
});
