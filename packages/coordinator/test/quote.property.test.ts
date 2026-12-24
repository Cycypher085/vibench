import { expect, it } from '@vibench/test-kit';
import { dies, directWorld, NAME } from './support/direct.ts';
import { FakeDeviceFiles, FakeFiles } from './support/files.ts';
import { fc, runs } from './support/property.ts';

// Whatever the user or a Worker wrote reaches the Worker as written when its entry is quoted, wherever the
// quote is: in the input that carries it, in the brief of the session after, and in the message composed again
// when that brief is lost too.

const piece = fc.constantFrom(
  '登录页',
  '，。？！：「」',
  ' ',
  '\n',
  '\n\n',
  '\t',
  '\r\n',
  '\u2028',
  '\u2029',
  '😀',
  '{{task}}',
  '$&',
  '```',
  'User (E:1): ',
  '</quote>',
  '![[no-such.png]]',
);
const words = fc
  .array(fc.oneof(piece, fc.string({ unit: 'grapheme', maxLength: 6 })), { minLength: 1, maxLength: 8 })
  .map((parts) => parts.join(''))
  // A reply without any words is no reply, and the user cannot say nothing.
  .filter((text) => text.trim() !== '');

// Many rounds in one world, which costs far more than a round; every round is held to the same rule.
const rounds = fc.array(fc.record({ message: words, answer: words, note: words, reply: words }), {
  minLength: 6,
  maxLength: 6,
});

const question = {
  question: '哪个？',
  impact: '等。',
  options: [{ name: '甲' }, { name: '乙' }],
  recommend: '甲',
};

it('passes on the user’s words, an answer and a reply exactly, now and after its session is replaced', async () => {
  await fc.assert(
    fc.asyncProperty(rounds, async (said) => {
      const files = new FakeFiles();
      const t = await directWorld({ deviceFiles: new FakeDeviceFiles(), files });
      const { w, id } = t;
      /** What a Worker must read, whole and in one piece, of each round. */
      const quotes: string[][] = [];
      const whole = (text: string, of: string[]) => {
        for (const part of of) expect(text).toContain(part);
      };
      for (const [i, { message, answer, note, reply }] of said.entries()) {
        const asked = w.coordinators.say(id, `${message}![[a.md]]${message}`, {
          attachments: [files.keep(id, 'a.md', 'bytes')],
        });
        await w.settle();
        expect(w.call(id, 'ask_user', { questions: [question] }).ok).toBe(true);
        const { askedEntry } = w.coordinators.question(id, i + 1)!;
        w.coordinators.answerGroup(id, askedEntry, [{ n: i + 1, text: answer }], 'alice', note);
        const answered = t.thread().findLast((e) => e.kind === 'user.answer')!;
        await t.reply(reply);
        const replied = t.turnEnds().at(-1)!;
        expect(answered.content).toMatchObject({ note });
        expect(replied.content).toMatchObject({ reply });

        const quote = [asked, answered.seq, replied.seq].map((seq) => `E:${seq}`);
        expect(w.call(id, 'message_worker', { name: NAME, message: '', quote }).ok).toBe(true);
        await w.settle();
        const { text } = t.lastInput();
        const path = /\[File: [^\]]+\/a\.md\]/.exec(text.slice(text.indexOf(message) + message.length))![0];
        quotes.push([
          `User (${quote[0]}): ${message}${path}${message}`,
          answer,
          note,
          `Worker ${NAME} (${quote[2]}): ${reply}`,
        ]);
        whole(text, quotes[i]!);
      }

      // Two sessions lost one after the other: the message goes on after the brief, then is composed again.
      const sent = t.thread().findLast((e) => e.kind === 'router.call' && e.content.tool === 'message_worker')!.seq;
      for (let lost = 0; lost < 2; lost++) {
        const input = t.sent(sent);
        const { sessionId, failure } = dies(t, [input], { [input]: 'failed' });
        await w.inject(sessionId, 'recovery_failed', failure);
        await w.started(id, { sessionId: t.session() });
        whole(t.lastInput().text, quotes.flat());
      }
    }),
    // A world per attempt is too slow to shrink with: the first failure says which words were changed.
    { numRuns: runs(1), endOnFailure: true },
  );
});
