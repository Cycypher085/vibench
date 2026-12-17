import type { ApiClient } from '@/lib/api/client.ts';
import type { Appearance, AppearanceSettings, SaveAppearanceInput } from '@/lib/api/types.ts';
import { ATTENTION_CATEGORIES, DEFAULT_REASON_CATEGORY } from '@/lib/attention.ts';
import { HUES, PRESETS, SIGNAL_SLOTS } from '@/lib/signal-scheme.ts';
import { apiError, type Stage } from './stage.ts';

// The account's appearance (kb/docs/server-api.md「外观」): the signal preset with nothing changed
// until the user saves (world.appearance), the whole settings saved each time and checked like the
// server's body (every name one it knows, nothing else; a lamp in grey is the Web's to refuse, not
// the server's), null back to the default. Every save is pushed to every page as appearance.updated,
// the page that saved included. A story fails a save with world.answers.saveAppearance (fail(…), or
// outcome_unknown for the hosted page's dropped connection), holds it with holdResponse, and plays a
// save on another device with appearanceSavedElsewhere.

export function appearanceCalls(stage: Stage): Pick<ApiClient, 'getAppearance' | 'saveAppearance'> {
  return {
    getAppearance: () => stage.answer('getAppearance', () => appearanceOf(stage)),
    saveAppearance: (input) => {
      stage.appearanceWrites.push(structuredClone(input));
      return stage.answer('saveAppearance', () => {
        check(input);
        return save(stage, input.settings);
      });
    },
  };
}

function save(stage: Stage, settings: AppearanceSettings | null): Appearance {
  stage.world.appearance = settings ? { settings: structuredClone(settings), updatedAt: stage.now() } : undefined;
  const appearance = appearanceOf(stage);
  stage.push({ type: 'appearance.updated', appearance: structuredClone(appearance) });
  return appearance;
}

function appearanceOf(stage: Stage): Appearance {
  const own = stage.world.appearance;
  return own
    ? { settings: structuredClone(own.settings), customized: true, updatedAt: own.updatedAt }
    : { settings: { preset: 'signal', colors: {}, reasons: {} }, customized: false, updatedAt: null };
}

const KEYS = ['preset', 'colors', 'reasons'];
const PRESET_NAMES = Object.keys(PRESETS);
const REASONS = Object.keys(DEFAULT_REASON_CATEGORY);
const CATEGORIES = ATTENTION_CATEGORIES.map(({ id }) => id);

/** The server's saveAppearanceBody: its first complaint in zod's words. */
function check(input: SaveAppearanceInput): void {
  const extraInput = Object.keys(input).find((key) => key !== 'settings');
  if (extraInput) refuse(`Unrecognized key: "${extraInput}"`, '');
  const settings: unknown = input.settings;
  if (settings === null) return;
  if (!isRecord(settings)) refuse('Invalid input: expected object', 'settings');
  const extra = Object.keys(settings).find((key) => !KEYS.includes(key));
  if (extra) refuse(`Unrecognized key: "${extra}"`, 'settings');
  if (!PRESET_NAMES.includes(settings.preset as string))
    refuse(`Invalid option: expected one of ${PRESET_NAMES.map((name) => `"${name}"`).join('|')}`, 'settings.preset');
  checkRecord(settings.colors, 'settings.colors', SIGNAL_SLOTS, HUES);
  checkRecord(settings.reasons, 'settings.reasons', REASONS, CATEGORIES);
}

function checkRecord(value: unknown, path: string, keys: readonly string[], values: readonly string[]): void {
  if (!isRecord(value)) refuse('Invalid input: expected record', path);
  for (const [key, held] of Object.entries(value)) {
    if (!keys.includes(key)) refuse(`Invalid key in record: "${key}"`, path);
    if (!values.includes(held as string)) refuse(`Invalid option: expected one of ${values.map((name) => `"${name}"`).join('|')}`, `${path}.${key}`);
  }
}

function refuse(message: string, path: string): never {
  throw apiError({ status: 400, code: 'invalid_request', message: `✖ ${message}${path ? `\n  → at ${path}` : ''}` });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
