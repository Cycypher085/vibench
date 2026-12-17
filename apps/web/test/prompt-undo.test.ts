import { history, isolateHistory, redo, redoDepth, undo, undoDepth } from '@codemirror/commands';
import { type EditorState, Transaction, type TransactionSpec } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import {
  boundFollowUp,
  boundSpec,
  draftOf,
  draftState,
  expandTag,
  heldTags,
  idleStep,
  removeTagAt,
} from '../src/features/prompt-text/codemirror/tags.ts';
import { GOAL_TAG, type NewSessionForm, goalDraft, newSessionRequest, promptEdited, splitGoal, withPrompt } from '../src/lib/new-session.ts';
import { type PromptDraft, draftFromSegments, tagEdited } from '../src/lib/prompt-draft.ts';

// Undo and redo in the new-session dialog's editor, as the dialog runs them (R3-21, R3-22): the form
// follows the editor (promptEdited), the editor is told the form's Goal (boundSpec), and what goes out
// is the request (newSessionRequest). Each step says the whole message, where the Goal's tag is, and
// the request's goal and prompt. No DOM: the transactions the editor would dispatch.

const SELECTION = { agent: 'claude', model: 'claude-opus-5-5', effort: null } as const;

/** The dialog's form and its editor. */
class Dialog {
  state: EditorState;
  form: NewSessionForm;
  private clock = 1_000_000;

  constructor(draft: PromptDraft, goal: string) {
    this.form = { name: '', templateId: 'blank', goal, ...withPrompt(draft) };
    this.state = draftState(draft, [history()]);
    this.tell();
  }

  /** The form reads the editor's draft (SessionPromptEditor's onChange). */
  private report() {
    this.form = { ...this.form, ...promptEdited(draftOf(this.state), this.form.goal) };
  }

  /** The editor is told the form's Goal (SessionPromptEditor's `bound`). */
  private tell() {
    const spec = boundSpec(this.state, { name: GOAL_TAG, value: this.form.goal ?? '' });
    if (!spec) return;
    this.state = this.state.update(spec).state;
    this.report();
  }

  /**
   * One dispatch as the editor makes it (SessionPromptEditor's dispatchTransactions): the transaction,
   * what keeps the Goal's tag with the form, and the next step when this one changed nothing.
   */
  private ran(tr: Transaction) {
    const follow = boundFollowUp([tr]);
    const all = follow ? [tr, tr.state.update(follow)] : [tr];
    this.state = all.at(-1)!.state;
    const idle = idleStep(all);
    if (idle) (idle === 'undo' ? undo : redo)({ state: this.state, dispatch: (next) => this.ran(next) });
    if (idle) return;
    this.report();
    this.tell();
  }

  /** A step of the user's in the editor, an undo step of its own. */
  step(spec: TransactionSpec) {
    this.ran(this.state.update({ ...spec, annotations: isolateHistory.of('full') }));
  }

  /** Backspacing on, a tenth of a second after the step before (by the time given, not the machine's): the history joins them. */
  backspace(from: number, to: number) {
    this.clock += 100;
    this.ran(this.state.update({ changes: { from, to }, userEvent: 'delete.backward', annotations: Transaction.time.of(this.clock) }));
  }

  /** The user writes the Goal in its box above. */
  field(goal: string) {
    this.form = { ...this.form, goal, goalWritten: true };
    this.tell();
  }

  undo() {
    undo({ state: this.state, dispatch: (tr) => this.ran(tr) });
  }

  redo() {
    redo({ state: this.state, dispatch: (tr) => this.ran(tr) });
  }

  /** Redo until there is nothing left to redo. */
  redoAll() {
    for (let n = 0; n < 50 && redoDepth(this.state) > 0; n++) this.redo();
    expect(redoDepth(this.state)).toBe(0);
  }

  expandGoal() {
    this.step({ effects: expandTag.of(this.tag!.id) });
  }

  get tag() {
    return heldTags(this.state).find((held) => held.bound);
  }

  /** The whole message, the Goal's tag (null: removed) and what the request carries. */
  says(text: string, goal: { from: number; value: string } | null) {
    expect(this.state.doc.toString()).toBe(text);
    if (goal === null) expect(this.tag).toBeUndefined();
    else expect(this.tag).toMatchObject({ from: goal.from, to: goal.from + goal.value.length, value: goal.value });
    const request = newSessionRequest(this.form, SELECTION, false, false);
    expect({ goal: request.goal, prompt: request.prompt }).toEqual({ goal: goal?.value ?? this.form.goal, prompt: text });
  }

  /** The template's text before the Goal paragraph, undefined when the paragraph is not as it was put in. */
  get body() {
    return splitGoal(draftOf(this.state))?.body.text;
  }
}

const dialog = (body: string, goal: string, suffix = '') => {
  const draft = goalDraft({ text: body, tags: [] }, goal);
  return new Dialog({ text: `${draft.text}${suffix}`, tags: draft.tags }, goal);
};

describe('展开的 Goal 标签旁边删字再撤销：放回的字在标签外面（R3-21）', () => {
  it('删掉标签前面的全部正文和「Goal: 」，撤销：标签还是原来的范围；接着在上面改 Goal，正文和前缀都在', () => {
    const form = dialog('模板正文', 'xyz');
    form.expandGoal();
    form.step({ changes: { from: 0, to: 12 } });
    form.says('xyz', { from: 0, value: 'xyz' });
    form.undo();
    form.says('模板正文\n\nGoal: xyz', { from: 12, value: 'xyz' });
    expect(form.body).toBe('模板正文');
    form.field('新目标');
    form.says('模板正文\n\nGoal: 新目标', { from: 12, value: '新目标' });
    expect(form.body).toBe('模板正文');
    form.redo();
    form.says('新目标', { from: 0, value: '新目标' });
    form.undo();
    form.says('模板正文\n\nGoal: 新目标', { from: 12, value: '新目标' });
  });

  it('只删标签前面的空格，撤销：Goal 不多出前导空格', () => {
    const form = dialog('模板正文', 'xyz');
    form.expandGoal();
    form.step({ changes: { from: 11, to: 12 } });
    form.says('模板正文\n\nGoal:xyz', { from: 11, value: 'xyz' });
    form.undo();
    form.says('模板正文\n\nGoal: xyz', { from: 12, value: 'xyz' });
    form.field('新目标');
    form.says('模板正文\n\nGoal: 新目标', { from: 12, value: '新目标' });
  });

  it('删掉前面的正文后先在上面改 Goal、再撤销：正文回到标签前面，标签写着上面的 Goal', () => {
    const form = dialog('模板正文', 'xyz');
    form.expandGoal();
    form.step({ changes: { from: 0, to: 12 } });
    form.field('新目标');
    form.says('新目标', { from: 0, value: '新目标' });
    form.undo();
    form.says('模板正文\n\nGoal: 新目标', { from: 12, value: '新目标' });
    expect(form.body).toBe('模板正文');
    form.field('再改');
    form.says('模板正文\n\nGoal: 再改', { from: 12, value: '再改' });
  });

  it('删掉标签后面紧挨着的字，撤销：放回的字在标签后面，不算进 Goal', () => {
    const form = dialog('abc', 'xyz', '.end');
    form.expandGoal();
    form.step({ changes: { from: 14, to: 15 } });
    form.says('abc\n\nGoal: xyzend', { from: 11, value: 'xyz' });
    form.undo();
    form.says('abc\n\nGoal: xyz.end', { from: 11, value: 'xyz' });
    form.field('新目标');
    form.says('abc\n\nGoal: 新目标.end', { from: 11, value: '新目标' });
  });

  it('连着标签的头一个字和前面的空格一起删，撤销：空格在外面，字在标签里', () => {
    const form = dialog('abc', 'xyz');
    form.expandGoal();
    form.step({ changes: { from: 10, to: 12 } });
    form.says('abc\n\nGoal:yz', { from: 10, value: 'yz' });
    form.undo();
    form.says('abc\n\nGoal: xyz', { from: 11, value: 'xyz' });
  });
});

describe('空的 Goal 旁边删字、上面填了 Goal 再撤销：放回的字回到原来那一边（R3-22）', () => {
  it('删掉前面的空格，上面填 g，撤销：是「Goal: g」；再改、重做、再撤销都对', () => {
    const form = dialog('abc', '');
    form.step({ changes: { from: 10, to: 11 } });
    form.field('g');
    form.says('abc\n\nGoal:g', { from: 10, value: 'g' });
    form.undo();
    form.says('abc\n\nGoal: g', { from: 11, value: 'g' });
    expect(form.body).toBe('abc');
    form.field('g2');
    form.says('abc\n\nGoal: g2', { from: 11, value: 'g2' });
    form.redo();
    form.says('abc\n\nGoal:g2', { from: 10, value: 'g2' });
    form.undo();
    form.says('abc\n\nGoal: g2', { from: 11, value: 'g2' });
  });

  it('删掉前面的「Goal: 」，上面填 g，撤销：前缀回到 Goal 前面', () => {
    const form = dialog('abc', '');
    form.step({ changes: { from: 5, to: 11 } });
    form.field('g');
    form.says('abc\n\ng', { from: 5, value: 'g' });
    form.undo();
    form.says('abc\n\nGoal: g', { from: 11, value: 'g' });
    expect(form.body).toBe('abc');
    form.field('新目标');
    form.says('abc\n\nGoal: 新目标', { from: 11, value: '新目标' });
  });

  it('上面填了又清空、再填，撤销：照样对', () => {
    const form = dialog('abc', '');
    form.step({ changes: { from: 10, to: 11 } });
    form.field('g');
    form.field('');
    form.field('hh');
    form.says('abc\n\nGoal:hh', { from: 10, value: 'hh' });
    form.undo();
    form.says('abc\n\nGoal: hh', { from: 11, value: 'hh' });
  });

  it('删掉后面紧挨着的字，上面填 g，撤销：放回的字在 Goal 后面', () => {
    const form = dialog('abc', '', '.end');
    form.step({ changes: { from: 11, to: 12 } });
    form.field('g');
    form.says('abc\n\nGoal: gend', { from: 11, value: 'g' });
    form.undo();
    form.says('abc\n\nGoal: g.end', { from: 11, value: 'g' });
    form.redo();
    form.says('abc\n\nGoal: gend', { from: 11, value: 'g' });
  });

  it('展开着把 Goal 删光、再删前面的空格（连着退格并成一步），上面填 g，撤销：是「Goal: g」，原来的字不回来', () => {
    const form = dialog('abc', 'xyz');
    form.expandGoal();
    form.backspace(11, 14);
    form.backspace(10, 11);
    form.says('abc\n\nGoal:', { from: 10, value: '' });
    form.field('g');
    form.undo();
    form.says('abc\n\nGoal: g', { from: 11, value: 'g' });
  });
});

describe('在展开的 Goal 里改过字、上面又重写了 Goal：撤销不把旧字拼回去', () => {
  it('在标签里删掉末尾的 z，上面改成 abc，撤销：还是 abc', () => {
    const form = dialog('正文', 'xyz');
    form.expandGoal();
    form.step({ changes: { from: 12, to: 13 } });
    form.says('正文\n\nGoal: xy', { from: 10, value: 'xy' });
    form.field('abc');
    form.undo();
    form.says('正文\n\nGoal: abc', { from: 10, value: 'abc' });
  });

  it('上面没改：撤销照旧把字放回标签里，上面的 Goal 跟着', () => {
    const form = dialog('正文', 'xyz');
    form.expandGoal();
    form.step({ changes: { from: 12, to: 13 } });
    form.undo();
    form.says('正文\n\nGoal: xyz', { from: 10, value: 'xyz' });
    expect(form.form.goal).toBe('xyz');
    form.redo();
    form.says('正文\n\nGoal: xy', { from: 10, value: 'xy' });
    expect(form.form.goal).toBe('xy');
  });
});

describe('空的 Goal 前面粘贴了带换行的字，撤销：标签还在', () => {
  it('撤销粘贴不算删掉 Goal 这一段', () => {
    const form = dialog('', '');
    form.step({ changes: { from: 6, insert: 'x\ny' } });
    form.says('Goal: x\ny', { from: 9, value: '' });
    form.undo();
    form.says('Goal: ', { from: 6, value: '' });
    form.field('g');
    form.says('Goal: g', { from: 6, value: 'g' });
  });
});

describe('普通标签（合并、Rebase 的弹层）展开后旁边删字再撤销：放回的字也在标签外面', () => {
  const MERGE = draftFromSegments([{ text: 'Merge ' }, { variable: 'branch', value: 'vibench/7' }, { text: ' now' }]);
  const start = () => {
    let state = draftState(MERGE, [history()]);
    state = state.update({ effects: expandTag.of(heldTags(state)[0]!.id), annotations: isolateHistory.of('full') }).state;
    return state;
  };
  const undone = (state: EditorState) => {
    let next = state;
    undo({ state, dispatch: (tr) => (next = tr.state) });
    return next;
  };

  it('删掉前面的空格，撤销：标签还是原来的范围，不算改过', () => {
    const back = undone(start().update({ changes: { from: 5, to: 6 }, annotations: isolateHistory.of('full') }).state);
    const draft = draftOf(back);
    expect(draft.text).toBe(MERGE.text);
    expect(draft.tags[0]).toMatchObject({ from: 6, to: 15 });
    expect(tagEdited(draft, draft.tags[0]!)).toBe(false);
  });

  it('删掉后面的空格，撤销：同样', () => {
    const back = undone(start().update({ changes: { from: 15, to: 16 }, annotations: isolateHistory.of('full') }).state);
    const draft = draftOf(back);
    expect(draft.text).toBe(MERGE.text);
    expect(draft.tags[0]).toMatchObject({ from: 6, to: 15 });
  });
});

describe('一步里先改 Goal 里的字、再删到外面（连着退格并成一步），上面没改：撤销一次原样回来', () => {
  it('展开着把 Goal 删光、再删前面的空格，撤销：空格在标签外面，原来的字在标签里；重做、再撤销也一样', () => {
    const form = dialog('abc', 'xyz');
    form.expandGoal();
    form.backspace(11, 14);
    form.backspace(10, 11);
    form.says('abc\n\nGoal:', { from: 10, value: '' });
    form.undo();
    form.says('abc\n\nGoal: xyz', { from: 11, value: 'xyz' });
    form.redo();
    form.says('abc\n\nGoal:', { from: 10, value: '' });
    form.undo();
    form.says('abc\n\nGoal: xyz', { from: 11, value: 'xyz' });
  });
});

describe('撤销的那一步只改过 Goal 里的字、上面又重写了 Goal：这一步没东西可撤，直接撤再早的一步', () => {
  it('先在开头打字、再在标签里打字，上面改成 abc：按一次撤销，开头的字没了；重做一次回来，再重做没有了', () => {
    const form = dialog('正文', 'xyz');
    form.expandGoal();
    form.step({ changes: { from: 0, insert: '先读。' }, userEvent: 'input.type' });
    form.step({ changes: { from: 16, insert: 'w' }, userEvent: 'input.type' });
    form.says('先读。正文\n\nGoal: xyzw', { from: 13, value: 'xyzw' });
    form.field('abc');
    form.undo();
    form.says('正文\n\nGoal: abc', { from: 10, value: 'abc' });
    form.redo();
    form.says('先读。正文\n\nGoal: abc', { from: 13, value: 'abc' });
    form.redo();
    form.says('先读。正文\n\nGoal: abc', { from: 13, value: 'abc' });
  });

  it('在标签里删过字的也一样：不把删掉的字拼到新的 Goal 后面', () => {
    const form = dialog('正文', 'xyz');
    form.expandGoal();
    form.step({ changes: { from: 0, insert: '先读。' }, userEvent: 'input.type' });
    form.step({ changes: { from: 13, to: 14 }, userEvent: 'delete.forward' });
    form.says('先读。正文\n\nGoal: yz', { from: 13, value: 'yz' });
    form.field('abc');
    form.undo();
    form.says('正文\n\nGoal: abc', { from: 10, value: 'abc' });
  });
});

describe('普通标签：撤销放回的标签，重做照样拿走', () => {
  const plain = (draft: PromptDraft) => draftState(draft, [history()]);
  const ran = (state: EditorState, command: typeof undo) => {
    let next = state;
    command({ state, dispatch: (tr) => (next = tr.state) });
    return next;
  };

  it('组字时先打进空标签、再连后面的字一起换掉（并成一步）：撤销标签回来，重做又没了', () => {
    let state = plain(draftFromSegments([{ text: 'ab' }, { variable: 'extra', value: '' }, { text: 'cd' }]));
    state = state.update({ effects: expandTag.of(heldTags(state)[0]!.id), annotations: isolateHistory.of('full') }).state;
    state = state.update({ changes: { from: 2, insert: 'z' }, userEvent: 'input.type.compose.start' }).state;
    state = state.update({ changes: { from: 2, to: 4, insert: '四字' }, userEvent: 'input.type.compose' }).state;
    expect(draftOf(state)).toEqual({ text: 'ab四字d', tags: [] });
    const back = ran(state, undo);
    expect(draftOf(back)).toMatchObject({ text: 'abcd', tags: [{ name: 'extra', from: 2, to: 2 }] });
    const again = ran(back, redo);
    expect(draftOf(again)).toEqual({ text: 'ab四字d', tags: [] });
    expect(draftOf(ran(again, undo))).toMatchObject({ text: 'abcd', tags: [{ name: 'extra', from: 2, to: 2 }] });
  });

  it('退格删掉空值的标签：撤销回来，重做又删掉（以前没有可重做的）', () => {
    const draft = draftFromSegments([{ text: 'notes: ' }, { variable: 'extra', value: '' }]);
    const state = plain(draft).update({ effects: [], annotations: isolateHistory.of('full') }).state;
    const removed = state.update({ ...removeTagAt(state, 7, 'backward')!, annotations: isolateHistory.of('full') }).state;
    expect(heldTags(removed)).toHaveLength(0);
    const back = ran(removed, undo);
    expect(draftOf(back)).toEqual(draft);
    expect(heldTags(ran(back, redo))).toHaveLength(0);
  });

  it('展开着在标签里删字、接着连外面的字一起删掉标签（并成一步）：撤销一次，标签回到原来的范围，不算改过', () => {
    const draft = draftFromSegments([{ text: 'abc ' }, { variable: 'v', value: 'XYZ' }]);
    let state = plain(draft);
    state = state.update({ effects: expandTag.of(heldTags(state)[0]!.id), annotations: isolateHistory.of('full') }).state;
    const typed = (ms: number) => ({ userEvent: 'delete.backward', annotations: Transaction.time.of(ms) });
    state = state.update({ changes: { from: 6, to: 7 }, ...typed(1000) }).state;
    state = state.update({ changes: { from: 3, to: 6 }, ...typed(1100) }).state;
    expect(draftOf(state)).toEqual({ text: 'abc', tags: [] });
    const back = draftOf(ran(state, undo));
    expect(back.text).toBe('abc XYZ');
    expect(back.tags[0]).toMatchObject({ from: 4, to: 7 });
    expect(tagEdited(back, back.tags[0]!)).toBe(false);
  });
});

describe('两个标签紧挨着、中间没有字', () => {
  const ranges = (state: EditorState) => heldTags(state).map((tag) => [tag.name, tag.from, tag.to]);

  it('都展开着，在它们中间打字：字算进前一个，两个标签不重叠', () => {
    let state = draftState(draftFromSegments([{ variable: 'a', value: 'A' }, { variable: 'b', value: 'B' }]), [history()]);
    const [a, b] = heldTags(state);
    state = state.update({ effects: [expandTag.of(a!.id), expandTag.of(b!.id)] }).state;
    state = state.update({ changes: { from: 1, insert: 'x' }, userEvent: 'input.type' }).state;
    expect(ranges(state)).toEqual([
      ['a', 0, 2],
      ['b', 2, 3],
    ]);
  });

  it('前一个是收起的空标签、后一个展开着，在那里打字：字在两个标签前面，后一个的原文一个字不少', () => {
    let state = draftState(draftFromSegments([{ variable: 'a', value: '' }, { variable: 'b', value: 'B' }]), [history()]);
    state = state.update({ effects: expandTag.of(heldTags(state)[1]!.id) }).state;
    state = state.update({ changes: { from: 0, insert: 'x' }, userEvent: 'input.type' }).state;
    expect(ranges(state)).toEqual([
      ['a', 1, 1],
      ['b', 1, 2],
    ]);
  });

  it('展开的普通标签紧挨在 Goal 前面，上面改 Goal：写进去的字是 Goal 的，普通标签不动；先删掉它的字、上面再改 Goal，撤销后它也在原处', () => {
    const draft = {
      text: 'aVxyz',
      tags: [
        { name: 'v', from: 1, to: 2, value: 'V', expanded: true },
        { name: GOAL_TAG, from: 2, to: 5, value: 'xyz', expanded: true, bound: true },
      ],
    };
    const form = new Dialog(draft, 'xyz');
    form.field('');
    form.field('新目标');
    form.says('aV新目标', { from: 2, value: '新目标' });
    expect(ranges(form.state)[0]).toEqual(['v', 1, 2]);
    form.step({ changes: { from: 1, to: 2 }, userEvent: 'delete.backward' });
    form.field('');
    form.field('g');
    form.says('ag', { from: 1, value: 'g' });
    expect(ranges(form.state)[0]).toEqual(['v', 1, 1]);
    form.undo();
    form.says('aVg', { from: 2, value: 'g' });
    expect(ranges(form.state)[0]).toEqual(['v', 1, 2]);
  });
});

// R3-26: what was typed in the tag after the Goal's box last wrote it comes back on redo, whatever
// older steps the undo went past on the way.

describe('上方改写 Goal 之后在标签里打的字：撤销越过更早的步骤再一路重做，字还在（R3-26）', () => {
  it('更早的一步只改过标签里的字（已经没东西可撤）：撤销两次再重做到底，是 abc!', () => {
    const form = dialog('body', 'xyz');
    form.expandGoal();
    form.step({ changes: { from: 14, to: 15 }, userEvent: 'delete.backward' });
    form.field('abc');
    form.step({ changes: { from: 15, insert: '!' }, userEvent: 'input.type' });
    form.says('body\n\nGoal: abc!', { from: 12, value: 'abc!' });
    form.undo();
    form.says('body\n\nGoal: abc', { from: 12, value: 'abc' });
    form.redo();
    form.says('body\n\nGoal: abc!', { from: 12, value: 'abc!' });
    form.undo();
    form.undo();
    form.says('body\n\nGoal: abc', { from: 12, value: 'abc' });
    form.redoAll();
    form.says('body\n\nGoal: abc!', { from: 12, value: 'abc!' });
    form.undo();
    form.says('body\n\nGoal: abc', { from: 12, value: 'abc' });
  });

  it('再早还有一步改正文的：第二次撤销撤掉正文那一步，重做到底正文和 ! 都回来', () => {
    const form = dialog('body', 'xyz');
    form.expandGoal();
    form.step({ changes: { from: 0, insert: '先读。' }, userEvent: 'input.type' });
    form.step({ changes: { from: 17, to: 18 }, userEvent: 'delete.backward' });
    form.field('abc');
    form.step({ changes: { from: 18, insert: '!' }, userEvent: 'input.type' });
    form.says('先读。body\n\nGoal: abc!', { from: 15, value: 'abc!' });
    form.undo();
    form.says('先读。body\n\nGoal: abc', { from: 15, value: 'abc' });
    form.undo();
    form.says('body\n\nGoal: abc', { from: 12, value: 'abc' });
    form.redoAll();
    form.says('先读。body\n\nGoal: abc!', { from: 15, value: 'abc!' });
  });

  it('更早的一步是空 Goal 前面删掉的空格（撤销它要把 Goal 的字挪回空格后面）：重做到底，标签里打的字也在', () => {
    const form = dialog('abc', '');
    form.step({ changes: { from: 10, to: 11 }, userEvent: 'delete.backward' });
    form.field('gg');
    form.expandGoal();
    form.step({ changes: { from: 11, insert: '!' }, userEvent: 'input.type' });
    form.says('abc\n\nGoal:g!g', { from: 10, value: 'g!g' });
    form.undo();
    form.says('abc\n\nGoal:gg', { from: 10, value: 'gg' });
    form.undo();
    form.says('abc\n\nGoal: gg', { from: 11, value: 'gg' });
    form.redo();
    form.says('abc\n\nGoal:gg', { from: 10, value: 'gg' });
    form.redoAll();
    form.says('abc\n\nGoal:g!g', { from: 10, value: 'g!g' });
  });

  it('标签删掉期间上方改了 Goal：撤销放回标签写着上方的值，再撤销更早在标签里的改动也不把旧字拿回来', () => {
    const form = dialog('body', 'xyz');
    form.expandGoal();
    form.step({ changes: { from: 14, to: 15 }, userEvent: 'delete.backward' });
    form.step({ changes: { from: 11, to: 14 }, userEvent: 'delete.backward' });
    form.says('body\n\nGoal:', null);
    form.field('');
    form.undo();
    form.says('body\n\nGoal: ', { from: 12, value: '' });
    form.undo();
    form.says('body\n\nGoal: ', { from: 12, value: '' });
  });
});

// R3-27: the Goal's box writing the tag is a boundary in the undo history.

describe('上方改写 Goal 前后紧挨着的两次退格不并成一步（R3-27）', () => {
  it('删 z、上方改成 abc、十分之一秒后删 c：是两步，撤销一次回到 abc', () => {
    const form = dialog('body', 'xyz');
    form.expandGoal();
    form.backspace(14, 15);
    form.field('abc');
    form.backspace(14, 15);
    form.says('body\n\nGoal: ab', { from: 12, value: 'ab' });
    expect(undoDepth(form.state)).toBe(2);
    form.undo();
    form.says('body\n\nGoal: abc', { from: 12, value: 'abc' });
    form.redo();
    form.says('body\n\nGoal: ab', { from: 12, value: 'ab' });
  });

  it('上方没改时照旧并成一步；上方的值没变（只是跟着标签）也不分界', () => {
    const form = dialog('body', 'xyz');
    form.expandGoal();
    form.backspace(14, 15);
    form.field('xy');
    form.backspace(13, 14);
    form.says('body\n\nGoal: x', { from: 12, value: 'x' });
    expect(undoDepth(form.state)).toBe(1);
    form.undo();
    form.says('body\n\nGoal: xyz', { from: 12, value: 'xyz' });
  });
});

// R3-28: two empty tags at one place come back in the order they were in.

describe('同一个位置的两个空标签，删掉前一个再撤销：顺序和原来一样（R3-28）', () => {
  it('空的普通变量和空 Goal 挨着：退格删掉变量、撤销、再退格，删的还是变量，上方填的 Goal 照样写进消息', () => {
    const body = draftFromSegments([{ text: 'x' }, { variable: 'extra', value: '' }]);
    const form = new Dialog(goalDraft(body, 'ab'), 'ab');
    form.step({ changes: { from: 1, to: 9 }, userEvent: 'delete.backward' });
    form.field('');
    const names = () => heldTags(form.state).map((tag) => tag.name);
    expect(names()).toEqual(['extra', GOAL_TAG]);
    form.step(removeTagAt(form.state, 1, 'backward')!);
    expect(names()).toEqual([GOAL_TAG]);
    form.undo();
    expect(names()).toEqual(['extra', GOAL_TAG]);
    form.step(removeTagAt(form.state, 1, 'backward')!);
    expect(names()).toEqual([GOAL_TAG]);
    form.field('g');
    form.says('xg', { from: 1, value: 'g' });
  });
});
