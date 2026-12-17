---
created: 2026-10-11
tags: [plan, ki-50, web, devices, projects]
---

# KI-50：添加项目时明确绑定设备

## 任务与结论

建议协调者将「暂缓」改为「处理 · 常规」，本轮不直接改分类。缺口确定、无需等待第二台物理Mac或M4：Server/API已经支持deviceId，只需补Web选择及假Server契约。用户当前只有一台机器，业务紧迫度低于KI-06/40；但可低成本消除第二个设备记录出现后的硬阻断。基线 master `d8032ea67861362d9c8a57a61a29a14fc43ff077`，本轮未运行测试或浏览器。

执行前读根/Web AGENTS、server-api、storybook、DESIGN，Server测试读Server AGENTS/dispatcher-protocol；真实验收读acceptance/stack/e2e AGENTS。使用当前分支，不派生agent、不建worktree、不push/merge，保护todo，不碰live/用户数据。协调者另派独立验收者。

## 根因与影响

- `apps/server/src/domain/devices.ts` 的pick使用所有已登记设备，**包括离线设备**：无deviceId且0台→409 no_device；超过1台→400 device_required；指定不存在的ID→404 not_found。只留下1台在线设备不能消除歧义。
- `domain/projects.ts` 的add把project.validate仅发给选中设备；返回仓库根路径后按deviceId+path查重并保存绑定。绑定设备决定后续Agent工作位置，不能根据在线状态悄悄改选。
- `apps/web/src/pages/ProjectsPage.tsx` 的AddProjectForm只提交path/name；父组件只传hasDevice，加载中也当作有设备。`lib/api/client.ts` 已允许deviceId，协议与API schema不用新增。
- `storybook/fake-server.ts` 的addProject固定取devices[0]，忽略deviceId且不拒绝歧义；现有ProjectsPage故事不能检出选错设备。`apps/server/test/projects.test.ts` 现有单设备边界不足以证明双设备命令路由。
- 不论第二台是否在线，只要它连过Server，当前Web就无法新建项目。这是静态调用链确认的缺口；本轮未现场重现，也不证明不同物理Mac的文件系统差异。

## 建议交互与范围

多台登记设备显示必选设备控件，初始不自动选第一台/唯一在线者；单台显示名称并推导唯一ID，提交也明确发送deviceId。所有选择用稳定ID；名称相同补短ID用于区分，显示在线/离线。允许看见/选择离线设备，但禁止提交并解释需该设备上线；不因缺Claude禁止添加项目，项目验证不依赖Agent能力。

加载中/读取失败/零设备不可提交，分别有可理解提示；path/name保留。设备push不改用户已选ID，掉线时保留选择并禁提交。原单台自动选择在第二台出现后仍可保留为明确展示的已选设备；尚未有有效选择的多台状态必须由用户选。被删除或失效的ID保留“设备不可用”提示、要求重选，不能退回列表第一项。

提交开始冻结目标与请求内容、阻止重复提交；HTTP device_required说明发生设备集合竞态，刷新设备、保留输入、提示用户选后手动重试；dispatcher_offline和not_found不自动换设备或重发。不要新增“默认设备”持久偏好或项目迁移功能。推荐用现有可访问选择控件，移动端长名称换行/截断及焦点可见，不引入额外UI库。

修改范围：Web `ProjectsPage.tsx`、`ProjectsPage.stories.tsx`、fixtures/scenes与fake-server的addProject最小契约；必要时api测试记录请求体。Server只新增双设备业务测试，预计不改产品代码；Server/Web分别提交。Dispatcher/协议/DB不改。

## 测试先行与实施次序

1. 先修正假Server可被测试的契约，写多设备故事红测：A/B登记、用户选择B，请求体包含B，结果project.deviceId=B；无选择不发请求。假Server也按真实边界校验0台、多台缺ID、未知ID、离线，不能只让故事“看起来选择成功”。请求记录仅用于测试。
2. 写故事：单台显式ID；零台/加载中/读取失败；A在线B离线仍需选择；同名设备；选择后设备掉线/上线；输入途中第二台出现；选中记录失效；长名称手机布局；提交中push不能换目标、不能重复；400/404/503后保留path/name和选择，不自动重发。
3. Server使用两个不同dispatcher.id的FakeDispatcher连接写行为回归：选B时仅B收到project.validate，A不收到；保存绑定B；相同路径不同设备允许、同设备重复409；离线B不转给A；多设备缺ID拒绝。对hello的嵌套dispatcher字段使用完整对象，避免测试帮助器浅合并意外复用同ID。
4. 实现Web设备选择与状态守卫，fake-server遵守上面已定义的契约；保持path/name原文提交，仓库规范化仍由Dispatcher/Server负责。不要用trim修复本问题。
5. Web定向新故事、完整test/typecheck；Server定向projects测试并typecheck，实机前根目录test/typecheck。按acceptance的Web数据/逻辑行走受影响的登录与添加项目步骤1–2，不需要真实Agent任务。若Server只新增测试且产品不改，不扩大到全部真实会话流程。若实际改了会话/Dispatcher，则按acceptance增加必做范围。提交后交独立验收，不关闭KI。

## 独立验收 brief

归档 `tmp/2026-10-11-ki-50-acceptance/`，唯一browser `ki50-acceptance`。记录提交、git status、红绿测试；验收者不修代码。实机前agent-inspect-session.sh及超过30%时Herdr同Agent新tab。

- Web `mise exec -- pnpm exec vitest run --project stories -t '<新增导出名>|AddProject|NoDevice'`，替换占位并确认运行新用例，再完整 `mise exec -- pnpm test` / `mise exec -- pnpm typecheck`。Server运行 `mise exec -- pnpm exec vitest run test/projects.test.ts`，检查两台不同ID及实际命令目标，不只断言返回值。
- Storybook手机390×844/桌面1280×960浅深色，至少截多台未选、选B、离线/读取失败、提交中；保存snapshot及请求体/次数，实际查看图片。只在线一台但登记两台仍显式选择；没有Agent的在线设备仍可添加。
- 隔离Server+双FakeDispatcher HTTP测试是路由核心证据；另按步骤1–2完成真实页面添加项目走查。在独立临时仓库与stack中运行两个不同ID、不同state_dir的本轮Dispatcher，用现有e2e启动配置/帮助器方式加第二个实例；先核代码实际接口，不假设stack有“双Dispatcher”CLI。配置涉及env文件则envops。只调用project.validate，不启动Claude/Codex任务。
- 通过页面选B核对命令日志、保存project.deviceId=B；同一Mac上的两个真实Dispatcher只能证明连接/路由隔离，不能宣称跨机器路径验证。第二台物理Mac不是本修复结项的必要资源，但应在报告明示未覆盖；真实连接/受影响走查未做则overall partial/blocked，不冒充测试覆盖。
- 归档后停本轮第二Dispatcher/stack/Storybook/browser，按归属mac-dev-cleanup；不重启用户dispatcher/dev/live。

**判定与停止**：请求准确指定目标、Server路由证据、全部UI状态与原文/重复提交回归通过可建议关闭；不要求无关真实Agent回合。若复核已有选择，先验证停止重复实现。无法做到两独立测试设备ID则测试条件无效，应修测试条件；若实际API不再支持deviceId，停止按现计划实现，向协调者提供新契约证据，不自行扩大协议范围。

相关：[协调任务](2026-10-11-ui-performance-coordination.md)、[综合结论](../notes/2026-10-11-ui-performance-analysis.md)。
