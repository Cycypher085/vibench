# Issue 本身

- `core.ts` 只管 Issue 本身。关闭和重开用 `closeIssue`、`reopenIssue`，保留独立的结束时间。
- 变更经 `changes.ts` 的 `issueChanged` 通知订阅者。只有这里写 `issue_revisions`，`issues.updatedAt` 只随 Issue 本身改变。
- 描述附件在 `attachments.ts`，随 Issue 一起读。评论保留原文和作者快照。
