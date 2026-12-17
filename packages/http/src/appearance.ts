// Account-level colour settings (外观设置): which colours the signal slots use and which category an
// attention reason counts in. The server stores the differences from the default and checks that
// every name is one it knows; the presets and the default colours live in the web. kb/docs/server-api.md
// "外观" has the rules.

import type { AttentionReason } from './issues.ts';

export type AppearanceHue =
  | 'red'
  | 'orange'
  | 'amber'
  | 'yellow'
  | 'lime'
  | 'green'
  | 'teal'
  | 'blue'
  | 'indigo'
  | 'purple'
  | 'pink'
  | 'grey';

export type AppearanceSlot =
  | 'work'
  | 'ask'
  | 'done'
  | 'fault'
  | 'cat-fault'
  | 'cat-decide'
  | 'cat-stopped'
  | 'cat-wrapup'
  | 'wf-backlog'
  | 'wf-todo'
  | 'wf-in-progress'
  | 'wf-in-review'
  | 'wf-to-merge'
  | 'wf-done'
  | 'wf-cancelled'
  | 'verdict-pass'
  | 'verdict-fail'
  | 'verdict-needs-user';

/** The categories of the 待你处理 filter. */
export type AppearanceCategory = 'fault' | 'decide' | 'stopped' | 'wrapup';

export type AppearancePreset = 'signal' | 'colorblind' | 'contrast';

export interface AppearanceSettings {
  preset: AppearancePreset;
  /** Only the slots changed from the preset. */
  colors: Partial<Record<AppearanceSlot, AppearanceHue>>;
  /** Only the reasons moved from their default category. */
  reasons: Partial<Record<AttentionReason, AppearanceCategory>>;
}

/**
 * GET /api/appearance, and PUT with the same answer. No row: preset signal, nothing changed,
 * customized false, updatedAt null.
 */
export interface Appearance {
  settings: AppearanceSettings;
  /** The user has saved settings of their own. */
  customized: boolean;
  /** When the user last saved; null while it is the default. */
  updatedAt: string | null;
}

/** PUT /api/appearance. null drops the saved row: back to the default. */
export interface SaveAppearanceInput {
  settings: AppearanceSettings | null;
}
