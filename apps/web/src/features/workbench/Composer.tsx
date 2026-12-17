import { cn } from 'cn';
import { ArrowUp, History, Lock, MessageCircleQuestion } from 'lucide-react';
import { type KeyboardEvent, useEffect, useId, useRef } from 'react';
import { Link } from 'react-router';
import { v1 } from '@/app/paths.ts';
import { NoticeLine } from '@/components/desk-notice.tsx';
import { useKeyboardInset } from '@/components/use-keyboard-inset.ts';
import { indicationOf, issueLamp } from '@/components/issue-state.tsx';
import { useCategoryOf } from '@/app/signal-scheme.ts';
import { keptText, takeReloadDraft, useReloadDraft } from '@/app/use-reload-draft.ts';
import { CautionBox, Lamp } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { useDeskActions } from '@/features/session/use-desk-actions.ts';
import type { Issue, RequestItem, Session } from '@/lib/api/types.ts';
import { PAUSED_MESSAGE_PLACEHOLDER, RESUME_MESSAGE_PLACEHOLDER, processLabel } from '@/lib/labels.ts';
import { offerCompaction } from '@/lib/compaction.ts';
import { useNow } from './use-now.ts';
import { compactingHint, isAlive, isPaused, readOnlyNote } from '@/lib/session-state.ts';
import { reclaimHint } from '@/lib/main-branch.ts';
import { questionWaitHint } from '@/lib/question-wait.ts';
import { FAULT_TITLE, worktreeFault } from '@/lib/worktree.ts';
import { useWorkbenchFrame } from './workbench-context.ts';

const ENDED = new Set(['done', 'cancelled']);

/**
 * The bottom of the session pane, the only place on the Workbench where the user writes to claude:
 * what claude is doing, the interrupt, and the message, for the session the pane shows. With the
 * process gone (暂停连接 or not) the message goes along with a resume: there is no resume button,
 * a message brings the session back (决定 24). Shortcuts, notices and availability are those of the issue page's
 * desk (useDeskActions); the pending action's 回复 puts the cursor here, in the main session's.
 * An older session is written to the same way, with a line above saying the actual changes are
 * better made in a new session; what concerns the issue (从头重试) is the main session's alone.
 * While the worktree directory is missing nothing can be written; the composer says so
 * and leads to the issue page, where 待你处理 tells how to put it back. A session that can only be
 * read (`readOnly`) has its words in the composer's place: why, and how to go on in a new session.
 * While the context is compacted by hand 发送 is off and says why; the draft stays.
 * `docked`: at the bottom of the screen (the session page on a phone), lifted above the on-screen
 * keyboard and clear of the home indicator.
 */
export function Composer({
  issue,
  session,
  awaitingAnswer,
  awaited,
  docked = false,
}: {
  issue: Issue;
  session: Session;
  awaitingAnswer: boolean;
  /** The blocking question, even from an earlier turn or page. */
  awaited: RequestItem | undefined;
  docked?: boolean;
}) {
  const desk = useDeskActions(issue, session);
  const { available: actions, message, notice, setText } = desk;
  // A message being written survives the reload a version change asks for.
  const draftKey = `message:${session.id}`;
  useReloadDraft(draftKey, desk.text === '' ? undefined : desk.text);
  useEffect(() => {
    const kept = takeReloadDraft(draftKey, keptText);
    if (kept !== undefined) setText(kept);
  }, [draftKey, setText]);
  const { composerFocus } = useWorkbenchFrame();
  const field = useRef<HTMLTextAreaElement>(null);
  const indication = indicationOf(issue, awaitingAnswer, session);
  // The desk turns to a fault by how the session stands; its lamp says, besides, what the issue waits for.
  const fault = indication.tone === 'fault';
  const lamp = issueLamp(issue, indication, useCategoryOf(), session);
  const main = session.id === issue.run.session?.id;
  const keyboard = useKeyboardInset();
  const now = useNow();
  // Messages queue behind a native question. After release they leave the question open.
  // While delivery of an answer or cancellation is uncertain, ask the user to check the session.
  const questionWait = questionWaitHint(issue, session, awaited);
  const questionWaitId = useId();

  // Replying is to the main session: an older one's composer does not take the cursor.
  useEffect(() => {
    if (!main) return;
    composerFocus.current = () => field.current?.focus();
    return () => {
      composerFocus.current = undefined;
    };
  }, [composerFocus, main]);

  const writing = actions.send;
  return (
    <div
      style={docked && keyboard > 0 ? { marginBottom: keyboard } : undefined}
      className={cn(
        'shrink-0 border-t px-3 pt-2 pb-3',
        docked && 'pb-[max(0.75rem,env(safe-area-inset-bottom))]',
        fault
          ? 'border-[color-mix(in_oklch,var(--danger)_45%,transparent)] bg-danger-ground text-danger-ink'
          : 'border-panel-edge bg-desk',
      )}
    >
      <div className="flex min-h-10 items-center gap-2.5 px-1" role="status" aria-label="会话状态">
        <Lamp tone={lamp} breathe={indication.working} size="lg" />
        <span className="min-w-0 flex-1 truncate text-[0.9375rem] font-bold">{indication.text}</span>
        <span className={cn('shrink-0 text-[0.75rem]', fault ? 'opacity-80' : 'text-muted-foreground')}>
          {processLabel(session)}
        </span>
        {actions.compact && <div className="flex shrink-0 flex-col items-center">
          <Button variant="ghost" onClick={desk.compact.run} disabled={desk.compact.disabled}>压缩上下文</Button>
          {offerCompaction(session, now) && <small className="text-xs text-muted-foreground">缓存已过期</small>}
        </div>}
        {actions.interrupt && (
          <Button variant="danger" onClick={desk.interrupt.run} disabled={desk.interrupt.disabled}>
            {desk.interrupt.pending ? '打断中…' : '打断'}
          </Button>
        )}
        {actions.send && actions.retry && (
          <Button variant="secondary" onClick={desk.start.run} disabled={desk.start.disabled}>
            {desk.start.pending ? '重试中…' : '从头重试'}
          </Button>
        )}
      </div>

      {desk.answerSubmitting && writing && (
        <div aria-live="polite" className="mt-1">
          <CautionBox>正在提交权限决定或批注，请稍后再发送消息。</CautionBox>
        </div>
      )}
      {notice && <NoticeLine notice={notice} onDismiss={desk.dismissNotice} />}
      {!main && writing && (
        <p data-older-hint className="mt-1 flex items-center gap-1.5 px-1 text-[0.8125rem] leading-relaxed text-muted-foreground">
          <History aria-hidden className="size-3.5 shrink-0" />
          这是较早的会话，实际改动建议在新会话里做。
        </p>
      )}
      {writing && reclaimHint(issue, session) && (
        <p data-reclaim-hint className="mt-1 flex items-center gap-1.5 px-1 text-[0.8125rem] leading-relaxed text-muted-foreground">
          <Lock aria-hidden className="size-3.5 shrink-0" />
          {reclaimHint(issue, session)}
        </p>
      )}

      {writing && questionWait && (
        <p id={questionWaitId} data-question-wait-hint className="mt-1 flex items-center gap-1.5 px-1 text-[0.8125rem] leading-relaxed text-muted-foreground">
          <MessageCircleQuestion aria-hidden className="size-3.5 shrink-0" />
          {questionWait}
        </p>
      )}

      {writing ? (
        <div className="mt-1.5 space-y-1.5">
          <div className="flex items-end gap-2">
            <Textarea
              ref={field}
              aria-label="发给 Agent 的消息"
              aria-describedby={questionWait ? questionWaitId : undefined}
              placeholder={
                isAlive(session)
                  ? '发消息给 Agent，原样发送'
                  : isPaused(session) ? PAUSED_MESSAGE_PLACEHOLDER : RESUME_MESSAGE_PLACEHOLDER
              }
              rows={1}
              className="max-h-[40vh] min-h-11 resize-none py-2.5"
              value={desk.text}
              onChange={(event) => desk.setText(event.target.value)}
              onKeyDown={(event) => onShortcut(event, desk.send.run)}
              aria-invalid={message.invalid.length > 0 || undefined}
            />
            <Button size="icon-lg" aria-label="发送" onClick={desk.send.run} disabled={desk.send.disabled}>
              <ArrowUp className="size-5" />
            </Button>
          </div>
          {actions.send && compactingHint(session) && (
            <p data-compacting-hint className="px-1 text-[0.8125rem] leading-relaxed text-muted-foreground">{compactingHint(session)}</p>
          )}
          {message.hint && (
            <p className={cn('px-1 text-[0.8125rem] leading-relaxed', fault ? 'opacity-80' : 'text-muted-foreground')}>{message.hint}</p>
          )}
        </div>
      ) : session.readOnly != null ? (
        <div className="mt-1 space-y-1.5" data-read-only={session.readOnly}>
          <p className={cn('px-1 text-[0.8125rem] leading-relaxed', fault ? 'opacity-80' : 'text-muted-foreground')}>
            {readOnlyNote(issue, session, 'composer')}
          </p>
          {actions.retry ? (
            <Button size="lg" className="w-full" onClick={desk.start.run} disabled={desk.start.disabled}>
              {desk.start.pending ? '重试中…' : '从头重试'}
            </Button>
          ) : docked && !ENDED.has(issue.run.status) && (
            // The session page on a phone has no session list: the issue page has.
            <Button asChild variant="secondary" size="lg" className="w-full">
              <Link to={v1.issue(issue.id)}>回到 Issue 页</Link>
            </Button>
          )}
        </div>
      ) : actions.retry ? (
        <Button size="lg" className="mt-1.5 w-full" onClick={desk.start.run} disabled={desk.start.disabled}>
          {desk.start.pending ? '重试中…' : '从头重试'}
        </Button>
      ) : ENDED.has(issue.run.status) ? (
        <p className="mt-1 px-1 text-[0.8125rem] leading-relaxed text-muted-foreground">
          {issue.state === 'open'
            ? '执行已结束，会话记录照常可以读。请在 Issue 页点「重开执行」后继续。'
            : 'Issue 已结束，会话记录照常可以读。重新打开后才能继续。'}
        </p>
      ) : worktreeFault(issue) ? (
        <div className="mt-1 space-y-1.5">
          <p className={cn('px-1 text-[0.8125rem] leading-relaxed', fault ? 'opacity-80' : 'text-muted-foreground')}>
            {FAULT_TITLE}，这期间会话不能继续。
          </p>
          <Button asChild variant="secondary" size="lg" className="w-full">
            <Link to={v1.issue(issue.id)}>到 Issue 页处理</Link>
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/** Ctrl or ⌘ with Enter does what the button next to the text does; a plain Enter is a new line. */
function onShortcut(event: KeyboardEvent<HTMLTextAreaElement>, act: () => void) {
  if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
    event.preventDefault();
    act();
  }
}
