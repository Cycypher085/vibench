import { issueChanged } from '../issues/changes.ts';
import { isUtf8 } from 'node:buffer';
import { planTitle } from './activities.ts';
import { createHash } from 'node:crypto';
import { posix } from 'node:path';
import { and, asc, desc, eq } from 'drizzle-orm';
import type { WebEvent } from '../../bus.ts';
import type { Tx } from '../../db/client.ts';
import { devices, sessions, sessionReports, sessionReportFiles, type SessionReportRow, type VerificationVerdict, type SubmissionFileRole, type SubmissionKind } from '../../db/schema.ts';
import { AppError } from '../../errors.ts';
import { newId } from '../../ids.ts';
import type { SessionsApi } from '@vibench/sessions';
import { factsOf, onDevice } from './facts.ts';
import type { Plan } from './plan-review.ts';
import { itemTable } from './items.ts';
import { addRequestedVersion, versionOfRequest } from './plans.ts';
import { insertFile, newFile, STORED_FILE_BYTES } from '../files.ts';
import { VERIFICATION_REPORT_NAME, checkArtifactTitle, checkSubmittedFiles, insertSubmission, MAX_REPORT_BYTES, REVIEW_REPORT_NAME, type SubmittedFile } from './submissions.ts';

import { latestActivity, recordActivity } from './activities.ts';
import { raiseAttention } from './attention.ts';
import { runOf, setRunStatus } from './runs.ts';
import { holdOf, release } from './main-branch.ts';
import { addArtifactVersion, latestArtifactSha256, versionAdded } from './issue-items.ts';
import { isSuperseded, requireSession } from '../queries.ts';
import { canSubmitPlan, decide, roundOf } from './report-decision.ts';
import { checkedPlanPath, planRoots } from './plan-files.ts';
import { sessionUpdated, updateSession } from './writes.ts';

import { isBlank } from '../text.ts';
import { isEnded, type SessionRow } from '../views.ts';

export interface ReportInput {
  development?: 'done' | 'unfinished' | 'none';
  verification: 'done' | 'none';
  verdict?: VerificationVerdict;
  confirmItems?: string[];
  conclusion: string;
  title?: string;
  sessionTitle?: string;
  summaryPath?: string;
  report?: SubmittedFile;
  reviewReport?: SubmittedFile;
  plan?: SubmittedFile;
  evidence?: SubmittedFile[];
  artifacts?: SubmittedFile[];
}

/** Call before reading the body, then again inside the staging transaction. Never trust a stale row. */
export function reportRefusal(tx: Tx, reporter: SessionRow): AppError | null {
  const current = tx.select().from(sessions).where(eq(sessions.id, reporter.id)).get();
  if (current?.source !== 'report') return new AppError(403, 'not_reporter', '只有 Reporter 能交回报');
  const subject = current.subjectSessionId ? tx.select().from(sessions).where(eq(sessions.id, current.subjectSessionId)).get() : undefined;
  if (!subject || subject.issueId !== current.issueId || subject.reporterSessionId !== current.id || subject.reportStatus !== 'reporting' || subject.reportTurn === null)
    return new AppError(409, 'report_closed', '这次回报已经结束或作废，直接结束回合');
  return null;
}

/** Metadata and bytes are already obtained via the Dispatcher/HTTP boundary; no filesystem access. */
export function stageReport(tx: Tx, reporter: SessionRow, input: ReportInput, timestamp: string): SessionReportRow {
  const refusal = reportRefusal(tx, reporter);
  if (refusal) throw refusal;
  const current = requireSession(tx, reporter.id);
  const subject = requireSession(tx, current.subjectSessionId!);
  const roots = planRoots(tx.select().from(devices).where(eq(devices.id, subject.deviceId)).get(), subject.issueId);
  const files = checkedFiles(subject, input, roots);
  const summaryPath = input.summaryPath === undefined ? null : checkedPath(subject.cwd, input.summaryPath);
  tx.update(sessionReports).set({ status: 'superseded' }).where(and(eq(sessionReports.reporterSessionId, reporter.id), eq(sessionReports.status, 'staged'))).run();
  const report = tx.insert(sessionReports).values({
    id: newId('rpt'), issueId: subject.issueId, sessionId: subject.id, reporterSessionId: reporter.id,
    turn: subject.reportTurn!, development: input.development ?? null, verification: input.verification,
    verdict: input.verdict ?? null, confirmItems: input.confirmItems ?? [], conclusion: input.conclusion,
    title: input.title ?? null, sessionTitle: titleOf(input.sessionTitle), summaryPath, status: 'staged', createdAt: timestamp,
  }).returning().get();
  for (const [position, file] of files.entries()) tx.insert(sessionReportFiles).values({ ...file, reportId: report.id, position, bytes: file.bytes === null ? null : Buffer.from(file.bytes) }).run();
  return report;
}

function invalid(message: string): never { throw new AppError(422, 'invalid_report', message); }
function checkedFiles(subject: SessionRow, input: ReportInput, roots: string[]) {
  const working = ['start', 'execute', 'manual'].includes(subject.source);
  if (working ? !['done', 'unfinished', 'none'].includes(input.development!) : input.development !== undefined)
    invalid(working ? '做事会话必须回报 --development' : 'Code Review 和验证会话不接受 --development');
  if (!['done', 'none'].includes(input.verification)) invalid('必须回报 --verification');
  if (typeof input.conclusion !== 'string' || isBlank(input.conclusion)) invalid('必须给出结论');
  const evidence = input.evidence ?? [];
  const artifacts = input.artifacts ?? [];
  const confirm = input.confirmItems ?? [];
  if (input.verification === 'done') {
    if (!['pass', 'fail', 'needs_user'].includes(input.verdict!)) invalid('做了验证时必须给出 --verdict');
    if (!input.report && evidence.length === 0) invalid('做了验证时至少交报告或一个证据文件');
  } else if (input.verdict !== undefined || input.report) invalid('没有做验证不能交验证结论或报告');
  if (input.verdict === 'needs_user') {
    if (!confirm.length || confirm.some(item => typeof item !== 'string' || isBlank(item))) invalid('待你确认至少要有一条 --confirm');
  } else if (confirm.length) invalid('只有待你确认的结论接受 --confirm');
  if (input.reviewReport && subject.source !== 'review') invalid('--review-report 只用于 Code Review 会话');
  if (evidence.length && input.verification !== 'done' && !input.reviewReport)
    invalid('证据只跟着验证或 Code Review 记录交；要给你看的其他文件用 --artifact');
  if (input.plan) {
    if (!canSubmitPlan(subject)) invalid('--plan 只用于没开 plan mode 的初始会话和新建会话');
    if (input.development === 'done' || input.development === 'unfinished') invalid('交 plan 的回合 development 应为 none');
    const plan = input.plan;
    if (!plan.path.toLowerCase().endsWith('.md') || !plan.name.toLowerCase().endsWith('.md')) invalid('plan 必须是 Markdown 文件');
    if (plan.size > MAX_REPORT_BYTES) invalid('plan 不能超过 1 MiB');
    if (plan.bytes === null || !isUtf8(plan.bytes) || isBlank(Buffer.from(plan.bytes).toString('utf8'))) invalid('plan 必须是非空的合法 UTF-8 文本');
    // The same file by its resolved path, not its hash: a copy archived elsewhere is another file.
    const planPath = posix.resolve(subject.cwd, plan.path.trim());
    if (artifacts.some(file => posix.resolve(subject.cwd, file.path.trim()) === planPath))
      invalid(`plan 只能作为 --plan 交，不要同时作为 --artifact 交：${planPath}`);
  }
  const report = input.report && { ...input.report, name: VERIFICATION_REPORT_NAME };
  const review = input.reviewReport && { ...input.reviewReport, name: REVIEW_REPORT_NAME };
  if (input.verification === 'done') checkSubmittedFiles(evidence, report);
  if (review) checkSubmittedFiles(input.verification === 'done' ? [] : evidence, review);
  if (artifacts.length) {
    checkArtifactTitle(input.title ?? '');
    checkSubmittedFiles(artifacts);
  }
  const files = [
    ...(report ? [{ ...report, role: 'report' as const }] : []),
    ...(review ? [{ ...review, role: 'review_report' as const }] : []),
    ...(input.plan ? [{ ...input.plan, role: 'plan' as const }] : []),
    ...evidence.map(file => ({ ...file, role: 'evidence' as const })),
    ...artifacts.map(file => ({ ...file, role: 'artifact' as const })),
  ];
  return files.map(file => {
    const path = file.role === 'plan' ? checkedPlanPath(subject.cwd, file.path, roots) : checkedPath(subject.cwd, file.path);
    if (!Number.isSafeInteger(file.size) || file.size < 0 || !/^[a-f0-9]{64}$/.test(file.sha256)) invalid('文件大小或 sha256 无效');
    if (file.size <= STORED_FILE_BYTES && (file.bytes === null || file.bytes.length !== file.size)) invalid('小文件必须上传完整内容');
    if (file.bytes !== null && (file.bytes.length !== file.size || createHash('sha256').update(file.bytes).digest('hex') !== file.sha256)) invalid('文件内容与大小或 sha256 不符');
    return { ...file, path, bytes: file.size <= STORED_FILE_BYTES ? file.bytes : null };
  });
}

/** Lexical cwd guard shared with summary location; caller validates existence on the device. */
function checkedPath(cwd: string, path: string): string {
  const relative = posix.relative(cwd, posix.resolve(cwd, path.trim()));
  if (isBlank(path) || relative === '' || relative === '..' || relative.startsWith('../') || posix.isAbsolute(relative))
    invalid(`只能交工作目录 ${cwd} 里的文件：${path}`);
  return posix.resolve(cwd, path.trim());
}
function titleOf(value: string | undefined): string | null {
  const line = value?.split(/\r?\n/).find(text => !isBlank(text))?.trim();
  return line ? [...line].slice(0, 200).join('') : null;
}

export interface AppliedReport { webEvents: WebEvent[]; settleMerge?: boolean; followUp?: 'review' | 'verification'; summaryPath?: string }
/** Caller owns the transaction and publishes events/launches follow-ups only after commit. */
/**
 * sessions: the sessions on the devices, for a subject that runs there (its plan goes to its timeline with
 * addRequest); a subject of the old module needs none.
 */
export function applyReport(
  tx: Tx,
  subject: SessionRow,
  candidate: SessionReportRow,
  timestamp: string,
  sessions?: Pick<SessionsApi, 'addRequest'>,
): AppliedReport {
  const report = tx.select().from(sessionReports).where(eq(sessionReports.id, candidate.id)).get();
  if (!report || report.status !== 'staged') return { webEvents: [] };
  subject = requireSession(tx, subject.id);
  if (subject.id !== report.sessionId) throw new Error('Report belongs to another session');
  if (!applicable(tx, subject, report)) {
    tx.update(sessionReports).set({ status: 'void' }).where(eq(sessionReports.id, report.id)).run();
    tx.update(sessionReportFiles).set({ bytes: null }).where(eq(sessionReportFiles.reportId, report.id)).run();
    if (subject.reporterSessionId !== report.reporterSessionId || subject.reportTurn !== report.turn) return { webEvents: [] };
    return { webEvents: [sessionUpdated(updateSession(tx, subject.id, { reportStatus: null, reportError: null }, timestamp))] };
  }
  const files = tx.select().from(sessionReportFiles).where(eq(sessionReportFiles.reportId, report.id)).orderBy(asc(sessionReportFiles.position)).all();
  const events: WebEvent[] = [];
  // In this order, which is the order of the issue's submissions: the artifacts, the Code Review, the verification.
  const artifacts = files.filter(f => f.role === 'artifact').map(file => ({ file, role: 'artifact' as const }));
  if (artifacts.length) submit(tx, subject, report, 'artifacts', artifacts, timestamp, events);
  const review = files.find(f => f.role === 'review_report');
  const evidence = files.filter(f => f.role === 'evidence').map(file => ({ file, role: 'evidence' as const }));
  if (review) submit(tx, subject, report, 'review', [{ file: review, role: 'report' }, ...(report.verification === 'done' ? [] : evidence)], timestamp, events);
  const verificationReport = files.find(f => f.role === 'report');
  if (report.verification === 'done') submit(tx, subject, report, 'verification', [...(verificationReport ? [{ file: verificationReport, role: 'report' as const }] : []), ...evidence], timestamp, events);
  const issue = runOf(tx, subject.issueId);
  const plan = files.find(f => f.role === 'plan');
  const planActivityId = plan ? applyPlan(tx, subject, report, plan, timestamp, events, sessions) : undefined;
  // A stop of the session's background tasks changes nothing here: the session says so on its own
  // (Session.backgroundStop, kb/plans/2026-11-19-background-stop-not-attention.md).
  const outcome = subject.source === 'merge' ? { merge: 'pending' as const } : decide({ ...report, reviewReport: !!review, plan: !!plan }, { source: subject.source, planning: subject.purpose === 'planning' && !subject.planMode, verificationMode: issue.verificationMode, autoReview: issue.autoReview, round: roundOf(tx, subject) });
  // Applied before the attention is raised: the issue it pushes shows this report on the session,
  // the one its attention names (Issue.attention.reportId), never the attempt still reporting.
  tx.update(sessionReports).set({ status: 'applied', appliedAt: timestamp, outcome, followUp: 'followUp' in outcome ? outcome.followUp : null }).where(eq(sessionReports.id, report.id)).run();
  tx.update(sessionReportFiles).set({ bytes: null }).where(eq(sessionReportFiles.reportId, report.id)).run();
  const updated = updateSession(tx, subject.id, { reportStatus: 'reported', reportError: null, ...(!subject.title && report.sessionTitle ? { title: report.sessionTitle } : {}) }, timestamp);
  let activityId = 'attention' in outcome && outcome.attention === 'plan' ? planActivityId : latestActivity(tx, subject.id, 'agent_reply')?.id;
  if ('verdict' in outcome) {
    // We trust the Agent: a pass lets the main branch go, so that the queue moves on (needs_user and fail keep it).
    const held = outcome.verdict === 'pass' && holdOf(tx, runOf(tx, issue.id)) !== null;
    events.push(...setRunStatus(tx, issue.id, { status: outcome.verdict === 'fail' ? 'running' : 'pending_acceptance', errorText: null }, timestamp, 'defer'));
    if (held) events.push(...release(tx, issue.id, 'verification', timestamp));
    activityId = latestActivity(tx, subject.id, 'verification_submitted')?.id ?? activityId;
    const reason = outcome.verdict === 'pass' ? 'verification_passed' : outcome.verdict === 'fail' ? 'verification_failed' : 'verification_needs_user';
    events.push(...raiseAttention(tx, issue.id, reason, { activityId, reportId: report.id }, timestamp));
  } else if ('attention' in outcome) events.push(...raiseAttention(tx, issue.id, outcome.attention, { activityId, reportId: report.id }, timestamp));
  events.push(...issueChanged(tx, issue.id, timestamp, 'touched'), sessionUpdated(updated));
  return { webEvents: events, ...(subject.source === 'merge' ? { settleMerge: true } : {}), ...('followUp' in outcome ? { followUp: outcome.followUp } : {}), ...(report.summaryPath ? { summaryPath: report.summaryPath } : {}) };
}

function applicable(tx: Tx, subject: SessionRow, report: SessionReportRow): boolean {
  const facts = factsOf(tx, subject);
  if (subject.reporterSessionId !== report.reporterSessionId || subject.reportStatus !== 'reporting' || subject.reportTurn !== report.turn || facts.turnCount !== report.turn || facts.turnActive || facts.backgroundTasks > 0 || facts.interruptPending || !(facts.status === 'running' || (facts.status === 'interrupted' && facts.autoResume === 'idle')) || isSuperseded(tx, subject) || isEnded(runOf(tx, subject.issueId))) return false;
  // New user input invalidates an idle report even before turnCount advances. Include all origins.
  const items = itemTable(tx, subject.id);
  const latest = tx.select().from(items).where(and(eq(items.sessionId, subject.id), eq(items.kind, 'user_message'))).orderBy(desc(items.id)).get();
  const end = tx.select().from(items).where(and(eq(items.sessionId, subject.id), eq(items.kind, 'turn_end'))).orderBy(desc(items.id)).get();
  return !latest || (!!end && latest.id < end.id);
}

/**
 * One submission of the report, its files kept and linked in their roles, the report first. An
 * artifacts submission keeps only the files that changed since their artifact's latest version, each
 * as its next version, and is not written when none did. Evidence and reports are files of the
 * submission only, never items.
 */
function submit(tx: Tx, subject: SessionRow, report: SessionReportRow, kind: SubmissionKind, given: { file: SubmittedFile; role: SubmissionFileRole }[], timestamp: string, events: WebEvent[]): void {
  const kept = kind === 'artifacts' ? given.filter(({ file }) => latestArtifactSha256(tx, subject.issueId, file.name) !== file.sha256) : given;
  if (kind === 'artifacts' && !kept.length) return;
  const linked = kept.map(({ file, role }) => {
    const stored = newFile(file, subject.deviceId);
    if (kind !== 'artifacts') return { fileId: insertFile(tx, subject.issueId, stored, timestamp), role };
    const version = addArtifactVersion(tx, subject, stored, timestamp);
    events.push(versionAdded(tx, version.id));
    return { fileId: version.fileId, role };
  });
  const { id, number } = insertSubmission(tx, {
    issueId: subject.issueId, sessionId: subject.id, kind, reportId: report.id,
    conclusion: kind === 'artifacts' ? null : report.conclusion,
    verdict: kind === 'verification' ? report.verdict : null,
    confirmItems: kind === 'verification' ? report.confirmItems : null,
    title: kind === 'artifacts' ? report.title : null,
    createdAt: timestamp,
  }, linked);
  const activity = kind === 'artifacts'
    ? { kind: 'artifacts_submitted' as const, data: { submissionId: id, title: report.title!, count: kept.length } }
    : kind === 'review' ? { kind: 'review_submitted' as const, data: { number } }
    : { kind: 'verification_submitted' as const, data: { number, verdict: report.verdict! } };
  events.push(...recordActivity(tx, { issueId: subject.issueId, sessionId: subject.id, ...activity }, timestamp).webEvents);
}

function applyPlan(tx: Tx, subject: SessionRow, report: SessionReportRow, file: SubmittedFile, timestamp: string, events: WebEvent[], sessions?: Pick<SessionsApi, 'addRequest'>): string {
  const content = Buffer.from(file.bytes!).toString('utf8');
  return applyDevicePlan(tx, subject, report, { plan: content, planFilePath: file.path }, timestamp, events, sessions);
}

/**
 * The Reporter's plan of a session on the device (issue-on-sessions.md 6BC「request（plan）」): the request goes to
 * the session's timeline with addRequest, the device writes its item; the version and its plan_version activity are
 * written here, the activity without the item's number, which the request event fills in (reactions/request.ts).
 * So the plan can be read while the device is away.
 */
function applyDevicePlan(tx: Tx, subject: SessionRow, report: SessionReportRow, plan: Plan, timestamp: string, events: WebEvent[], sessions: Pick<SessionsApi, 'addRequest'> | undefined): string {
  if (!sessions) throw new Error('a session on a device needs the sessions to take its plan');
  const requestId = `plan_report_${report.id}`;
  sessions.addRequest(tx, subject.id, { requestId, request: { kind: 'plan', native: false, via: 'reporter', plan } });
  const { version, webEvents } = addRequestedVersion(tx, subject, requestId, plan, true, timestamp);
  events.push(...webEvents);
  const activity = recordActivity(tx, { issueId: subject.issueId, sessionId: subject.id,
    kind: 'plan_version', data: { versionId: version.id, itemId: version.issueItemId, version: version.version, title: planTitle(plan.plan) ?? null },
  }, timestamp);
  events.push(...activity.webEvents);
  return activity.id;
}
