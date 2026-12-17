---
created: 2026-10-12
tags: [claude, acceptance, herdr, coordination]
---

# Claude 额度恢复后的逐项补验

## 执行者与必读

协调者编写此 brief。用户要求：检查 known-issues 中与 Claude Code 有关的问题，额度已重置，每个问题由 Herdr 新 tab 中的 Codex 完成。
执行目录 `/Users/alice/Code/vibench`，当前 master；不建分支或 worktree。协调者按 KI-52 → KI-06 → KI-40 → KI-61 → KI-14.4 逐项启动独立 tab，上一项完成并清理后才启动下一项。此顺序及先补额度受阻五项是协调者选择，不冒充用户逐项确认。

先读根 AGENTS.md、对应模块 AGENTS.md、kb/known-issues.md、kb/next-up.md、kb/docs/acceptance.md、kb/docs/stack.md、apps/e2e/AGENTS.md。开发前按 AGENTS.md 路由补读协议/API/Storybook/Claude 行为文档。各项还须阅读下面所列历史 review 或 session。

## 目标与完成标准

补齐当前指定 KI 的真实 Claude 缺口；发现本项缺陷时先写复现测试，再修复并复验。必须区分通过、失败、阻塞、未执行；只有所有关闭条件都有证据才能建议关闭。额度恢复不等于成功回合，最小命令及原生记录先确认。

每项提交代码/测试及专属总结 `私有归档·2026-10-12-<ki-slug>-claude-followup.md`，写明代码 SHA、命令及退出码、证据路径、原生会话与产物独立核对、关闭建议、剩余缺口和资源清理。截图和原生证据放 `tmp/2026-10-12-<ki-slug>-claude-followup/`，不覆盖历史失败证据。完成后告诉协调者 commit、总结路径与清理结果。

## 各 tab 的范围

### KI-52 / ki52-claude

阅读 `kb/reviews/2026-10-11-ki-52-acceptance.md`。补浏览器创建并启动最小真实命令的正常回合，以及保存并启动草稿的成功回合；核对依赖候选不含自身、冻结与恢复、原文送达、执行产物和导航。已有同版本有效故事/视觉证据可复用，不重复全量。仅收到消息不算成功执行。

### KI-06 / ki06-claude

阅读 `kb/reviews/2026-10-11-ki-06-acceptance.md`。补真实 Claude e2e、acceptance 步骤 1–18；复用经版本核对的 KI-52 证据。隔离人工注入 message/detail 分离的终止错误，页面恢复同一原生会话，验证旧原因不变且再次失败分开。人工注入不冒充原生产事故复现，不回填旧记录。逐步骤证据写清，供后续 KI-40 复用。

### KI-40 / ki40-claude

阅读 `kb/reviews/2026-10-11-ki-40-acceptance.md` 及本轮 KI-06 总结。补 Claude 提问、Plan、恢复、重放及等待摘要，跨 Agent C1/C4；核对 next-up 中 2、4–18 的具体未验分支。相同产品版本公共 e2e/走查优先复用 KI-06 的有效证据，本项仍独立核对 waitingForUser、列表/看板及时间线的一致性。Codex 不代替 Claude。

### KI-61 / ki61-claude

阅读 `kb/reviews/2026-10-11-ki-61-acceptance.md` 及调查记录。补 Claude 长内容/时间线 4–8、11、执行 Plan 多会话 15；保留跟随与主动阅读、question、历史分页和规划展开保护。同版本证据可复用。原 39px 事故、Safari/iOS、键盘/visualViewport/safe-area 有独立缺口，不能凭 Chromium 手机视口或 resize 红绿关闭整个 KI；不自动改系统设置或安装环境。资源缺失时完成可做部分，明确遗留，不等待不相关设备。

### KI-14.4 / ki144-claude

阅读 `私有归档·2026-10-11-non-claude-reliability.md`、`kb/docs/e2e-scenarios.md` 隔离 shutdown 步骤。补 Server 不可达时 Dispatcher SIGTERM 的 Claude 空闲与工作中两分支：shutdown 事件落盘、seq/payload 唯一重放、原生会话/配置沿用、一次恢复、空闲无自动输入、工作中一条 Continue、用户原文不变且不重复执行。必须真实 Server、编译 Dispatcher、真实 Claude 与原生证据，不以 Codex 既有结果代替。

## 工作约束

- 只运行自己的隔离 stack（唯一 state、随机端口、唯一浏览器 session），不用 dev/live 造故障，不停既有进程；不读 `.live/` 敏感文件，不发布。
- 浏览器前遵守 context 检查；超过阈值按项目要求在 Herdr 新 Codex tab 交接，使用默认配置，不添加 model/effort。仍由本项负责人负责收尾。
- 用户已授权本轮真实 Claude 验收与必要修复，不重复请求启动许可。若再次出现额度错误，保留原生证据，不循环重跑。
- 所有新数据逻辑先 BDD、bug 先 TDD；Web 状态改动补故事断言与视觉。遵守各模块目录边界，跨模块分提交；根配置/protocol 必须单独提交并说明原因。
- 复杂操作写 tmp 脚本再执行；env 文件用 envops；使用 Node 24/Bun 及 pnpm。验收先读 agent-browser 技能。
- git add 只列本项文件，不合入他人改动，不 push/merge，不重置他人工作。
- 不修改共享的 `kb/known-issues.md`、`kb/next-up.md`、根 AGENTS.md 或旧协调总结；关闭建议和范围外发现写入本项总结，由协调者统一更新。必要的人类文档更新需求也在总结指出。
- 完成前归档证据、清理自己的 stack/browser，按项目要求运行适当范围的 mac-dev-cleanup，核对残留。不要清理别人的资源。

## 协调者收尾

逐项阅读提交和证据，对照关闭条件更新 known-issues 与 next-up；未验证缺口保持开放。每个问题必须有自己的 Codex tab。最终汇报各项结果、提交、截图目录和剩余阻塞，不将启动任务写成已完成。
