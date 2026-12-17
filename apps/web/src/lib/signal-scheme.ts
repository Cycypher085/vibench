import type {
  Appearance,
  AppearanceCategory,
  AppearanceHue,
  AppearancePreset,
  AppearanceSettings,
  AppearanceSlot,
  AttentionReason,
} from './api/types.ts';
import { ATTENTION_CATEGORIES, DEFAULT_REASON_CATEGORY } from './attention.ts';
import type { WorkflowType } from './workflow-state.ts';

// The signal colours (kb/plans/2026-11-10-theme-settings/index.md): each slot is a thing on screen with one
// meaning (Agent at work, a category of 待你处理, a workflow state, a verdict), painted in a colour of
// a fixed palette. index.css has the two layers: the palette (--hue-<colour>-<use>, a light and a dark
// value each) and the assignment (--sig-<slot>-<use>), which DEFAULT_SCHEME mirrors
// (test/signal-scheme.test.ts keeps the two the same). Components pick a slot, never a colour:
// `sig-<slot>` on an element, then bg-s-lamp, border-s-edge, bg-s-ground, text-s-ink.
//
// The account's appearance (kb/plans/2026-11-10-theme-settings/appearance-settings.md) is a preset and what the
// user changed from it: resolveScheme turns it into the colour of each slot, schemeCss into CSS over
// the assignment layer (app/signal-scheme.ts puts it on the page, lib/signal-cache.ts keeps it for
// the first frame). The presets and the defaults live here only: the server checks names, nothing more.

/** A colour of the palette (12, @vibench/http's), in the palette's order. */
export type Hue = AppearanceHue;
export const HUES: readonly Hue[] = [
  'red',
  'orange',
  'amber',
  'yellow',
  'lime',
  'green',
  'teal',
  'blue',
  'indigo',
  'purple',
  'pink',
  'grey',
];
export const HUE_LABEL: Record<Hue, string> = {
  red: '红',
  orange: '橙',
  amber: '琥珀',
  yellow: '黄',
  lime: '黄绿',
  green: '绿',
  teal: '青',
  blue: '蓝',
  indigo: '靛',
  purple: '紫',
  pink: '粉',
  grey: '灰',
};

/** Each colour in four uses: a round lamp and a square mark, a frame's edge, its ground, text on it. */
export const SIGNAL_USES = ['lamp', 'edge', 'ground', 'ink'] as const;
export type SignalUse = (typeof SIGNAL_USES)[number];

/** A thing on screen that has a colour the user can change (@vibench/http's). */
export type SignalSlot = AppearanceSlot;

/**
 * What a lamp says, not its colour (components/signals.tsx `Lamp`): the Agent at work, waiting on
 * you (an answer, an approval, issues that wait in all), done or online, a fault, each painted as the
 * slot of the same name; an issue that waits on you, and its main session, in the category of its
 * reason (`cat-<category>`, lib/attention.ts `attentionLamp`); idle (white: a draft, a process there
 * and not asking) and off (unlit) are neutral and never change.
 */
export type LampTone = 'work' | 'ask' | 'done' | 'fault' | CategoryLamp | 'idle' | 'off';

/** The lamp of an issue that waits on you: its reason's category, painted as that category's slot. */
type CategoryLamp = `cat-${AppearanceCategory}`;

/** What gets a colour: a slot, or `neutral`, the grey of a reason the Web does not know (never assigned). */
export type SignalPaint = SignalSlot | 'neutral';

export const DEFAULT_SCHEME: Record<SignalSlot, Hue> = {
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
};

/** The 18 slots in the order of the appearance page: the Agent's lamps, the categories, the workflow, the verdicts. */
export const SIGNAL_SLOTS = Object.keys(DEFAULT_SCHEME) as readonly SignalSlot[];

/** The Agent's lamps: never grey, which cannot be told from a lamp that is off. */
export const LAMP_SLOTS = ['work', 'ask', 'done', 'fault'] as const satisfies readonly SignalSlot[];

/** How strongly a scheme is drawn: high puts frames in the lamp's colour, text darker, grounds fuller. */
export type Contrast = 'normal' | 'high';

export interface Preset {
  label: string;
  /** What it is for, under its name. */
  note: string;
  /** The slots it paints otherwise than the default. */
  colors: Partial<Record<SignalSlot, Hue>>;
  contrast: Contrast;
}

/**
 * The three built-in schemes (spec「方案」). Colourblind tells done from a fault by blue and red, which
 * stay apart for red-green colour blindness, and work by teal (its lamp breathes as well). High
 * contrast has the default colours drawn stronger (schemeCss).
 */
export const PRESETS: Record<AppearancePreset, Preset> = {
  signal: { label: '信号楼', note: '默认', colors: {}, contrast: 'normal' },
  colorblind: {
    label: '色弱友好',
    note: '不靠红绿区分',
    colors: {
      work: 'teal',
      done: 'blue',
      'cat-wrapup': 'blue',
      'wf-in-progress': 'teal',
      'wf-to-merge': 'blue',
      'wf-done': 'blue',
      'verdict-pass': 'blue',
    },
    contrast: 'normal',
  },
  contrast: { label: '高对比', note: '户外、强光', colors: {}, contrast: 'high' },
};

/** The appearance of an account that never saved one: the signal preset, nothing changed. */
export const DEFAULT_APPEARANCE: Readonly<AppearanceSettings> = Object.freeze({
  preset: 'signal',
  colors: Object.freeze({}),
  reasons: Object.freeze({}),
});

/** Every slot's colour in a preset, before the user's changes. */
export function presetScheme(preset: AppearancePreset): Record<SignalSlot, Hue> {
  return { ...DEFAULT_SCHEME, ...PRESETS[preset].colors };
}

/**
 * The settings as the Web can use them: only the preset, slots, colours, reasons and categories it
 * knows, a lamp never grey; an unknown preset is the signal one. The hosted page does not trust what
 * the host sends, and the CSS is made of these names only (schemeCss), never of the host's strings.
 */
export function sanitizeAppearance(value: unknown): AppearanceSettings {
  if (!isRecord(value)) return { preset: 'signal', colors: {}, reasons: {} };
  const preset = typeof value.preset === 'string' && Object.hasOwn(PRESETS, value.preset) ? (value.preset as AppearancePreset) : 'signal';
  const colors: Partial<Record<SignalSlot, Hue>> = {};
  if (isRecord(value.colors))
    for (const slot of SIGNAL_SLOTS) {
      const hue = Object.hasOwn(value.colors, slot) ? value.colors[slot] : undefined;
      if (!HUES.includes(hue as Hue)) continue;
      if (hue === 'grey' && (LAMP_SLOTS as readonly string[]).includes(slot)) continue;
      colors[slot] = hue as Hue;
    }
  const reasons: Partial<Record<AttentionReason, AppearanceCategory>> = {};
  if (isRecord(value.reasons))
    for (const reason of Object.keys(DEFAULT_REASON_CATEGORY) as AttentionReason[]) {
      const category = Object.hasOwn(value.reasons, reason) ? value.reasons[reason] : undefined;
      if (ATTENTION_CATEGORIES.some(({ id }) => id === category)) reasons[reason] = category as AppearanceCategory;
    }
  return { preset, colors, reasons };
}

export interface ResolvedScheme {
  scheme: Record<SignalSlot, Hue>;
  contrast: Contrast;
}

/** Each slot's colour: the default, then the preset's, then the user's change. */
export function resolveScheme(settings: AppearanceSettings): ResolvedScheme {
  return {
    scheme: { ...presetScheme(settings.preset), ...settings.colors },
    contrast: PRESETS[settings.preset].contrast,
  };
}

/**
 * The CSS that paints the slots as resolved, over index.css's assignment layer: '' for the default.
 * Normal contrast writes the slots whose colour is not the default's, each use at the same use of its
 * colour. High contrast writes every slot: the edge is the lamp's colour, the ink mixed towards the
 * text colour and the ground towards the lamp, which deepens it by day and by night alike (--foreground
 * runs the other way at night). The ink mixes in oklab: in oklch the hue would turn on its way to the
 * text colour's (red ink went purple by day). `:root:root` outranks index.css's `:root`, wherever the <style> ends
 * up beside the stylesheet (the first-frame script puts it in before the stylesheet's link).
 */
export function schemeCss({ scheme, contrast }: ResolvedScheme): string {
  const lines: string[] = [];
  for (const slot of SIGNAL_SLOTS) {
    const hue = scheme[slot];
    if (contrast === 'normal' && hue === DEFAULT_SCHEME[slot]) continue;
    const paint = huePaint(hue, contrast);
    for (const use of SIGNAL_USES) lines.push(`--sig-${slot}-${use}: ${paint[use]};`);
  }
  return lines.length === 0 ? '' : `:root:root {\n${lines.map((line) => `  ${line}`).join('\n')}\n}\n`;
}

/**
 * A colour in its four uses as a scheme draws them (schemeCss): each use at the same use of the
 * colour, or high contrast's edge, ground and ink. `theme` takes one theme's raw values and its text
 * colour, whatever the page's (the swatch sheet's halves); without it the page's own.
 */
export function huePaint(hue: Hue, contrast: Contrast, theme?: 'light' | 'dark'): Record<SignalUse, string> {
  const at = theme ? `-${theme}` : '';
  const raw = (use: SignalUse) => `var(--hue-${hue}-${use}${at})`;
  if (contrast === 'normal') return { lamp: raw('lamp'), edge: raw('edge'), ground: raw('ground'), ink: raw('ink') };
  return {
    lamp: raw('lamp'),
    edge: raw('lamp'),
    ground: `color-mix(in oklch, ${raw('ground')}, ${raw('lamp')} 18%)`,
    ink: `color-mix(in oklab, ${raw('ink')}, var(--foreground${at}) 45%)`,
  };
}

/** The slots painted otherwise than the preset has them (已改, 已微调), in the slots' order. */
export function changedColors(settings: AppearanceSettings): SignalSlot[] {
  const preset = presetScheme(settings.preset);
  return SIGNAL_SLOTS.filter((slot) => settings.colors[slot] !== undefined && settings.colors[slot] !== preset[slot]);
}

/** The reasons moved out of their default category. */
export function changedReasons(settings: AppearanceSettings): AttentionReason[] {
  return (Object.keys(DEFAULT_REASON_CATEGORY) as AttentionReason[]).filter(
    (reason) => settings.reasons[reason] !== undefined && settings.reasons[reason] !== DEFAULT_REASON_CATEGORY[reason],
  );
}

/** The settings with `slot` in `hue`; the preset's own colour is no change, so it is dropped. */
export function withSlotColor(settings: AppearanceSettings, slot: SignalSlot, hue: Hue): AppearanceSettings {
  const colors = { ...settings.colors };
  if (presetScheme(settings.preset)[slot] === hue) delete colors[slot];
  else colors[slot] = hue;
  return { ...settings, colors };
}

/** The settings with `reason` in `category`; its default category is no change, so it is dropped. */
export function withReasonCategory(settings: AppearanceSettings, reason: AttentionReason, category: AppearanceCategory): AppearanceSettings {
  const reasons = { ...settings.reasons };
  if (DEFAULT_REASON_CATEGORY[reason] === category) delete reasons[reason];
  else reasons[reason] = category;
  return { ...settings, reasons };
}

/** Another preset: the colours changed from the one before are dropped, the reasons stay where they were moved. */
export function withPreset(settings: AppearanceSettings, preset: AppearancePreset): AppearanceSettings {
  return { preset, colors: {}, reasons: { ...settings.reasons } };
}

/**
 * What the page shows while a save is on its way: the settings sent, or the default for null (back
 * to the default). The time is the last save's until the answer brings the new one.
 */
export function optimisticAppearance(settings: AppearanceSettings | null, held: Appearance | undefined): Appearance {
  if (settings === null) return { settings: { preset: 'signal', colors: {}, reasons: {} }, customized: false, updatedAt: null };
  return { settings, customized: true, updatedAt: held?.updatedAt ?? null };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The class that points --s-lamp/edge/ground/ink at a slot's colour. */
export function slotClass(slot: SignalPaint): string {
  return `sig-${slot}`;
}

/** A workflow state's slot, by its type: a board column keeps its colour when the user renames it. */
export const WORKFLOW_SLOT: Record<WorkflowType, SignalSlot> = {
  backlog: 'wf-backlog',
  todo: 'wf-todo',
  in_progress: 'wf-in-progress',
  in_review: 'wf-in-review',
  to_merge: 'wf-to-merge',
  done: 'wf-done',
  cancelled: 'wf-cancelled',
};

/** A workflow type's slot, the one way to ask it by a type that comes from data: the neutral grey for one this version does not know. */
export function workflowPaint(type: string): SignalPaint {
  return Object.hasOwn(WORKFLOW_SLOT, type) ? WORKFLOW_SLOT[type as WorkflowType] : 'neutral';
}

export const VERDICT_SLOT = {
  pass: 'verdict-pass',
  fail: 'verdict-fail',
  needs_user: 'verdict-needs-user',
} as const satisfies Record<string, SignalSlot>;
