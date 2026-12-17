import { useMutation } from '@tanstack/react-query';
import { MessageSquarePlus } from 'lucide-react';
import { type Ref, useId, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { api, sync } from '@/app/runtime.ts';
import { keptText, useHandedOverDraft, useReloadDraft } from '@/app/use-reload-draft.ts';
import { ApiFault } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { OutcomeUnknownError } from '@/lib/api/client.ts';
import { checkIssueComment } from '@/lib/forms.ts';

export interface IssueCommentEntry {
  open: () => void;
}

export function IssueCommentComposer({ issueId, ref }: { issueId: string; ref: Ref<IssueCommentEntry> }) {
  const draftKey = `issue-comment:${issueId}`;
  const handed = useHandedOverDraft(draftKey, keptText);
  const [text, setText] = useState(handed ?? '');
  const [open, setOpen] = useState(false);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const sending = useRef(false);
  const hintId = useId();
  useReloadDraft(draftKey, text === '' ? undefined : text);

  const write = useMutation({
    mutationFn: (text: string) => api.addIssueComment(issueId, { text }),
    onSuccess: (activity) => {
      sync.storeActivity(activity);
      setText('');
      setOpen(false);
    },
    onSettled: () => {
      sending.current = false;
    },
  });
  const check = checkIssueComment(text, { optional: false });

  useLayoutEffect(() => {
    if (open) reveal(textarea.current);
  }, [open]);

  function openComposer() {
    if (open) reveal(textarea.current);
    else setOpen(true);
  }
  useImperativeHandle(ref, () => ({ open: openComposer }));

  function send() {
    if (!check.ok || sending.current) return;
    sending.current = true;
    write.mutate(text);
  }

  return open ? (
    <form
      className="mb-4 space-y-2 rounded-lg border border-panel-edge bg-card p-3"
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
    >
      <Textarea
        ref={textarea}
        aria-label="评论"
        aria-invalid={check.invalid.length > 0 || undefined}
        aria-describedby={check.hint ? hintId : undefined}
        placeholder="写下你的评论"
        value={text}
        readOnly={write.isPending}
        className="max-h-56 min-h-20 scroll-mt-4"
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (!event.nativeEvent.isComposing && event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            send();
          }
        }}
      />
      {check.hint && (
        <p id={hintId} className="text-[0.8125rem] font-semibold text-danger-ink">
          {check.hint}
        </p>
      )}
      {write.isError && (
        <ApiFault
          error={write.error}
          title={write.error instanceof OutcomeUnknownError ? '评论发表结果未知' : '评论发表失败'}
        />
      )}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={!check.ok || write.isPending}>
          {write.isPending ? '发表中…' : '发表评论'}
        </Button>
        <Button type="button" variant="ghost" size="sm" disabled={write.isPending} onClick={() => setOpen(false)}>
          收起
        </Button>
      </div>
    </form>
  ) : (
    <Button type="button" variant="secondary" size="sm" className="mb-4" onClick={openComposer}>
      <MessageSquarePlus />
      写评论
    </Button>
  );
}

function reveal(textarea: HTMLTextAreaElement | null) {
  textarea?.closest('form')?.scrollIntoView({ block: 'nearest' });
  textarea?.focus({ preventScroll: true });
}
