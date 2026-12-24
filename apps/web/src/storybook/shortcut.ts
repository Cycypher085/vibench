import { userEvent } from 'storybook/test';
import { mac } from '@/app/shortcuts.tsx';
import type { ShortcutKey } from '@/lib/shortcuts.ts';

/**
 * Presses ⌘ and `key`, or Ctrl and `key` off a Mac, and says whether the page took it. What the page leaves, the
 * browser would do with a key pressed by hand; one from a script it ignores.
 */
export async function shortcut(key: ShortcutKey): Promise<boolean> {
  let taken = false;
  const seen = (event: KeyboardEvent) => {
    if (event.key === key) taken = event.defaultPrevented;
  };
  // After the page's own, which are on the way down.
  window.addEventListener('keydown', seen);
  const held = mac ? 'Meta' : 'Control';
  await userEvent.keyboard(`{${held}>}${key}{/${held}}`);
  window.removeEventListener('keydown', seen);
  return taken;
}
