import { describe, expect, it } from '@vibench/test-kit';
import type { SessionChange } from '../src/index.ts';
import { claude } from '../src/testing.ts';
import { DEVICE, openSession, rig, sendInput, type Rig } from './support/host.ts';

// Reading items (kb/plans/coordinator/sessions-package.md, K13): the shape of the server's listItems,
// paged by the item's integer id, each item with the turn it belongs to; item() with its detail. And
// onChange, told after each commit for the screens.

async function twoTurns(r: Rig): Promise<{ id: string; one: string; two: string }> {
  const id = openSession(r, { observeGit: false });
  await r.settle();
  const device = r.runner.device(DEVICE);
  device.emit(id, claude.started());
  const one = sendInput(r, id, 'one');
  await r.settle();
  device.emitAll(
    id,
    claude.turn({
      inputs: [r.runner.inputId(id, 'one')],
      tools: [{ id: 'tool-1', name: 'Bash', input: { command: 'ls' }, result: 'a\nb' }],
      reply: 'ONE',
    }),
  );
  const two = sendInput(r, id, 'two');
  await r.settle();
  device.emitAll(id, claude.turn({ inputs: [r.runner.inputId(id, 'two')], reply: 'TWO' }));
  await r.settle();
  return { id, one, two };
}

describe('items', () => {
  it('each item knows its turn; an input the turn that handled it', async () => {
    const r = await rig();
    const { id } = await twoTurns(r);
    expect(r.sessions.items(id).items.map((item) => [item.kind, item.turn])).toEqual([
      ['session_started', 1],
      ['user_message', 1],
      ['tool_call', 1],
      ['assistant_text', 1],
      ['turn_end', 1],
      ['user_message', 2],
      ['assistant_text', 2],
      ['turn_end', 2],
    ]);
    expect(r.sessions.currentTurn(id)).toBe(3);
  });

  it('pages by id: the newest first by default, before and after, and the turns before the page', async () => {
    const r = await rig();
    const { id } = await twoTurns(r);
    const all = r.sessions.items(id).items.map((item) => item.id as number);
    const last = r.sessions.items(id, { limit: 3 });
    expect(last).toMatchObject({ hasMore: true, turnsBefore: 1 });
    expect(last.items.map((item) => item.id)).toEqual(all.slice(-3));
    const before = r.sessions.items(id, { before: all.at(-3), limit: 2 });
    expect(before.items.map((item) => item.id)).toEqual(all.slice(-5, -3));
    expect(before.hasMore).toBe(true);
    const after = r.sessions.items(id, { after: all[1], limit: 2 });
    expect(after.items.map((item) => item.id)).toEqual(all.slice(2, 4));
    expect(r.sessions.items(id, { after: all.at(-1) })).toEqual({ items: [], hasMore: false, turnsBefore: 0 });
  });

  it('upToTurn: only the items of the turns up to it', async () => {
    const r = await rig();
    const { id } = await twoTurns(r);
    expect(r.sessions.items(id, { upToTurn: 1 }).items.map((item) => item.kind)).toEqual([
      'session_started',
      'user_message',
      'tool_call',
      'assistant_text',
      'turn_end',
    ]);
  });

  it('detail: not in lists unless asked; in item() unless told not; another session’s item is none', async () => {
    const r = await rig();
    const { id } = await twoTurns(r);
    const call = r.sessions.items(id).items.find((item) => item.kind === 'tool_call')!;
    expect(call).not.toHaveProperty('detail');
    expect(call).toMatchObject({ state: 'done' });
    expect(r.sessions.items(id, { detail: true }).items.find((item) => item.kind === 'tool_call')).toMatchObject({
      detail: { result: { text: 'a\nb' } },
    });
    expect(r.sessions.item(id, call.id as number)).toMatchObject({ detail: { result: { text: 'a\nb' } } });
    expect(r.sessions.item(id, call.id as number, { detail: false })).not.toHaveProperty('detail');
    expect(r.sessions.item('as_other', call.id as number)).toBeUndefined();
  });

  it('an input as the package keeps it: five deliveries, sent time, turn', async () => {
    const r = await rig();
    const { id, one } = await twoTurns(r);
    const entry = r.sessions.items(id).items.find((item) => item.kind === 'user_message' && item.text === 'one');
    expect(r.sessions.input(id, one)).toEqual({
      inputId: one,
      item: entry?.id,
      delivery: 'delivered',
      sentAt: expect.any(String),
      turn: 1,
      inferred: false,
      unattributed: false,
      origin: null,
    });
  });
});

describe('onChange', () => {
  it('after each commit: the created and the updated items apart; nothing for a rolled back one', async () => {
    const r = await rig();
    const changes: SessionChange[] = [];
    r.sessions.onChange((change) => changes.push(change));
    const id = openSession(r, { observeGit: false });
    await r.settle();
    r.runner.device(DEVICE).emit(id, claude.started());
    await r.settle();
    changes.length = 0;
    const input = r.sessions.input(id, sendInput(r, id, 'one'))!.item!;
    await r.settle();
    expect(changes.find((change) => change.created.includes(input))).toMatchObject({
      sessionId: id,
      owner: 'u',
      session: true,
    });
    expect(changes.some((change) => change.updated.includes(input))).toBe(true);
    changes.length = 0;
    expect(() =>
      r.db.transaction((tx) => {
        r.sessions.send(tx, id, 'never');
        throw new Error('rolled back');
      }),
    ).toThrow();
    await r.settle();
    expect(changes.flatMap((change) => change.created)).toEqual([]);
  });
});
