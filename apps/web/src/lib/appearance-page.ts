import { ApiError, OutcomeUnknownError } from './api/client.ts';
import type { AppearancePreset, AppearanceSettings, AttentionReason } from './api/types.ts';
import { type AttentionCategory, attentionCategory, DEFAULT_REASON_CATEGORY } from './attention.ts';
import {
  changedColors,
  changedReasons,
  type Contrast,
  type Hue,
  HUES,
  huePaint,
  LAMP_SLOTS,
  PRESETS,
  resolveScheme,
  type SignalSlot,
} from './signal-scheme.ts';

// What the appearance page says of the account's settings (kb/plans/2026-11-10-theme-settings/appearance-settings.md
// 「页面布局」「选色弹层」「生效、保存与同步」): the groups and the names of what can be changed, what each
// swatch says, the questions asked in place, the failure at the top. The new settings themselves come
// from lib/signal-scheme.ts (withSlotColor, withReasonCategory, withPreset).

export type SlotGroupId = 'lamps' | 'categories' | 'workflow' | 'verdicts';

/** The four groups of the page, in its order, each slot once: together they are SIGNAL_SLOTS. */
export const SLOT_GROUPS: readonly { id: SlotGroupId; slots: readonly SignalSlot[] }[] = [
  { id: 'lamps', slots: LAMP_SLOTS },
  { id: 'categories', slots: ['cat-fault', 'cat-decide', 'cat-stopped', 'cat-wrapup'] },
  {
    id: 'workflow',
    slots: ['wf-backlog', 'wf-todo', 'wf-in-progress', 'wf-in-review', 'wf-to-merge', 'wf-done', 'wf-cancelled'],
  },
  { id: 'verdicts', slots: ['verdict-pass', 'verdict-fail', 'verdict-needs-user'] },
];

/** What a slot is called on the page and in the swatch sheet: the state, the category, the column, the verdict's tag. */
export const SLOT_NAME: Record<SignalSlot, string> = {
  work: '工作中',
  ask: '等你',
  done: '完成',
  fault: '出错',
  'cat-fault': '出了问题',
  'cat-decide': '要你决定',
  'cat-stopped': '停下来了',
  'cat-wrapup': '可以收尾',
  'wf-backlog': 'Backlog',
  'wf-todo': 'To Do',
  'wf-in-progress': 'In Progress',
  'wf-in-review': 'In Review',
  'wf-to-merge': 'To Merge',
  'wf-done': 'Done',
  'wf-cancelled': 'Cancelled',
  'verdict-pass': '通过',
  'verdict-fail': '不通过',
  'verdict-needs-user': '待你确认',
};

/** Where else a lamp's colour is used, under its name. */
export const LAMP_NOTE: Record<(typeof LAMP_SLOTS)[number], string> = {
  work: '也用于启动中、整理回报、发送中、时间线电流',
  ask: '提问、plan、权限卡片；herdr 在等你；在等你的总数',
  done: '回合完成、设备在线、herdr 已完成',
  fault: '出错、发送失败',
};

function groupOf(slot: SignalSlot): readonly SignalSlot[] {
  return SLOT_GROUPS.find(({ slots }) => slots.includes(slot))!.slots;
}

/** The colours a slot can take: an Agent's lamp never grey (it could not be told from one that is off). */
export function hueChoices(slot: SignalSlot): readonly Hue[] {
  return (LAMP_SLOTS as readonly SignalSlot[]).includes(slot) ? HUES.filter((hue) => hue !== 'grey') : HUES;
}

/**
 * What a swatch says beside its colour's name: 当前 for the slot's own colour, else the slots of the
 * same group painted in it now (preset and changes both), so that two of a kind can share a colour
 * knowingly; '' for none.
 */
export function swatchNote(settings: AppearanceSettings, slot: SignalSlot, hue: Hue): string {
  const { scheme } = resolveScheme(settings);
  if (scheme[slot] === hue) return '当前';
  return groupOf(slot)
    .filter((other) => other !== slot && scheme[other] === hue)
    .map((other) => SLOT_NAME[other])
    .join('、');
}

export type SwatchColors = Record<'--s-lamp' | '--s-edge' | '--s-ground' | '--s-ink', string>;

/**
 * A half of a swatch (light above, dark below), whatever the page's theme: --s-lamp/edge/ground/ink
 * at that theme's raw values of the colour, drawn as the scheme draws it (high contrast included).
 */
export function swatchColors(hue: Hue, theme: 'light' | 'dark', contrast: Contrast): SwatchColors {
  const paint = huePaint(hue, contrast, theme);
  return { '--s-lamp': paint.lamp, '--s-edge': paint.edge, '--s-ground': paint.ground, '--s-ink': paint.ink };
}

/** 已改: the slot is painted otherwise than its preset has it. */
export function slotChanged(settings: AppearanceSettings, slot: SignalSlot): boolean {
  return changedColors(settings).includes(slot);
}

/**
 * What is asked before another preset is taken, under the cards: the colours changed are dropped, the
 * reasons stay. Nothing to ask (undefined) when no colour was changed: it is taken at once.
 */
export function presetQuestion(settings: AppearanceSettings, preset: AppearancePreset): string | undefined {
  const colors = changedColors(settings).length;
  if (colors === 0) return undefined;
  return `换成「${PRESETS[preset].label}」会丢掉你改过的 ${colors} 处颜色，分类归属不变。`;
}

/** 全部恢复默认 does something: another preset, a colour changed or a reason moved. */
export function canResetAll(settings: AppearanceSettings): boolean {
  return settings.preset !== 'signal' || changedColors(settings).length > 0 || changedReasons(settings).length > 0;
}

/** What is asked in place before 全部恢复默认: how many colours and reasons go back. */
export function resetQuestion(settings: AppearanceSettings): string {
  const colors = changedColors(settings).length;
  const reasons = changedReasons(settings).length;
  const lost = [colors > 0 && `${colors} 处颜色`, reasons > 0 && `${reasons} 个原因的归属`].filter(Boolean);
  return `恢复成信号楼的默认配色？${lost.length > 0 ? `你改过的 ${lost.join('和 ')}都会还原。` : ''}`;
}

/** The reasons in a category as the user grouped them, in the order of the default grouping. */
export function reasonsIn(settings: AppearanceSettings, category: AttentionCategory): AttentionReason[] {
  return (Object.keys(DEFAULT_REASON_CATEGORY) as AttentionReason[]).filter(
    (reason) => attentionCategory(reason, settings.reasons) === category,
  );
}

export interface SaveFailure {
  tone: 'fault' | 'caution';
  title: string;
  code?: string;
  /** Raw text, as it came. */
  detail?: string;
  note: string;
}

/**
 * Why a save did not hold, at the top of the page. The colours went back to what the server last
 * said (lib/appearance-save.ts); an outcome unknown (the hosted page's connection dropped) is read
 * again instead, and what is read holds.
 */
export function saveFailure(error: unknown): SaveFailure {
  if (error instanceof OutcomeUnknownError)
    return {
      tone: 'caution',
      title: '不确定有没有保存上',
      code: error.code,
      detail: error.detail,
      note: '已经重新读取，页面上的颜色以读到的为准。',
    };
  if (error instanceof ApiError)
    return {
      tone: 'fault',
      title: `没有保存上：${error.message}`,
      code: error.code,
      detail: error.detail,
      note: '颜色已经改回去了。',
    };
  return { tone: 'fault', title: '没有保存上', detail: String(error), note: '颜色已经改回去了。' };
}
