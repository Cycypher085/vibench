import { describe, expect, it } from '@vibench/test-kit';
import { entryText } from '../src/composer/batch.ts';
import { insertEntry } from '../src/store.ts';
import { reviewWorld, type ReviewWorld, type SubmitOptions } from './support/reviews.ts';

// The Router is told once when a file the user may have to look at was submitted and the batch that brought
// it ended without asking them (artifact-review.md, PRD point 2): what to check was written, a file the user
// commented on has a new version, or a plan or design came without a word on whether they should see it.

const question = { question: 'Which?', impact: 'It waits.', options: [{ name: 'a' }, { name: 'b' }], recommend: 'a' };
const reminders = (t: ReviewWorld) => t.records('review_reminder');

/** The Worker submits in a turn and ends it; its reply is with the Router, not answered yet. */
async function turn(t: ReviewWorld, path: string, options: SubmitOptions = {}) {
  const artifact = await t.submit(path, options);
  await t.reply('Submitted.', { inputs: [] });
  return artifact;
}

function setRole(t: ReviewWorld, role: string) {
  t.w.client.prepare('update crd_workers set role = ?').run(role);
}

describe('after the batch that brought the file', () => {
  it('what to check was written and nobody asked: told once, and nothing for a file without it', async () => {
    const t = await reviewWorld();
    await turn(t, 'plain.md');
    await t.answer();
    expect(reminders(t)).toEqual([]);
    await turn(t, 'shots.md', { for_user: '按钮的文字' });
    expect(t.router.unplayed()[0]!.text).toContain('按钮的文字');
    await t.answer();
    expect(reminders(t)).toMatchObject([
      { expects: 'act', links: ['A2-1'], content: { files: [{ id: 'A2-1', why: 'for_user' }] } },
    ]);
    // It was read, and the Router let it be.
    for (let i = 0; i < 3; i++) await t.answer();
    expect(reminders(t)).toHaveLength(1);
  });

  it('a new version of what the user commented on, but not of what they gave LGTM or shelved', async () => {
    const t = await reviewWorld();
    for (const name of ['a.md', 'b.md', 'c.md', 'd.md']) await t.submit(name);
    t.asked(['A1-1', 'A2-1', 'A3-1']);
    t.comment('A1-1');
    t.lgtm('A2-1');
    t.shelve('A3-1');
    t.comment('A4-1');
    await t.w.settle();
    await t.answer();
    for (const name of ['a.md', 'b.md', 'c.md', 'd.md']) await t.submit(name);
    await t.reply('Revised.', { inputs: [] });
    await t.answer();
    expect(reminders(t)).toMatchObject([
      {
        content: {
          files: [
            { id: 'A1-2', why: 'revised' },
            { id: 'A4-2', why: 'revised' },
          ],
        },
      },
    ]);
  });

  it('a plan or design without a word on it, while its Worker has unfinished work and no Question was asked', async () => {
    const t = await reviewWorld({ task: true });
    for (const role of ['plan', 'design', 'develop']) {
      setRole(t, role);
      await turn(t, role + '.md');
      await t.answer();
      await t.answer();
    }
    expect(reminders(t).map((e) => e.content.files)).toEqual([
      [{ id: 'A1-1', why: 'plan' }],
      [{ id: 'A2-1', why: 'plan' }],
    ]);
    setRole(t, 'plan');
    await turn(t, 'choices.md');
    expect(t.w.call(t.id, 'ask_user', { questions: [question] }).ok).toBe(true);
    await t.answer();
    expect(reminders(t)).toHaveLength(2);
    // Asking a Question does not make up for what was written for the user to check.
    await turn(t, 'choices.md', { for_user: 'order' });
    expect(t.w.call(t.id, 'ask_user', { questions: [question] }).ok).toBe(true);
    await t.answer();
    expect(reminders(t)).toHaveLength(3);
  });

  it('nothing for a file asked for in the batch, already waiting, withdrawn there or shelved', async () => {
    const t = await reviewWorld();
    const for_user = 'wording';
    await turn(t, 'a.md', { for_user });
    t.asked(['A1-1']);
    await t.answer();
    // Waiting since before: the user will see this version.
    await turn(t, 'a.md', { for_user });
    await t.answer();
    await turn(t, 'b.md', { for_user });
    t.asked(['A2-1']);
    expect(t.withdraw(['A2-1']).ok).toBe(true);
    await t.answer();
    t.shelve('A1-2');
    await turn(t, 'a.md', { for_user });
    await t.answer();
    expect(reminders(t)).toEqual([]);
  });

  it('says why for each file, and the record of the earlier rule is still read', async () => {
    const t = await reviewWorld({ task: true });
    await t.submit('old.md');
    t.comment('A1-1');
    await t.w.settle();
    await t.answer();
    setRole(t, 'plan');
    await t.submit('old.md');
    await t.submit('shots.md', { for_user: 'wording' });
    await t.submit('plan.md');
    await t.reply('Done.', { inputs: [] });
    await t.answer();
    const text = entryText(reminders(t)[0]!);
    expect(t.router.unplayed()[0]!.text).toContain(text);
    await expect(text + '\n').toMatchFileSnapshot('./messages/review-reminder.txt');
    const { w, id } = t;
    const [last] = reminders(t);
    const seq = w.db.transaction((tx) =>
      insertEntry(tx, id, {
        ...last!,
        content: { event: 'approval_reminder' },
        links: ['A1-1'],
        inBatch: undefined,
      } as never),
    );
    const read = w.call(id, 'read', { id: 'E:' + seq });
    expect(read).toMatchObject({ ok: true, text: expect.stringContaining('A1-1') });
  });
});
