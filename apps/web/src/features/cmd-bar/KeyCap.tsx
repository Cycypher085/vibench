import { mac, useShortcutsOn } from '@/app/shortcuts.tsx';
import { type ShortcutKey, shortcutName } from '@/lib/shortcuts.ts';
import './keys.css';

/** A shortcut beside the words of what it opens; nothing where the shortcuts do not work. */
export function KeyCap({ k }: { k: ShortcutKey }) {
  return useShortcutsOn() ? (
    <kbd className="cap" aria-hidden>
      {shortcutName(k, mac)}
    </kbd>
  ) : null;
}

/** 「搜索消息 ⌘F」, for a hint. */
export function useWithKey(): (words: string, key: ShortcutKey) => string {
  const on = useShortcutsOn();
  return (words, key) => (on ? `${words} ${shortcutName(key, mac)}` : words);
}
