import { Dialog, Popover } from 'radix-ui';
import { type FormEvent, type KeyboardEvent, type RefObject, useId, useRef, useState } from 'react';
import { useKeyboardInset } from '@/components/use-keyboard-inset.ts';
import type { Command, CommandKey } from '../../lib/coordinator-mention.ts';
import { type RecapChoices, recapStarts, recapText } from '../../lib/coordinator-recap.ts';
import type { ThreadEntry } from '../../lib/coordinator-thread.ts';
import { Ic, submits } from './parts.tsx';
import type { MobileWork } from './use-mobile-work.ts';
import './recap.css';
import './overview-card.css';

// 「Recap」 by the input (ui/02-work.md「Recap」): choose or write where it starts, see the very words that go,
// send them as the user's own message. The draft in the input is never touched.

export interface RecapSending {
  choices: RecapChoices;
  /**
   * Sends the words to the Router. Resolves with why they did not go, null when they went. `open`: whether the
   * window that can say so still is; when not, the page says it above the input.
   */
  send: (text: string, open?: () => boolean) => Promise<string | null>;
}

interface Props {
  recap: RecapSending;
  now: Date;
  entries: readonly ThreadEntry[];
  mobile?: MobileWork;
  /** What the window stands above. */
  box: RefObject<HTMLElement | null>;
  /** The input: where the focus goes once the words went. */
  field: RefObject<HTMLTextAreaElement | null>;
  /**
   * On the desktop, whether the window is open, held by whoever else opens it (the 「命令」 menu); its own
   * otherwise. The phone's is its layer.
   */
  opened?: [boolean, (open: boolean) => void];
}

/**
 * The button of a popover that stands on the input box rather than on the button. Not Popover.Trigger: in
 * development React attaches refs twice, the Trigger's own anchor (a button soon replaced) then wins over the
 * input box, and the popover opens at the window's top left.
 */
function useOpener(open: boolean, change: (open: boolean) => void) {
  const button = useRef<HTMLButtonElement>(null);
  // Closed by a press elsewhere: the focus stays where that press put it.
  const elsewhere = useRef(false);
  return {
    button: {
      ref: button,
      type: 'button' as const,
      'aria-expanded': open,
      onClick: () => {
        elsewhere.current = false;
        change(!open);
      },
    },
    onInteractOutside: (event: Event) => {
      // The button closes it on its own click.
      if (button.current?.contains(event.target as Node)) event.preventDefault();
      else elsewhere.current = true;
    },
    /** Back to the button, as Popover.Trigger does. */
    refocus: (event: Event) => {
      event.preventDefault();
      if (!elsewhere.current) button.current?.focus({ preventScroll: true });
    },
  };
}

export function RecapStart({ recap, now, entries, mobile, box, field, opened }: Props) {
  const own = useState(false);
  const [desktopOpen, setDesktopOpen] = opened ?? own;
  const open = mobile ? mobile.layer === 'recap' : desktopOpen;
  const shown = useRef(open);
  shown.current = open;
  const [picked, setPicked] = useState('last');
  const [written, setWritten] = useState('');
  // What goes: the words in the field, unless a row was chosen after them.
  const [byField, setByField] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  // The next render is too late for a second press in the same frame.
  const pending = useRef(false);
  const toInput = useRef(false);

  const change = (next: boolean) => {
    if (next) {
      setPicked('last');
      setByField(written.trim() !== '');
      setFailure(null);
    }
    if (!mobile) setDesktopOpen(next);
    else if (next) mobile.open('recap');
    else mobile.close();
  };
  const send = async (text: string) => {
    if (pending.current) return;
    pending.current = true;
    setSending(true);
    setFailure(null);
    const failed = await recap.send(text, () => shown.current);
    pending.current = false;
    setSending(false);
    if (failed !== null) return setFailure(failed);
    setWritten('');
    setByField(false);
    toInput.current = !mobile;
    if (shown.current) change(false);
  };
  const opener = useOpener(open, change);
  /** Back to the input after sending, to the button otherwise. */
  const onCloseAutoFocus = (event: Event) => {
    if (!toInput.current) return mobile ? undefined : opener.refocus(event);
    toInput.current = false;
    event.preventDefault();
    field.current?.focus({ preventScroll: true });
  };
  const form = (
    <StartForm
      recap={recap}
      now={now}
      entries={entries}
      phone={!!mobile}
      picked={picked}
      written={written}
      byField={byField}
      failure={failure}
      sending={sending}
      onPick={(key) => {
        setPicked(key);
        setByField(false);
      }}
      onWrite={(text) => {
        setWritten(text);
        setByField(text.trim() !== '');
      }}
      onSend={send}
    />
  );
  const focusFirst = (event: Event) => {
    event.preventDefault();
    const content = event.currentTarget as HTMLElement;
    // The phone's keyboard stays down; on the desktop the chosen row has the focus, and Enter sends.
    const row = mobile ? null : content.querySelector<HTMLElement>('input:checked, textarea');
    (row ?? content).focus({ preventScroll: true });
  };
  if (mobile)
    return (
      // Opened from the 「命令」 menu (CommandMenu): no button of its own.
      <Dialog.Root open={open} onOpenChange={change}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/35" />
          <Sheet onOpenAutoFocus={focusFirst} onCloseAutoFocus={onCloseAutoFocus}>
            <Dialog.Title className="pop-h">{TITLE}</Dialog.Title>
            {form}
          </Sheet>
        </Dialog.Portal>
      </Dialog.Root>
    );
  return (
    <Popover.Root open={open} onOpenChange={change}>
      <Popover.Anchor virtualRef={box as RefObject<HTMLElement>} />
      <button {...opener.button} className="rc-btn" aria-haspopup="dialog">
        <Ic name="recap" />
        Recap
      </button>
      <Popover.Portal>
        <Popover.Content
          side="top"
          align="start"
          sideOffset={8}
          collisionPadding={12}
          aria-label={TITLE}
          className="crd rc-pop"
          onOpenAutoFocus={focusFirst}
          onCloseAutoFocus={onCloseAutoFocus}
          onInteractOutside={opener.onInteractOutside}
        >
          <p className="pop-h">{TITLE}</p>
          {form}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

const TITLE = '要看从什么时候开始的事？';

/** A row of the 「命令」 menu: one of COMMANDS, and why it cannot be pressed now if it cannot. */
export interface CommandItem {
  command: Command;
  /** Said instead of what it answers: the phone has no hover to say why. */
  unavailable?: string;
}

/**
 * 「命令」 (kb/plans/2026-12-17-overview-command/index.md「入口」, Q79): one button for every command, the menu
 * standing on the input's top edge. The phone's, in place of the old 「Recap」; the desktop's when the line under
 * the input has no room for a button each. What a row does is the caller's.
 */
export function CommandMenu({
  items,
  phone,
  open,
  onOpenChange,
  box,
  onPick,
}: {
  items: readonly CommandItem[];
  phone: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** What the menu stands above. */
  box: RefObject<HTMLElement | null>;
  onPick: (key: CommandKey) => void;
}) {
  const opener = useOpener(open, onOpenChange);
  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      <Popover.Anchor virtualRef={box as RefObject<HTMLElement>} />
      <button {...opener.button} className={phone ? 'rc-ph' : 'rc-btn cmd-btn'} aria-haspopup="menu">
        命令
      </button>
      <Popover.Portal>
        <Popover.Content
          side="top"
          align="start"
          sideOffset={phone ? 2 : 6}
          collisionPadding={phone ? 10 : 12}
          role="menu"
          aria-label="命令"
          className="crd cmds"
          style={{ width: 'var(--radix-popover-trigger-width)' }}
          // A finger opened it: no ring on the first row. Keys still move from the menu itself.
          onOpenAutoFocus={(event) => {
            if (!phone) return;
            event.preventDefault();
            (event.currentTarget as HTMLElement).focus({ preventScroll: true });
          }}
          onCloseAutoFocus={(event) => event.preventDefault()}
          onInteractOutside={opener.onInteractOutside}
        >
          {items.map(({ command, unavailable }) => (
            <button
              key={command.key}
              type="button"
              role="menuitem"
              className="cmd"
              disabled={unavailable !== undefined}
              onClick={() => onPick(command.key)}
            >
              <Ic name={command.icon} />
              <span>
                <b>{command.label}</b>
                <span className="about">{unavailable ?? command.about}</span>
              </span>
            </button>
          ))}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** The phone's: at the bottom, above its keyboard. */
function Sheet(props: React.ComponentProps<typeof Dialog.Content>) {
  const inset = useKeyboardInset();
  return (
    <Dialog.Content
      aria-describedby={undefined}
      className="crd rc-pop sheet"
      style={{ '--keyboard': `${inset}px` } as React.CSSProperties}
      {...props}
    />
  );
}

function StartForm({
  recap,
  now,
  entries,
  phone,
  picked,
  written,
  byField,
  failure,
  sending,
  onPick,
  onWrite,
  onSend,
}: {
  recap: RecapSending;
  now: Date;
  entries: readonly ThreadEntry[];
  phone: boolean;
  picked: string;
  written: string;
  byField: boolean;
  failure: string | null;
  sending: boolean;
  onPick: (key: string) => void;
  onWrite: (text: string) => void;
  onSend: (text: string) => void;
}) {
  const name = useId();
  const starts = recapStarts(recap.choices, now, (seq) => entries.find((entry) => entry.seq === seq));
  // A row can go away as newer messages come: the first one then.
  const start = starts.find(({ key }) => key === picked) ?? starts[0];
  if (!start) return null;
  const text = recapText(start, byField ? written : '');
  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    onSend(text);
  };
  return (
    <form
      onSubmit={onSubmit}
      onKeyDown={(event) => {
        // The Enter still held from opening this with the keyboard.
        if (event.key === 'Enter' && event.repeat) event.preventDefault();
      }}
    >
      <div role="radiogroup" aria-label={TITLE}>
        {starts.map(({ key, label, quote, note }) => {
          const on = !byField && key === start.key;
          return (
            <label key={key} className={`rc-opt${on ? ' on' : ''}`}>
              <input type="radio" name={name} value={key} checked={on} onChange={() => onPick(key)} />
              <span>
                <span className="o-t">{label}</span>
                {quote ? <span className="o-q">{quote}</span> : null}
                {note ? <span className="o-n">{note}</span> : null}
              </span>
            </label>
          );
        })}
      </div>
      <textarea
        className={`pop-in${byField ? ' on' : ''}`}
        aria-label="自己写从什么时候开始"
        placeholder={phone ? '都不是？写下从什么时候开始' : '都不是？写下从什么时候、从哪件事开始'}
        rows={1}
        value={written}
        onChange={(event) => onWrite(event.target.value)}
        onFocus={() => onWrite(written)}
        onKeyDown={(event: KeyboardEvent<HTMLTextAreaElement>) => {
          if (submits(event)) event.currentTarget.form?.requestSubmit();
        }}
      />
      {failure ? (
        <p className="cmd-err" role="alert">
          {failure}
        </p>
      ) : null}
      <div className="pop-f">
        <span>
          会以你的名义发出 <code>{text}</code>
        </span>
        <button type="submit" className="send-b" disabled={sending}>
          发出
        </button>
      </div>
    </form>
  );
}
