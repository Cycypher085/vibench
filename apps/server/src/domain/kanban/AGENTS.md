# 看板

- **类别与状态分开**。类别是看板的数据，行为只看固定的 `type`，不按显示名判断。Issue 在哪一列由 `kanban/follow.ts` 跟着 Issue 的状态和执行状态改，别处不写状态联动规则。
- 位置只由本模块写入 `kanban_placements`。撤队恢复时先检查 `previousCategoryId` 仍属于同一项目且类型允许。看板不引用 `issue-views/`。
