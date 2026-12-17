import { describe, expect, it } from 'vitest';
import type { PromptSegment } from '../src/lib/api/types.ts';
import {
  type PromptDraft,
  type PromptTag,
  draftFromSegments,
  draftStatus,
  draftSummary,
  isParagraph,
  keptPromptTags,
  pendingSpread,
  readTagLabels,
  spreadChanges,
  tagEdited,
  tagLabel,
  tagStats,
  writeTagLabels,
} from '../src/lib/prompt-draft.ts';

// A prompt the server rendered, as the session prompt editor holds it (Issue #100): the full text
// that goes out, and over it the stretches each variable filled in, shown as tags until expanded.

const MERGE: PromptSegment[] = [
  { text: 'Merge ' },
  { variable: 'branch', value: 'vibench/7' },
  { text: ' into ' },
  { variable: 'target', value: 'master' },
  { text: '.\nThen check ' },
  { variable: 'target', value: 'master' },
  { text: ' again; notes: ' },
  { variable: 'extraRequirements', value: '' },
  { text: '\n' },
];

/** The text with `insert` in place of from–to, the tags after it moved as the editor moves them (inside the edited tag). */
function edit(draft: PromptDraft, tag: PromptTag, insert: string): PromptDraft {
  const delta = insert.length - (tag.to - tag.from);
  return {
    text: draft.text.slice(0, tag.from) + insert + draft.text.slice(tag.to),
    tags: draft.tags.map((held) =>
      held === tag
        ? { ...held, to: held.to + delta, expanded: true }
        : held.from >= tag.to
          ? { ...held, from: held.from + delta, to: held.to + delta }
          : held,
    ),
  };
}

describe('draftFromSegments：分段拼成全文，每个变量一段区间', () => {
  it('全文就是段拼起来；区间盖住代入的值，空值是零长度的区间；都没展开', () => {
    const draft = draftFromSegments(MERGE);
    expect(draft.text).toBe('Merge vibench/7 into master.\nThen check master again; notes: \n');
    expect(draft.tags.map((tag) => [tag.name, draft.text.slice(tag.from, tag.to), tag.value, tag.expanded])).toEqual([
      ['branch', 'vibench/7', 'vibench/7', false],
      ['target', 'master', 'master', false],
      ['target', 'master', 'master', false],
      ['extraRequirements', '', '', false],
    ]);
    expect(draftFromSegments([])).toEqual({ text: '', tags: [] });
  });
});

describe('改没改：draftSummary、tagEdited', () => {
  const original = draftFromSegments(MERGE);

  it('只展开、不改：没有改动', () => {
    const expanded = { ...original, tags: original.tags.map((tag) => ({ ...tag, expanded: true })) };
    expect(draftSummary(expanded, original)).toEqual({ changed: false, textChanged: false, editedTags: 0 });
    expect(tagEdited(expanded, expanded.tags[1]!)).toBe(false);
  });

  it('改了一处变量的值：只算变量改了，模板文字没改', () => {
    const changed = edit(original, original.tags[1]!, 'develop');
    expect(tagEdited(changed, changed.tags[1]!)).toBe(true);
    expect(draftSummary(changed, original)).toEqual({ changed: true, textChanged: false, editedTags: 1 });
  });

  it('改了模板文字：变量没改；两样都改了两样都算', () => {
    const typed = { text: `${original.text}只跑单元测试`, tags: original.tags };
    expect(draftSummary(typed, original)).toEqual({ changed: true, textChanged: true, editedTags: 0 });
    const both = edit(typed, typed.tags[0]!, 'main');
    expect(draftSummary(both, original)).toEqual({ changed: true, textChanged: true, editedTags: 1 });
  });

  it('删掉一个标签算改了文字', () => {
    const tag = original.tags[0]!;
    const removed = {
      text: original.text.slice(0, tag.from) + original.text.slice(tag.to),
      tags: original.tags.slice(1).map((held) => ({ ...held, from: held.from - 9, to: held.to - 9 })),
    };
    expect(draftSummary(removed, original)).toMatchObject({ changed: true, textChanged: true });
  });

  it('空值里写了字：算改了这一处变量', () => {
    const changed = edit(original, original.tags[3]!, '只跑单元测试');
    expect(draftSummary(changed, original)).toEqual({ changed: true, textChanged: false, editedTags: 1 });
  });
});

describe('Goal 的标签（bound）：值就是它的文字，不算改过，不提示其余也改', () => {
  const goal = (from: number, value: string): PromptTag => ({
    from,
    to: from + value.length,
    name: 'goal',
    value,
    expanded: false,
    bound: true,
  });

  it('tagEdited、draftSummary 跳过它：文字和记下的值不一样也不算改了变量', () => {
    const draft = { text: 'Goal: 新的', tags: [goal(6, '旧的')] };
    expect(tagEdited(draft, draft.tags[0]!)).toBe(false);
    expect(draftSummary(draft, { text: 'Goal: 旧的', tags: [goal(6, '旧的')] })).toEqual({
      changed: true,
      textChanged: false,
      editedTags: 0,
    });
  });

  it('pendingSpread 跳过它：既不是改过的那处，也不是「其余」', () => {
    const plainGoal = (from: number, value: string): PromptTag => ({ from, to: from + value.length, name: 'goal', value, expanded: true });
    expect(pendingSpread({ text: '旧的 / 新的', tags: [plainGoal(0, '旧的'), goal(5, '旧的')] })).toBeNull();
    expect(pendingSpread({ text: '新的 / 旧的', tags: [plainGoal(0, '旧的'), goal(5, '旧的')] })).toBeNull();
  });
});

describe('弹层底部的状态 draftStatus', () => {
  const clean = '没有改动：按提示词页的合并提示词发送。';
  it('没改写原来那句；改了说改了什么；空白说为什么不能开始', () => {
    expect(draftStatus({ changed: false, textChanged: false, editedTags: 0 }, false, clean)).toBe(clean);
    expect(draftStatus({ changed: true, textChanged: true, editedTags: 1 }, false, clean)).toBe(
      '改了提示词的文字，改了 1 处变量。发出去的是你改过的全文。',
    );
    expect(draftStatus({ changed: true, textChanged: false, editedTags: 2 }, false, clean)).toBe('改了 2 处变量。发出去的是你改过的全文。');
    expect(draftStatus({ changed: true, textChanged: true, editedTags: 0 }, true, clean)).toBe('提示词不能为空或只有空白，改好才能开始。');
  });
});

describe('其余也改：pendingSpread、spreadChanges', () => {
  const original = draftFromSegments(MERGE);

  it('改了一处 target，另一处还是原值：提示其余 1 处，换上之后全文里都是新值', () => {
    const changed = edit(original, original.tags[1]!, 'develop');
    const spread = pendingSpread(changed);
    expect(spread).toMatchObject({ name: 'target', value: 'master', next: 'develop' });
    expect(spread!.targets.map((tag) => tag.from)).toEqual([changed.tags[2]!.from]);
    let text = changed.text;
    for (const change of [...spreadChanges(spread!)].reverse())
      text = text.slice(0, change.from) + change.insert + text.slice(change.to);
    expect(text).toBe('Merge vibench/7 into develop.\nThen check develop again; notes: \n');
  });

  it('没有同名的其余处、其余处也改过了、值或新值有换行：不提示', () => {
    expect(pendingSpread(original)).toBeNull();
    const branch = edit(original, original.tags[0]!, 'main');
    expect(pendingSpread(branch)).toBeNull();
    const first = edit(original, original.tags[1]!, 'develop');
    expect(pendingSpread(edit(first, first.tags[2]!, 'main'))).toBeNull();
    const lines = edit(original, original.tags[1]!, 'dev\nelop');
    expect(pendingSpread(lines)).toBeNull();
  });
});

describe('标签上写什么：tagLabel、isParagraph、tagStats', () => {
  const tag = (value: string, name = 'target'): PromptTag => ({
    from: 0,
    to: value.length,
    name,
    value,
    expanded: false,
  });

  it('「名称」写变量名；「值」写值，空的写「空」', () => {
    expect(tagLabel(tag('master'), 'name')).toBe('target');
    expect(tagLabel(tag('master'), 'value')).toBe('master');
    expect(tagLabel(tag(''), 'value')).toBe('空');
  });

  it('「值」：长路径只留末尾，别的长值留开头；多行只写第一行', () => {
    const path = '/Users/me/.claude/projects/-Users-me-Code-demo/22222222-execution.jsonl';
    expect(tagLabel(tag(path), 'value')).toBe('…/-Users-me-Code-demo/22222222-execution.jsonl');
    expect(tagLabel(tag('a'.repeat(60)), 'value')).toBe(`${'a'.repeat(40)}…`);
    expect(tagLabel(tag('第一行\n第二行'), 'value')).toBe('第一行…');
  });

  it('段落型：值有换行或很长，并且单独占着整行', () => {
    const report = '验证没通过\n1. 登录失败\n2. 计数不对';
    const text = `Report:\n${report}\nEnd`;
    const alone = { from: 8, to: 8 + report.length, name: 'lastVerificationReport', value: report, expanded: false };
    expect(isParagraph(text, alone)).toBe(true);
    expect(isParagraph(`Report: ${report}\nEnd`, { ...alone, from: 8, to: 8 + report.length })).toBe(false);
    const short = 'master';
    expect(isParagraph(`x\n${short}\ny`, { from: 2, to: 8, name: 'target', value: short, expanded: false })).toBe(
      false,
    );
  });

  it('字数按字符数，行数按换行；空值 0 行', () => {
    expect(tagStats('验证没通过\n两处')).toEqual({ chars: 8, lines: 2 });
    expect(tagStats('')).toEqual({ chars: 0, lines: 0 });
  });
});

describe('刷新前交接的标签 keptPromptTags', () => {
  const draft = draftFromSegments(MERGE);

  it('合法的原样认下（连同展开）', () => {
    const tags = draft.tags.map((tag, index) => ({ ...tag, expanded: index === 1 }));
    expect(keptPromptTags(tags, draft.text)).toEqual(tags);
  });

  it('Goal 的标签：bound 留着，值取它现在的文字，收起的照样收起', () => {
    const kept = { from: 6, to: 8, name: 'goal', value: '旧的', expanded: false, bound: true };
    expect(keptPromptTags([kept], 'Goal: 新的')).toEqual([{ ...kept, value: '新的' }]);
    expect(keptPromptTags([{ ...kept, bound: 'yes' }], 'Goal: 新的')).toBeUndefined();
  });

  it('越界、重叠、倒序、字段不对：整组不认', () => {
    const [a, b] = draft.tags as [PromptTag, PromptTag];
    for (const bad of [
      'tags',
      [{ ...a, to: draft.text.length + 1 }],
      [{ ...a, from: -1 }],
      [a, { ...b, from: a.from }],
      [b, a],
      [{ ...a, name: 1 }],
      [{ ...a, expanded: 'yes' }],
      [{ ...a, to: a.from - 1 }],
      [null],
    ])
      expect(keptPromptTags(bad, draft.text)).toBeUndefined();
  });
});

describe('「标签：名称 | 值」记在浏览器里', () => {
  it('读写同一个键；读不到、读到别的值、读写出错都当作「名称」', () => {
    const held = new Map<string, string>();
    const storage = {
      getItem: (key: string) => held.get(key) ?? null,
      setItem: (key: string, value: string) => void held.set(key, value),
    };
    expect(readTagLabels(() => storage)).toBe('name');
    writeTagLabels(() => storage, 'value');
    expect(held.get('vibench:prompt-tag-labels')).toBe('value');
    expect(readTagLabels(() => storage)).toBe('value');
    held.set('vibench:prompt-tag-labels', 'other');
    expect(readTagLabels(() => storage)).toBe('name');
    const broken = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
    };
    expect(readTagLabels(() => broken)).toBe('name');
    expect(() => writeTagLabels(() => broken, 'value')).not.toThrow();
    expect(readTagLabels(() => undefined)).toBe('name');
  });
});
