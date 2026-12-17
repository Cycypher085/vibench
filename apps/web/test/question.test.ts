import { readQuestions, fixtureRequest } from '../src/storybook/agent-fixtures.ts';
import { describe, expect, it } from 'vitest';
import type { RequestItem } from '../src/lib/api/types.ts';
import {
  type AnswerDraft,
  answerInput,
  cardView,
  checkAnswer,
  emptyDraft,
  firstOpenTab,
  movesOn,
  type Question,
  questionProgress,
  reviewDraft,
  submissionDraft,
  submitLabel,
  toggleCustom,
  toggleOption,
  writeComment,
  writeCustom,
} from '../src/lib/question.ts';
import live from '../src/storybook/data/live-plan-mode-question.json';
import multi from '../src/storybook/data/multi-select-question.handwritten.json';

// The question card (kb/plans/2026-09-29-question-card.md): what the web reads from claude's
// question, what it sends as the answer, and when it can be sent. The web only reports what the
// user chose and wrote; the server turns that into what claude receives.
//
// `live` is a real question from a plan mode session: 4 questions, all single choice. Real data
// has no multiple choice question, so `multi` is written by hand.

const questions = readQuestions(live.input)!;
const multiQuestions = readQuestions(multi.input)!;

/** Spaces, line breaks, tabs, a no-break space and an ideographic space, alone and mixed. */
const BLANKS = [' ', '\n', '\t', ' \n\t \n', ' ', '　'];

function request(fields: Partial<RequestItem> = {}): RequestItem {
  return {
    id: 7,
    sessionId: 'ses_1',
    seq: 7,
    createdAt: '2026-09-29T10:00:00.000Z',
    updatedAt: '2026-09-29T10:00:00.000Z',
    kind: 'request',
    requestId: 'req_7',
    toolName: 'AskUserQuestion',
    toolUseId: 'toolu_6',
    state: 'pending',
    request: fixtureRequest(fields.toolName ?? 'AskUserQuestion', fields.input ?? live.input),
    input: live.input,
    ...fields,
  };
}

/** Applies the steps in order, as the user taps and types. */
function fill(of: Question[], ...steps: Array<(draft: AnswerDraft) => AnswerDraft>): AnswerDraft {
  return steps.reduce((draft, step) => step(draft), emptyDraft(of));
}

const pick = (of: Question[], index: number, option: number) => (draft: AnswerDraft) =>
  toggleOption(draft, of, index, of[index]!.options[option]!.label);
const own = (of: Question[], index: number, text?: string) => (draft: AnswerDraft) => {
  const opened = toggleCustom(draft, of, index);
  return text === undefined ? opened : writeCustom(opened, index, text);
};
const comment = (text: string) => (draft: AnswerDraft) => writeComment(draft, text);

describe('从请求的 input 读出题目', () => {
  it('真实的提问：4 题都读出来，题目、header、选项的 label 和说明与原文逐字相同', () => {
    expect(questions).toHaveLength(4);
    expect(questions.map((question) => question.header)).toEqual(['Review 触发', '往回拖', '默认列', '开发方式']);
    expect(questions.map((question) => question.options.length)).toEqual([2, 3, 3, 3]);
    expect(questions.every((question) => !question.multiSelect)).toBe(true);
    for (const [index, question] of questions.entries()) {
      const raw = live.input.questions[index]!;
      expect(question.question).toBe(raw.question);
      expect(question.options).toEqual(raw.options);
    }
  });

  it('可多选的题读成 multiSelect', () => {
    expect(multiQuestions.map((question) => question.multiSelect)).toEqual([true, false]);
  });

  it('没有 header、没有 multiSelect、选项没有说明，也读得出来，按单选处理', () => {
    const read = readQuestions({ questions: [{ question: '用哪个？', options: [{ label: 'A' }, { label: 'B' }] }] });
    expect(read).toMatchObject([
      { question: '用哪个？', header: undefined, multiSelect: false, options: [{ label: 'A' }, { label: 'B' }] },
    ]);
  });

  it('选项的 preview 这类不显示的字段不影响读取', () => {
    const read = readQuestions({
      questions: [{ question: '用哪个？', options: [{ label: 'A', preview: '<b>A</b>' }, { label: 'B' }] }],
      metadata: { source: 'plan' },
    });
    expect(read?.[0]?.options).toEqual([{ label: 'A' }, { label: 'B' }]);
  });

  const option = { label: 'A' };
  const unknownShapes: Array<[string, Record<string, unknown>]> = [
    ['没有 questions', {}],
    ['questions 不是数组', { questions: '用哪个？' }],
    ['一题都没有', { questions: [] }],
    ['题目不是对象', { questions: ['用哪个？'] }],
    ['题目没有问题原文', { questions: [{ header: '选择', options: [option] }] }],
    ['问题原文是空的', { questions: [{ question: '', options: [option] }] }],
    ['没有选项', { questions: [{ question: '用哪个？' }] }],
    ['选项是空的', { questions: [{ question: '用哪个？', options: [] }] }],
    ['选项没有 label', { questions: [{ question: '用哪个？', options: [{ description: '说明' }] }] }],
    ['选项的 label 不是文字', { questions: [{ question: '用哪个？', options: [{ label: 1 }] }] }],
    ['选项的说明不是文字', { questions: [{ question: '用哪个？', options: [{ label: 'A', description: 1 }] }] }],
    ['header 不是文字', { questions: [{ question: '用哪个？', header: 1, options: [option] }] }],
    ['multiSelect 不是布尔值', { questions: [{ question: '用哪个？', multiSelect: 'yes', options: [option] }] }],
    ['带 kind 的扩展题型', { questions: [{ question: '叫什么名字？', kind: 'text', options: [option] }] }],
    // The answers reach claude keyed by the question's text, and an option by its label.
    [
      '两题的问题原文相同',
      {
        questions: [
          { question: '用哪个？', options: [option] },
          { question: '用哪个？', options: [option] },
        ],
      },
    ],
    ['同一题里两个选项的 label 相同', { questions: [{ question: '用哪个？', options: [option, option] }] }],
  ];

  it.each(unknownShapes)('形状不认识：%s', (_name, input) => {
    expect(readQuestions(input)).toBeUndefined();
  });

  it('真实数据里只要有一题不认识，整个提问都算不认识', () => {
    const [first, ...rest] = live.input.questions;
    expect(readQuestions({ questions: [{ ...first, kind: 'number' }, ...rest] })).toBeUndefined();
  });
});

describe('填写：点选和自己输入', () => {
  it('一开始每题都没答，整体想法是空的', () => {
    expect(emptyDraft(questions)).toEqual({
      questions: Array.from({ length: 4 }, () => ({ labels: [], customOn: false, custom: '' })),
      comment: '',
    });
  });

  it('单选题点另一个选项是换，不是加', () => {
    const draft = fill(questions, pick(questions, 1, 0), pick(questions, 1, 2));
    expect(draft.questions[1]!.labels).toEqual(['允许，并结束会话']);
  });

  it('单选题再点一次已选的选项是取消，这一题回到没答', () => {
    const draft = fill(questions, pick(questions, 1, 0), pick(questions, 1, 0));
    expect(draft.questions[1]).toEqual({ labels: [], customOn: false, custom: '' });
  });

  it('单选题选"自己输入"会取消已选的选项；再点选项会收起自己输入，写过的字留着', () => {
    const typed = fill(questions, pick(questions, 0, 0), own(questions, 0, '两种都不要'));
    expect(typed.questions[0]).toEqual({ labels: [], customOn: true, custom: '两种都不要' });

    const back = pick(questions, 0, 1)(typed);
    expect(back.questions[0]).toEqual({
      labels: ['临时规则：会话停下就进 Review'],
      customOn: false,
      custom: '两种都不要',
    });
    expect(answerInput(questions, back).answers).toEqual([{ question: '0', labels: ['临时规则：会话停下就进 Review'] }]);
  });

  it('多选题可以选多个，再加一个自己输入的；再点一次是取消那一个', () => {
    const draft = fill(
      multiQuestions,
      pick(multiQuestions, 0, 2),
      pick(multiQuestions, 0, 0),
      own(multiQuestions, 0, '微信扫码'),
    );
    expect(draft.questions[0]).toEqual({ labels: ['邮件验证码', '用户名和密码'], customOn: true, custom: '微信扫码' });
    expect(pick(multiQuestions, 0, 2)(draft).questions[0]!.labels).toEqual(['用户名和密码']);
  });

  it('改一题不影响别的题和整体想法', () => {
    const draft = fill(questions, pick(questions, 0, 0), comment('先等等'), pick(questions, 3, 1));
    expect(draft.questions[0]!.labels).toEqual(['先只做映射（推荐）']);
    expect(draft.questions[1]).toEqual({ labels: [], customOn: false, custom: '' });
    expect(draft.comment).toBe('先等等');
  });
});

describe('填写状态变成接口的请求内容', () => {
  it('只放答了的题，question 是题目的下标，没写整体想法就没有 comment', () => {
    const draft = fill(questions, pick(questions, 0, 0), pick(questions, 2, 1));
    expect(answerInput(questions, draft)).toEqual({
      answers: [
        { question: '0', labels: ['先只做映射（推荐）'] },
        { question: '2', labels: ['Done 和 Canceled 都加'] },
      ],
    });
  });

  it('自己输入的答案是原文，首尾空白和换行都在；单选题这时 labels 是空的', () => {
    const text = '  第一行\n\n第二行，后面有空格和换行 \n';
    const draft = fill(questions, own(questions, 1, text));
    expect(answerInput(questions, draft)).toEqual({ answers: [{ question: '1', labels: [], custom: text }] });
  });

  it('多选题的 labels 按选项的顺序排，不按点的顺序；自己输入的另放在 custom', () => {
    const draft = fill(
      multiQuestions,
      pick(multiQuestions, 0, 3),
      pick(multiQuestions, 0, 0),
      own(multiQuestions, 0, ' 微信扫码'),
    );
    expect(answerInput(multiQuestions, draft)).toEqual({
      answers: [{ question: '0', labels: ['用户名和密码', 'Passkey'], custom: ' 微信扫码' }],
    });
  });

  it('选了"自己输入"但什么都没写：单选题算没答，多选题只有选中的选项', () => {
    expect(answerInput(questions, fill(questions, own(questions, 0))).answers).toEqual([]);
    const draft = fill(multiQuestions, pick(multiQuestions, 0, 1), own(multiQuestions, 0));
    expect(answerInput(multiQuestions, draft).answers).toEqual([{ question: '0', labels: ['GitHub'] }]);
  });

  it('整体想法是原文，和各题的回答一起发', () => {
    const text = '\n这几个问题问早了，先把 PRD 5.3 读完再问。  ';
    const draft = fill(questions, pick(questions, 0, 0), own(questions, 3, '你定'), comment(text));
    expect(answerInput(questions, draft)).toEqual({
      answers: [
        { question: '0', labels: ['先只做映射（推荐）'] },
        { question: '3', labels: [], custom: '你定' },
      ],
      comment: text,
    });
  });

  it('只写整体想法、一题都不答：answers 是空的', () => {
    expect(answerInput(questions, fill(questions, comment('都不合适，换个问法')))).toEqual({
      answers: [],
      comment: '都不合适，换个问法',
    });
  });
});

describe('能不能提交', () => {
  it('什么都没填：不能提交，没有标红的地方，提示怎样才能提交', () => {
    const check = checkAnswer(questions, emptyDraft(questions));
    expect(check).toEqual({
      ok: false,
      answered: 0,
      total: 4,
      withComment: false,
      invalid: [],
      hint: '选一个选项、自己输入，或者写下整体想法，就可以提交。可以只答一部分。',
    });
    expect(submitLabel(check)).toBe('提交回答');
  });

  it('答了一部分就能提交，按钮上写着几题', () => {
    const check = checkAnswer(questions, fill(questions, pick(questions, 0, 0), own(questions, 2, '只要 4 列')));
    expect(check).toMatchObject({ ok: true, answered: 2, total: 4, withComment: false, invalid: [] });
    expect(check.hint).toBeUndefined();
    expect(submitLabel(check)).toBe('提交 2 题的回答');
  });

  it('只写整体想法也能提交', () => {
    const check = checkAnswer(questions, fill(questions, comment('都不合适')));
    expect(check).toMatchObject({ ok: true, answered: 0, withComment: true });
    expect(submitLabel(check)).toBe('提交整体想法');
  });

  it('写了整体想法又答了几题，按钮上两样都写', () => {
    const check = checkAnswer(questions, fill(questions, pick(questions, 0, 0), comment('都不合适')));
    expect(check).toMatchObject({ ok: true, answered: 1, withComment: true });
    expect(submitLabel(check)).toBe('提交整体想法和 1 题的回答');
  });

  it.each(BLANKS)('自己输入的答案只有空白（%j）：不能提交，标出这一题，别的题答了也不行', (blank) => {
    const check = checkAnswer(questions, fill(questions, pick(questions, 0, 0), own(questions, 1, blank)));
    expect(check).toMatchObject({
      ok: false,
      answered: 1,
      invalid: [1],
      hint: '第 2 题自己输入的答案不能只有空白，不填就清空。',
    });
  });

  it.each(BLANKS)('整体想法只有空白（%j）：不能提交，标出整体想法', (blank) => {
    const check = checkAnswer(questions, fill(questions, pick(questions, 0, 0), comment(blank)));
    expect(check).toMatchObject({
      ok: false,
      withComment: false,
      invalid: ['comment'],
      hint: '整体想法不能只有空白，不填就清空。',
    });
  });

  it('收起来的自己输入不算：里面只有空白也不妨碍提交', () => {
    const draft = fill(questions, own(questions, 0, '  '), pick(questions, 0, 0));
    expect(checkAnswer(questions, draft)).toMatchObject({ ok: true, answered: 1, invalid: [] });
  });

  it('零宽字符不算空白', () => {
    const check = checkAnswer(questions, fill(questions, own(questions, 0, '​')));
    expect(check).toMatchObject({ ok: true, answered: 1, invalid: [] });
  });

  it('一题的答案超过 8192 个字符：不能提交，说明是哪一题、有多长', () => {
    const fits = checkAnswer(questions, fill(questions, own(questions, 2, '长'.repeat(8192))));
    expect(fits.ok).toBe(true);

    const check = checkAnswer(questions, fill(questions, own(questions, 2, '长'.repeat(8193))));
    expect(check).toMatchObject({
      ok: false,
      invalid: [2],
      hint: '第 3 题的答案有 8193 个字符，最多 8192 个。',
    });
  });

  it('多选题的长度按选中的选项和自己输入的用 ", " 连起来算', () => {
    const labels = '用户名和密码, GitHub, '.length;
    const draft = (length: number) =>
      fill(
        multiQuestions,
        pick(multiQuestions, 0, 0),
        pick(multiQuestions, 0, 1),
        own(multiQuestions, 0, 'x'.repeat(length)),
      );
    expect(checkAnswer(multiQuestions, draft(8192 - labels)).ok).toBe(true);
    expect(checkAnswer(multiQuestions, draft(8193 - labels))).toMatchObject({ ok: false, invalid: [0] });
  });

  it('整体想法超过 8192 个字符：不能提交', () => {
    const check = checkAnswer(questions, fill(questions, comment('长'.repeat(8200))));
    expect(check).toMatchObject({
      ok: false,
      invalid: ['comment'],
      hint: '整体想法有 8200 个字符，最多 8192 个。',
    });
  });

  it('各题的答案和整体想法合计超过 32768 个字符：不能提交', () => {
    const long = '长'.repeat(8192);
    const four = fill(
      questions,
      own(questions, 0, long),
      own(questions, 1, long),
      own(questions, 2, long),
      own(questions, 3, long),
    );
    expect(checkAnswer(questions, four).ok).toBe(true);

    const check = checkAnswer(questions, comment('再加一句')(four));
    expect(check).toMatchObject({
      ok: false,
      invalid: [],
      hint: '各题的答案和整体想法合计 32772 个字符，最多 32768 个。',
    });
  });
});

describe('卡片显示成哪一种', () => {
  it.each([
    ['user', '已取消', '你取消了这个提问。'],
    ['superseded', '已作废', 'Agent 重新问了这个问题，请回答新的提问。'],
    ['continued', '已作废', '会话已继续，这个旧提问已失效，不能再提交回答。'],
  ] as const)('关闭原因 %s', (closedReason, plate, note) => {
    expect(cardView(request({ state: 'cancelled', closedReason }))).toMatchObject({ kind: 'closed', plate, note });
  });

  it('等待中的提问是可以填写的卡片', () => {
    expect(cardView(request())).toEqual({ kind: 'form', questions });
  });

  it('只读的会话里还在等的提问：只能看，不能填写，写明为什么', () => {
    expect(cardView(request(), 'dead')).toEqual({
      kind: 'closed',
      state: 'pending',
      questions,
      readOnlyNote: '设备上已没有这条会话，这个提问不能再回答。',
    });
    expect(cardView(request(), 'legacy')).toMatchObject({
      kind: 'closed',
      readOnlyNote: '这条会话建于 Vibench 升级前，这个提问不能再回答。',
    });
    expect(cardView(request(), null)).toEqual({ kind: 'form', questions });
    // Settled ones read as anywhere else.
    const cancelled = request({ state: 'cancelled' });
    expect(cardView(cancelled, 'dead')).toEqual(cardView(cancelled));
  });

  it('已回答：每题标出选了什么、自己输入了什么，没答的题标明未回答', () => {
    const view = cardView(
      request({
        state: 'answered',
        answer: {
          answers: [
            { question: '0', labels: ['先只做映射（推荐）'] },
            { question: '2', labels: [], custom: ' 只要 4 列，\nDone 以后再说 ' },
          ],
        },
      }),
    );
    expect(view).toEqual({
      kind: 'answered',
      comment: undefined,
      questions: [
        { question: questions[0], answered: true, labels: ['先只做映射（推荐）'], custom: undefined },
        { question: questions[1], answered: false, labels: [], custom: undefined },
        { question: questions[2], answered: true, labels: [], custom: ' 只要 4 列，\nDone 以后再说 ' },
        { question: questions[3], answered: false, labels: [], custom: undefined },
      ],
    });
  });

  it('已回答的多选题：选中的几项和自己输入的都在', () => {
    const view = cardView(
      request({
        state: 'answered',
        input: multi.input,
        answer: { answers: [{ question: '0', labels: ['用户名和密码', 'Passkey'], custom: '微信扫码' }] },
      }),
    );
    expect(view).toMatchObject({
      kind: 'answered',
      questions: [
        { answered: true, labels: ['用户名和密码', 'Passkey'], custom: '微信扫码' },
        { answered: false, labels: [] },
      ],
    });
  });

  it('已回答并写了整体想法：整体想法是原文；一题都没答时每题都是未回答', () => {
    const view = cardView(request({ state: 'answered', answer: { answers: [], comment: ' 都不合适，\n换个问法 ' } }));
    expect(view).toMatchObject({ kind: 'answered', comment: ' 都不合适，\n换个问法 ' });
    expect(view.kind === 'answered' && view.questions.map((question) => question.answered)).toEqual([
      false,
      false,
      false,
      false,
    ]);
  });

  it('已作废：只读，带着原来的题目', () => {
    expect(cardView(request({ state: 'cancelled' }))).toEqual({
      kind: 'closed',
      state: 'cancelled',
      questions,
      plate: '已作废',
    });
  });

  it('不认识的状态：只读，不能填写', () => {
    expect(cardView(request({ state: 'expired' }))).toEqual({ kind: 'closed', state: 'expired', questions });
  });

  const unreadable: Array<[string, unknown]> = [
    ['没有 answer', undefined],
    ['answers 不是数组', { answers: '先只做映射（推荐）' }],
    ['下标越界', { answers: [{ question: '4', labels: ['A'] }] }],
    ['labels 不是文字的数组', { answers: [{ question: '0', labels: [1] }] }],
    ['custom 不是文字', { answers: [{ question: '0', labels: [], custom: 1 }] }],
    ['comment 不是文字', { answers: [], comment: 1 }],
  ];

  it.each(unreadable)('已回答但回答的内容读不出来（%s）：只读，不把题目说成未回答', (_name, answer) => {
    const item = { ...request({ state: 'answered' }), answer } as RequestItem;
    expect(cardView(item)).toEqual({ kind: 'closed', state: 'answered', questions });
  });

  it.each(['pending', 'answered', 'cancelled'])('形状不认识的提问，不管什么状态（%s）都退回只读显示', (state) => {
    const input = { questions: [{ question: '叫什么名字？', kind: 'text' }] };
    expect(cardView(request({ state, input }))).toEqual({ kind: 'unknown' });
  });

  it('不是提问（ExitPlanMode）不用卡片', () => {
    expect(cardView(request({ toolName: 'ExitPlanMode', input: { plan: '# 计划' } }))).toEqual({ kind: 'unknown' });
  });
});

describe('手机上一题一个 Tab', () => {
  it('每个 Tab 标出这一题的情况：没答、答了、填的内容不能提交', () => {
    const draft = fill(questions, pick(questions, 0, 0), own(questions, 1, '  '), own(questions, 3, '你定'));
    expect(questionProgress(questions, draft)).toEqual(['answered', 'invalid', 'open', 'answered']);
  });

  it('选了"自己输入"但还没写，这一题仍是没答', () => {
    expect(questionProgress(questions, fill(questions, own(questions, 0)))).toEqual(['open', 'open', 'open', 'open']);
  });

  it('多选题只选了选项、自己输入的只有空白：标成不能提交', () => {
    const draft = fill(multiQuestions, pick(multiQuestions, 0, 0), own(multiQuestions, 0, '\n'));
    expect(questionProgress(multiQuestions, draft)).toEqual(['invalid', 'open']);
  });

  it('单选题点选了一个选项就去下一题；取消选择、选"自己输入"都留在这一题', () => {
    const chosen = fill(questions, pick(questions, 0, 1));
    expect(movesOn(questions[0]!, chosen.questions[0]!)).toBe(true);

    const taken = pick(questions, 0, 1)(chosen);
    expect(movesOn(questions[0]!, taken.questions[0]!)).toBe(false);

    const writing = fill(questions, own(questions, 0));
    expect(movesOn(questions[0]!, writing.questions[0]!)).toBe(false);
  });

  it('多选题点选之后留在这一题：还可以再选', () => {
    const draft = fill(multiQuestions, pick(multiQuestions, 0, 0));
    expect(movesOn(multiQuestions[0]!, draft.questions[0]!)).toBe(false);
  });

  it('卡片打开在第一道没答的题上；都答了就打开在最后的提交页', () => {
    expect(firstOpenTab(questions, emptyDraft(questions))).toBe(0);
    expect(firstOpenTab(questions, fill(questions, pick(questions, 0, 0), pick(questions, 1, 0)))).toBe(2);
    expect(firstOpenTab(questions, fill(questions, pick(questions, 0, 0), pick(questions, 2, 0)))).toBe(1);
    const all = fill(
      questions,
      pick(questions, 0, 0),
      pick(questions, 1, 0),
      own(questions, 2, '只要 4 列'),
      pick(questions, 3, 0),
    );
    expect(firstOpenTab(questions, all)).toBe(4);
  });

  it('填的内容不能提交的题也算没答完，卡片打开在它上面', () => {
    expect(firstOpenTab(questions, fill(questions, pick(questions, 0, 0), own(questions, 1, ' ')))).toBe(1);
  });

  it('提交页列出每一题现在的回答，和提交后卡片上显示的一样', () => {
    const draft = fill(
      multiQuestions,
      pick(multiQuestions, 0, 3),
      pick(multiQuestions, 0, 0),
      own(multiQuestions, 0, ' 微信扫码'),
    );
    expect(reviewDraft(multiQuestions, draft)).toEqual([
      { question: multiQuestions[0], answered: true, labels: ['用户名和密码', 'Passkey'], custom: ' 微信扫码' },
      { question: multiQuestions[1], answered: false, labels: [], custom: undefined },
    ]);
  });
});

describe('旧客户端保存的回答用数字序号指代题目', () => {
  // Answers saved before question ids name a question by its index: the number n is the question
  // whose id is "n". The card reads them like answers by id.
  it('已回答：数字序号的回答照样标在对应的题上', () => {
    const view = cardView(
      request({
        state: 'answered',
        answer: { answers: [{ question: 0, labels: ['先只做映射（推荐）'] }, { question: '2', labels: [], custom: ' 4 列 ' }] },
      }),
    );
    expect(view).toEqual({
      kind: 'answered',
      comment: undefined,
      questions: [
        { question: questions[0], answered: true, labels: ['先只做映射（推荐）'], custom: undefined },
        { question: questions[1], answered: false, labels: [], custom: undefined },
        { question: questions[2], answered: true, labels: [], custom: ' 4 列 ' },
        { question: questions[3], answered: false, labels: [], custom: undefined },
      ],
    });
  });

  it('没送到的提交：数字序号的回答恢复成对应题的只读草稿', () => {
    const draft = submissionDraft(questions, { answers: [{ question: 1, labels: [], custom: '  看情况\n' }], comment: '稍后' });
    expect(draft?.questions.map((held) => held.custom)).toEqual(['', '  看情况\n', '', '']);
    expect(draft?.questions[1]).toEqual({ labels: [], customOn: true, custom: '  看情况\n' });
    expect(draft?.comment).toBe('稍后');
  });

  it.each([4, -1, 1.5])('数字不是任何题目的 id（%s）：读不出来，只读', (index) => {
    const item = request({ state: 'answered', answer: { answers: [{ question: index, labels: ['A'] }] } });
    expect(cardView(item)).toEqual({ kind: 'closed', state: 'answered', questions });
  });
});
