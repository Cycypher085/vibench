import { useRef, useState } from 'react';
import { keptText, useHandedOverDraft, useReloadDraft } from '@/app/use-reload-draft.ts';
import { Button } from '@/components/ui/button.tsx';
import { Textarea } from '@/components/ui/textarea.tsx';
import { pasteText } from './keys.ts';

export function Composer({
  draftKey,
  disabled,
  ctrl,
  onControl,
  send,
}: {
  draftKey: string;
  disabled: boolean;
  ctrl: boolean;
  onControl: (letter: string) => void;
  send: (text: string, submit: boolean) => Promise<void>;
}) {
  const handed = useHandedOverDraft(draftKey, keptText);
  const [text, setText] = useState(handed ?? '');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string>();
  const composing = useRef(false);
  useReloadDraft(draftKey, text || undefined);

  async function submit() {
    if (!text || sending || disabled || composing.current) return;
    setSending(true);
    setError(undefined);
    const sent = text;
    try {
      await send(pasteText(sent), true);
      setText((current) => (current === sent ? '' : current));
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
    } finally {
      setSending(false);
    }
  }

  return (
    <form
      aria-label="终端输入"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
      className="space-y-2 border-t border-panel-edge bg-desk p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
    >
      {error && (
        <p role="alert" className="whitespace-pre-wrap break-words text-[0.8125rem] text-danger-ink">
          {error}
        </p>
      )}
      <div className="flex items-end gap-2">
        <Textarea
          aria-label="发送到终端"
          value={text}
          rows={2}
          className="max-h-32 min-h-12 resize-y text-base"
          placeholder="输入文字…"
          disabled={sending}
          onCompositionStart={() => {
            composing.current = true;
          }}
          onCompositionEnd={() => {
            composing.current = false;
          }}
          onChange={(event) => {
            const next = event.target.value;
            const added = next.startsWith(text) ? next.slice(text.length) : '';
            if (ctrl && !composing.current && /^[a-z]$/i.test(added)) onControl(added);
            else setText(next);
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || composing.current || event.keyCode === 229) return;
            if (ctrl && /^[a-z]$/i.test(event.key)) {
              event.preventDefault();
              onControl(event.key);
            } else if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              void submit();
            }
          }}
        />
        <Button type="submit" disabled={!text || disabled || sending} className="min-h-11 shrink-0">
          {sending ? '发送中…' : '发送'}
        </Button>
      </div>
    </form>
  );
}
