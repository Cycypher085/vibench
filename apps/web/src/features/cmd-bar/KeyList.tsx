import { X } from 'lucide-react';
import { Dialog } from 'radix-ui';
import { type RefObject, useRef } from 'react';
import { flushSync } from 'react-dom';
import { mac, useShortcut } from '@/app/shortcuts.tsx';
import { drawerEscape } from '@/lib/deck-issues.ts';
import { type ShortcutKey, shortcutName } from '@/lib/shortcuts.ts';
import './keys.css';

const KEYS: readonly { key: ShortcutKey; name: string; note?: string }[] = [
  { key: 'l', name: 'Coordinator 列表', note: '再按一次，回到浏览器的地址栏' },
  { key: 'k', name: '等你处理的事' },
  { key: 'p', name: 'Project 列表' },
  { key: 'o', name: '新建 Coordinator' },
  { key: 'f', name: '搜索消息', note: '只在 Coordinator 里。再按一次，用浏览器的页内查找' },
];

/** 「快捷键」, from the menu. A key pressed here does what it says, in place of this. */
export function KeyList({ opener, close }: { opener: RefObject<HTMLElement | null>; close: () => void }) {
  const left = useRef(false);
  const leave = () => {
    left.current = true;
    flushSync(close);
    return false;
  };
  useShortcut('l', leave);
  useShortcut('k', leave);
  useShortcut('p', leave);
  useShortcut('o', leave);
  useShortcut('f', leave);
  return (
    <Dialog.Root open onOpenChange={(open) => !open && close()}>
      <Dialog.Portal>
        <Dialog.Overlay className="keys-shade">
          <Dialog.Content
            className="crd dk keys"
            aria-describedby={undefined}
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              (event.currentTarget as HTMLElement).focus({ preventScroll: true });
            }}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              // What the key opened has the focus.
              if (!left.current) opener.current?.focus({ preventScroll: true });
            }}
            onEscapeKeyDown={(event) => {
              if (!drawerEscape(event)) event.preventDefault();
            }}
          >
            <header>
              <Dialog.Title>快捷键</Dialog.Title>
              <Dialog.Close aria-label="关闭">
                <X size={17} aria-hidden />
              </Dialog.Close>
            </header>
            <dl>
              {KEYS.map(({ key, name, note }) => (
                <div key={key}>
                  <dt>
                    {name}
                    {note && <small>{note}</small>}
                  </dt>
                  <dd>
                    <kbd className="cap">{shortcutName(key, mac)}</kbd>
                  </dd>
                </div>
              ))}
            </dl>
          </Dialog.Content>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
