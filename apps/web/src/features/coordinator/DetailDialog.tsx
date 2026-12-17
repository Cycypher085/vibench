import { X } from 'lucide-react';
import { Dialog } from 'radix-ui';
import type { ReactNode } from 'react';
import { useKeyboardInset } from '@/components/use-keyboard-inset.ts';
import { drawerEscape } from '@/lib/deck-issues.ts';

export function DetailDialog({
  title,
  close,
  opener,
  status,
  children,
  back,
  issue,
  restoreFocus,
  onEscape,
}: {
  title: string;
  close: () => void;
  opener: HTMLElement | null;
  status: ReactNode;
  children: ReactNode;
  back?: ReactNode;
  issue?: boolean;
  restoreFocus?: () => void;
  onEscape?: (event: KeyboardEvent) => void;
}) {
  const inset = useKeyboardInset();
  return (
    <Dialog.Root open onOpenChange={(value) => !value && close()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/35" />
        <Dialog.Content
          aria-describedby={undefined}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            (event.currentTarget as HTMLElement).focus({ preventScroll: true });
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (restoreFocus) restoreFocus();
            else opener?.focus({ preventScroll: true });
          }}
          onEscapeKeyDown={(event) => {
            if (!drawerEscape(event)) event.preventDefault();
            else onEscape?.(event);
          }}
          style={issue ? ({ '--keyboard': inset + 'px' } as React.CSSProperties) : undefined}
          className={`fixed inset-x-0 bottom-0 z-50 mx-auto flex w-full flex-col overflow-hidden rounded-t-2xl bg-white pb-[env(safe-area-inset-bottom)] text-neutral-900 shadow-xl outline-none md:inset-y-0 md:my-auto md:rounded-2xl md:pb-0 dark:bg-neutral-800 dark:text-neutral-100 max-md:motion-safe:animate-in max-md:motion-safe:slide-in-from-bottom ${issue ? 'crd issue-dialog' : 'max-h-[88dvh] max-w-[540px] md:h-fit'}`}
        >
          <header className="flex shrink-0 items-center gap-3 border-b border-neutral-200 py-2 pr-3 pl-5 dark:border-neutral-700">
            {back}
            <Dialog.Title className="text-[15px] font-semibold">{title}</Dialog.Title>
            {status}
            <Dialog.Close
              aria-label="关闭详情"
              className="ml-auto grid size-9 place-items-center rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-700"
            >
              <X size={18} />
            </Dialog.Close>
          </header>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
