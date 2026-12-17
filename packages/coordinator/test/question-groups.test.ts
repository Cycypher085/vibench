import { describe, expect, it } from '@vibench/test-kit';
import { fc } from './support/property.ts';
import { scripted } from './support/world.ts';

const question = (n: number) => ({
  question: `Question ${n}?`,
  impact: 'The implementation waits.',
  options: [
    { name: 'a', description: 'First route' },
    { name: 'b', description: 'Second route' },
  ],
  recommend: 'a',
});

async function start() {
  const world = await scripted();
  const id = world.create();
  world.say(id, 'Start');
  await world.settle();
  const caller = world.router.unplayed()[0]!;
  const call = (tool: string, input: unknown) => world.coordinators.callTool(caller, tool, input);
  return { world, id, call };
}

async function firstGroup() {
  const { world, id, call } = await start();
  expect(call('ask_user', { questions: [question(1), question(2), question(3)] })).toMatchObject({
    ok: true,
    text: 'Q1, Q2, Q3',
  });
  const askedEntry = world.coordinators.questions(id)[0]!.askedEntry;
  return { world, id, call, askedEntry };
}

describe('a group of Coordinator Questions', () => {
  it('uses one Thread entry and one notice, and gives the next group different IDs', async () => {
    const { world, id, call, askedEntry } = await firstGroup();
    expect(world.coordinators.questions(id).map((row) => [row.n, row.askedEntry])).toEqual([
      [1, askedEntry],
      [2, askedEntry],
      [3, askedEntry],
    ]);
    expect(world.coordinators.entry(id, askedEntry)?.links).toEqual(['Q1', 'Q2', 'Q3']);
    const intent = world.client.prepare('select ref, payload from crd_notices').all();
    expect(intent).toHaveLength(1);
    expect(intent[0]).toMatchObject({ ref: 'Q1', payload: expect.stringContaining('"count":3') });
    expect(call('ask_user', { questions: [question(4)] })).toMatchObject({ ok: true, text: 'Q4' });
    expect(world.coordinators.questions(id)[3]!.askedEntry).not.toBe(askedEntry);
  });

  it('refuses the whole group when one question is invalid', async () => {
    const { world, id, call } = await start();
    expect(call('ask_user', { questions: [question(1), { ...question(2), recommend: 'unknown' }] }).ok).toBe(false);
    expect(world.coordinators.questions(id)).toEqual([]);
    expect(world.client.prepare('select ref from crd_notices').all()).toEqual([]);
    expect(call('ask_user', { questions: [question(1)] })).toMatchObject({ ok: true, text: 'Q1' });
  });

  it('reviews every submitted item before closing any question', async () => {
    const { world, id, call, askedEntry } = await firstGroup();
    expect(call('ask_user', { questions: [question(4)] }).ok).toBe(true);
    for (const wrong of [
      [
        { n: 1, text: 'good' },
        { n: 4, text: 'other group' },
      ],
      [
        { n: 1, text: 'good' },
        { n: 1, text: 'duplicate' },
      ],
      [
        { n: 1, text: 'good' },
        { n: 2, text: '  \r\n' },
      ],
      [
        { n: 1, text: 'good' },
        { n: 2, option: 'absent' },
      ],
    ]) {
      expect(() => world.coordinators.answerGroup(id, askedEntry, wrong, 'alice')).toThrow(
        expect.objectContaining({ code: 'invalid_answer' }),
      );
      expect(world.coordinators.questions(id).map((item) => item.status)).toEqual(['open', 'open', 'open', 'open']);
    }
    expect(world.thread(id).filter((entry) => entry.kind === 'user.answer')).toEqual([]);
  });

  it('does not include a cancelled item, keeps the original text, sends once, and rejects a replay', async () => {
    const { world, id, call, askedEntry } = await firstGroup();
    expect(call('cancel_question', { id: 'Q2', reason: 'Handled elsewhere' }).ok).toBe(true);
    const text = '  原文第一行\n原文第二行\n  ';
    const input = [
      { n: 1, option: 'b', text },
      { n: 2, option: 'stale option' },
    ];
    const entry = world.coordinators.answerGroup(id, askedEntry, input, 'alice');
    expect(world.coordinators.entry(id, entry)).toMatchObject({
      kind: 'user.answer',
      links: ['Q1', 'Q3'],
      content: {
        answers: [
          { n: 1, option: 'b', text },
          { n: 3, skipped: true },
        ],
      },
    });
    expect(world.coordinators.questions(id).map((item) => item.status)).toEqual(['answered', 'cancelled', 'skipped']);
    expect(() => world.coordinators.answerGroup(id, askedEntry, input, 'alice')).toThrow(
      expect.objectContaining({ code: 'question_not_open' }),
    );
    expect(world.thread(id).filter((item) => item.kind === 'user.answer')).toHaveLength(1);
    world.router.play();
    await world.settle();
    expect(world.router.unplayed()).toHaveLength(1);
    expect(world.router.unplayed()[0]!.text).toContain(`Q1\nOption: b\n${text}\n\nQ3\n(No answer provided)`);
  });

  it('marks exactly the open unanswered subset as skipped for every answer selection', async () => {
    const world = await scripted();
    const arbitrary = fc.record({
      strings: fc.array(
        fc.string().map((value) => `  前 ${value}\n后  `),
        { minLength: 1, maxLength: 4 },
      ),
      mask: fc.integer({ min: 0, max: 15 }),
    });
    await fc.assert(
      fc.asyncProperty(arbitrary, async ({ strings, mask }) => {
        const id = world.create();
        world.say(id, 'Start');
        await world.settle();
        const caller = world.router.unplayed().find((turn) => turn.coordinatorId === id)!;
        expect(
          world.coordinators.callTool(caller, 'ask_user', { questions: strings.map((_, i) => question(i + 1)) }).ok,
        ).toBe(true);
        const rows = world.coordinators.questions(id);
        const input = rows.flatMap(({ n }, i) => (mask & (1 << i) ? [{ n, text: strings[i]! }] : []));
        const entry = world.coordinators.answerGroup(id, rows[0]!.askedEntry, input, 'alice');
        expect(world.coordinators.entry(id, entry)?.links).toEqual(rows.map(({ n }) => `Q${n}`));
        for (const row of world.coordinators.questions(id)) {
          const chosen = input.find(({ n }) => n === row.n);
          expect({ status: row.status, answer: row.answer }).toEqual(
            chosen ? { status: 'answered', answer: { text: chosen.text } } : { status: 'skipped', answer: null },
          );
        }
      }),
    );
  });
});
