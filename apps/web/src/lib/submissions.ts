import { plainPreview } from './activities.ts';
import type { Issue, IssueActivity, IssueRun, Session, VerificationSubmission } from './api/types.ts';
import { attentionReport } from './attention-report.ts';
import { isBlank } from './forms.ts';

// Verifications and Code Reviews, two kinds of submission (kb/docs/server-api.md「接力与 Agent 验证」
// 「提交」): the verdict a session submitted (a verification session's, or a main session's own
// self-verification) and the report a Code Review session submitted, as the session list, its card,
// the pending action and the records (验证记录, Code Review 记录) show them. How a submitted file is
// looked at is files.ts; the artifacts submissions are artifact-submissions.ts; the issue form's rows
// are follow-ups.ts. The rules are the server's; the web only shows them.

/**
 * The verdict a session submitted, by which its block is coloured: passed, failed, or a verdict the
 * web does not know; a verification session that has not submitted yet, none. A main session checks
 * its own work too: once it submitted, its latest verdict (`Session.verification`); before, it has none
 * to give: undefined, as for every session that never submits.
 */
export function verdictOf(
  session: Pick<Session, 'source' | 'verification'>,
): 'pass' | 'fail' | 'needs_user' | 'none' | 'unknown' | undefined {
  const verdict = session.verification?.verdict;
  if (verdict === undefined) return session.source === 'verification' ? 'none' : undefined;
  if (verdict === 'pass') return 'pass';
  if (verdict === 'needs_user') return 'needs_user';
  return verdict === 'fail' ? 'fail' : 'unknown';
}

/**
 * The verification the issue waits on the user for (第 N 次): the one the report that raised its
 * attention handed in (attentionReport). null when it waits for none: the user dealt with it (moved
 * the issue to To Merge, replied, sent it back), a newer report raised the attention, the attention
 * is cleared or the issue is over, or what raised it was no report.
 */
export function awaitedVerification(issue: { run: Pick<IssueRun, 'attention' | 'session'> }): number | null {
  const handed = attentionReport(issue)?.submissions.find((submission) => submission.kind === 'verification');
  return handed?.number ?? null;
}

/**
 * A 待你确认 (`needs_user`) that is only a record now: the issue no longer waits for that verification
 * (awaitedVerification). Its row in the session list says none of it, and its tag elsewhere is grey;
 * only the verification the issue waits for asks the user. Other verdicts read as history: never.
 */
export function pastNeedsUser(
  issue: { run: Pick<IssueRun, 'attention' | 'session'> },
  verification: { number: number; verdict: string } | null,
): boolean {
  return verification?.verdict === 'needs_user' && verification.number !== awaitedVerification(issue);
}

/**
 * How a Code Review session stands with its report, by which its row is marked: submitted (once,
 * `Session.review`), or none yet. Other sessions submit none: undefined.
 */
export function reviewOf(session: Pick<Session, 'source' | 'review'>): 'submitted' | 'none' | undefined {
  if (session.review) return 'submitted';
  return session.source === 'review' ? 'none' : undefined;
}

/**
 * Whether the issue has submissions of `kind` to read: one of its sessions has a latest one (an
 * verification's verdict, a Code Review's report), or its activity says one was submitted (a session
 * whose only verification was voided has none any more: the server skips voided ones on the session).
 * A verification plan uploaded before Reporter counts too. Neither: no record.
 */
export function submittedAny(
  sessions: Pick<Session, 'verification' | 'review'>[],
  activities: IssueActivity[] | undefined,
  kind: 'verification' | 'review' = 'verification',
): boolean {
  return (
    sessions.some((session) => (kind === 'review' ? session.review : session.verification) != null) ||
    (activities ?? []).some(
      (activity) =>
        activity.kind === `${kind}_submitted` ||
        (kind === 'verification' && activity.kind === 'verification_plan_uploaded'),
    )
  );
}

/**
 * A verification voided without its verdict taking effect (未生效): the turn that submitted it failed
 * or was interrupted, or the user gave the session new instructions first.
 */
export function voided(submission: Pick<VerificationSubmission, 'invalidatedAt'>): boolean {
  return submission.invalidatedAt !== null;
}


/**
 * The first paragraph of a report, as plain text on one line, for the session card and 待你处理: after a
 * frontmatter and the headings at its head, the first block of lines, its markdown marks taken off.
 * A report of headings only has none.
 */
export function reportParagraph(text: string): string | undefined {
  const lines = withoutFrontmatter(text.split('\n'));
  const start = lines.findIndex((line) => !isBlank(line) && !HEADING.test(line));
  if (start < 0) return undefined;
  const end = lines.findIndex((line, index) => index > start && (isBlank(line) || HEADING.test(line)));
  return plainPreview(lines.slice(start, end < 0 ? undefined : end).join('\n'))
    .split('\n')
    .join(' ');
}

const HEADING = /^\s{0,3}#{1,6}\s/;

/** The lines after a frontmatter at the head (`---` to `---`); all of them without one. */
function withoutFrontmatter(lines: string[]): string[] {
  if (lines[0]?.trim() !== '---') return lines;
  const close = lines.findIndex((line, index) => index > 0 && line.trim() === '---');
  return close < 0 ? lines : lines.slice(close + 1);
}
