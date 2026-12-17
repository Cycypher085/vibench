import { Dialog, Popover } from 'radix-ui';
import { type FormEvent, type KeyboardEvent, type RefObject, useId, useRef, useState } from 'react';
import { useKeyboardInset } from '@/components/use-keyboard-inset.ts';
import { type RecapChoices, recapStarts, recapText } from '../../lib/coordinator-recap.ts';
import type { ThreadEntry } from '../../lib/coordinator-thread.ts';
import { Ic, submits } from './parts.tsx';
import type { MobileWork } from './use-mobile-work.ts';
import './recap.css';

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
  /** The phone's button gives its room to the input once something is typed. */
  hidden?: boolean;
}

export function RecapStart({ recap, now, entries, mobile, box, field, hidden = false }: Props) {
  const [desktopOpen, setDesktopOpen] = useState(false);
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
  /** Back to the input after sending, to the button otherwise. */
  const onCloseAutoFocus = (event: Event) => {
    if (!toInput.current) return;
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
      <Dialog.Root open={open} onOpenChange={change}>
        {hidden ? null : <Dialog.Trigger className="rc-ph">Recap</Dialog.Trigger>}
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
      <Popover.Trigger className="rc-btn">
        <Ic name="recap" />
        Recap
      </Popover.Trigger>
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
        >
          <p className="pop-h">{TITLE}</p>
          {form}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

const TITLE = '要看从什么时候开始的事？';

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
