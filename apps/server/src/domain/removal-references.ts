/**
 * 删除验证的引用盘点（新增表、列或结构化 JSON 引用时必须更新，并补行为测试）：
 * 来源                                     目标                         处理
 * sessions.previousSessionId/summarySideSessionId sessions               选中行随删，范围外拒绝
 * sessions.subjectSessionId                sessions                     Reporter 随被回报会话删
 * session_reports.sessionId/reporterSessionId sessions                    随会话删
 * session_report_files.reportId             session_reports              随回报删
 * sessions.verificationPlanVersionId          issue_item_versions          同上
 * session_items.sessionId                   sessions                     随会话删
 * issue_item_versions.sessionId             sessions                     本 Issue 的 artifact 随删，plan 的置空（版本留着，requestId 一并置空），其他拒绝
 * issue_item_versions.executionSessionId     sessions                     选中行随删，范围外拒绝
 * issue_item_versions.issueItemId            issue_items                  所有版本均被删才删 item
 * issue_attachments.fileId                  files                        附件及其文件保留
 * issue_item_versions.fileId                files                        删版本和提交后没有人指向的文件随删（domain/files.ts）
 * submissions.sessionId/reportId            sessions/session_reports     仅选中的那次验证随删，其他拒绝（验证会话交的产物也拒绝）
 * submission_files.submissionId/fileId      submissions/files            随选中的提交删，其他拒绝
 * issue_run_activities.sessionId/sessionItemId   sessions/session_items        本 Issue 活动随删，其他 Issue 拒绝
 *                                           两列一起指一条条目（sessionItemId 无 FK，编号在会话间会重）
 * session_items.issueItemVersionId（无 FK）  issue_item_versions          选中行随删，范围外拒绝
 * removed_plan_requests（无 FK）             (sessionId, requestId)       随会话删（第 6 期 B4b 起才有行）
 * as_replica_*、as_commands（代理，无 FK）     会话 ID                       设备上的会话随删：代理的 forget 删掉它的行，只留一条 sessions.forget（第 6 期 B5）
 * agent_quota.sessionId                     sessions                     置空来源，保留共享观测及 seq 排序
 * issue_runs.attentionActivityId                两张动态表 (无 FK)      本 Issue 置空，其他 Issue 拒绝
 * issue_attention_spans.activityId             两张动态表 (无 FK)           随活动删
 * issue_runs.attentionReportId                  session_reports (无 FK)       本 Issue 置空，其他 Issue 拒绝
 * issue_run_activities.data.versionId/itemId    versions/items (plan_* JSON)  本 Issue 活动随删，其他 Issue 拒绝
 * verification_submitted.data.number          提交 (Issue + kind + number)  本 Issue 这一次随删
 * plan_version_deleted.data.itemId/versionId、artifacts_deleted.data.submissionId（JSON）item/版本/提交
 *                                           删除时的快照，不随之后的删除改写；整份删 plan、删会话不删它们，删光会话回到草稿时和 plan_deleted 一样清掉
 * issue_activities.data.author.issueId/sessionId（comment JSON）Issue/会话    写入时的快照，不随删不改写；作者会话被删后按快照显示名字
 * created.data.by / issue_created.data       Issue/会话/客户端             两边保留创建当时的快照，清空会话也保留
 * issue_activities.data.action.activityId（comment JSON）同 Issue 的活动       那条被删时评论留着，不改写（Web 当单独的评论显示）
 * session_items.data/detail、prompt/sessionNote、
 * summary、content/annotations/comment 等：Agent/用户原文、原生 request/tool/turn ID
 * 和历史快照，不是数据库关联；所属行随删，范围外原文不扫描、不改写。
 * 其他 JSON（worktree/设备/配置/图片）无上述数据库 ID；设备/Issue 等父行不删除。
 *
 * 外键清单供 schema 与迁移数据库的防漏测试使用，不能用自动发现代替人工定策略。
 * 未知外键即使当前没有行也拒绝执行，避免新版库由旧删除工具猜测处理方式。
 */
export const removalTables = [
  'sessions',
  'session_items',
  'removed_plan_requests',
  'issue_items',
  'issue_item_versions',
  'files',
  'submissions',
  'submission_files',
  'session_reports',
  'session_report_files',
  'issue_activities',
  'issue_run_activities',
  'issue_attention_spans',
] as const;

export const referencePolicies: Record<string, 'selected-or-reject' | 'clear-source'> = {
  'sessions.previousSessionId->sessions.id': 'selected-or-reject',
  'sessions.subjectSessionId->sessions.id': 'selected-or-reject',
  'session_reports.sessionId->sessions.id': 'selected-or-reject',
  'session_reports.reporterSessionId->sessions.id': 'selected-or-reject',
  'session_report_files.reportId->session_reports.id': 'selected-or-reject',
  'sessions.summarySideSessionId->sessions.id': 'selected-or-reject',
  'sessions.verificationPlanVersionId->issue_item_versions.id': 'selected-or-reject',
  'session_items.sessionId->sessions.id': 'selected-or-reject',
  'issue_item_versions.sessionId->sessions.id': 'selected-or-reject',
  'issue_item_versions.executionSessionId->sessions.id': 'selected-or-reject',
  'issue_item_versions.issueItemId->issue_items.id': 'selected-or-reject',
  'issue_item_versions.fileId->files.id': 'selected-or-reject',
  'issue_attachments.fileId->files.id': 'selected-or-reject',
  'submissions.sessionId->sessions.id': 'selected-or-reject',
  'submissions.reportId->session_reports.id': 'selected-or-reject',
  'submission_files.submissionId->submissions.id': 'selected-or-reject',
  'submission_files.fileId->files.id': 'selected-or-reject',
  'issue_run_activities.sessionId->sessions.id': 'selected-or-reject',
  'agent_quota.sessionId->sessions.id': 'clear-source',
};

export function requireReferencePolicy(source: string, column: string, target: string, targetColumn: string): void {
  if (!(removalTables as readonly string[]).includes(target)) return;
  const key = `${source}.${column}->${target}.${targetColumn}`;
  if (!referencePolicies[key]) throw new Error(`未盘点的外键 ${key}，请更新验证删除引用策略`);
}

/** Session removal keeps Issue/worktree parents; all child references are explicitly inventoried. */
export const sessionRemovalPolicies: Record<string, 'remove' | 'clear-source' | 'reopen' | 'keep'> = {
  'sessions.previousSessionId->sessions.id': 'remove',
  'sessions.subjectSessionId->sessions.id': 'remove',
  'session_reports.sessionId->sessions.id': 'remove',
  'session_reports.reporterSessionId->sessions.id': 'remove',
  'session_report_files.reportId->session_reports.id': 'remove',
  'sessions.summarySideSessionId->sessions.id': 'remove',
  'sessions.verificationPlanVersionId->issue_item_versions.id': 'remove',
  'session_items.sessionId->sessions.id': 'remove',
  'issue_item_versions.sessionId->sessions.id': 'remove',
  'issue_item_versions.executionSessionId->sessions.id': 'reopen',
  'issue_item_versions.issueItemId->issue_items.id': 'remove',
  'issue_item_versions.fileId->files.id': 'remove',
  'issue_attachments.fileId->files.id': 'keep',
  'submissions.sessionId->sessions.id': 'remove',
  'submissions.reportId->session_reports.id': 'remove',
  'submission_files.submissionId->submissions.id': 'remove',
  'submission_files.fileId->files.id': 'remove',
  'issue_run_activities.sessionId->sessions.id': 'remove',
  'agent_quota.sessionId->sessions.id': 'clear-source',
};
