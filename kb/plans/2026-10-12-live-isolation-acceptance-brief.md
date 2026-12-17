---
created: 2026-10-12
tags:
  - acceptance
  - live
  - isolation
---

# KI-62 独立运行验收 brief

执行者：Herdr 新 tab `live-isolation-acceptance`，Codex；当前 master、`/Users/alice/Code/vibench`。由实现者编写，依据用户已确认的 [隔离计划](2026-10-11-live-branch-isolation.md)（确认提交 92402d3）。先读根 AGENTS、部署计划、`kb/docs/acceptance.md`、`kb/docs/stack.md`、各涉及模块 AGENTS；浏览器用 agent-browser skill、env 文件用 envops skill。

## 目标

独立验证新部署脚本在真实 Server、编译 Dispatcher、真实 Caddy 下可以初始化、发布、登录、收推送、重启并更新；证明开发未提交文件不会进入固定 live 版本。再做本轮授权范围内最小真实 Claude 回合及恢复，区分空闲与工作中、自动与手动，不复跑历史无关暂停项；额度失败则保留原生证据，不循环重试、不以 Codex 替代 Claude。

## 完成条件

- 在临时 Git 仓库与平行 live worktree（可以 `git clone --no-hardlinks` 当前 master，或 git archive 建新库）中运行新 `pnpm live`，Node 24、Bun 1.4。只取已提交文件。调用代码、控制配置、依赖、产物全部来自同一个 SHA。
- 用至少两套独立临时端口/状态目录并行运行真实 Server/Dispatcher；创建各自项目/Issue 后，单独启停一套，另一套 PID/数据/设备连接保持。`deploy/test/dispatcher-isolation.bun.ts` 已验证同 id 不同 Server 的积压事件隔离，可复用证据并补真实库验证。
- 登录、Web、Secure cookie、SSE、设备在线、重启 Server 后固定 SHA、从旧提交到新提交的整体更新；更新前修改 dev 文件，核对发布排除未提交文件。清理只关闭本次进程，留状态/PID核对。
- 如果发现失败，先保留证据并告知实现者，**不修改实现文件**。可以只读审阅部署代码并报告问题。

## 已确定的边界

用户指定 `/Users/alice/Code/vibench-live` 为最终平行 live worktree，自己的 `.live/`；实现者负责创建准备它。验收者不得在该真实目标启动或切换服务。

真实 live 仍在旧位置：绝不停止/重启真实 Dispatcher，绝不连接 4639 控制端口，绝不读取真实 `.live/` 文件、用户隧道凭据或修改 Cloudflare。不要运行未设置隔离配置的 `pnpm live up/update/down`。当前脚本支持 `VIBENCH_LIVE_CHECKOUT`、`VIBENCH_LIVE_HOME` 与五个端口覆盖：`VIBENCH_LIVE_PC_PORT`、`VIBENCH_LIVE_SERVER_PORT`、`VIBENCH_LIVE_HTTPS_PORT`、`VIBENCH_LIVE_HTTP_PORT`、`VIBENCH_LIVE_METRICS_PORT`；每套端口都用系统空闲端口，所有命令传同一组变量。新安装先 init，再 update --yes；build/update --prepare 不激活，update --activate --yes 激活已准备 SHA。

Agent 验收用独立 stack（本轮唯一 `VIBENCH_STACK_STATE`），不涉及 dev/live 会话。不要改变账号登录配置。最多先尝试一次本轮最小 Claude 回合：成功再继续恢复；出现额度限制即停止 Claude 步骤，记录 blocked。任何旧暂停项授权不被本 brief 撤销。

## 如何工作

先在根 `tmp/2026-10-12-live-branch-isolation/acceptance/` 写具体范围和资源归属；非平凡操作先写脚本再运行。截图与 snapshot 存同目录，实际看截图。实机前运行 agent-inspect-session.sh；新 tab context 超过 30% 再按项目规则交接。处理环境文件只用 envops，测试密钥不进提交或终端输出。

13 个离线行为测试已通过，二进制隔离报告在父目录 `dispatcher-isolation.json`。根默认测试现已含 `test:live`；可以复查 `mise exec -- pnpm test:live` 与 `pnpm typecheck:live`。实现者会补文档、边界测试和必要修复，验收设施使用临时已提交版本，避免加载主仓库半成品；如果实现又变了，定向复验受影响项。

## 约束和交付

只写 `tmp/2026-10-12-live-branch-isolation/acceptance/` 内脚本、证据和 `report.md`；不改主仓库任何实现文件、AGENTS、kb 活清单，不提交，不 merge、不 push。遗留问题放 report，不扩大实施范围。

结束先取证再清理，只停本轮环境和唯一浏览器 session，运行 mac-dev-cleanup --only browser --min-age 2，记录清理结果。完整报告写通过/失败/阻塞/未执行及 SHA、命令、PID、截图位置；最后向实现者报告路径。不能声称已完成真实生产迁移或公网迁移。
