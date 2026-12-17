import { describe, expect, it } from '@vibench/test-kit';
import { codex, fail } from '../src/testing.ts';
import { DEVICE, openSession, type Rig, rig } from './support/host.ts';
import { answer, reply, request, requestOf } from './support/requests.ts';

// An answer that goes as a message after the interrupt it asked for (决定 28 D5, review rl-p6-rev8 B4): it goes only
// once its own interrupt succeeded. Refused, it does not go and the question can be answered again; the turn ending
// first, or a second interrupt, does not let it go early; the rule holds across a restart of the package.

async function asking(r: Rig): Promise<string> {
  const id = openSession(r, {
    agent: 'codex',
    launch: { requests: 'ask', retryStart: true },
    policy: { statusItems: true },
  });
  const device = r.runner.device(DEVICE);
  await r.settle();
  device.emit(id, codex.started());
  device.emit(id, codex.turnStarted());
  device.emit(
    id,
    request('q', 'item/tool/requestUserInput', {
      isBlocking: true,
      questions: [{ id: 'q', question: '选哪个？', isOther: true, options: [] }],
    }),
  );
  await r.settle();
  return id;
}

function answerInterrupting(r: Rig, id: string): void {
  answer(
    r,
    id,
    'q',
    reply(null, {
      message: { text: '整体回答', origin: 'question_answer', interrupt: true },
      submission: { answers: [], comment: '整体回答' },
    }),
  );
}

describe('an answer that interrupts first waits for its own interrupt', () => {
  for (const race of ['the turn ends first', 'a second interrupt comes first']) {
    it(`refused: it never goes and the question waits again (${race})`, async () => {
      const r = await rig();
      try {
        const id = await asking(r);
        r.runner.hold('interrupt');
        answerInterrupting(r, id);
        await r.settle();
        const [first] = r.runner.pending('interrupt');
        expect(first).toBeDefined();
        if (race === 'the turn ends first') r.runner.device(DEVICE).emit(id, codex.turnCompleted());
        else r.db.transaction((tx) => r.sessions.interrupt(tx, id));
        await r.settle();
        const beforeReceipt = r.runner.of('send').length;
        first!.resolve(fail('invalid_command', 'interrupt rejected'));
        await r.settle();
        expect({ beforeReceipt, after: r.runner.of('send').length, state: requestOf(r, id, 'q').state }).toEqual({
          beforeReceipt: 0,
          after: 0,
          state: 'pending',
        });
      } finally {
        r.sessions.close();
        r.client.close();
      }
    });

    it(`succeeded: it goes after the receipt, not before (${race})`, async () => {
      const r = await rig();
      try {
        const id = await asking(r);
        r.runner.hold('interrupt');
        answerInterrupting(r, id);
        await r.settle();
        const [first] = r.runner.pending('interrupt');
        if (race === 'the turn ends first') r.runner.device(DEVICE).emit(id, codex.turnCompleted());
        else r.db.transaction((tx) => r.sessions.interrupt(tx, id));
        await r.settle();
        expect(r.runner.of('send')).toHaveLength(0);
        first!.resolve();
        await r.settle();
        expect(r.runner.of('send').map((command) => (command.payload as { text: string }).text)).toEqual(['整体回答']);
      } finally {
        r.sessions.close();
        r.client.close();
      }
    });
  }

  it('across a restart with the turn over and no receipt: it does not go, the question waits again', async () => {
    const r = await rig();
    try {
      const id = await asking(r);
      r.runner.hold('interrupt');
      answerInterrupting(r, id);
      await r.settle();
      r.runner.device(DEVICE).emit(id, codex.turnCompleted());
      await r.settle();
      r.restart();
      await r.settle();
      expect(r.runner.of('send')).toHaveLength(0);
      expect(requestOf(r, id, 'q').state).toBe('pending');
    } finally {
      r.sessions.close();
      r.client.close();
    }
  });

  it('across a restart with the turn still on: the interrupt goes again and its refusal keeps the answer back', async () => {
    const r = await rig();
    try {
      const id = await asking(r);
      r.runner.hold('interrupt');
      answerInterrupting(r, id);
      await r.settle();
      r.restart();
      await r.settle();
      expect(r.runner.of('send')).toHaveLength(0);
      const again = r.runner.pending('interrupt').at(-1)!;
      again.resolve(fail('invalid_command', 'interrupt rejected'));
      await r.settle();
      expect(r.runner.of('send')).toHaveLength(0);
      expect(requestOf(r, id, 'q').state).toBe('pending');
    } finally {
      r.sessions.close();
      r.client.close();
    }
  });
});
