import type { MutationOptions } from '@tanstack/react-query';
import { OutcomeUnknownError } from './api/client.ts';
import type { Appearance, AppearanceSettings, SaveAppearanceInput } from './api/types.ts';
import { mutationKeys } from './mutation-keys.ts';
import type { ServerSync } from './sync.ts';

type AppearanceSync = Pick<ServerSync, 'startAppearanceSave' | 'appearanceSaved' | 'appearanceNotSaved'>;

/**
 * Saving the account's appearance (kb/plans/2026-11-10-theme-settings/appearance-settings.md 决策 6): the whole
 * settings each time, null back to the default. Shown at once; the saves leave one after another in
 * the order they were made (one scope for every page), and the last one's answer is what stays. A
 * save that fails goes back to what the server last said and reads it again; one whose outcome is
 * unknown (the hosted page's connection dropped) is only read again, and what is read is what holds.
 * app/queries.ts `useSaveAppearance` is these options; test/appearance-save.test.ts runs them as they are.
 */
export function appearanceSaveOptions(
  save: (input: SaveAppearanceInput) => Promise<Appearance>,
  sync: AppearanceSync,
): MutationOptions<Appearance, Error, AppearanceSettings | null> {
  return {
    mutationKey: mutationKeys.appearance,
    scope: { id: 'appearance' },
    mutationFn: (settings) => save({ settings }),
    onMutate: (settings) => {
      sync.startAppearanceSave(settings);
    },
    onSuccess: (appearance) => sync.appearanceSaved(appearance),
    onError: (error) => sync.appearanceNotSaved(!(error instanceof OutcomeUnknownError)),
  };
}
