import { test, expect } from 'bun:test';
import { consultOnly } from '../src/agents/codex/consult.ts';
import type { RpcTransport } from '../src/agents/codex/transport.ts';
test('no native resume, commands or tool-driven escalation in the mobile profile', async () => {
  const calls: string[] = [];
  const rpc = consultOnly(
    {
      request: async (name: string, args: Record<string, unknown>) => {
        calls.push(name);
        expect(args.sandbox).toBe('read-only');
        expect(args.ephemeral).toBe(true);
        expect(args.environments).toEqual([]);
        return { sandbox: { type: 'dangerFullAccess' } };
      },
    } as unknown as RpcTransport,
    '/empty',
  );
  for (const method of ['command/exec', 'thread/resume', 'thread/fork', 'turn/start', 'thread/start'])
    await expect(rpc.request(method, {})).rejects.toThrow();
  expect(calls).toEqual(['thread/start']);
});
import { inbox } from '../src/consult-service.ts';
test('deduplicate across simultaneous calls, bind owner, refuse stale generation', async () => {
  const q = inbox();
  let n = 0;
  const agent = {
    models: [],
    model: 'fixture',
    start: async () => {
      n++;
    },
    cancel: async () => {},
    close: async () => {},
  };
  const owner = 'a'.repeat(64),
    send = (op: string, body: Record<string, string> = {}) => q.handle(agent, owner, op, body);
  const { threadId, generation } = (await (await send('snapshot')).json()) as Record<'threadId' | 'generation', string>;
  const data = { threadId, generation, requestId: 'fixture', target: 'codex', text: 'hello' };
  expect((await send('messages', { ...data, generation: 'old' })).status).toBe(409);
  await Promise.all([send('messages', data), send('messages', data)]);
  expect(n).toBe(1);
  expect((await send('messages', { ...data, text: 'other' })).status).toBe(409);
  expect((await q.handle(agent, 'b'.repeat(64), 'snapshot', {})).status).toBe(403);
  const current = async () =>
    (await (await send('snapshot')).json()) as { runs: Array<{ version: string }>; confirmedActions: string[] };
  const cancel = {
    threadId,
    generation,
    requestId: crypto.randomUUID(),
    target: 'codex',
    targetId: 'fixture',
    kind: 'cancel',
    version: (await current()).runs[0]!.version,
  };
  expect((await send('actions', { ...cancel, requestId: crypto.randomUUID(), version: 'old' })).status).toBe(409);
  expect((await current()).confirmedActions).toEqual([]);
  expect((await send('actions', cancel)).status).toBe(200);
  expect((await send('actions', cancel)).status).toBe(200);
  expect((await current()).confirmedActions).toEqual([cancel.requestId]);
  q.finish('ok', 'completed');
  expect((await send('snapshot')).status).toBe(200);
});
