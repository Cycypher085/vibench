import { useIssue } from '@/app/queries.ts';
import { canReport } from '@/lib/reporter.ts';
import { useMutation } from '@tanstack/react-query';
import { cn } from 'cn';
import { ChevronDown, FileSearch, FileText, RefreshCw, RotateCw } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { api, sync } from '@/app/runtime.ts';
import { LazyMarkdown } from '@/components/LazyMarkdown.tsx';
import { ApiFault, FaultBox, Lamp, Plate } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
import { PathTail } from '@/features/timeline/PlanCard.tsx';
import type { Session, SessionSummary as Summary } from '@/lib/api/types.ts';
import { formatFull, formatWhen } from '@/lib/format.ts';
import { splitFrontmatter, summaryFolds, summaryState } from '@/lib/session-summary.ts';
import { useNow } from './use-now.ts';

/** The last summary remains readable while Reporter collects the next result. */
export function SessionSummary({ session }: { session: Session }) {
  const summary = session.summary;
  const state = summaryState(summary);
  return (
    <section aria-label="会话的总结" data-summary-state={state} className="space-y-2 py-1">
      {state === 'found' ? (
        <Found summary={summary!} action={<ReportAgain session={session} />} rereading={false} />
      ) : (
        <>
          {summary?.text && (
            <div className="md">
              <LazyMarkdown text={summary.text} />
            </div>
          )}
          {summary?.status === 'failed' && <FaultBox title="读不出总结文件" detail={summary.error} />}
          {summary?.status === 'not_found' && <p className="text-[0.8125rem] text-muted-foreground">没有找到总结</p>}
          <ReportAgain session={session} />
        </>
      )}
    </section>
  );
}

export function ReportAgain({ session }: { session: Session }) {
  const again = useReportAgain(session);
  return (
    <>
      {again.button}
      {again.fault}
    </>
  );
}

/** 重新回报 and why it failed, for a place that puts the two apart (the report's heading on a phone). */
export function useReportAgain(session: Session, ghost = false) {
  const issue = useIssue(session.issueId).data;
  const report = useMutation({ mutationFn: () => api.reportSession(session.id), onSuccess: (updated) => sync.storeSession(updated) });
  const button = (
    <Button
      size="sm"
      variant={ghost ? 'ghost' : 'secondary'}
      onClick={() => report.mutate()}
      disabled={!canReport(issue, session) || report.isPending}
    >
      <RefreshCw />
      {session.report?.status === 'reporting' || report.isPending ? '整理中…' : '重新回报'}
    </Button>
  );
  const fault = report.isError && <ApiFault error={report.error} title="重新回报失败" />;
  return { button, fault };
}

function Line({ children }: { children: ReactNode }) {
  return <p className="flex min-h-8 flex-wrap items-center gap-x-2 gap-y-1 text-[0.8125rem]">{children}</p>;
}

/**
 * The summary found: the file and when it was read (or that it is being read again), then its text
 * as prose, folded to its first lines when there is more. A frontmatter at its head shows, as
 * written, only opened.
 */
function Found({ summary, action, rereading }: { summary: Summary; action: ReactNode; rereading: boolean }) {
  const now = useNow();
  const [open, setOpen] = useState(false);
  const { frontmatter, body } = splitFrontmatter(summary.text ?? '');
  const folds = summaryFolds(frontmatter, body);
  const blank = body.trim() === '';
  return (
    <div className="rounded-lg border border-panel-edge bg-card">
      <div className="flex min-h-10 items-center gap-2 py-1 pr-1.5 pl-3">
        <FileText aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="shrink-0 text-xs font-bold">总结</span>
        <span data-summary-path className="flex min-w-0 flex-1 font-mono text-xs text-muted-foreground">
          {summary.path !== null && <PathTail path={summary.path} />}
        </span>
        {action}
      </div>
      <p className="px-3 text-xs text-muted-foreground">
        {rereading ? (
          <span role="status">正在重新读取文件…</span>
        ) : (
          summary.readAt !== null && (
            <>
              读取于{' '}
              <time dateTime={summary.readAt} title={formatFull(summary.readAt)} className="font-mono tabular">
                {formatWhen(summary.readAt, new Date(now))}
              </time>
            </>
          )
        )}
        {summary.truncated && <span> · 文件超过 256 KB，只读了开头</span>}
      </p>
      <div data-summary-text className={cn('px-3 pt-2', folds && !open ? 'max-h-32 overflow-hidden' : 'pb-3')}>
        {(open || blank) && frontmatter !== null && (
          <pre
            aria-label="总结的 frontmatter"
            className="mb-2 overflow-x-auto rounded-sm bg-secondary px-2.5 py-1.5 font-mono text-xs leading-relaxed whitespace-pre-wrap text-muted-foreground"
          >
            {frontmatter}
          </pre>
        )}
        {blank ? (
          <p className="text-[0.8125rem] text-muted-foreground">
            {frontmatter === null ? '文件里没有文字。' : '文件里没有正文。'}
          </p>
        ) : (
          <div className="md">
            <LazyMarkdown text={body} />
          </div>
        )}
      </div>
      {folds && (
        <div className="border-t border-rule px-1.5">
          <button
            type="button"
            onClick={() => setOpen((value) => !value)}
            aria-expanded={open}
            className="flex h-9 items-center gap-1 rounded-sm px-1.5 text-[0.8125rem] font-semibold text-muted-foreground transition-colors hover:bg-accent"
          >
            {open ? '收起总结' : '展开全文'}
            <ChevronDown className={cn('size-3.5 transition-transform', open && 'rotate-180')} />
          </button>
        </div>
      )}
    </div>
  );
}
