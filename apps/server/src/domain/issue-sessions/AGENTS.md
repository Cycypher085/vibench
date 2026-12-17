# Issue 执行会话

下文的接口文档和实现说明分别是 `kb/docs/server-api.md` 和 `kb/docs/server-internals.md`。

- 执行记录只经 `runs.ts` 读写。这里不引用看板或合成读取，状态变动通知订阅者。
- **主分支按 Issue 持有**：主分支 Issue 从第一条改代码的会话（快照 `writesCode`）起持有这个设备上的目录，等人时也不放开，被挡住的会话排队。改之前读 `kb/docs/server-api.md`「主分支持有与排队」「已启动的 Issue 改成 worktree」。
- **Agent 的写入统一经过 Reporter 回报**（`domain/issue-sessions/reporter.ts`、`issue-sessions/reports.ts`）；Reporter 的会话不接受用户命令（`queries.ts` 的 `requireUserSession`）。做事会话可用命令行在本项目建草稿、写评论；经批准的命令行客户端可按权限建草稿、创建时启动或写评论。创建来源和评论作者存快照，评论只记活动。见接口文档「命令行客户端」「Agent 命令行」。
- **删掉 item 的版本或提交之后调 `domain/files.ts` 的 `deleteUnreferencedFiles`**，清掉这个 Issue 下没人指向的文件。
- **新增指向会话、条目、版本或提交的外键，同时更新删除策略**（`domain/issue-sessions/removal-scope.ts`、`domain/removal-references.ts`）；`test/session-removal.test.ts` 和 `test/verification-remove.test.ts` 的防漏检查会验证。见实现说明「会话删除」。
- **关注、结束与重新打开、Workbench**：只有最新会话影响关注，失败或晚到的回执不能清掉新的等待；执行结束后的迟到事件只能补历史。改之前读接口文档「需要关注」「结束、重新打开与搁置」「Workbench 列表」「会话活动」。
