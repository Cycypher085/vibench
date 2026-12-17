import { history, isolateHistory, redo, undo } from '@codemirror/commands';
import { EditorState, Transaction, type TransactionSpec } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import {
  boundFollowUp,
  boundSpec,
  collapseTag,
  draftOf,
  draftState,
  expandTag,
  heldTags,
  removeTagAt,
  restoreSpec,
  spreadSpec,
} from '../src/features/prompt-text/codemirror/tags.ts';
import { GOAL_TAG, draftGoal, goalDraft } from '../src/lib/new-session.ts';
import { draftFromSegments, draftSummary, pendingSpread, tagEdited } from '../src/lib/prompt-draft.ts';

// The session prompt editor's tags in CodeMirror (Issue #100): the document is the full text that
// goes out, and each variable's stretch is a range the editor keeps in step with every change. These
// run on EditorState alone, no DOM: where text typed at a tag's edge goes, what removes a tag, and
// what undo brings back.

const MERGE = draftFromSegments([
  { text: 'Merge ' },
  { variable: 'branch', value: 'vibench/7' },
  { text: ' into ' },
  { variable: 'target', value: 'master' },
  { text: '.\nAgain ' },
  { variable: 'target', value: 'master' },
  { text: '; notes: ' },
  { variable: 'extraRequirements', value: '' },
  { text: '\n' },
]);

/** An editor state with history, as the dialogs make it. */
function start(draft = MERGE): EditorState {
  return draftState(draft, [history()]);
}

/** One step the user takes, a history event of its own. */
function step(state: EditorState, spec: TransactionSpec): EditorState {
  return state.update({ ...spec, annotations: isolateHistory.of('full') }).state;
}

function undone(state: EditorState): EditorState {
  let next = state;
  undo({ state, dispatch: (tr) => (next = tr.state) });
  return next;
}

const tag = (state: EditorState, index: number) => heldTags(state)[index]!;
/** The state with its index-th tag expanded. */
const expandAt = (state: EditorState, index: number) => step(state, { effects: expandTag.of(tag(state, index).id) });

describe('建起来：文档就是全文，标签盖在值上', () => {
  it('draftOf 拿回同样的全文和标签', () => {
    expect(draftOf(start())).toEqual(MERGE);
  });
});

describe('展开、收起：只改显示，不改文字', () => {
  it('展开后文字一样，标签标为展开；收起回去', () => {
    const initial = start();
    const target = tag(initial, 1);
    const expanded = step(initial, { effects: expandTag.of(target.id) });
    expect(expanded.doc.toString()).toBe(MERGE.text);
    expect(tag(expanded, 1).expanded).toBe(true);
    expect(tag(step(expanded, { effects: collapseTag.of(target.id) }), 1).expanded).toBe(false);
  });
});

describe('在标签边上打字', () => {
  it('没展开的标签：前后打的字都在标签外面', () => {
    const target = tag(start(), 1);
    const before = step(start(), { changes: { from: target.from, insert: 'X' } });
    const after = step(start(), { changes: { from: target.to, insert: 'Y' } });
    expect(before.doc.sliceString(tag(before, 1).from, tag(before, 1).to)).toBe('master');
    expect(after.doc.sliceString(tag(after, 1).from, tag(after, 1).to)).toBe('master');
    expect(tag(after, 1).expanded).toBe(false);
  });

  it('展开的标签：在值的末尾、开头打字都算进值，标签算改过', () => {
    let state = expandAt(start(), 1);
    state = step(state, { changes: { from: tag(state, 1).to, insert: '-next' } });
    state = step(state, { changes: { from: tag(state, 1).from, insert: 'origin/' } });
    const draft = draftOf(state);
    expect(draft.text.slice(draft.tags[1]!.from, draft.tags[1]!.to)).toBe('origin/master-next');
    expect(tagEdited(draft, draft.tags[1]!)).toBe(true);
    expect(draft.tags[2]!.from).toBe(draft.text.indexOf('master', draft.tags[1]!.to));
  });

  it('空值的标签：展开后写的字都在值里；没展开时打的字在它前面', () => {
    const empty = tag(start(), 3);
    let state = expandAt(start(), 3);
    state = step(state, { changes: { from: tag(state, 3).from, insert: '只跑' } });
    state = step(state, { changes: { from: tag(state, 3).to, insert: '单元测试' } });
    expect(state.doc.sliceString(tag(state, 3).from, tag(state, 3).to)).toBe('只跑单元测试');
    const collapsed = step(start(), { changes: { from: empty.from, insert: 'x' } });
    expect([tag(collapsed, 3).from, tag(collapsed, 3).to]).toEqual([empty.from + 1, empty.from + 1]);
  });

  it('改动碰到没展开的标签里面（例如输入法）：它变成展开的、改过的', () => {
    const target = tag(start(), 1);
    const state = step(start(), { changes: { from: target.from + 1, to: target.from + 2, insert: 'A' } });
    expect(tag(state, 1)).toMatchObject({ expanded: true });
    expect(tagEdited(draftOf(state), draftOf(state).tags[1]!)).toBe(true);
  });
});

describe('删掉标签，撤销找回', () => {
  it('删掉整个没展开的标签（退格一次）：标签没了；撤销后文字和标签都回来', () => {
    const target = tag(start(), 0);
    const removed = step(start(), { changes: { from: target.from, to: target.to } });
    expect(removed.doc.toString()).toBe(MERGE.text.replace('vibench/7', ''));
    expect(heldTags(removed).map((held) => held.name)).toEqual(['target', 'target', 'extraRequirements']);
    expect(draftOf(undone(removed))).toEqual(MERGE);
  });

  it('选中一段连同标签一起删：标签没了；撤销都回来', () => {
    const target = tag(start(), 1);
    const removed = step(start(), { changes: { from: target.from - 6, to: target.to + 1 } });
    expect(heldTags(removed)).toHaveLength(3);
    expect(draftOf(undone(removed))).toEqual(MERGE);
  });

  it('展开的标签：只删掉值时标签还在（空了、改过）；连着外面的字一起删就没了', () => {
    const expanded = expandAt(start(), 1);
    const target = tag(expanded, 1);
    const emptied = step(expanded, { changes: { from: target.from, to: target.to } });
    expect(tag(emptied, 1)).toMatchObject({ name: 'target', expanded: true });
    expect(tag(emptied, 1).from).toBe(tag(emptied, 1).to);
    const gone = step(expanded, { changes: { from: target.from - 1, to: target.to } });
    expect(heldTags(gone)).toHaveLength(3);
  });

  it('空值的标签：在它的位置退格删掉它；撤销找回；删它前面的字不碰它', () => {
    const initial = start();
    const empty = tag(initial, 3);
    const spec = removeTagAt(initial, empty.from, 'backward');
    expect(spec).not.toBeNull();
    const removed = step(initial, spec!);
    expect(removed.doc.toString()).toBe(MERGE.text);
    expect(heldTags(removed)).toHaveLength(3);
    expect(draftOf(undone(removed))).toEqual(MERGE);
    const before = step(start(), { changes: { from: empty.from - 1, to: empty.from } });
    expect(heldTags(before)).toHaveLength(4);
  });

  it('退格、Delete 在没展开的标签边上整个删掉它；在展开的标签边上照常删一个字（交给编辑器）', () => {
    const initial = start();
    const target = tag(initial, 1);
    const back = removeTagAt(initial, target.to, 'backward');
    expect(back).toMatchObject({ changes: { from: target.from, to: target.to } });
    expect(removeTagAt(initial, target.from, 'forward')).toMatchObject({
      changes: { from: target.from, to: target.to },
    });
    expect(removeTagAt(initial, target.from + 3, 'backward')).toBeNull();
    const expanded = step(initial, { effects: expandTag.of(target.id) });
    expect(removeTagAt(expanded, target.to, 'backward')).toBeNull();
  });
});

describe('还原', () => {
  it('改过的标签还原成原来的值并收起；撤销回到改过的样子、展开着', () => {
    let state = expandAt(start(), 1);
    state = step(state, { changes: { from: tag(state, 1).from, to: tag(state, 1).to, insert: 'develop' } });
    const restored = step(state, restoreSpec(state, tag(state, 1).id)!);
    expect(draftOf(restored)).toEqual(MERGE);
    const back = undone(restored);
    expect(back.doc.sliceString(tag(back, 1).from, tag(back, 1).to)).toBe('develop');
    expect(tag(back, 1).expanded).toBe(true);
  });
});

describe('其余也改', () => {
  it('把同名、还是原值的其余处换成新值，它们展开着；撤销一次全部回去', () => {
    let state = expandAt(start(), 1);
    state = step(state, { changes: { from: tag(state, 1).from, to: tag(state, 1).to, insert: 'develop' } });
    const spread = pendingSpread(draftOf(state))!;
    const spreadState = step(state, spreadSpec(state, spread));
    expect(spreadState.doc.toString()).toBe('Merge vibench/7 into develop.\nAgain develop; notes: \n');
    expect(tag(spreadState, 2)).toMatchObject({ expanded: true });
    expect(pendingSpread(draftOf(spreadState))).toBeNull();
    expect(undone(spreadState).doc.toString()).toBe('Merge vibench/7 into develop.\nAgain master; notes: \n');
  });
});

// The new-session form's Goal (kb/plans/2026-11-21-session-goals-and-issue-materials.md「表单、模板与逐字
// 发送」): its tag is bound to the form's Goal field, so its text is always its value, whether the form
// changed it (boundSpec: setTagValue, outside the undo history) or the user typed in the editor. Removed,
// it stays removed whatever the form does; undo brings it back with the form's Goal of then (boundFollowUp).

const REWORK = draftFromSegments([{ text: 'Fix ' }, { variable: 'issueTitle', value: '登录' }, { text: '.' }]);
const HEAD = 'Fix 登录.\n\nGoal: ';

/** The form's Goal is now `value`: what the editor dispatches for it (nothing when the editor already says so). */
function tell(state: EditorState, value: string): EditorState {
  const spec = boundSpec(state, { name: GOAL_TAG, value });
  return spec ? state.update(spec).state : state;
}

/** The editor for the rework template with this Goal, told the form's Goal as the dialog tells it. */
function withGoal(goal: string): EditorState {
  return tell(start(goalDraft(REWORK, goal)), goal);
}

const goalTag = (state: EditorState) => heldTags(state).find((held) => held.bound);

/** Undo or redo as the editor dispatches it: the transaction, then what keeps the Goal's tag with the form. */
function viaEditor(state: EditorState, command: typeof undo): EditorState {
  let next = state;
  command({
    state,
    dispatch: (tr) => {
      const spec = boundFollowUp([tr]);
      next = spec ? tr.state.update(spec).state : tr.state;
    },
  });
  return next;
}

describe('Goal 标签（bound）：文字始终就是它的值', () => {
  it('收起着从表单改值：同一个事务换掉文字，value 跟着，仍收起，没被删；别的标签不动', () => {
    const state = tell(withGoal('设计筛选器'), '只设计手机筛选器');
    expect(state.doc.toString()).toBe(`${HEAD}只设计手机筛选器`);
    expect(goalTag(state)).toMatchObject({
      name: GOAL_TAG,
      from: HEAD.length,
      to: HEAD.length + 8,
      value: '只设计手机筛选器',
      expanded: false,
      bound: true,
    });
    expect(heldTags(state)[0]).toMatchObject({ name: 'issueTitle', from: 4, to: 6, expanded: false });
    expect(draftGoal(draftOf(state))).toBe('只设计手机筛选器');
  });

  it('空值改成有值、再清空：标签一直在，空的时候范围为空', () => {
    const empty = withGoal('');
    expect(empty.doc.toString()).toBe(HEAD);
    const filled = tell(empty, '只验证导出 CSV 的列顺序');
    expect(filled.doc.toString()).toBe(`${HEAD}只验证导出 CSV 的列顺序`);
    expect(goalTag(filled)).toMatchObject({ from: HEAD.length, to: filled.doc.length, value: '只验证导出 CSV 的列顺序', expanded: false });
    const cleared = tell(filled, '');
    expect(cleared.doc.toString()).toBe(HEAD);
    expect(goalTag(cleared)).toMatchObject({ from: HEAD.length, to: HEAD.length, value: '' });
  });

  it('展开着从表单改值：仍展开，不算改过变量（没有「还原」）', () => {
    let state = withGoal('设计筛选器');
    state = step(state, { effects: expandTag.of(goalTag(state)!.id) });
    state = tell(state, '只设计平板筛选器');
    expect(goalTag(state)).toMatchObject({ expanded: true, value: '只设计平板筛选器' });
    const draft = draftOf(state);
    expect(draft.tags.some((held) => tagEdited(draft, held))).toBe(false);
  });

  it('从表单改值不进撤销记录：撤销只撤编辑器里的改动，Goal 留着表单的值', () => {
    let state = withGoal('设计筛选器');
    state = step(state, { changes: { from: 0, insert: '先读记录。' } });
    state = tell(state, '只设计手机筛选器');
    const back = undone(state);
    expect(back.doc.toString()).toBe(`${HEAD}只设计手机筛选器`);
    expect(goalTag(back)!.value).toBe('只设计手机筛选器');
    expect(undone(back).doc.toString()).toBe(back.doc.toString());
  });

  it('值和文字一样时什么都不派发；标签删掉后只记下表单的值，不补回标签', () => {
    const state = withGoal('设计筛选器');
    expect(boundSpec(state, { name: GOAL_TAG, value: '设计筛选器' })).toBeNull();
    const goal = goalTag(state)!;
    const told = tell(step(state, { changes: { from: goal.from, to: goal.to } }), '只设计手机筛选器');
    expect(told.doc.toString()).toBe(HEAD);
    expect(goalTag(told)).toBeUndefined();
  });

  it('多行、首尾空白、看着像模板变量的文字：原样放进去', () => {
    const goal = '  第一行\n{{issueTitle}} 和 {{…}} 照写\n ';
    const state = tell(withGoal('x'), goal);
    expect(state.doc.toString()).toBe(`${HEAD}${goal}`);
    expect(goalTag(state)!.value).toBe(goal);
  });
});

describe('Goal 标签展开后在编辑器里改：value 跟着文字', () => {
  it('在末尾打字、整段清空：value 就是文字，不算改过变量；清空后标签还在、范围为空', () => {
    let state = withGoal('设计筛选器');
    state = step(state, { effects: expandTag.of(goalTag(state)!.id) });
    state = step(state, { changes: { from: goalTag(state)!.to, insert: '，两种布局' } });
    expect(goalTag(state)).toMatchObject({ value: '设计筛选器，两种布局', expanded: true });
    expect(draftSummary(draftOf(state), goalDraft(REWORK, '设计筛选器'))).toMatchObject({ textChanged: false, editedTags: 0 });
    const goal = goalTag(state)!;
    state = step(state, { changes: { from: goal.from, to: goal.to } });
    expect(goalTag(state)).toMatchObject({ from: HEAD.length, to: HEAD.length, value: '', expanded: true });
    expect(draftGoal(draftOf(state))).toBe('');
  });

  it('撤销、重做编辑器里的改动：value 跟着回去、再回来', () => {
    let state = withGoal('设计筛选器');
    state = step(state, { effects: expandTag.of(goalTag(state)!.id) });
    state = step(state, { changes: { from: goalTag(state)!.to, insert: '，两种布局' } });
    const back = viaEditor(state, undo);
    expect(goalTag(back)!.value).toBe('设计筛选器');
    expect(goalTag(viaEditor(back, redo))!.value).toBe('设计筛选器，两种布局');
  });
});

describe('删掉整个 Goal 标签，撤销找回', () => {
  it('删掉后表单改了 Goal：不补回；撤销时标签回来，写着表单现在的 Goal；重做又删掉，再撤销又回来', () => {
    let state = withGoal('设计筛选器');
    const goal = goalTag(state)!;
    state = step(state, { changes: { from: goal.from, to: goal.to } });
    state = tell(state, '只设计手机筛选器');
    expect(state.doc.toString()).toBe(HEAD);
    const back = viaEditor(state, undo);
    expect(back.doc.toString()).toBe(`${HEAD}只设计手机筛选器`);
    expect(goalTag(back)).toMatchObject({ value: '只设计手机筛选器', expanded: false, to: back.doc.length });
    const again = viaEditor(back, redo);
    expect(again.doc.toString()).toBe(HEAD);
    expect(goalTag(again)).toBeUndefined();
    const once = viaEditor(tell(again, '只设计平板筛选器'), undo);
    expect(once.doc.toString()).toBe(`${HEAD}只设计平板筛选器`);
    expect(goalTag(once)!.value).toBe('只设计平板筛选器');
  });

  it('删掉后表单没改：撤销照旧找回原来的文字，不另外派发', () => {
    let state = withGoal('设计筛选器');
    const goal = goalTag(state)!;
    state = step(state, { changes: { from: goal.from, to: goal.to } });
    let back = state;
    undo({
      state,
      dispatch: (tr) => {
        expect(boundFollowUp([tr])).toBeNull();
        back = tr.state;
      },
    });
    expect(draftOf(back)).toEqual(draftOf(withGoal('设计筛选器')));
  });

  it('空的 Goal 标签退格删掉，表单再填上：撤销时标签回来，写着填的值', () => {
    let state = withGoal('');
    state = step(state, removeTagAt(state, state.doc.length, 'backward')!);
    expect(goalTag(state)).toBeUndefined();
    state = tell(state, '按本次验证结果返工');
    expect(state.doc.toString()).toBe(HEAD);
    const back = viaEditor(state, undo);
    expect(back.doc.toString()).toBe(`${HEAD}按本次验证结果返工`);
    expect(goalTag(back)).toMatchObject({ from: HEAD.length, to: back.doc.length, value: '按本次验证结果返工' });
  });

  /** The text, the Goal's tag and the Goal the draft gives, each step checked against what it should be. */
  function says(state: EditorState, text: string, goal: { from: number; value: string } | null) {
    expect(state.doc.toString()).toBe(text);
    if (goal === null) {
      expect(goalTag(state)).toBeUndefined();
      return;
    }
    expect(goalTag(state)).toMatchObject({ from: goal.from, to: goal.from + goal.value.length, value: goal.value });
    expect(draftGoal(draftOf(state))).toBe(goal.value);
  }

  it('全选连正文一起删掉、表单改了 Goal：撤销、重做、再撤销、再重做，每一步全文和 Goal 都对，不抛错', () => {
    let state = tell(start(goalDraft({ text: 'abc', tags: [] }, 'xyz')), 'xyz');
    state = step(state, { changes: { from: 0, to: state.doc.length } });
    state = tell(state, 'newGoal');
    says(state, '', null);
    const back = viaEditor(state, undo);
    says(back, 'abc\n\nGoal: newGoal', { from: 11, value: 'newGoal' });
    const again = viaEditor(back, redo);
    says(again, '', null);
    const once = viaEditor(again, undo);
    says(once, 'abc\n\nGoal: newGoal', { from: 11, value: 'newGoal' });
    says(viaEditor(once, redo), '', null);
  });

  it('只删掉标签和它前面的空格、后面还有字：撤销、重做、再撤销，空格和后面的字都在原处', () => {
    const tagged = goalDraft({ text: 'abc', tags: [] }, 'xyz');
    let state = tell(start({ text: `${tagged.text}.end`, tags: tagged.tags }), 'xyz');
    state = step(state, { changes: { from: 10, to: 14 } });
    state = tell(state, 'newGoal');
    says(state, 'abc\n\nGoal:.end', null);
    const back = viaEditor(state, undo);
    says(back, 'abc\n\nGoal: newGoal.end', { from: 11, value: 'newGoal' });
    const again = viaEditor(back, redo);
    says(again, 'abc\n\nGoal:.end', null);
    says(viaEditor(again, undo), 'abc\n\nGoal: newGoal.end', { from: 11, value: 'newGoal' });
  });

  it('退格删掉 Goal 标签后接着退格：删 Goal 标签是单独的一步（普通标签不是），撤销一次只找回后来删的字，再撤销找回标签', () => {
    let state = withGoal('设计筛选器');
    // Ten milliseconds apart by the time given them, not the machine's: typing the history would join,
    // as it does for the plain tag below (R3-29).
    const typing = (spec: TransactionSpec, time: number) =>
      state.update({ ...spec, userEvent: 'delete', annotations: Transaction.time.of(time) }).state;
    state = typing(removeTagAt(state, state.doc.length, 'backward')!, 1000);
    state = typing({ changes: { from: state.doc.length - 1, to: state.doc.length } }, 1010);
    state = tell(state, '只设计手机筛选器');
    says(state, HEAD.slice(0, -1), null);
    const back = viaEditor(state, undo);
    says(back, HEAD, null);
    const both = viaEditor(back, undo);
    says(both, `${HEAD}只设计手机筛选器`, { from: HEAD.length, value: '只设计手机筛选器' });
    const redone = viaEditor(viaEditor(both, redo), redo);
    says(redone, HEAD.slice(0, -1), null);
    says(viaEditor(viaEditor(redone, undo), undo), `${HEAD}只设计手机筛选器`, { from: HEAD.length, value: '只设计手机筛选器' });
  });

  it('展开的 Goal 里改成「新」、再删光、再连前后的字一起删掉：撤销删标签那步，标签回到原处（空的）；再撤销，原来的 Goal 回到标签里', () => {
    let state = xyz('.end');
    state = step(state, { effects: expandTag.of(goalTag(state)!.id) });
    // As the dialog: the form's Goal follows the tag's text while the tag is there.
    const typing = (spec: TransactionSpec, userEvent: string) => {
      state = state.update({ ...spec, userEvent }).state;
      const tag = goalTag(state);
      if (tag) state = tell(state, state.doc.sliceString(tag.from, tag.to));
    };
    typing({ changes: { from: 11, to: 14, insert: '新' } }, 'input.type');
    typing({ changes: { from: 11, to: 12 } }, 'delete');
    says(state, 'abc\n\nGoal: .end', { from: 11, value: '' });
    typing({ changes: { from: 10, to: 12 } }, 'delete.backward');
    says(state, 'abc\n\nGoal:end', null);
    const back = viaEditor(state, undo);
    says(back, 'abc\n\nGoal: .end', { from: 11, value: '' });
    const before = viaEditor(back, undo);
    says(before, 'abc\n\nGoal: xyz.end', { from: 11, value: 'xyz' });
  });

  // R3 复核的反例（R3-13、R3-14）和自己补的：编辑器事务逐个派发，每一步核对全文和 Goal 标签。
  const XYZ = goalDraft({ text: 'abc', tags: [] }, 'xyz');

  /** `abc\n\nGoal: xyz` and `suffix` after it, the Goal's tag [11,14) collapsed, the form saying xyz. */
  function xyz(suffix = ''): EditorState {
    return tell(start({ text: `${XYZ.text}${suffix}`, tags: XYZ.tags }), 'xyz');
  }

  /** As an input method types: compose.start puts z before the tag, compose replaces [11,15) (z and the tag) with 四字词语. */
  function composed(suffix: string): EditorState {
    let state = xyz(suffix);
    state = state.update({ changes: { from: 11, insert: 'z' }, userEvent: 'input.type.compose.start' }).state;
    return state.update({ changes: { from: 11, to: 15, insert: '四字词语' }, userEvent: 'input.type.compose' }).state;
  }

  for (const suffix of ['', '.end']) {
    it(`组字时等长替换掉标签（后面${suffix ? `还有 ${suffix}` : '没有字'}）、表单改了 Goal：撤销、重做、再撤销、表单再改、再重做，每一步都对`, () => {
      let state = composed(suffix);
      says(state, `abc\n\nGoal: 四字词语${suffix}`, null);
      state = tell(state, 'newGoal');
      says(state, `abc\n\nGoal: 四字词语${suffix}`, null);
      const back = viaEditor(state, undo);
      says(back, `abc\n\nGoal: newGoal${suffix}`, { from: 11, value: 'newGoal' });
      const again = viaEditor(back, redo);
      says(again, `abc\n\nGoal: 四字词语${suffix}`, null);
      const once = viaEditor(again, undo);
      says(once, `abc\n\nGoal: newGoal${suffix}`, { from: 11, value: 'newGoal' });
      const told = tell(once, 'g2');
      says(told, `abc\n\nGoal: g2${suffix}`, { from: 11, value: 'g2' });
      const twice = viaEditor(told, redo);
      says(twice, `abc\n\nGoal: 四字词语${suffix}`, null);
      says(viaEditor(twice, undo), `abc\n\nGoal: g2${suffix}`, { from: 11, value: 'g2' });
    });
  }

  it('组字途中删掉标签、接着又组了几次字，表单再改 Goal：撤销一次回到组字前，写着表单的 Goal；重做回到组好的字', () => {
    let state = xyz('.end');
    state = state.update({ changes: { from: 11, insert: 'z' }, userEvent: 'input.type.compose.start' }).state;
    state = state.update({ changes: { from: 11, to: 15, insert: '四字' }, userEvent: 'input.type.compose' }).state;
    state = state.update({ changes: { from: 11, to: 13, insert: '四字词语' }, userEvent: 'input.type.compose' }).state;
    state = tell(state, 'newGoal');
    says(state, 'abc\n\nGoal: 四字词语.end', null);
    const back = viaEditor(state, undo);
    says(back, 'abc\n\nGoal: newGoal.end', { from: 11, value: 'newGoal' });
    const again = viaEditor(back, redo);
    says(again, 'abc\n\nGoal: 四字词语.end', null);
    says(viaEditor(again, undo), 'abc\n\nGoal: newGoal.end', { from: 11, value: 'newGoal' });
  });

  for (const suffix of ['', '.end']) {
    it(`只选中收起的标签、输入「新」（后面${suffix ? `还有 ${suffix}` : '没有字'}），表单没改：撤销、重做、再撤销、再重做，「新」一直在`, () => {
      let state = xyz(suffix);
      state = state.update({ changes: { from: 11, to: 14, insert: '新' }, userEvent: 'input.type' }).state;
      says(state, `abc\n\nGoal: 新${suffix}`, null);
      const back = viaEditor(state, undo);
      says(back, `abc\n\nGoal: xyz${suffix}`, { from: 11, value: 'xyz' });
      const again = viaEditor(back, redo);
      says(again, `abc\n\nGoal: 新${suffix}`, null);
      const once = viaEditor(again, undo);
      says(once, `abc\n\nGoal: xyz${suffix}`, { from: 11, value: 'xyz' });
      says(viaEditor(once, redo), `abc\n\nGoal: 新${suffix}`, null);
    });
  }

  it('只选中标签输入「新」，撤销后表单改了 Goal 再重做：「新」在、表单的 Goal 不留在文字里；再撤销写着表单的 Goal', () => {
    let state = xyz('.end');
    state = state.update({ changes: { from: 11, to: 14, insert: '新' }, userEvent: 'input.type' }).state;
    const back = tell(viaEditor(state, undo), 'newGoal');
    says(back, 'abc\n\nGoal: newGoal.end', { from: 11, value: 'newGoal' });
    const again = viaEditor(back, redo);
    says(again, 'abc\n\nGoal: 新.end', null);
    says(viaEditor(again, undo), 'abc\n\nGoal: newGoal.end', { from: 11, value: 'newGoal' });
  });

  it('删掉 Goal 前面的普通标签、表单再改 Goal：撤销时普通标签回到原处、仍收起，Goal 写着表单的值', () => {
    const draft = {
      text: 'a VAR xyz',
      tags: [
        { name: 'v', from: 2, to: 5, value: 'VAR', expanded: false },
        { name: GOAL_TAG, from: 6, to: 9, value: 'xyz', expanded: false, bound: true },
      ],
    };
    let state = step(tell(start(draft), 'xyz'), { changes: { from: 1, to: 5 } });
    state = tell(state, 'NEW!!');
    expect(draftOf(state)).toEqual({ text: 'a NEW!!', tags: [{ ...draft.tags[1], from: 2, to: 7, value: 'NEW!!' }] });
    const back = viaEditor(state, undo);
    expect(draftOf(back)).toEqual({ text: 'a VAR NEW!!', tags: [draft.tags[0], { ...draft.tags[1], to: 11, value: 'NEW!!' }] });
    const again = viaEditor(back, redo);
    expect(draftOf(again)).toEqual(draftOf(state));
    expect(draftOf(viaEditor(again, undo))).toEqual(draftOf(back));
  });
});

describe('普通标签（合并、Rebase 的弹层）：撤销的步数和以前一样', () => {
  const PLAIN = draftFromSegments([{ text: 'abc ' }, { variable: 'v', value: 'XYZ' }]);

  it('文末的标签退格删掉、再退格删掉空格：两下并成一步，撤销一次找回空格和标签', () => {
    let state = start(PLAIN);
    // Ten milliseconds apart by the time given them, not the machine's (R3-29).
    const typing = (spec: TransactionSpec, time: number) =>
      state.update({ ...spec, userEvent: 'delete.backward', annotations: Transaction.time.of(time) }).state;
    state = typing(removeTagAt(state, 7, 'backward')!, 1000);
    state = typing({ changes: { from: 3, to: 4 } }, 1010);
    expect(draftOf(state)).toEqual({ text: 'abc', tags: [] });
    const back = undone(state);
    expect(draftOf(back)).toEqual(PLAIN);
  });

  it('文末的空值标签：全选换成别的字，标签照旧留在换上的字后面', () => {
    const empty = draftFromSegments([{ text: 'notes: ' }, { variable: 'extra', value: '' }]);
    const state = step(start(empty), { changes: { from: 0, to: empty.text.length, insert: 'x' } });
    expect(draftOf(state)).toEqual({ text: 'x', tags: [{ name: 'extra', from: 1, to: 1, value: '', expanded: false }] });
  });
});

describe('整篇替换：空的 Goal 标签一起没了，不会挪到替换的文字后面', () => {
  const ONLY_GOAL = goalDraft({ text: '', tags: [] }, '');

  it('全选「Goal: 」换成别的字，再从上面填 Goal：标签已经没了，全文就是换上的字；撤销找回空标签，写着填的 Goal', () => {
    let state = tell(start(ONLY_GOAL), '');
    state = step(state, { changes: { from: 0, to: state.doc.length, insert: '只读这一段' } });
    expect(goalTag(state)).toBeUndefined();
    state = tell(state, '任务 A');
    expect(state.doc.toString()).toBe('只读这一段');
    const back = viaEditor(state, undo);
    expect(back.doc.toString()).toBe('Goal: 任务 A');
    expect(goalTag(back)).toMatchObject({ from: 6, to: 10, value: '任务 A' });
  });

  it('全选删掉：同样没了；只删标签前一个字、或展开后只清空值，标签照旧留着', () => {
    const cleared = step(tell(start(ONLY_GOAL), ''), { changes: { from: 0, to: 6 } });
    expect(goalTag(cleared)).toBeUndefined();
    const one = step(tell(start(ONLY_GOAL), ''), { changes: { from: 5, to: 6 } });
    expect(goalTag(one)).toMatchObject({ from: 5, to: 5 });
    let open = withGoal('设计筛选器');
    open = step(open, { effects: expandTag.of(goalTag(open)!.id) });
    open = step(open, { changes: { from: HEAD.length, to: open.doc.length } });
    expect(goalTag(open)).toMatchObject({ from: HEAD.length, to: HEAD.length, value: '' });
  });

  const BODY_EMPTY_GOAL = goalDraft({ text: '正文', tags: [] }, '');

  it('有正文、Goal 空着：删掉从正文后到文末的整段，标签没了，表单再填也不写到正文后面；撤销找回整段，写着填的 Goal', () => {
    let state = tell(start(BODY_EMPTY_GOAL), '');
    state = step(state, { changes: { from: 2, to: state.doc.length } });
    expect(state.doc.toString()).toBe('正文');
    expect(goalTag(state)).toBeUndefined();
    state = tell(state, '新目标');
    expect(state.doc.toString()).toBe('正文');
    const back = viaEditor(state, undo);
    expect(back.doc.toString()).toBe('正文\n\nGoal: 新目标');
    expect(goalTag(back)).toMatchObject({ from: 10, to: 13, value: '新目标' });
  });

  it('有正文、Goal 空着：只删标签前一个字、或只删「Goal: 」这几个字，标签照旧留着，表单填的写在它的位置', () => {
    const one = tell(step(tell(start(BODY_EMPTY_GOAL), ''), { changes: { from: 9, to: 10 } }), '新目标');
    expect(one.doc.toString()).toBe('正文\n\nGoal:新目标');
    expect(goalTag(one)).toMatchObject({ from: 9, to: 12, value: '新目标' });
    const label = tell(step(tell(start(BODY_EMPTY_GOAL), ''), { changes: { from: 4, to: 10 } }), '新目标');
    expect(label.doc.toString()).toBe('正文\n\n新目标');
    expect(goalTag(label)).toMatchObject({ from: 4, to: 7, value: '新目标' });
  });
});

describe('换一份草稿', () => {
  it('不带标签的纯文字也能建；EditorState 本身照常', () => {
    const state = draftState({ text: 'plain', tags: [] }, []);
    expect(draftOf(state)).toEqual({ text: 'plain', tags: [] });
    expect(state).toBeInstanceOf(EditorState);
  });
});
