import { readQuestions, fixtureRequest } from '../src/storybook/agent-fixtures.ts';
import { describe, expect, it } from 'vitest';
import {
  type AnswerDraft,
  emptyDraft,
  toggleCustom,
  toggleOption,
  writeComment,
  writeCustom,
} from '../src/lib/question.ts';
import { createDraftStore, type DraftStorage } from '../src/lib/question-draft.ts';
import live from '../src/storybook/data/live-plan-mode-question.json';
import multi from '../src/storybook/data/multi-select-question.handwritten.json';

// What the user has filled in on a question card is kept in the browser until it is sent, so that
// leaving the issue page or reloading does not lose it (kb/known-issues.md had this as an issue).
// The storage is the browser's sessionStorage; here it is a Map.

const questions = readQuestions(live.input)!;
const multiQuestions = readQuestions(multi.input)!;
const REQUEST = { sessionId: 'ses_1', requestId: 'req_7' };

class MemoryStorage implements DraftStorage {
  readonly held = new Map<string, string>();
  getItem(key: string): string | null {
    return this.held.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.held.set(key, value);
  }
  removeItem(key: string): void {
    this.held.delete(key);
  }
}

/** A storage that refuses everything, as Safari does in private windows or when it is full. */
const refusing: DraftStorage = {
  getItem() {
    throw new DOMException('The operation is insecure.', 'SecurityError');
  },
  setItem() {
    throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
  },
  removeItem() {
    throw new DOMException('The operation is insecure.', 'SecurityError');
  },
};

function filled(): AnswerDraft {
  let draft = emptyDraft(questions);
  draft = toggleOption(draft, questions, 0, '先只做映射（推荐）');
  draft = writeCustom(toggleCustom(draft, questions, 1), 1, '  都不是。\n拖回去就搁置 \n');
  return writeComment(draft, '\n先把 PRD 读完  ');
}

describe('提问卡片填到一半的内容', () => {
  it('存下之后读回来一模一样，自己输入的答案和整体想法的首尾空白、换行都在', () => {
    const store = createDraftStore(new MemoryStorage());
    store.save(REQUEST, filled());
    expect(store.load(REQUEST, questions)).toEqual(filled());
  });

  it('换一个页面再读（另一个 store，同一份存储）也读得到', () => {
    const storage = new MemoryStorage();
    createDraftStore(storage).save(REQUEST, filled());
    expect(createDraftStore(storage).load(REQUEST, questions)).toEqual(filled());
  });

  it('没存过就没有', () => {
    expect(createDraftStore(new MemoryStorage()).load(REQUEST, questions)).toBeUndefined();
  });

  it('各个提问的内容分开存：别的请求、别的会话里同名的请求都读不到', () => {
    const store = createDraftStore(new MemoryStorage());
    store.save(REQUEST, filled());
    expect(store.load({ sessionId: 'ses_1', requestId: 'req_8' }, questions)).toBeUndefined();
    expect(store.load({ sessionId: 'ses_2', requestId: 'req_7' }, questions)).toBeUndefined();
  });

  it('提交成功或提问不再等待时清掉', () => {
    const storage = new MemoryStorage();
    const store = createDraftStore(storage);
    store.save(REQUEST, filled());
    store.clear(REQUEST);
    expect(store.load(REQUEST, questions)).toBeUndefined();
    expect(storage.held.size).toBe(0);
  });

  it('内容都清空了就不留记录', () => {
    const storage = new MemoryStorage();
    const store = createDraftStore(storage);
    store.save(REQUEST, filled());
    store.save(REQUEST, emptyDraft(questions));
    expect(storage.held.size).toBe(0);
  });

  it('收起来的自己输入里写过的字也留着', () => {
    const store = createDraftStore(new MemoryStorage());
    let draft = writeCustom(toggleCustom(emptyDraft(questions), questions, 0), 0, '两种都不要');
    draft = toggleOption(draft, questions, 0, '先只做映射（推荐）');
    store.save(REQUEST, draft);
    expect(store.load(REQUEST, questions)?.questions[0]).toEqual({
      labels: ['先只做映射（推荐）'],
      customOn: false,
      custom: '两种都不要',
    });
  });

  it('多选题选中的几项和自己输入的都留着', () => {
    const store = createDraftStore(new MemoryStorage());
    let draft = toggleOption(emptyDraft(multiQuestions), multiQuestions, 0, 'Passkey');
    draft = toggleOption(draft, multiQuestions, 0, '用户名和密码');
    draft = writeCustom(toggleCustom(draft, multiQuestions, 0), 0, '微信扫码');
    store.save(REQUEST, draft);
    expect(store.load(REQUEST, multiQuestions)).toEqual(draft);
  });

  const question = { labels: [], customOn: false, custom: '' };
  const four = [question, question, question, question];
  const unusable: Array<[string, string]> = [
    ['不是 JSON', '{"questions": ['],
    ['不是对象', '"先只做映射（推荐）"'],
    ['题数对不上', JSON.stringify({ questions: [question], comment: '' })],
    ['选了这一题没有的选项', JSON.stringify({ questions: [{ ...question, labels: ['Cookie'] }, ...four.slice(1)], comment: '' })],
    [
      '单选题选了两个',
      JSON.stringify({
        questions: [{ ...question, labels: ['先只做映射（推荐）', '临时规则：会话停下就进 Review'] }, ...four.slice(1)],
        comment: '',
      }),
    ],
    [
      '单选题既选了选项又开着自己输入',
      JSON.stringify({
        questions: [{ labels: ['先只做映射（推荐）'], customOn: true, custom: '都不要' }, ...four.slice(1)],
        comment: '',
      }),
    ],
    ['自己输入的不是文字', JSON.stringify({ questions: [{ ...question, custom: 1 }, ...four.slice(1)], comment: '' })],
    ['整体想法不是文字', JSON.stringify({ questions: four, comment: null })],
  ];

  it.each(unusable)('存着的内容用不了（%s）：当作没有，从空白开始', (_name, text) => {
    const storage = new MemoryStorage();
    const store = createDraftStore(storage);
    store.save(REQUEST, filled());
    const [key] = [...storage.held.keys()];
    storage.setItem(key!, text);
    expect(store.load(REQUEST, questions)).toBeUndefined();
  });

  it('同一个选项存了两遍也用不了', () => {
    const storage = new MemoryStorage();
    const store = createDraftStore(storage);
    store.save(REQUEST, filled());
    const [key] = [...storage.held.keys()];
    const twice = { ...question, labels: ['GitHub', 'GitHub'] };
    storage.setItem(key!, JSON.stringify({ questions: [twice, question], comment: '' }));
    expect(store.load(REQUEST, multiQuestions)).toBeUndefined();
  });

  it('浏览器不让用存储（隐私模式、存满了）：卡片照常能填，只是不保存', () => {
    const store = createDraftStore(refusing);
    expect(() => store.save(REQUEST, filled())).not.toThrow();
    expect(store.load(REQUEST, questions)).toBeUndefined();
    expect(() => store.clear(REQUEST)).not.toThrow();
  });

  it('没有存储（不在浏览器里）也一样', () => {
    const store = createDraftStore(undefined);
    expect(() => store.save(REQUEST, filled())).not.toThrow();
    expect(store.load(REQUEST, questions)).toBeUndefined();
  });
});
