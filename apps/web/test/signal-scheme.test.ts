import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AppearanceSettings } from '../src/lib/api/types.ts';
import {
  changedColors,
  changedReasons,
  DEFAULT_APPEARANCE,
  DEFAULT_SCHEME,
  HUE_LABEL,
  HUES,
  LAMP_SLOTS,
  optimisticAppearance,
  presetScheme,
  PRESETS,
  resolveScheme,
  sanitizeAppearance,
  schemeCss,
  SIGNAL_SLOTS,
  SIGNAL_USES,
  slotClass,
  type SignalSlot,
  VERDICT_SLOT,
  WORKFLOW_SLOT,
  withPreset,
  withReasonCategory,
  withSlotColor,
  workflowPaint,
} from '../src/lib/signal-scheme.ts';

// kb/plans/2026-11-10-theme-settings/signal-colors.md「数据变动」: index.css has two layers of variables. The palette
// (--hue-<colour>-<use>) is a light and a dark raw value per use, picked by data-theme; the assignment
// (--sig-<slot>-<use>) points each slot at a colour of the palette, once for both themes. DEFAULT_SCHEME
// says the same as the assignment layer; this keeps them from drifting apart.

const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8');
const SLOTS = Object.keys(DEFAULT_SCHEME) as SignalSlot[];

/** The declarations of the first rule whose selector is exactly `selector`. */
function block(selector: string): string {
  const start = css.indexOf(`\n${selector} {`);
  expect(start, selector).toBeGreaterThan(-1);
  const indent = selector.match(/^ */)![0];
  return css.slice(start, css.indexOf(`\n${indent}}`, start));
}

describe('默认配色', () => {
  it('18 项，按总 plan 的默认色', () => {
    expect(DEFAULT_SCHEME).toEqual({
      work: 'blue',
      ask: 'amber',
      done: 'green',
      fault: 'red',
      'cat-fault': 'red',
      'cat-decide': 'amber',
      'cat-stopped': 'yellow',
      'cat-wrapup': 'green',
      'wf-backlog': 'grey',
      'wf-todo': 'grey',
      'wf-in-progress': 'blue',
      'wf-in-review': 'amber',
      'wf-to-merge': 'green',
      'wf-done': 'green',
      'wf-cancelled': 'grey',
      'verdict-pass': 'green',
      'verdict-fail': 'red',
      'verdict-needs-user': 'amber',
    });
  });

  it('工作流的七种和验证结论的三种各有一项', () => {
    expect(WORKFLOW_SLOT).toEqual({
      backlog: 'wf-backlog',
      todo: 'wf-todo',
      in_progress: 'wf-in-progress',
      in_review: 'wf-in-review',
      to_merge: 'wf-to-merge',
      done: 'wf-done',
      cancelled: 'wf-cancelled',
    });
    expect(VERDICT_SLOT).toEqual({ pass: 'verdict-pass', fail: 'verdict-fail', needs_user: 'verdict-needs-user' });
  });

  it('工作流的颜色按类型取，不认识的类型（以后的列）是中性灰', () => {
    expect(workflowPaint('in_progress')).toBe('wf-in-progress');
    expect(workflowPaint('cancelled')).toBe('wf-cancelled');
    expect(workflowPaint('archive')).toBe('neutral');
    expect(workflowPaint('toString')).toBe('neutral');
  });

  it('项类是 sig-<项>，不认识的原因用 sig-neutral', () => {
    expect(slotClass('work')).toBe('sig-work');
    expect(slotClass('cat-decide')).toBe('sig-cat-decide');
    expect(slotClass('neutral')).toBe('sig-neutral');
  });
});

describe('index.css 和 DEFAULT_SCHEME 一致', () => {
  const root = block(':root');
  const dark = block(":root[data-theme='dark']");

  it('分配层：每项的四种用法都指向默认色的同一用法，只写在 :root', () => {
    for (const slot of SLOTS)
      for (const use of SIGNAL_USES) {
        expect(root, `${slot} ${use}`).toContain(`--sig-${slot}-${use}: var(--hue-${DEFAULT_SCHEME[slot]}-${use});`);
        expect(dark).not.toContain(`--sig-${slot}-${use}:`);
      }
  });

  it('色板层：每种颜色的每种用法有浅色、深色两个原始值，:root 指向浅色，深色那一段指向深色', () => {
    for (const hue of HUES)
      for (const use of SIGNAL_USES) {
        const name = `--hue-${hue}-${use}`;
        expect(root, name).toMatch(new RegExp(`\\n\\s*${name}-light: [^;]+;`));
        expect(root, name).toMatch(new RegExp(`\\n\\s*${name}-dark: [^;]+;`));
        expect(root, name).toContain(`${name}: var(${name}-light);`);
        expect(dark, name).toContain(`${name}: var(${name}-dark);`);
      }
  });

  it('每一项都有项类，把 --s-lamp/edge/ground/ink 指向这一项；sig-neutral 固定是灰', () => {
    for (const slot of SLOTS) {
      const rule = block(`  .sig-${slot}`);
      for (const use of SIGNAL_USES) expect(rule, slot).toContain(`--s-${use}: var(--sig-${slot}-${use});`);
    }
    const neutral = block('  .sig-neutral');
    for (const use of SIGNAL_USES) expect(neutral).toContain(`--s-${use}: var(--hue-grey-${use});`);
  });

  it('色板是总 plan 的 12 种颜色，按色板顺序，各有中文名', () => {
    expect(HUES).toEqual(['red', 'orange', 'amber', 'yellow', 'lime', 'green', 'teal', 'blue', 'indigo', 'purple', 'pink', 'grey']);
    expect(HUES.map((hue) => HUE_LABEL[hue])).toEqual(['红', '橙', '琥珀', '黄', '黄绿', '绿', '青', '蓝', '靛', '紫', '粉', '灰']);
  });

  it('纸色和墨色也有浅色、深色两个原始值（选色弹层的两半画在上面），--card 和 --foreground 指向当前明暗的那个', () => {
    for (const name of ['--card', '--foreground']) {
      expect(root, name).toMatch(new RegExp(`\\n\\s*${name}-light: oklch\\([^;]+\\);`));
      expect(root, name).toMatch(new RegExp(`\\n\\s*${name}-dark: oklch\\([^;]+\\);`));
      expect(root, name).toContain(`${name}: var(${name}-light);`);
      expect(dark, name).toContain(`${name}: var(${name}-dark);`);
    }
  });

  it('旧的灯色和待你处理的黄已删掉', () => {
    expect(css).not.toMatch(/--lamp-(amber|green|red)\b/);
    expect(css).not.toMatch(/--pending-/);
  });
});


// kb/plans/2026-11-10-theme-settings/appearance-settings.md「Web 的配色」: the account keeps a preset and what
// the user changed from it; the Web resolves them into the colour of each slot and writes the slots
// that differ from the default as CSS over the assignment layer.

const settings = (patch: Partial<AppearanceSettings> = {}): AppearanceSettings => ({ ...DEFAULT_APPEARANCE, ...patch });

/** The declarations of a scheme's CSS, as `name: value` without the semicolon. */
function declarations(text: string): string[] {
  return [...text.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, name, value]) => `${name}: ${value}`);
}

describe('方案', () => {
  it('三个方案：信号楼（默认）、色弱友好、高对比', () => {
    expect(Object.keys(PRESETS)).toEqual(['signal', 'colorblind', 'contrast']);
    expect(PRESETS.signal).toMatchObject({ label: '信号楼', colors: {}, contrast: 'normal' });
    expect(PRESETS.colorblind).toMatchObject({ label: '色弱友好', contrast: 'normal' });
    expect(PRESETS.contrast).toMatchObject({ label: '高对比', colors: {}, contrast: 'high' });
    for (const preset of Object.values(PRESETS)) expect(preset.note).not.toBe('');
  });

  it('色弱友好：完成类改成蓝，进行中改成青，出错仍是红', () => {
    const scheme = presetScheme('colorblind');
    for (const slot of ['done', 'cat-wrapup', 'wf-to-merge', 'wf-done', 'verdict-pass'] as const) expect(scheme[slot], slot).toBe('blue');
    expect(scheme.work).toBe('teal');
    expect(scheme['wf-in-progress']).toBe('teal');
    for (const slot of ['fault', 'cat-fault', 'verdict-fail'] as const) expect(scheme[slot], slot).toBe('red');
    expect(scheme.ask).toBe('amber');
  });

  it('信号楼和高对比的颜色就是默认配色', () => {
    expect(presetScheme('signal')).toEqual(DEFAULT_SCHEME);
    expect(presetScheme('contrast')).toEqual(DEFAULT_SCHEME);
  });

  it('Agent 的四种灯不能选灰：灰灯和熄灭分不开', () => {
    expect(LAMP_SLOTS).toEqual(['work', 'ask', 'done', 'fault']);
  });

  it('18 项按设置页的顺序', () => {
    expect(SIGNAL_SLOTS).toEqual(Object.keys(DEFAULT_SCHEME));
    expect(SIGNAL_SLOTS).toHaveLength(18);
  });
});

describe('resolveScheme', () => {
  it('没有改动是默认配色，普通对比', () => {
    expect(resolveScheme(DEFAULT_APPEARANCE)).toEqual({ scheme: DEFAULT_SCHEME, contrast: 'normal' });
  });

  it('先默认，再方案，最后是用户的改动', () => {
    const { scheme, contrast } = resolveScheme(settings({ preset: 'colorblind', colors: { done: 'purple', ask: 'pink' } }));
    expect(scheme.done).toBe('purple');
    expect(scheme.ask).toBe('pink');
    expect(scheme.work).toBe('teal');
    expect(scheme['wf-done']).toBe('blue');
    expect(scheme['cat-stopped']).toBe('yellow');
    expect(contrast).toBe('normal');
  });

  it('高对比在改过的颜色上也是高对比', () => {
    expect(resolveScheme(settings({ preset: 'contrast', colors: { work: 'teal' } }))).toEqual({
      scheme: { ...DEFAULT_SCHEME, work: 'teal' },
      contrast: 'high',
    });
  });
});

describe('schemeCss', () => {
  it('默认配色是空串：首帧什么都不插', () => {
    expect(schemeCss(resolveScheme(DEFAULT_APPEARANCE))).toBe('');
    // A change back to what the preset has is no change.
    expect(schemeCss(resolveScheme(settings({ colors: { work: 'blue' } })))).toBe('');
  });

  it('改了一项只写这一项的四种用法，指向新颜色的同一用法', () => {
    const text = schemeCss(resolveScheme(settings({ colors: { work: 'teal' } })));
    expect(declarations(text)).toEqual(SIGNAL_USES.map((use) => `--sig-work-${use}: var(--hue-teal-${use})`));
  });

  it('选择器比 index.css 的 :root 更具体：不管 <style> 插在样式表前面还是后面都盖得住', () => {
    const text = schemeCss(resolveScheme(settings({ colors: { work: 'teal' } })));
    expect(text.startsWith(':root:root {')).toBe(true);
    expect(text.trimEnd().endsWith('}')).toBe(true);
    expect(text.match(/[{}]/g)).toEqual(['{', '}']);
  });

  it('色弱友好写和默认不同的七项', () => {
    const text = schemeCss(resolveScheme(settings({ preset: 'colorblind' })));
    const slots = new Set(declarations(text).map((line) => line.match(/^--sig-(.+)-(lamp|edge|ground|ink):/)![1]));
    expect([...slots]).toEqual(['work', 'done', 'cat-wrapup', 'wf-in-progress', 'wf-to-merge', 'wf-done', 'verdict-pass']);
    expect(declarations(text)).toHaveLength(7 * 4);
  });

  it('高对比：每一项都写，框线用灯的颜色，文字向墨色加深（在 oklab 里混，色相不转），底色掺进灯色', () => {
    const text = schemeCss(resolveScheme(settings({ preset: 'contrast', colors: { work: 'teal' } })));
    const lines = declarations(text);
    expect(lines).toHaveLength(18 * 4);
    expect(lines).toContain('--sig-work-lamp: var(--hue-teal-lamp)');
    expect(lines).toContain('--sig-work-edge: var(--hue-teal-lamp)');
    expect(lines).toContain('--sig-work-ink: color-mix(in oklab, var(--hue-teal-ink), var(--foreground) 45%)');
    expect(lines).toContain('--sig-work-ground: color-mix(in oklch, var(--hue-teal-ground), var(--hue-teal-lamp) 18%)');
    expect(lines).toContain('--sig-cat-fault-edge: var(--hue-red-lamp)');
    expect(lines).toContain('--sig-wf-todo-ink: color-mix(in oklab, var(--hue-grey-ink), var(--foreground) 45%)');
  });
});

describe('sanitizeAppearance', () => {
  it('不是对象时是默认', () => {
    for (const value of [null, undefined, 'signal', 1, [], true]) expect(sanitizeAppearance(value), String(value)).toEqual(DEFAULT_APPEARANCE);
  });

  it('认识的都留下', () => {
    const kept: AppearanceSettings = {
      preset: 'colorblind',
      colors: { work: 'indigo', 'wf-done': 'grey', 'verdict-needs-user': 'orange' },
      reasons: { verification_missing: 'fault', merge_ready: 'decide' },
    };
    expect(sanitizeAppearance(structuredClone(kept))).toEqual(kept);
  });

  it('不认识的方案当信号楼；不认识的项、颜色、原因、分类丢掉；Agent 的灯选灰也丢掉', () => {
    expect(
      sanitizeAppearance({
        preset: 'neon',
        colors: { work: 'grey', ask: 'chartreuse', 'wf-archive': 'red', 'wf-done': 'grey', done: 'teal' },
        reasons: { future_reason: 'fault', turn_end: 'later', interrupted: 'wrapup' },
        extra: true,
      }),
    ).toEqual({ preset: 'signal', colors: { 'wf-done': 'grey', done: 'teal' }, reasons: { interrupted: 'wrapup' } });
    expect(sanitizeAppearance({ preset: 'contrast' })).toEqual({ preset: 'contrast', colors: {}, reasons: {} });
    expect(sanitizeAppearance({ preset: 'toString', colors: 'blue', reasons: [] })).toEqual(DEFAULT_APPEARANCE);
  });

  it('原型上的名字不算：__proto__、toString 这类键丢掉', () => {
    const raw = JSON.parse('{"preset":"signal","colors":{"__proto__":{"work":"teal"},"constructor":"red"},"reasons":{"toString":"fault","__proto__":"fault"}}');
    expect(sanitizeAppearance(raw)).toEqual(DEFAULT_APPEARANCE);
  });

  it('主机给的字符串不会进 CSS：生成的 CSS 里只有色板里的颜色名', () => {
    const raw = {
      preset: 'contrast',
      colors: { work: 'teal;}body{display:none', 'ask;}html{color:red': 'red', done: 'red) ; x' },
      reasons: {},
    };
    const text = schemeCss(resolveScheme(sanitizeAppearance(raw)));
    expect(text).not.toMatch(/body|html|display|;\s*x/);
    expect(text.match(/[{}]/g)).toEqual(['{', '}']);
    for (const [, hue] of text.matchAll(/--hue-([a-z]+)-/g)) expect(HUES).toContain(hue);
  });

  it('不改传进来的对象，返回新的', () => {
    const raw = { preset: 'signal', colors: { work: 'teal' }, reasons: {} };
    const clean = sanitizeAppearance(raw);
    expect(clean).not.toBe(raw);
    expect(clean.colors).not.toBe(raw.colors);
  });
});

describe('改过的颜色和归属', () => {
  it('changedColors：和当前方案不同的项，按项的顺序；和方案相同的不算', () => {
    expect(changedColors(DEFAULT_APPEARANCE)).toEqual([]);
    expect(changedColors(settings({ preset: 'colorblind', colors: { 'wf-done': 'grey', done: 'blue', ask: 'pink' } }))).toEqual(['ask', 'wf-done']);
    expect(changedColors(settings({ colors: { work: 'blue' } }))).toEqual([]);
  });

  it('changedReasons：和默认归属不同的原因，按默认归属表（分类）的顺序；改回默认的不算', () => {
    expect(changedReasons(DEFAULT_APPEARANCE)).toEqual([]);
    expect(changedReasons(settings({ reasons: { verification_missing: 'fault', turn_end: 'stopped', plan: 'wrapup' } }))).toEqual([
      'plan',
      'verification_missing',
    ]);
  });
});

describe('改设置：每次都得到完整的新设置，只记差异', () => {
  it('withSlotColor：改成方案里的颜色就是去掉这一项', () => {
    const teal = withSlotColor(DEFAULT_APPEARANCE, 'work', 'teal');
    expect(teal).toEqual(settings({ colors: { work: 'teal' } }));
    expect(withSlotColor(teal, 'work', 'blue')).toEqual(DEFAULT_APPEARANCE);
    // In the colourblind preset done is blue: green there is a change.
    expect(withSlotColor(settings({ preset: 'colorblind' }), 'done', 'green').colors).toEqual({ done: 'green' });
    expect(withSlotColor(settings({ preset: 'colorblind', colors: { done: 'green' } }), 'done', 'blue').colors).toEqual({});
    expect(DEFAULT_APPEARANCE).toEqual({ preset: 'signal', colors: {}, reasons: {} });
  });

  it('withReasonCategory：改回默认归属就是去掉这一条', () => {
    const moved = withReasonCategory(DEFAULT_APPEARANCE, 'verification_missing', 'fault');
    expect(moved.reasons).toEqual({ verification_missing: 'fault' });
    expect(withReasonCategory(moved, 'verification_missing', 'stopped').reasons).toEqual({});
  });

  it('withPreset：换方案丢掉改过的颜色，归属不变', () => {
    const before = settings({ preset: 'signal', colors: { work: 'teal' }, reasons: { plan: 'stopped' } });
    expect(withPreset(before, 'contrast')).toEqual({ preset: 'contrast', colors: {}, reasons: { plan: 'stopped' } });
    expect(before.colors).toEqual({ work: 'teal' });
  });
});

describe('optimisticAppearance：保存发出时先显示的样子', () => {
  it('新设置马上显示，算作改过；时间留着上一次的，等回答', () => {
    const held = { settings: DEFAULT_APPEARANCE, customized: true, updatedAt: '2026-11-11T01:00:00.000Z' };
    expect(optimisticAppearance(settings({ colors: { work: 'teal' } }), held)).toEqual({
      settings: settings({ colors: { work: 'teal' } }),
      customized: true,
      updatedAt: '2026-11-11T01:00:00.000Z',
    });
    expect(optimisticAppearance(settings(), undefined)).toEqual({ settings: DEFAULT_APPEARANCE, customized: true, updatedAt: null });
  });

  it('null 是恢复默认：信号楼、没有改动、不算改过', () => {
    const held = { settings: settings({ colors: { work: 'teal' } }), customized: true, updatedAt: '2026-11-11T01:00:00.000Z' };
    expect(optimisticAppearance(null, held)).toEqual({ settings: DEFAULT_APPEARANCE, customized: false, updatedAt: null });
  });
});
