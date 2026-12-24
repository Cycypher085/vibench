# Issue 合成读取

- `issue.ts` 统一合成详情、列表、Workbench 和 `issue.updated` 中的 Issue。只有这里构造 `issue.updated`，在同一事务里等执行和看板处理完再读取。
- `refs.ts` 是只引用 Issue 的页面读的列表（`GET /api/projects/:projectId/issues/refs`），只查 Issue 表的几列，不合成。
- 整份视图的版本取 `revision`。执行字段从 `run` 读，类别从 `board` 读。`agent-api.ts` 保持 `/agent/v1` 的执行状态和列表更新时间语义。
