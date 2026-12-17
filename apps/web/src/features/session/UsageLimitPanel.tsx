import type { ReactNode } from 'react';
import { NoticeLine } from '@/components/desk-notice.tsx';
import { Button } from '@/components/ui/button';
import { useNow } from '@/features/workbench/use-now.ts';
import type { Issue } from '@/lib/api/types.ts';
import { readOnlyNote } from '@/lib/session-state.ts';
import { usageLimitDisplay } from '@/lib/usage-limit.ts';
import { useDeskActions } from './use-desk-actions.ts';

/**
 * An issue waiting for Claude's usage limit to reset, and what can be done about it (PRD 2 of
 * kb/plans/2026-10-20-usage-limit-auto-continue.md): Claude's own words, the window and when it
 * resets, what happens next, and 继续 and 取消自动继续 as availableActions allows them. Not a
 * fault: the body of the issue column's pending action, under its heading, and of its 额度 block
 * when the issue waits for the limit but something else waits on the user.
 */
export function UsageLimitPanel({ issue, extra }: { issue: Issue; extra?: ReactNode }) {
  const now = useNow();
  const desk = useDeskActions(issue, issue.run.session);
  const { available } = desk;
  const shown = usageLimitDisplay(issue, now);
  const retryOnly = !available.continue && available.retry;
  // A main session that can only be read is never continued: why, and how to go on (下面的从头重试, 新建会话).
  const readOnly = issue.run.session ? readOnlyNote(issue, issue.run.session, 'composer') : undefined;
  return (
    <div data-usage-limit={shown.next.kind}>
      {shown.text && (
        <pre className="max-h-40 overflow-auto rounded-md border border-panel-edge bg-card p-3 font-mono text-[0.8125rem] leading-relaxed break-words whitespace-pre-wrap text-foreground">
          {shown.text}
        </pre>
      )}
      <p className="mt-2 text-[0.8125rem] leading-relaxed">{shown.facts}</p>
      {!readOnly && (
        <p className="mt-0.5 text-[0.9375rem] leading-relaxed font-bold" aria-live="polite">
          {shown.next.text}
        </p>
      )}
      {readOnly ? (
        <p data-read-only-note className="mt-1 text-[0.8125rem] leading-relaxed">
          {readOnly}
        </p>
      ) : (
        retryOnly && (
          <p className="mt-1 text-[0.8125rem] leading-relaxed">这个会话没有可以恢复的记录，不能继续，只能从头重试。</p>
        )
      )}
      {(available.continue || available.cancelAutoContinue || retryOnly || extra) && (
        <div className="mt-3 flex flex-wrap gap-2">
          {available.continue && (
            <Button onClick={desk.continue.run} disabled={desk.continue.disabled}>
              {desk.continue.pending ? '继续中…' : '继续'}
            </Button>
          )}
          {available.cancelAutoContinue && (
            <Button
              variant="secondary"
              onClick={desk.cancelAutoContinue.run}
              disabled={desk.cancelAutoContinue.disabled}
            >
              {desk.cancelAutoContinue.pending ? '取消中…' : '取消自动继续'}
            </Button>
          )}
          {retryOnly && (
            <Button variant="secondary" onClick={desk.start.run} disabled={desk.start.disabled}>
              {desk.start.pending ? '重试中…' : '从头重试'}
            </Button>
          )}
          {extra}
        </div>
      )}
      {desk.notice && <NoticeLine notice={desk.notice} onDismiss={desk.dismissNotice} />}
    </div>
  );
}
