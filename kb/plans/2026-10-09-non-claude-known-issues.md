---
created: 2026-10-09
tags:
  - web
  - known-issues
  - delegation
---

# 不依赖 Claude 额度的已知问题修复

## 执行与背景

协调者编写此 brief，执行者为 Herdr 新 tab 中的 Codex Astra（medium）。在 `/Users/alice/Code/vibench` 当前 `master` 分支工作，不创建分支或 worktree。用户要求协调者只协调、不执行具体代码；用户明确本轮跳过 Claude 相关问题，因为没有额度验证。

先读根 AGENTS.md、apps/web/AGENTS.md、kb/known-issues.md、kb/docs/server-api.md、kb/docs/storybook.md。样式修改前读 apps/web/DESIGN.md；使用适用的 React、UI、浏览器技能。需要其他模块时先读对应指引。

## 目标

按顺序解决 KI-06（真实错误原因展示）、KI-55（退出登录入口）、KI-43（前端资源按需拆分）。这些是协调者按用户授权挑选的高价值问题；具体实现由你根据现状决定，先核实条目是否仍成立。

## 完成标准

- KI-06：通过 Codex 或通用会话的 Storybook 状态，验证实际失败原因优先展示，stderr 是次要诊断；有真实失败原因时不以误导的 exit 0 作为主错误。覆盖没有详细原因的回退。不要修改 Claude 专属适配逻辑；如果现有 Web 数据不足以修复，报告边界并保留问题，不扩大到 Claude。
- KI-55：项目页可退出登录；成功后进入登录页并清理需要清理的认证/用户缓存；失败有可见反馈且可重试，等待期间避免重复请求。以 Storybook 假 Server 验证，不能影响真实登录会话。
- KI-43：先记录当前生产构建的入口及主要 chunk 大小，再用合适的页面/重依赖懒加载降低首次入口负担。报告前后比较，并验证导航、加载状态、markdown 显示正常。不能只把相同首屏依赖移成另一份立即下载的 chunk 就宣称优化。
- 改动状态对应故事及断言齐备，相关测试、Web 类型检查、构建通过。浏览器截图归档在 `tmp/2026-10-09-non-claude-known-issues/`。不能用未跑的测试作为证据。

## 已决定与范围

- 用户：用 Astra、新 tab、当前 checkout；协调者不写实现。
- 用户：跳过 Claude 相关问题，不启动真实 Claude，不消耗 Claude 额度。
- 协调者：单个实现 agent 依次处理以上三项，避免多写者冲突；不处理部署和 live。
- 代码范围以 apps/web 为主。若 KI-06 必须跨模块，先向协调者报告具体缺口；不要为关闭条目擅改协议或会话逻辑。
- 不处理暂缓问题、M4 调度、Dispatcher 持久化、Codex 自动升级问题。新发现的范围外问题报告给协调者，不顺手修复。

## 工作与验证

Bug 先写能复现问题的测试/故事断言，再修到通过；数据逻辑新功能先行为测试，纯 UI 按仓库 Storybook 规则。自行执行实现、测试和验收，协调者只检查产物。每项合理单独提交，仅 add 自己改的文件，禁止 git add -A。不运行格式化或风格 lint。

浏览器验收前执行 agent-inspect-session.sh，若 context 超过 30%，按项目要求用 herdr 新 tab 的同款 Astra 做验收；此时只让验收 agent 只读验收，不能同时修改 checkout。相关 brief/指引须交接清楚。不要让验收启动 Claude。遵循 process-compose 与 agent-browser 技能；只清理自己启动的资源，不停既有环境，验收后释放浏览器。

禁止读取 .live/、停止或重启 live、发布或推送。不要执行危险 git clean/stash。环境文件必须用 envops。不需要真实 Agent 的 Web 变更以 Storybook 验收即可；若某项实际需要 Claude 才能成立，则保留未验证状态并继续其他两项。

## 收尾与交接

完成实现、测试、截图和代码提交；留一份符合 kb 技能的 `私有归档·2026-10-09-non-claude-known-issues.md`，记录每项根因、实现选择、测试结果、构建比较、截图目录及未解决限制。最终汇报 commit IDs 和该文档路径。

共享的 kb/known-issues.md、kb/next-up.md、根 AGENTS.md 由协调者根据结果更新，你不要修改。其他文档若需修正先报告。无需等待常规确认，持续工作到完成标准满足或遇到确实必须由用户决定的阻碍；不要将有未完成验收的条目宣称已解决。
