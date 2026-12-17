import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from '@vibench/test-kit';
import { type AskedQuestion, answerText } from '../src/blocks/answers.ts';
import { CLAUDE_DETACHED_ANSWER_INTRO, composeDetachedAnswer, questionRejection } from '../src/blocks/claude-replies.ts';
import { CODEX_DETACHED_ANSWER_INTRO, codexAnswerMessage } from '../src/blocks/codex-replies.ts';

// 回答提问时 Agent 收到的文字（kb/notes/2026-09-29-ask-user-question-answer-format.md）：一题的答案，
// 以及写了整体想法时每一题和它的答案。终端里 "Chat about this" 的录音是 Claude Code 自己的输出，是外部
// 依据；Server 的测试也用它。答案是同意还是驳回、发给谁，在 Server 的适配层。

interface QuestionFixture {
  input: { questions: Array<{ question: string; multiSelect?: boolean; options: Array<{ label: string }> }> };
}
interface ChatAboutThisFixture extends QuestionFixture {
  /** What the user selected in the terminal, by index of the question. */
  chosen: Record<string, string>;
  /** What claude received, word for word. */
  toolResult: { is_error: boolean; content: string };
}

const FIXTURES = join(import.meta.dirname, '../../../apps/server/test/fixtures');
const load = <T>(name: string) => JSON.parse(readFileSync(join(FIXTURES, `${name}.json`), 'utf8')) as T;
/** The user's experiment in the terminal: 3 questions, two answered, then "Chat about this". */
const chatAboutThis = () => load<ChatAboutThisFixture>('chat-about-this');
/** Written by hand: the first question is multi select, the second is not. */
const multiSelect = () => load<QuestionFixture>('handwritten-multi-select-question');

/** The questions of an input, numbered the way the server numbers Claude's. */
function asked({ input }: QuestionFixture): AskedQuestion[] {
  return input.questions.map((question, index) => ({
    id: String(index),
    question: question.question,
    multiSelect: question.multiSelect === true,
    labels: question.options.map((option) => option.label),
  }));
}

describe('一题的答案', () => {
  const [several, single] = asked(multiSelect()) as [AskedQuestion, AskedQuestion];

  it('单选题是选中的 label，或自己输入的原文，首尾空白和换行都在', () => {
    expect(answerText(single, { labels: ['30 天'] })).toBe('30 天');
    expect(answerText(single, { labels: [], custom: '  先拖回 To Do，\n会话不动。\n\t' })).toBe('  先拖回 To Do，\n会话不动。\n\t');
  });

  it('多选题是一个字符串：选中的 label 按选项的顺序，用 ", " 连接', () => {
    expect(answerText(several, { labels: ['邮箱验证码', '用户名和密码'] })).toBe('用户名和密码, 邮箱验证码');
  });

  it('多选题里带 ", " 或引号的 label 写成 JSON 字符串，和终端一样；自己输入的放最后，仍是原文', () => {
    const custom = ' 还要能用 "GitHub", 或者 GitLab 登录\n';
    expect(answerText(several, { labels: ['Passkey, 指纹或面容', '用户名和密码'], custom })).toBe(
      `用户名和密码, "Passkey, 指纹或面容", ${custom}`,
    );
  });

  it('多选题只选了一项、只有自己输入的', () => {
    expect(answerText(several, { labels: ['邮箱验证码'] })).toBe('邮箱验证码');
    expect(answerText(several, { labels: [], custom: ' 都不要 ' })).toBe(' 都不要 ');
  });

  it('单选题的 label 带 ", " 或引号时不加引号：它就是答案的全部', () => {
    const question = { id: '0', question: '用哪个？', multiSelect: false, labels: ['A, 然后 "B"', 'C'] };
    expect(answerText(question, { labels: ['A, 然后 "B"'] })).toBe('A, 然后 "B"');
  });
});

describe('写了整体想法：拒绝工具的原话、整体想法原文、每一题的回答', () => {
  const comment = '  \n第三题先不定。\n我想先看到前两个做出来的样子。\n\t';

  function chosen() {
    return Object.entries(chatAboutThis().chosen).map(([index, label]) => ({ question: index, labels: [label] }));
  }

  it('符合模板', () => {
    const questions = asked(chatAboutThis());
    expect(questionRejection(questions, { answers: chosen(), comment }, comment)).toBe(
      [
        "The user doesn't want to proceed with this tool use. The tool use was rejected (eg. if it was a file edit, the new_string was NOT written to the file). To tell you how to proceed, the user said:",
        comment,
        '',
        'Questions asked:',
        '- "列表里收藏按钮很小（手机上约 20×20 像素），点卡片本来就会打开菜谱。列表里点收藏按钮要怎样？"',
        '  Answer: 收藏，同时留在列表 (Recommended)',
        '- "收藏的动效要做成什么样？"',
        '  Answer: 几种动效轮着来',
        '- "动效还没放完时又点了一次，怎么办？"',
        '  (No answer provided)',
      ].join('\n'),
    );
  });

  it('Questions asked: 之后的每一行，与终端里 Chat about this 时 claude 收到的逐字相同', () => {
    const fixture = chatAboutThis();
    const recorded = fixture.toolResult.content.split('Questions asked:\n')[1]!.split('\n\nNote:')[0]!;
    const message = questionRejection(asked(fixture), { answers: chosen(), comment }, comment);
    expect(recorded.split('\n')).toHaveLength(6);
    expect(message.split('Questions asked:\n')[1]).toBe(recorded);
  });

  it('开头与终端拒绝工具时的原话逐字相同；终端模板里的另外两段不出现', () => {
    const fixture = chatAboutThis();
    const message = questionRejection(asked(fixture), { answers: chosen(), comment }, comment);
    expect(message.split('\n')[0]).toBe(fixture.toolResult.content.split('\n')[0]);
    expect(message).not.toContain('The user wants to clarify');
    expect(message).not.toContain('Note:');
  });

  it('只写了整体想法：每一题都列出来，都是没有回答', () => {
    const questions = asked(chatAboutThis());
    const message = questionRejection(questions, { answers: [], comment: '这几个问题都问偏了' }, '这几个问题都问偏了');
    expect(message.split('\n').slice(1)).toEqual([
      '这几个问题都问偏了',
      '',
      'Questions asked:',
      ...questions.flatMap((question) => [`- "${question.question}"`, '  (No answer provided)']),
    ]);
  });

  it('自己输入的答案是原文；多选题的答案与同意时发给 claude 的是同一个字符串', () => {
    const questions = asked(multiSelect());
    const answers = [
      { question: '1', labels: [], custom: ' 一年，\n除非换了设备 ' },
      { question: '0', labels: ['Passkey, 指纹或面容', '用户名和密码'], custom: '还有 "GitHub"' },
    ];
    expect(questionRejection(questions, { answers }, '先说说为什么要改登录').split('\n').slice(3)).toEqual([
      'Questions asked:',
      '- "这次要支持哪些登录方式？"',
      '  Answer: 用户名和密码, "Passkey, 指纹或面容", 还有 "GitHub"',
      '- "登录状态保持多久？"',
      '  Answer:  一年，',
      '除非换了设备 ',
    ]);
  });
});

describe('Agent 已经不在等的提问：一条普通消息', () => {
  const questions = asked(chatAboutThis());
  const answers = [{ question: '1', labels: ['几种动效轮着来'] }];
  const list = ['Questions asked:', `- "${questions[0]!.question}"`, '  (No answer provided)', `- "${questions[1]!.question}"`, '  Answer: 几种动效轮着来', `- "${questions[2]!.question}"`, '  (No answer provided)'];

  it('Claude：开头一句说明，然后是整体想法（有的话）和同样格式的列表', () => {
    expect(composeDetachedAnswer(questions, { answers, comment: ' 想法 ' })).toBe([CLAUDE_DETACHED_ANSWER_INTRO, ' 想法 ', '', ...list].join('\n'));
    expect(composeDetachedAnswer(questions, { answers })).toBe([CLAUDE_DETACHED_ANSWER_INTRO, '', ...list].join('\n'));
  });

  it('Codex：列表的写法与 Claude 相同，开头的说明另有一句', () => {
    expect(codexAnswerMessage(questions, { answers, comment: ' 想法 ' })).toBe([' 想法 ', '', ...list].join('\n'));
    expect(codexAnswerMessage(questions, { answers })).toBe(['', ...list].join('\n'));
    expect(CODEX_DETACHED_ANSWER_INTRO).not.toBe(CLAUDE_DETACHED_ANSWER_INTRO);
  });
});
