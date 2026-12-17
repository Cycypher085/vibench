import { describe, expect, it } from '@vibench/test-kit';
import { type Submission, answersById, checkSubmission } from '../src/domain/question-answer.ts';
import { readQuestions } from '@vibench/sessions/claude';
import { composeDecision } from '../src/agents/claude/questions.ts';
import { composeReply } from '@vibench/prompts';
import { AppError } from '../src/errors.ts';
import { chatAboutThis, livePlanQuestion, multiSelectQuestion } from './support/questions.ts';

// How an answer reaches claude is described in kb/notes/2026-09-29-ask-user-question-answer-format.md.
// The words (one answer, the rejection with the comment) are tested in packages/prompts
// (test/answers.test.ts); here, the questions the server reads, the decision it makes and its checks.

function decide(input: Record<string, unknown>, submission: Submission) {
  const questions = readQuestions(input);
  if (!questions) throw new Error('the fixture is not a question');
  const answers = answersById(submission);
  checkSubmission(questions, answers);
  return composeDecision(input, questions, answers);
}

function problemOf(input: Record<string, unknown>, submission: Submission): string {
  try {
    decide(input, submission);
  } catch (error) {
    if (error instanceof AppError && error.status === 400 && error.code === 'invalid_request') return error.message;
    throw error;
  }
  throw new Error('the submission was accepted');
}

describe('读出题目', () => {
  it('真实的提问：4 题，都是单选，选项的 label 按原来的顺序', () => {
    const questions = readQuestions(livePlanQuestion().input);

    expect(questions?.map((question) => question.multiSelect)).toEqual([false, false, false, false]);
    expect(questions?.[2]).toMatchObject({
      question:
        '默认的列有哪些？（标准叫法：Backlog / To Do / In Progress / In Review，用 “In Review” 代替 “Reviewing”。）',
      multiSelect: false,
      labels: ['再加一列 Done（推荐）', 'Done 和 Canceled 都加', '只要你列的 4 列'],
    });
  });

  it.each<[string, Record<string, unknown>]>([
    ['没有 questions', { plan: '# Plan' }],
    ['questions 不是数组', { questions: 'x' }],
    ['questions 是空的', { questions: [] }],
    ['题目没有原文', { questions: [{ options: [{ label: 'a' }, { label: 'b' }] }] }],
    ['选项没有 label', { questions: [{ question: 'q', options: [{ description: 'a' }] }] }],
    ['带 kind 的扩展题型', { questions: [{ question: 'q', kind: 'text' }] }],
    [
      '两题的原文相同',
      {
        questions: [
          { question: 'q', options: [{ label: 'a' }, { label: 'b' }] },
          { question: 'q', options: [{ label: 'c' }, { label: 'd' }] },
        ],
      },
    ],
  ])('形状不认识时读不出来：%s', (_name, input) => {
    expect(readQuestions(input)).toBeUndefined();
  });
});

describe('没写整体想法：同意这次提问，answers 里只放答了的题', () => {
  it('只答一部分：updatedInput 与原输入逐字段相同，只多了 answers', () => {
    const { input } = livePlanQuestion();
    const before = JSON.stringify(input);

    const decision = decide(input, {
      answers: [
        { question: 2, labels: ['只要你列的 4 列'] },
        { question: 0, labels: ['先只做映射（推荐）'] },
      ],
    });

    if (decision.behavior !== 'allow') throw new Error('expected allow');
    const { answers, ...rest } = decision.updatedInput;
    expect(JSON.stringify(rest)).toBe(before);
    expect(JSON.stringify(input)).toBe(before);
    expect(answers).toEqual({
      [input.questions[0]!.question]: '先只做映射（推荐）',
      [input.questions[2]!.question]: '只要你列的 4 列',
    });
    expect(decision).toEqual({ behavior: 'allow', updatedInput: { ...input, answers } });
  });
});

describe('写了整体想法：驳回这次提问，理由里是整体想法和各题的回答', () => {
  const comment = '  \n第三题先不定。\n我想先看到前两个做出来的样子。\n\t';

  function chosenAnswers() {
    const { chosen } = chatAboutThis();
    return Object.entries(chosen).map(([index, label]) => ({ question: Number(index), labels: [label] }));
  }

  it('驳回，理由是拒绝工具的原话、整体想法原文和每一题的回答', () => {
    const { input } = chatAboutThis();
    const submission = { answers: chosenAnswers(), comment };

    const decision = decide(input, submission);

    // Every question, the unanswered ones too (the package says so for them).
    const message = composeReply({ kind: 'answers', agent: 'claude', detached: false, questions: readQuestions(input)!, answers: { ...answersById(submission), comment } });
    expect(decision).toEqual({ behavior: 'deny', message });
    if (decision.behavior !== 'deny') throw new Error('expected deny');
    expect(decision.message).toContain(comment);
  });
});

describe('检查用户提交的内容', () => {
  const live = () => livePlanQuestion().input;
  const multi = () => multiSelectQuestion().input;

  it.each<[string, Submission, string]>([
    ['下标越界', { answers: [{ question: 4, labels: ['不允许（推荐）'] }] }, 'answers[0].question'],
    [
      '同一题出现两次',
      {
        answers: [
          { question: 1, labels: ['不允许（推荐）'] },
          { question: 1, labels: ['允许，并结束会话'] },
        ],
      },
      'answers[1].question',
    ],
    ['label 不是这一题的选项', { answers: [{ question: 1, labels: ['先只做映射（推荐）'] }] }, 'answers[0].labels[0]'],
    ['单选题选了两项', { answers: [{ question: 1, labels: ['不允许（推荐）', '允许，并结束会话'] }] }, 'answers[0]'],
    [
      '单选题既选了选项又自己输入',
      { answers: [{ question: 1, labels: ['不允许（推荐）'], custom: '看情况' }] },
      'answers[0]',
    ],
    ['这一题什么都没答', { answers: [{ question: 1, labels: [] }] }, 'answers[0]'],
    ['自己输入的只有空白', { answers: [{ question: 1, labels: [], custom: ' \n\t　' }] }, 'answers[0].custom'],
    ['整体想法只有空白', { answers: [{ question: 1, labels: ['不允许（推荐）'] }], comment: ' \n ' }, 'comment'],
    ['一题都没答，也没写整体想法', { answers: [] }, 'answers'],
    ['自己输入的超过 8192 个字符', { answers: [{ question: 1, labels: [], custom: 'x'.repeat(8193) }] }, 'answers[0]'],
    ['整体想法超过 8192 个字符', { answers: [], comment: 'x'.repeat(8193) }, 'comment'],
  ])('%s：拒绝，并指出是哪一处', (_name, submission, path) => {
    expect(problemOf(live(), submission)).toContain(`→ at ${path}`);
  });

  it('多选题同一个选项出现两次：拒绝', () => {
    const problem = problemOf(multi(), { answers: [{ question: 0, labels: ['邮箱验证码', '邮箱验证码'] }] });

    expect(problem).toContain('→ at answers[0].labels[1]');
  });

  it('每一处都在上限之内，合计超过 32768 个字符：拒绝', () => {
    const custom = 'x'.repeat(8192);
    const answers = [0, 1, 2, 3].map((question) => ({ question, labels: [], custom }));

    expect(() => decide(live(), { answers })).not.toThrow();
    expect(problemOf(live(), { answers, comment: 'y' })).toContain('32768');
  });

  it('正好 8192 个字符可以通过', () => {
    const custom = 'x'.repeat(8192);

    expect(() => decide(live(), { answers: [{ question: 1, labels: [], custom }], comment: custom })).not.toThrow();
  });

  it('多选题的长度按连接之后的算，包括给 label 加上的引号', () => {
    const custom = 'x'.repeat(8192 - '用户名和密码, "Passkey, 指纹或面容", '.length);
    const labels = ['用户名和密码', 'Passkey, 指纹或面容'];

    expect(() => decide(multi(), { answers: [{ question: 0, labels, custom }] })).not.toThrow();
    expect(problemOf(multi(), { answers: [{ question: 0, labels, custom: `${custom}x` }] })).toContain(
      '→ at answers[0]',
    );
  });

  it('几处不对时一起指出', () => {
    const problem = problemOf(live(), {
      answers: [
        { question: 9, labels: [] },
        { question: 1, labels: ['没有这个选项'] },
      ],
    });

    expect(problem).toContain('→ at answers[0].question');
    expect(problem).toContain('→ at answers[1].labels[0]');
  });
});
