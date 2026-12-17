import { type KeyboardEvent, useEffect, useId } from 'react';
import { keptText, useHandedOverDraft, useReloadDraft } from '@/app/use-reload-draft.ts';
import { NoticeLine } from '@/components/desk-notice.tsx';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import type { Issue } from '@/lib/api/types.ts';
import { checkIssueComment } from '@/lib/forms.ts';
import { confirmWords } from '@/lib/workflow-state.ts';
import { worktreeActions } from '@/lib/worktree.ts';
import type { Lifecycle } from './use-lifecycle.ts';

export function StateChangeConfirm({
  issue,
  lifecycle,
  onMerge,
}: {
  issue: Issue;
  lifecycle: Lifecycle;
  onMerge?: () => void;
}) {
  if (!lifecycle.change) return null;
  return <Confirm key={lifecycle.change.action} issue={issue} lifecycle={lifecycle} onMerge={onMerge} />;
}

function Confirm({ issue, lifecycle, onMerge }: { issue: Issue; lifecycle: Lifecycle; onMerge?: () => void }) {
  const { busy } = lifecycle;
  const change = lifecycle.change!;
  const words = confirmWords(change.action, issue, change);
  const check = checkIssueComment(change.comment);
  const id = useId();
  // A comment not sent yet survives the page reloading for a new version, and comes back when the same sheet is opened again.
  const draftKey = `state-change-comment:${issue.id}:${change.action}`;
  const handed = useHandedOverDraft(draftKey, keptText, words.comment !== undefined);
  useReloadDraft(draftKey, change.comment === '' ? undefined : change.comment);
  useEffect(() => {
    if (handed !== undefined) lifecycle.setComment(handed);
    // Once, as the sheet opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      if (check.ok && !busy) lifecycle.confirm();
    }
  };
  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open) lifecycle.dismiss();
      }}
    >
      <SheetContent
        onEscapeKeyDown={(event) => {
          if (busy) event.preventDefault();
        }}
        onInteractOutside={(event) => {
          if (busy) event.preventDefault();
        }}
      >
        <SheetHeader>
          <SheetTitle>{words.title}</SheetTitle>
        </SheetHeader>
        <div className="space-y-4 px-4 pt-1 pb-5">
          {change.unmerged ? (
            <p className="text-sm font-bold">还有没合并的工作</p>
          ) : change.interrupt ? (
            <p className="text-sm font-bold">Agent 正在工作</p>
          ) : null}
          <SheetDescription className="whitespace-pre-wrap wrap-anywhere">{words.description}</SheetDescription>
          {words.comment && (
            <div className="space-y-2">
              <Label htmlFor={`${id}-comment`}>{words.comment.label}</Label>
              <Textarea
                id={`${id}-comment`}
                value={change.comment}
                placeholder={words.comment.placeholder}
                readOnly={busy}
                spellCheck={false}
                aria-invalid={!check.ok || undefined}
                aria-describedby={`${id}-comment-hint`}
                className="min-h-20"
                onChange={(event) => lifecycle.setComment(event.target.value)}
                onKeyDown={onKeyDown}
              />
              <p
                id={`${id}-comment-hint`}
                className={`text-[0.8125rem] leading-relaxed ${check.ok ? 'text-muted-foreground' : 'font-semibold text-danger-ink'}`}
              >
                {check.hint ?? words.comment.hint}
              </p>
            </div>
          )}
          {lifecycle.error && <NoticeLine notice={lifecycle.error} onDismiss={lifecycle.dismissError} />}
          <div className="flex flex-wrap gap-2">
            {change.unmerged && onMerge && worktreeActions(issue).merge && (
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => {
                  lifecycle.dismiss();
                  onMerge();
                }}
              >
                先合并
              </Button>
            )}
            <Button onClick={lifecycle.confirm} disabled={busy || !check.ok}>
              {busy ? '处理中…' : words.button}
            </Button>
            <Button variant="ghost" onClick={lifecycle.dismiss} disabled={busy}>
              先不
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
