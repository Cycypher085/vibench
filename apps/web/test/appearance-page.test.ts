import { describe, expect, it } from 'vitest';
import { ApiError, OutcomeUnknownError } from '../src/lib/api/client.ts';
import type { AppearanceSettings } from '../src/lib/api/types.ts';
import {
  canResetAll,
  hueChoices,
  LAMP_NOTE,
  presetQuestion,
  reasonsIn,
  resetQuestion,
  saveFailure,
  SLOT_GROUPS,
  SLOT_NAME,
  slotChanged,
  swatchColors,
  swatchNote,
} from '../src/lib/appearance-page.ts';
import { DEFAULT_REASON_CATEGORY } from '../src/lib/attention.ts';
import { HUES, schemeCss, SIGNAL_SLOTS } from '../src/lib/signal-scheme.ts';

// The appearance page (kb/plans/2026-11-10-theme-settings/appearance-settings.md「页面布局」「选色弹层」): what it
// says of the settings, worked out here so the components only show it. The settings it changes come
// from lib/signal-scheme.ts (withSlotColor, withPreset…), tested in test/signal-scheme.test.ts.

const signal = (more: Partial<AppearanceSettings> = {}): AppearanceSettings => ({ preset: 'signal', colors: {}, reasons: {}, ...more });

describe('四组可配置项', () => {
  it('按页面的顺序：Agent 的灯 4 项、待你处理的分类 4 项、工作流状态 7 项、验证结论 3 项，合起来就是 18 项', () => {
    expect(SLOT_GROUPS.map(({ id, slots }) => [id, slots.length])).toEqual([
      ['lamps', 4],
      ['categories', 4],
      ['workflow', 7],
      ['verdicts', 3],
    ]);
    expect(SLOT_GROUPS.flatMap(({ slots }) => slots)).toEqual(SIGNAL_SLOTS);
  });

  it('每一项有名字：灯是状态，分类是分类名，工作流是默认列名，结论是标签上的字', () => {
    expect(SLOT_NAME.work).toBe('工作中');
    expect(SLOT_NAME.ask).toBe('等你');
    expect(SLOT_NAME['cat-decide']).toBe('要你决定');
    expect(SLOT_NAME['wf-to-merge']).toBe('To Merge');
    expect(SLOT_NAME['verdict-needs-user']).toBe('待你确认');
    for (const slot of SIGNAL_SLOTS) expect(SLOT_NAME[slot]).not.toBe('');
  });

  it('灯的说明写出还用在哪里', () => {
    expect(LAMP_NOTE.work).toBe('也用于启动中、整理回报、发送中、时间线电流');
    expect(Object.keys(LAMP_NOTE)).toEqual(['work', 'ask', 'done', 'fault']);
  });
});

describe('选色弹层', () => {
  it('Agent 的灯 11 格，没有灰；其余各项 12 格，按色板的顺序', () => {
    for (const slot of ['work', 'ask', 'done', 'fault'] as const) {
      expect(hueChoices(slot)).toHaveLength(11);
      expect(hueChoices(slot)).not.toContain('grey');
    }
    expect(hueChoices('cat-stopped')).toEqual(HUES);
    expect(hueChoices('wf-backlog')).toEqual(HUES);
  });

  it('当前颜色那一格写「当前」，别的格写同组里正在用这个颜色的项', () => {
    const settings = signal();
    expect(swatchNote(settings, 'cat-decide', 'amber')).toBe('当前');
    expect(swatchNote(settings, 'cat-decide', 'yellow')).toBe('停下来了');
    expect(swatchNote(settings, 'cat-decide', 'red')).toBe('出了问题');
    expect(swatchNote(settings, 'cat-decide', 'blue')).toBe('');
    // Only the same group: the lamps' blue is no category's.
    expect(swatchNote(settings, 'cat-decide', 'blue')).toBe('');
    expect(swatchNote(settings, 'wf-in-progress', 'grey')).toBe('Backlog、To Do、Cancelled');
  });

  it('同组里几项同色时都写出来；按实际配色算，方案和改动都算上', () => {
    const settings: AppearanceSettings = { preset: 'colorblind', colors: { 'verdict-fail': 'blue' }, reasons: {} };
    expect(swatchNote(settings, 'verdict-needs-user', 'blue')).toBe('通过、不通过');
    expect(swatchNote(settings, 'work', 'teal')).toBe('当前');
    expect(swatchNote(settings, 'ask', 'teal')).toBe('工作中');
  });

  it('每格两半：上半是浅色的原始值，下半是深色的原始值', () => {
    expect(swatchColors('teal', 'light', 'normal')).toEqual({
      '--s-lamp': 'var(--hue-teal-lamp-light)',
      '--s-edge': 'var(--hue-teal-edge-light)',
      '--s-ground': 'var(--hue-teal-ground-light)',
      '--s-ink': 'var(--hue-teal-ink-light)',
    });
    expect(swatchColors('red', 'dark', 'normal')['--s-ground']).toBe('var(--hue-red-ground-dark)');
  });

  it('高对比时两半也按高对比画：框线是灯色，字向那一半的墨色加深，底色掺进灯色', () => {
    expect(swatchColors('red', 'dark', 'high')).toEqual({
      '--s-lamp': 'var(--hue-red-lamp-dark)',
      '--s-edge': 'var(--hue-red-lamp-dark)',
      '--s-ground': 'color-mix(in oklch, var(--hue-red-ground-dark), var(--hue-red-lamp-dark) 18%)',
      '--s-ink': 'color-mix(in oklab, var(--hue-red-ink-dark), var(--foreground-dark) 45%)',
    });
  });

  it('和页面用同一套公式：高对比的 CSS 里每一项也是这样写的（不带明暗后缀）', () => {
    const css = schemeCss({ scheme: { ...Object.fromEntries(SIGNAL_SLOTS.map((slot) => [slot, 'red'])) } as never, contrast: 'high' });
    expect(css).toContain('--sig-work-ground: color-mix(in oklch, var(--hue-red-ground), var(--hue-red-lamp) 18%);');
    expect(css).toContain('--sig-work-ink: color-mix(in oklab, var(--hue-red-ink), var(--foreground) 45%);');
  });
});

describe('已改', () => {
  it('和当前方案不同的项是「已改」；和方案相同的不算', () => {
    const settings: AppearanceSettings = { preset: 'colorblind', colors: { work: 'teal', ask: 'orange' }, reasons: {} };
    expect(slotChanged(settings, 'ask')).toBe(true);
    expect(slotChanged(settings, 'work')).toBe(false);
    expect(slotChanged(settings, 'done')).toBe(false);
  });
});

describe('换方案', () => {
  it('没改过颜色：直接换，不问', () => {
    expect(presetQuestion(signal({ reasons: { verification_missing: 'fault' } }), 'colorblind')).toBeUndefined();
  });

  it('改过颜色：先问，写出会丢掉几处颜色，归属不变', () => {
    const settings = signal({ colors: { work: 'teal', ask: 'orange', 'wf-done': 'blue' } });
    expect(presetQuestion(settings, 'colorblind')).toBe('换成「色弱友好」会丢掉你改过的 3 处颜色，分类归属不变。');
    expect(presetQuestion(settings, 'contrast')).toBe('换成「高对比」会丢掉你改过的 3 处颜色，分类归属不变。');
  });
});

describe('全部恢复默认', () => {
  it('信号楼、什么都没改过：不能点', () => {
    expect(canResetAll(signal())).toBe(false);
    // A colour the same as the preset's is no change.
    expect(canResetAll(signal({ colors: { work: 'blue' } }))).toBe(false);
  });

  it('换了方案、改了颜色或改了归属：能点', () => {
    expect(canResetAll({ preset: 'contrast', colors: {}, reasons: {} })).toBe(true);
    expect(canResetAll(signal({ colors: { work: 'teal' } }))).toBe(true);
    expect(canResetAll(signal({ reasons: { verification_missing: 'fault' } }))).toBe(true);
  });

  it('原地问的一句写出会还原几处颜色和几个原因的归属', () => {
    const colors = { work: 'teal', ask: 'orange', done: 'lime', 'wf-done': 'blue', 'verdict-pass': 'teal' } as const;
    expect(resetQuestion(signal({ colors, reasons: { verification_missing: 'fault' } }))).toBe(
      '恢复成信号楼的默认配色？你改过的 5 处颜色和 1 个原因的归属都会还原。',
    );
    expect(resetQuestion(signal({ colors: { work: 'teal' } }))).toBe('恢复成信号楼的默认配色？你改过的 1 处颜色都会还原。');
    expect(resetQuestion(signal({ reasons: { turn_end: 'decide', interrupted: 'fault' } }))).toBe(
      '恢复成信号楼的默认配色？你改过的 2 个原因的归属都会还原。',
    );
    expect(resetQuestion({ preset: 'colorblind', colors: {}, reasons: {} })).toBe('恢复成信号楼的默认配色？');
  });
});

describe('分类卡片里的原因', () => {
  it('按默认归属表的顺序列出归在这一类的原因', () => {
    expect(reasonsIn(signal(), 'stopped')).toEqual([
      'turn_end',
      'interrupted',
      'reopened',
      'usage_limit',
      'verification_missing',
      'review_missing',
    ]);
  });

  it('改过归属的原因移到新的分类', () => {
    const settings = signal({ reasons: { verification_missing: 'fault' } });
    expect(reasonsIn(settings, 'stopped')).not.toContain('verification_missing');
    expect(reasonsIn(settings, 'fault')).toEqual([
      'error',
      'resume_needed',
      'verification_failed',
      'merge_incomplete',
      'merge_verification_failed',
      'queue_failed',
      'verification_missing',
    ]);
    const all = (['fault', 'decide', 'stopped', 'wrapup'] as const).flatMap((category) => reasonsIn(settings, category));
    expect(all.toSorted()).toEqual(Object.keys(DEFAULT_REASON_CATEGORY).toSorted());
  });
});

describe('保存失败的说明', () => {
  it('Server 回了错误：没有保存上，加上原因；已经改回去了', () => {
    expect(saveFailure(new ApiError(500, 'internal', '连不上主机', 'ECONNREFUSED'))).toEqual({
      tone: 'fault',
      title: '没有保存上：连不上主机',
      code: 'internal',
      detail: 'ECONNREFUSED',
      note: '颜色已经改回去了。',
    });
  });

  it('托管页面不确定有没有保存上：不改回，以重新读到的为准', () => {
    expect(saveFailure(new OutcomeUnknownError('tunnel closed'))).toEqual({
      tone: 'caution',
      title: '不确定有没有保存上',
      code: 'outcome_unknown',
      detail: 'tunnel closed',
      note: '已经重新读取，页面上的颜色以读到的为准。',
    });
  });

  it('不是接口的错误：原样写出', () => {
    expect(saveFailure(new TypeError('Failed to fetch'))).toEqual({
      tone: 'fault',
      title: '没有保存上',
      detail: 'TypeError: Failed to fetch',
      note: '颜色已经改回去了。',
    });
  });
});
