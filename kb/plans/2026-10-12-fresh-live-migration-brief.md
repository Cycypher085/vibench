---
created: 2026-10-12
tags:
  - deploy
  - live
  - migration
---

# 备份旧 live、部署新业务库并导入 dev Issues

执行者：新 Herdr Codex tab `live-migration`，在 `/Users/alice/Code/vibench` 当前 master 工作。主会话编写本 brief，并仅负责派发，不同时修改实现或操作生产资源。

先读根 AGENTS.md、`kb/docs/deployment.md`、`apps/server/AGENTS.md`、`kb/docs/server-api.md`，以及 `私有归档·2026-10-12-live-branch-isolation.md`。使用 envops、process-compose、kb 技能；真实 UI 验收使用 agent-browser 技能。读部署入口和 dev 导入实现，按需读协议与 Dispatcher 规则。

## 用户最新指令与授权

用户原文：

> 开新 tab 进行 live 迁移，首先把现在的 live 数据备份，然后创建一份新的 live 数据，使用最新 master 对应 live 分支部署，最后把 dev 的 issues 导入 live

这条最新指令授权本次真实停机、备份、新数据初始化、部署与导入；此前“真实迁移尚未授权/不得停止真实 live”的限制不再阻止本次任务。无需再问实现方案或维护窗口确认。先明确影响，再执行；备份完成且验证可恢复之前，不能覆盖/删除原库。

目标是新 live **业务数据库**，不是将旧项目、Issues、会话继续作为新业务库使用。旧 live 全量备份、原数据目录保留；新业务数据最终来自 dev 的 Issues 及必要项目、类别、依赖。原访问配置、CA、隧道凭据应保留，避免无故破坏登录和公网。

## 已知现状

- 当前实现已验收 SHA `54a2434e0d361e994cddab94b7f206971c7f2bee`，文档提交 `2aa9c2c71ac257826cc497fdf4f11fb423e623fd`。本任务 brief 提交也会推进 master；开始时重新解析实际 master，不把旧候选当成最新目标。
- `/Users/alice/Code/vibench-live` 已存在，是 live 分支的平行 worktree；其自己的 `.live/` 仅 prepared，没有 published，新分支此前仍在 `f0d46db`。旧候选为54a2434，须重新 update --prepare 最新 master。
- 真实4639控制实例仍旧 legacy/unowned，旧数据根为主仓库 `.live/`；新入口不能直接 down 此实例，受支持 migrate 会核验旧 live-home 标记后停止。
- 旧 Dispatcher 实际身份/状态路径未核实。只读预演默认 `dsp_Atlas@127.0.0.1_4630` 不存在，不能盲目沿用；用脱敏的配置检查核实归属，不输出 token。
- 仓库外备份候选根 `/Users/alice/Library/Application Support/Vibench/backups`，本次创建带时间戳独立目录，权限限制。
- 原独立 A/B/A2/B2/A3/B3 与 browser、stack 均已清理；不能复用旧验收进程或称它们是生产。报告在 `tmp/2026-10-12-live-branch-isolation/acceptance/report.md`。
- Claude 周额度 blocked。本次不运行真实 Claude 或 Codex 任务，不用它们探测迁移；导入既有 Issue 不等于启动 Agent。

## 执行范围与顺序

1. 核实旧控制实例、源码/日志归属、目标工作区和旧身份/专属事件路径。通过 envops 操作环境文件，其他敏感文件只做必要的受控复制、指纹或脱敏检查，不打印密钥或业务正文。
2. **先备份**旧 live：在已授权停机下按 Dispatcher、Server 顺序停止并确认写入者退出，将一致性 SQLite 快照、环境配置、CA/隧道配置凭据、旧 Dispatcher 专属状态和恢复所需元数据保存在仓库外。使用 Node SQLite 后端；不能单独复制在线主库忽略 WAL。核验 integrity、schema、表计数、必要文件指纹并提供具体恢复路径。原目录不删除。可先准备代码减少停机，但任何新库初始化必须发生在备份验证之后。
3. 在 `vibench-live/.live/` 创建新业务库，使用最新 master 对应的固定 live 发布提交、独立依赖、Web/Dispatcher/Server/控制配置整体部署。保持当前 CA/隧道凭据和访问配置。主会话的运维默认是保留现有 live 账号登录能力，但不复制旧登录 session、项目、Issue、Agent会话；若实际结构使此默认不可用，说明原因并选择可恢复的替代，而非自行输出或重置未知密码。
4. 新库不得消费旧会话的 outbox；旧 Dispatcher 未确认状态完整归档在备份，与新库独立。不要把旧会话重放为新业务数据。身份/设备绑定按已核实配置协调，不混入 dev 事件状态或依赖。
5. 部署健康后通过受支持 `pnpm live import-dev` 或等效受支持导入入口导入主仓库 `apps/server/data/dev.sqlite` 的 Issues 与必要项目/类别/依赖。dev 源只读、不迁移、不写、不停止；核对导入范围与字段/依赖数量。已有导入器会复制 dev 用户（仅目标无用户时）和项目 deviceId，**必须评估**：不默默用 dev 账号覆盖 live；确保导入项目绑定新 live 在线设备，而非保留 dev 的在线时间或密钥假象。不复制运行中的 Agent 状态，不启动导入的 Issue；现有入口不带会话时间线/plan版本的限制须如实说明。
6. 验证本机 HTTPS、登录保留、Dispatcher认证握手、新发布完整 SHA/产物/依赖、项目和 Issue 展示、SSE。核对 dev 的 PID/数据与状态目录未因生产操作变化。Cloudflare 侧仍由用户操作；本地绝对路径更新和 tunnel 状态核对可执行，未验公网不宣称公网恢复完成。

## 实现与操作约束

- 当前 `migrate` 默认复制旧业务库和 outbox，**并不自动实现本次新业务库语义**。若入口缺少相应模式，先用临时库写行为测试，再补最小受支持的 fresh-data 迁移/初始化能力；不能删除数据库、手改 lock/journal/发布标记去绕过恢复规则。必要修复在 master 提交，再准备实际最终 SHA，常规 live 分支只由发布流程快进。
- 不开发在 live 分支，不手动推进在线 live；不 pull/push，不 reset/stash 破坏他人改动，不执行 git clean -x/-X/stash --all，不删除原库、外部备份或整个 live worktree。
- 停机后出错使用受支持 recover；保留原始错误和状态，先保障可恢复。若产品入口确有缺口，TDD 修复并提交，不盲目重复 activate。
- 按 AGENTS 的 context 实机验收规则换同类 tab，转移唯一生产/browser操作权，避免多 tab 并发控制。需要 handoff 时留下文件，旧 tab仅跟踪。
- 本次新启动的生产环境是用户要求的长期 live，**完成后保持运行**，不要按临时测试清理规则 down 它。仅清理临时测试进程/browser；原备份和迁移副本保留。

## 完成条件与交付

- 外部备份已校验，原旧 live 数据可恢复且未被覆盖；报告备份路径、完整性/计数和恢复步骤，不输出凭据。
- 真正 live 从平行 worktree、自己的 `.live/` 运行，完整发布 SHA 对应最终准备的最新 master；新库初始化与 dev Issues 导入通过，账号/设备/项目关系明确，dev 未被改动，生产保持在线。
- 归档脱敏证据、命令退出码、版本/路径、截图到 `tmp/2026-10-12-live-migration/`，写报告及 私有会话归档 总结。你独占本次实现与共享文档维护权，更新部署文档、AGENTS 的实际迁移状态、known-issues/next-up（包括 KI-62 的实际关闭条件），提交所有实现/文档改动；根运行配置若改动仍单独提交。
- 最终向用户和 `live-isolation` 报告实际发布 SHA、备份路径、导入数量、live 在线健康及未验公网/Agent范围；不能以本机通过代替公网或真实 Agent 恢复结论。
