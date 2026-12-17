---
created: 2026-10-10
tags: [codex, acceptance, herdr]
---

# Codex 契约兼容修复后串行验收

主执行者 Astra 编写。验收者在 `/Users/alice/Code/vibench` 当前 master 工作，只验证并写本轮 tmp；不得写产品代码、改已跟踪文件或提交。主执行者暂停产品写入直到本轮验收结束。先读根 AGENTS、apps/e2e/AGENTS、kb/docs/{acceptance,stack,server-api}.md，使用 agent-browser skill；实际 CLI 同款 codex，不指定额外 model/effort，报告真实运行模型。

## 目标与边界

验证已提交的契约兼容实现，不以 `01d4972` 的精确版本基线替代。本轮不运行真实 Claude、不碰 live、不改全局 CLI、不改用户环境。普通模式不探测可选模式目录，plan 模式在创建 thread 前验证 collaborationMode/list；核心字段/关键生命周期损坏明确失败，数字版本不拒绝。完整策略见 [实施计划](2026-10-10-codex-contract-compatibility.md)。

## 必须完成

1. 记录 HEAD、工作区差异、Node24/Bun1.4.2、默认 PATH 与 Codex 版本，确认编译后的新 Dispatcher。已有离线证据在根 `tmp/2026-10-10-non-claude-reliability/` 的 dispatcher-contract-tests.log、review-red/green.log、codex-diagnostic-server.log；不必反复重跑离线套件。
2. 使用新独立 stack 状态 `tmp/2026-10-10-non-claude-reliability/contract-acceptance/stack.json`，新 logs、独立命名浏览器 `codex-contract-20261010`。页面完成默认 PATH Codex 目录、模型/effort 选择、创建并启动普通 Issue、追加、停止/恢复原 thread、再次输入。独立核对原始输入空白、Server 快照、原生 model/effort/thread、完成状态。不得用 API 写入代替页面操作。
3. 页面验证工作中打断后继续（用隔离工具 sleep，等运行灯），plan mode 至少一个完整回合，尽量真实结构化提问/回答与 plan 输出。所选模式、问题或计划的缺失如因模型行为或额度，保留证据、诚实报告，不用脚本伪造。新实现不能回退普通模式冒充 plan。
4. 至少一个旧版 0.160.0 的真实 driver 生命周期（创建/发送/追加/原 thread 恢复）；如果明确不兼容按错误记录，不凭 schema 相似宣称通过。本机隔离旧 CLI 路径可从 `tmp/.../ki75-acceptance/compat-probe.mjs` 找；无全局更新。验证产品 CodexDriver/二进制，不能只走裸 transport 绕过新校验。旧版无需重复整套 UI。
5. 390×844、1280×900，浅/深主题各截图并实际看图。UI 原有样式没有修改，围绕目录和完成/恢复/plan 状态留证；失败不得称全部通过。
6. 保存原生脱敏证据与产物，然后 stack down、关闭所属浏览器、核对 PID/临时 home/auth 链接清理。按根规则清理所属 browser，保留他人的进程与浏览器。

## 工作方法与交付

可以审阅并改写 `tmp/.../ki75-acceptance/*.mjs` 的副本至新目录，不能直接沿用旧 state/URL/IDs。旧 `report.md` 只是脚本与基线索引。读取脚本后再用；多行脚本先写文件，不泄露认证数据。启动 stack 前核查状态，Node 命令走 mise。验收脚本、报告、截图只能写 `tmp/2026-10-10-non-claude-reliability/contract-acceptance/`（stack 生成的日志归其所属 tmp）。如产品失败，不改产品；记录步骤、日志、实际/期望并结束所属环境，交主执行者修复。需要额外范围记录 report，不更新共享 KI/next-up。

最终在该目录 `report.md` 按完成项给出通过/失败/未执行、命令、版本、PID、截图与独立审计证据、清理结果。主执行者审查后继续 KI-24/KI-39；不得在本验收报告把三项全部关闭。不等待例行确认，完成上述验证与清理后报告路径。
