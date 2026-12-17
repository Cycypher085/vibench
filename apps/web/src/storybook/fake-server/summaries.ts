import { EMPTY_REPORT } from '../report-fixture.ts';
import type { ApiClient } from '@/lib/api/client.ts';
import { canReport } from '@/lib/reporter.ts';
import { apiError, type Stage } from './stage.ts';
import { checkWritable } from './workbench.ts';

/** Reporter reruns are asynchronous; a new user turn makes an in-flight result obsolete. */
export function summaryCalls(stage: Stage): Pick<ApiClient, 'reportSession' | 'listTurnReports'> {
  return {
    listTurnReports: (sessionId) =>
      stage.answer('listTurnReports', () => {
        stage.session(sessionId);
        return structuredClone(stage.world.reports?.[sessionId] ?? []);
      }),
    reportSession: (sessionId) => {
      return stage.answer('reportSession', () => {
        const session = stage.session(sessionId);
        const issue = stage.issue(session.issueId);
        checkWritable(session);
        if (!canReport(issue, session))
          throw apiError({ status: 409, code: 'report_unavailable', message: '只有空闲的主会话可以重新回报' });
        const at = stage.now();
        const turnItemId = stage.items(sessionId).findLast((item) => item.kind === 'turn_end')?.id ?? null;
        const seq = session.lastSeq;
        const previousReport = session.report;
        stage.setSession(session, {
          report: {
            ...EMPTY_REPORT,
            ...previousReport,
            turnItemId,
            status: 'reporting',
            conclusion: previousReport?.conclusion ?? null,
            error: null,
            at: previousReport?.at ?? at,
          },
        });
        stage.later(600, () => {
          if (
            session.lastSeq !== seq ||
            session.busy ||
            issue.run.session?.id !== sessionId ||
            ['done', 'cancelled'].includes(issue.run.status)
          ) {
            stage.setSession(session, { report: null });
            return;
          }
          const error = stage.world.summaryErrors?.[sessionId];
          const file = stage.world.summaryFiles?.[sessionId];
          // A report that took effect raises the wait again: the same reason, now of this report.
          const id = error ? (previousReport?.id ?? null) : `rep_${stage.newId()}`;
          stage.setSession(session, {
            report: {
              ...EMPTY_REPORT,
              ...(error || previousReport?.turnItemId === turnItemId ? previousReport : {}),
              turnItemId,
              status: error ? 'failed' : 'reported',
              error: error ?? null,
              conclusion: error ? (previousReport?.conclusion ?? null) : '这一回合已整理。',
              at: error ? (previousReport?.at ?? stage.now()) : stage.now(),
              id,
              submissions: error ? (previousReport?.submissions ?? []) : [],
            },
            ...(file && {
              summary: {
                status: 'found',
                path: file.path,
                text: file.text,
                firstSentence: file.firstSentence,
                truncated: file.truncated ?? false,
                readAt: stage.now(),
                error: null,
              },
            }),
            ...(session.title === null && { title: file?.title ?? stage.world.summaryTitles?.[sessionId] ?? null }),
          });
          if (!error && issue.run.attention)
            stage.setIssue(issue, { run: { attention: { ...issue.run.attention, reportId: id } } });
          // A planning session without plan mode: the plan file it wrote goes in with the report (spec B).
          const plan = stage.world.reportPlans?.[sessionId];
          if (!error && plan && session.purpose === 'planning' && !session.planMode)
            stage.handInPlan(sessionId, plan.plan, plan.path);
        });
        return { ...session };
      });
    },
  };
}
