---
created: 2026-10-20
tags:
  - research
  - multi-device
  - dispatcher
  - onboarding
  - github
---

# 多 Mac Dispatcher：接入、环境准备、跨设备执行与额度调研

本轮只做调研与计划，不开发功能、不安装工具、不启动 Agent、不修改或发布运行环境。代码基线：master `096eb30`。用户已确认总体范围，并修正为“Git 获取代码、GitHub 仅用于 PR 交付”。正式计划见 [多设备 Dispatcher 计划](../plans/2026-10-20-multi-device-dispatcher.md)。下文保留调研事实、方案比较和后续实测项，实施范围以正式计划为准。同日的评审改了方向：子设备通过受限 SSH 从主设备点对点取代码、把分支推回主设备，本期不做 GitHub PR，也不做平台准备流水线；下文第 5、7、8 节中与此冲突的部分已不再适用。

## 1. 已明确的目标

- 两台不同的 Mac mini 可以运行各自的 Dispatcher，快速连接同一 Server。
- Dispatcher 对应独立的电脑工作环境；设备管理展示在线状态、可用 Agent 和最近已知额度。
- 提供接入向导、快速安装入口、可重复执行的初始化和检查项。
- Issue 可以选择执行设备，不能因为其他设备在线就静默改派。
- 引入主设备；主设备保持在线且有代码，子设备主要提供执行能力。
- 全新子设备可能没有仓库、工具和登录信息；环境条件不满足时不能启动开发任务。
- 通过 Git 获取代码，不绑定 GitHub 接入方式；初始化只要求所需的 Git clone/pull 读取能力。Git push 写权限单独检查，创建 PR 阶段才要求 GitHub CLI 和相关认证；首期 PR 平台仅支持 GitHub。
- **额度采用被动更新**：用户在本轮进一步明确，Dispatcher 从已有 Claude/Codex 会话中提取额度，每轮对话结束后有数据才上报，由 Server 入库。不定时刷新、不为了查额度启动额外会话、不额外主动查询实时额度。

## 2. 结论

已有多设备通信基础，但目前的数据模型只能表达“项目在一台设备的某个路径上”，还不能完整表达“同一项目在多台设备有不同的工作区，同一 Issue 选择其中一台执行”。

建议先做一条完整路径：

> 接入第二台 Mac → 完成机器基础检查、Agent 登录及 Git 访问配置 → 从 Git remote 准备项目 → 选择子设备启动 Issue → 在隔离分支上开发和验证 → 检查交付权限、推送分支并创建 GitHub PR → 在 Vibench 查看 PR 与最近已知额度。

主设备建议是**项目的主设备**，第一版默认所有项目使用同一台主 Mac。Server 的部署位置、项目主设备、任务执行设备分别记录，界面可以保持简单。否则未来不同项目的主仓库分布在不同电脑时，会再次遇到“一台设备绑定一个项目位置”的限制。

子设备首期只执行可从配置的 Git remote 获取的明确提交，不自动复制主设备的整个工作目录。只有本地代码、没有可供子设备读取的 remote 时不能直接远程派发；remote 不必属于 GitHub，GitHub PR 目标另行配置。

额度是会话观察结果，不是设备健康检查：没有额度数据不阻止执行，也不表示额度为零。两台设备登录相同账号不代表有两份独立额度，第一版不做全局额度求和或自动按额度调度。

## 3. 现有能力与缺口

| 方面 | 当前事实 | 需要补齐 |
|---|---|---|
| 多连接 | Gateway 以 deviceId 管理独立连接、命令和会话；同 ID 新连接会顶替旧连接 | 安装时生成稳定随机 ID；重装/重复运行检测；设备凭据绑定 ID |
| 设备登记 | Dispatcher 第一次 hello 后自动建记录 | 一次性配对流程、单设备凭据、撤销与重新接入 |
| 在线状态 | 已有在线查询、断线时间和 device.updated 推送 | 设备管理页、最后联系时间、初始化状态、不可执行原因 |
| 添加项目 | 当前 Web 已可选择项目所在设备，Server 按设备校验路径 | 无需重复实现旧 KI-50；要扩展同项目的多个设备工作区 |
| 项目数据 | projects 保存 deviceId、绝对 path、添加时 currentBranch | 项目身份与设备路径分离；Git remote、基线和每设备准备状态；GitHub PR 目标独立 |
| 启动 Issue | prepareStart 使用 project.deviceId 和 project.path | Issue 的默认执行设备、新执行时的设备选择和工作区快照 |
| 执行 Plan | prepareExecution 沿用规划会话 deviceId/cwd | 可在另一设备准备新执行会话；先准备目标，再停止规划会话 |
| 恢复 | 按原 session 的设备、Agent、cwd 和原生会话 ID 恢复 | 保留原设备恢复；跨设备另起执行，不能冒充原生 resume |
| Agent 目录 | agent.inspect 返回安装、认证、版本、模型、effort；缓存按设备+Agent | 设备页展示；不能把认证成功当作仓库和工具全部就绪 |
| 工作区隔离 | Dispatcher 已有 worktree.create/remove；Server 启动仍使用项目主目录 | 真正接入工作区准备生命周期，防止并行任务互相修改 |
| 仓库准备 | project.validate 只确认已有目录是 Git 仓库 | clone/fetch、远端与提交验证、依赖安装、准备报告 |
| 额度 | 未发现专门的额度归档、设备额度接口或页面 | 从现有会话被动采集、结束时上报、Server 归一化并持久化 |
| 安装 | 有 Bun 单文件二进制构建、TOML 配置和本机 live 部署 | 面向新 Mac 的独立下载、校验、pair/doctor/service 生命周期 |
| 远程网络 | live Server/Caddy 默认只监听本机；Caddy 对 /dispatcher/* 返回 404 | 供另一台 Mac 访问的受保护 WSS 入口及配对入口 |
| Claude 出口 | 强制 HTTP(S) 代理，默认 127.0.0.1:7897，遵循本机 halt 文件 | 每台设备单独初始化、检查代理和保护，不复制主机端口假设 |

代码依据：

- `apps/server/src/gateway/gateway.ts`：online Map、handleHello、全局 secret、命令超时后不重发。
- `apps/server/src/db/schema.ts`：devices、projects、issues、sessions。
- `apps/server/src/domain/devices.ts`、`projects.ts`、`agent-directory.ts`、`agent-selection.ts`。
- `apps/server/src/domain/sessions/service.ts`、`launch.ts`、`recovery.ts`。
- `apps/server/src/domain/plan-review.ts`：执行 Plan 的提示词包含原生 transcriptPath。
- `apps/web/src/pages/ProjectsPage.tsx`：设备条和添加项目设备选择，尚无独立完整设备管理页。
- `apps/server/test/projects.test.ts`：已有双设备项目验证路由测试。本轮只阅读，未重跑。
- `apps/dispatcher/src/{main,config,dispatcher}.ts`、`commands/{project,worktree}.ts`。
- `packages/protocol/src/{common,commands,messages}.ts`：当前网络协议版本为 6。
- `deploy/Caddyfile`、[部署文档](../docs/deployment.md)、[Claude 安全调用](../docs/claude-safety.md)。

历史的 [KI-50 计划](../plans/2026-10-11-ki-50-project-device-selection.md) 描述的是当时未完成的状态，当前代码已实现项目设备选择，不能照旧计划重复报缺口。

## 4. 主设备、Server 和执行设备

### 推荐职责

| 对象 | 职责 |
|---|---|
| Server | 保存业务数据、决定能否启动、选择已确认设备、编排准备流程、记录检查结果与 PR |
| 项目主设备 | 项目本地代码的登记位置；报告仓库、分支、提交及未发布改动；保持在线 |
| 执行设备 | 在本机准备工作区、运行选定 Agent、测试、推送分支；可同时是主设备 |
| Git remote | 可分发代码的来源，使用该设备的 Git SSH/HTTPS 等认证配置 |
| GitHub | 首期支持的 PR 交付平台，不是获取代码的强制入口 |
| Dispatcher | 执行 Server 指定的检查/准备/Agent/交付操作，报告原始事实；不做调度和业务判断 |

首期可以部署为 Mac A 跑 Server + Dispatcher，Mac B 只跑 Dispatcher；数据上不假设 Server 永远和主设备同机。

用户要求“主设备必须在线”应落实为新任务派发的前置条件。建议运行中的任务不因主设备短暂离线立即杀掉：Server 若仍在线，可继续观察；Server 若也离线，沿用 Dispatcher 事件落盘和重连重发。不能因此在另一设备重新执行，避免原任务其实仍在运行而重复写代码或推 PR。

主设备离线时保留项目阅读、草稿、历史与诊断。正式 PRD 已明确：新启动/跨设备执行要求主设备在线；原设备上的已有会话可按原快照恢复，不因主设备离线额外终止。

### 不建议的替代方案

不建议把子设备的 Agent 连到主设备的共享工作目录上作为首期设计。网络文件系统会引入 Git 锁、文件监听、依赖目录和断线一致性问题。

“子机只跑 Agent，所有工具通过主机远程执行”是另一条产品路线。它会把系统变成跨机器工具执行代理，需要重做 shell、文件访问和 Agent 工具契约；也不能缓解主设备上的构建与测试负载。本轮优先采用独立开发环境。

## 5. 代码来源：Git remote 与主机同步

| 方案 | 优点 | 主要代价 | 建议 |
|---|---|---|---|
| Git remote 指定提交 → 子设备 clone/fetch | 使用标准 Git；不绑定托管平台；版本可追溯 | 主设备的未提交/未推送内容不在其中 | 首期 |
| 主设备 Git bundle/提交快照 → 子设备 | 可带未推送的已提交对象；不必先公开远端分支 | 需传输、完整性、大小与历史对象处理；PR 仍要远端基线 | 后续独立阶段 |
| 主设备工作区文件同步 | 可包含未提交、未跟踪内容 | 容易携带密钥/数据；冲突和删除语义复杂；并发修改难定义 | 不纳入首期 |

Git remote 路线仍应读取主设备的仓库事实，不能静默选远端默认分支。派发前展示“执行设备、仓库、目标分支、固定的起点提交、主设备本地是否有额外改动”。

默认以主设备当前 HEAD 为起点；必须证明它能从明确的 Git remote/ref 获取。若本地 HEAD 尚未推送，阻止远程派发并提示先推送，或由用户明确选择已有远端版本。若有未提交改动，提示不会包含这些改动，并要求用户明确选择使用已发布版本或先处理改动。不要自动提交/推送用户主目录。

分支名是变化的引用，实际执行必须固定 base commit SHA。clone/fetch 后再次核对本地提交与快照一致。PR 的 base branch 与执行起点 SHA 分别保存。

仓库身份不能只用目录 basename：不同 host/owner 的同名仓库不能共用缓存目录。项目仓库标识、Git remote URL 与每设备本地路径分别记录；GitHub repository ID/owner/name 仅属于可选的 PR 交付目标。

## 6. 新设备接入流程

### 用户可见的流程

1. Web 进入设备管理 → 添加设备 → 输入名称，获得安装说明和短时一次性配对码。
2. 新 Mac 下载与系统/架构匹配的 Dispatcher，核对版本及产物校验信息。
3. Dispatcher 连接指定 Server，交换配对码，取得独立 deviceId 和长期设备凭据；配对完成即显示“在线，尚未初始化”。
4. doctor 在 **Dispatcher 实际运行用户和环境** 下检查工具、网络、存储、Agent 和认证。
5. 向导逐项显示通过、缺失、失败、未知、不适用；提供原因、下一步和重新检查。
6. 用户完成所选 Agent 登录及 Git 访问配置；自动安装范围由一次明确的初始化选择决定，不能用通用“检查”按钮暗中安装软件。GitHub CLI/登录留在 PR 交付步骤引导，不作为初始化必填项。
7. 选择使用此设备的项目，准备仓库和依赖，完成项目检查后显示可执行。
8. 可配置后台服务，复查服务环境下的 PATH、工具、登录状态、断线重连和机器重启后的行为。

建议未来提供 `pair`、`doctor`、`service install/status` 等子命令，名字在实现阶段定。这些命令**当前不存在**，不能当作现成安装指南。

### 快速接入机制需要的内容

- 独立的 macOS arm64 Dispatcher 发布物；新机器不需要先 clone Vibench 和安装其 Node/Bun/pnpm 开发依赖。Agent 自身的安装依赖仍按所选分发方式检查。
- 固定版本安装清单、校验信息、失败诊断及原子替换；签名/公证方式作为安装兼容实测项。
- 设备 ID 与显示名分离；重跑向导不重复登记，不覆盖原事件 outbox。
- 注册凭据逐设备独立、可撤销，凭据身份绑定 hello.deviceId；不能继续让所有 Mac 共用 Server 总密钥。
- 配对码一次性、短时失效；长期凭据不放在复制的 URL、命令行参数或诊断日志里。
- 基础检查可重复执行；已安装合适工具不重装，安装中断后能继续并报告剩余步骤。
- 支持“排空后升级”：停止接受新任务，保留当前任务；升级协议不兼容时明确提示，不能强行重启所有设备。
- 禁用调度、撤销凭据、停止现有任务是三个不同操作；撤销连接不等于本地 Agent 已停止。

当前生产入口不能直接给远端设备使用：loopback 监听、localhost 证书和 `/dispatcher/*` 404 都要处理。两台自有 Mac 首期可选同一私网中的 TLS 入口；若跨网络，可选 Tailscale 私网入口。Tailscale Serve 官方支持把本地服务提供给 tailnet 设备，并遵循访问规则，但本项目的 WebSocket 连接、长连接和断线恢复仍需实测。[Tailscale Serve](https://tailscale.com/docs/features/tailscale-serve)

不把“能打开 Web 登录页”视为 Dispatcher 网络就绪，也不让配对码或设备 token 代替 TLS 校验。公网 Cloudflare 路线涉及现有部署尚未补验的隧道配置，需单独完成网络验收。

## 7. 环境检查：设备级、Agent 级、项目级

| 层级 | 检查 | 不满足的行为 |
|---|---|---|
| 设备 | 系统/架构、Dispatcher 与协议兼容、独立可写状态目录、可用磁盘、时钟、Server DNS/TLS/WSS | 不能接入或不能接新任务；显示具体原因 |
| 基础工具 | git 实际可运行；适用的环境管理工具，如 mise 或 uv；具体要求按项目声明 | 可完成配对，开发任务保持阻塞；gh 不在基础必需项中 |
| Git 访问 | 配置的 SSH/HTTPS 凭据链能无交互读取目标仓库 | 提示在该设备配置访问，不复制主机私钥或 token |
| 目标仓库 | 仓库存在且可读，目标 ref/SHA 可取 | 阻止启动；不要求先配置 GitHub |
| Git 提交/推送 | 作者身份、写入 remote、目标分支写权限 | 到提交/推送步骤检查；失败保留成果，等待配置后继续交付 |
| GitHub PR | gh 安装、目标账号认证、目标仓库和 PR 创建能力 | 仅 PR 步骤阻塞；不回头否定已完成的初始化和开发 |
| Agent | 所选 Agent 已安装、能运行、已登录、模型/effort/模式可用 | 只阻塞使用这个 Agent 的任务 |
| Claude 特有 | 该机 HTTP(S) 代理与出口符合现有策略、halt 状态允许 | 阻塞 Claude；不替换为直连或改派 Codex |
| 项目工具 | 项目锁定的 Node/Python/Bun/其他版本、pnpm/uv、编译器及系统依赖 | 在项目准备阶段安装或给出明确人工步骤 |
| 项目配置 | 必需配置和凭据的存在与访问权限；MCP/skills/hooks 等项目声明的依赖 | 缺必要条件阻塞；只报告状态，不上传秘密值 |
| 就绪验证 | 按项目声明完成依赖安装和验证命令，退出状态与日志可查 | 保持 preparation_failed，不启动开发 Agent |
| 额度 | 最近一次会话观察值及时间 | 无数据不阻塞；执行时原生额度错误仍正常报告 |

mise 和 uv 的职责不同，不应简单写成“二选一”。建议默认设备基线安装 mise；Python 项目要求 uv，Node 项目要求对应版本的 Node/pnpm。若希望每台机器开箱即能跑常用 Python 项目，可把 uv 纳入默认模板，但项目仍以真实需求判断。

macOS 的 git 路径存在不代表命令可运行，需检查命令实际结果和必要的开发者工具；Xcode/iOS 签名、Java、Rust 等按项目配置，不给每台新设备强装所有工具。

后台进程不能依赖交互 shell 激活 mise。建议使用受控 PATH 和显式的 `mise exec`/`mise run`，在同一用户、同一启动方式下验证。mise 官方明确脚本/CI 不需要 shell activation。[mise 入门](https://mise.jdx.dev/getting-started.html)

Git 获取代码和 GitHub 交付必须分层；以下 gh 检查用于 PR 阶段，或用户主动选择 gh 作为 Git 凭据工具时：

- `gh auth status` 验证账号状态；若用 `--json`，不能只判断退出码，官方说明认证错误时 JSON 模式也可能退出 0。[gh auth status](https://cli.github.com/manual/gh_auth_status)
- HTTPS 模式可以使用已有 credential helper；`gh auth setup-git` 只是用户可选的一种配置方式。SSH 模式另查 SSH 凭据链，不能认为 gh 登录即保证 Git SSH 可用，也不强制替换已有 Git 配置。[gh auth setup-git](https://cli.github.com/manual/gh_auth_setup-git)
- 对实际目标 remote 做无交互的 Git 读取，检查仓库权限与 ref，而不只检查 github.com 连通。
- 读取权限不证明可推送或可创建 PR；分别在相应阶段检查。PR 配置缺失时，代码获取和开发仍可以完成，成果留在子设备等待交付。权限元数据只能预检，组织策略/分支规则还可能在实际写入时拒绝。
- 不用 `gh pr create --dry-run` 作为无副作用的检查；官方说明它仍可能 push。需要真实写入验证时，只在专用验收仓库完成闭环。[gh pr create](https://cli.github.com/manual/gh_pr_create)

### 项目环境描述

建议引入版本化的项目环境描述，复用仓库的 `mise.toml`、依赖锁文件和已有脚本，只补 Vibench 需要的少量信息：

- 必需工具/能力、安装和验证命令、允许的系统/架构。
- 必需配置的键名或挂载引用，不存密钥值。
- Agent 必需的项目说明、skills/MCP/外部工具约束。
- 准备超时、日志范围、产物和清理规则。

Agent 可以根据这些信息理解环境，也可协助修复项目代码；但工具是否存在、权限是否具备、准备是否成功由确定性的检查负责，不能让 Agent 自己宣布“检查通过”。

不复制主设备整个 HOME、全局 Agent 配置、钥匙串或 `.env`。新环境中的 secrets 独立配置；准备脚本、mise 配置、依赖安装 hooks 都可能执行代码，需要按仓库/配置版本确认其可信范围。uv 的 locked 模式可在锁文件不匹配时失败而不是自动改写，适合准备流程。[uv 锁定与同步](https://docs.astral.sh/uv/concepts/projects/sync/)

## 8. Issue 执行与 PR 交付

### 推荐执行链路

1. 用户在 Issue 创建/启动或执行 Plan 时选择设备和 Agent；展示该设备对该项目的就绪状态。
2. Server 检查主设备在线、目标设备在线、配置及权限；固定 repo/ref/base SHA、Agent/model/effort 和环境配置版本。
3. Server 创建持久化准备操作；Dispatcher 按步骤 clone/fetch，建立任务专属分支与工作区，安装依赖并验证。
4. 准备成功后，Server 再次核对在线/保护/任务状态，并启动实际开发会话。
5. Agent 在已准备目录执行，知道当前 repo、base SHA、分支、环境说明和 PR 交付要求。用户文本和 Plan 原文保持不变，系统上下文单独构造并标记来源。
6. 完成后验证本地变更、测试结果与提交；检查 Git 写权限并推送任务分支；到 PR 阶段检查 GitHub CLI/认证，创建或更新 PR。缺少交付配置时保留代码和提交，展示待配置项目，修复后只继续交付。
7. Server 记录仓库、base/head、commit SHA、PR 编号与链接，Issue 进入待审阅；PR 已创建不自动等于 Issue 已验收。

建议首期子设备总是使用任务独立工作区，不允许远程任务复用主设备主目录。主设备现有执行方式可兼容，但其 `workspace=worktree` 实际未隔离的 KI-16.1 必须正视：要复用该选项，就需要把准备流程真正接上。

准备流程可能耗时数分钟，不能塞进当前短命令回执里等一个最终结果。采用 operationId、进度事件、可恢复状态和取消；传输/执行收据可以在 Dispatcher 本地持久化，业务状态仍由 Server 保存。

clone、worktree、push、PR 创建都需要可核验的重入逻辑。连接断了不代表操作未发生，重连先查状态；不能直接重跑并创建重复工作区或 PR。脏工作区、未交付提交和恢复记录不得自动删除。

### 会话换设备的边界

- 新 Issue 可以选择设备；默认选择只影响新执行。
- 已有原生会话的 resume/retry 沿用其设备、工作区和配置快照，不能给同一个会话悄悄改 cwd/deviceId。
- 从设备 A 切到 B 应是明确的“在另一设备开始新的执行”，保留 A 的历史和已交付分支；首期不承诺迁移运行中的原生会话。
- 规划在 A、执行在 B 是可实现的，因为执行本来就是新会话，但要先完成 B 的准备，再停止 A 的规划会话，避免失败后丢失可继续交互的规划状态。
- 现有 Plan 提示词引用 A 的 `transcriptPath`，B 读不到。需要生成可携带的上下文材料：Plan 原文 + Server 保存的会话记录/用户确认材料；若需要原生完整记录，通过 A 的 Dispatcher 导出受限材料，再由 B 写入明确路径。不能只把 A 的绝对路径继续发过去，也不声称 Server 的投影视图等于完整原生记录。
- 这会改变现有“执行 Plan 提示词与终端逐字一致”的系统拼接规则，需要在正式方案中明确更新契约，用户写的部分和 Plan 仍保持原文。

### GitHub 认证与交付

Git clone/fetch/pull 沿用该机 Git 凭据，不要求 gh。PR 交付阶段才引导在实际交付设备安装并登录 gh；已有 GitHub 登录可以复用。登录有浏览器授权步骤，不能承诺完全无人值守。[gh auth login](https://cli.github.com/manual/gh_auth_login)

代码来源与 PR 目标分别配置：来源可以是任意支持的 Git SSH/HTTPS remote；若来源不是 GitHub，需要用户指定与该代码历史相匹配的 GitHub 目标。系统不自动迁移仓库、镜像全部 refs 或创建 GitHub 仓库。没有 GitHub 目标只表示不能完成 GitHub PR 交付，不表示无法 clone 或开发。

后续若设备更多或需要按仓库限制权限，再引入 GitHub App。官方支持 installation token 限定仓库与权限，token 一小时过期，需要设计续期；不能把 App 私钥复制给每台子设备。[GitHub App installation 认证](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/authenticating-as-a-github-app-installation)

PR 创建应明确 repo、head、base 和正文，不依赖 gh 交互猜测 push/fork 目标。首次范围建议同仓库可写分支；跨 fork、组织特殊限制和受保护目标另做支持。需要明确工作流文件变更的权限不足如何报告。

Agent 自报“已提交 PR”不是成功证据：验证实际远端分支和 PR。PR 创建请求超时后按 repo/head/base 查现有 PR，再决定是否重试。第一版可以人工去 GitHub review/merge，Vibench 先保证交付链接与状态可追溯，不自动合并和更新主设备工作目录。

## 9. 额度：按用户确认的被动方案

### 数据流

1. Dispatcher 的 Claude/Codex driver 在已有会话中观察原生额度事件。
2. 每轮对话完成时，如果本轮拿到新额度事实，连同来源、采集时间和会话/回合标识上报。
3. Server 的 Agent adapter 解释各提供方字段，验证单位和窗口，持久化最近快照并推送页面。
4. 若没有新数据，不覆盖旧快照，也不把旧数据的采集时间刷新成“刚刚”。

这里的“对话结束”建议按回合完成理解，而不是只有整个 CLI 进程退出时才更新；等待提问/Plan 的长会话也能看到上一个已完成回合的数据。异常结束/中断时如已有新额度数据可以随终态上报；没有就保留旧值，不发查询补齐。

不增加定时器轮询、不发送 `/usage` 文本、不启动测试 prompt、不调用额外额度 RPC。额度不进入执行预检硬门禁；真实 provider 拒绝执行时按现有错误链路处理。

### 已确认的原生来源

**Claude**

- 官方 Agent SDK 文档列出 `SDKRateLimitEvent` / `rate_limit_event`，包含状态、可选 utilization 和 reset 时间。它是可用的被动来源，但不保证每回合都有，也不保证每次提供所有窗口。[Claude SDK TypeScript](https://platform.claude.com/docs/en/agent-sdk/typescript#sdkratelimitevent)
- 当前安装的 `@anthropic-ai/claude-agent-sdk@0.3.283` 类型定义还包含 rateLimitType 和额外额度状态。`SDKRateLimitInfo.utilization` 的比例单位不能仅凭字段名推断，必须用该 CLI 的原始样本与原生显示核对。
- 同一安装包有结构化 `usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET`，注释明确不稳定；虽然查询结果声明 percentage 为 0–100，这不证明事件字段也是同一单位。**按用户决定，不采用这个主动接口。**
- statusline 官方也有 5 小时/7 天使用率，但要求适用账号及 API 响应，不证明 SDK 模式会执行用户 statusline；**不修改 statusline、不抓终端界面**。[Claude statusline](https://code.claude.com/docs/en/statusline#rate-limit-usage)

**Codex**

- 官方 app-server 提供 `account/rateLimits/updated` 通知，窗口包含 usedPercent、windowDurationMins、resetsAt；可有多个限额桶。用现有 app-server 连接里的通知，结合回合完成事件持久化。[Codex app-server](https://developers.openai.com/codex/app-server#6-rate-limits-chatgpt)
- 文档也提供 `account/rateLimits/read`，**本方案不主动调用它**。
- API key 等认证方式不一定有订阅额度；未提供数据时显示不适用/暂无数据，不从 token 消耗估算余额。

### 最小持久化与显示

第一版按 `(deviceId, agent)` 保存最近已知观察，至少带 sourceSessionId、sourceTurn/事件标识、observedAt、窗口原始标识、使用比例/重置时间（确实有时）及状态。

Server 用原始 session 事件序号/标识去重，以采集时间决定新旧，防止离线重放的老数据覆盖新数据。保留每个窗口自己的来源时间，不把部分窗口更新伪装为完整实时快照。

上报复用现有会话事件的落盘、ack 和重放机制；若需要新增额度观察事件，应在会话最终结束事件之前写入，不能等 outbox 已清理再发送。未收到完整回合结束的崩溃不保证获得最新额度，界面继续保留旧值。只采集结构化原生事实，不从自然语言回复、token 消耗或估算费用反推账号剩余额度。

页面例子：“Claude · 最近已知剩余 34% · 本日 14:20 采集 · 预计 17:00 重置”。只有单位与窗口可确定时才计算 `100 - usedPercent`。缺数值但有 rejected 时只显示限额状态；到重置时间后标注“待下次会话更新”，不自动显示 100%。

设备离线仍显示旧数据并注明离线和采集时间；账号切换已被观测到时使旧快照失效。未可靠识别账号时不声称完成跨设备账号去重，界面注明“同账号可能共享额度”，不汇总机器额度。

不需要第一版引入完整账号/订阅计费平台，也不把这项工作扩大成自动调度或余额预测。

## 10. 建议的数据与模块改动范围

这是方案候选，不是已经定稿的 schema 或已存在的 API。

| 领域 | 建议变化 |
|---|---|
| devices | 增加 enrollment/credential 关联、调度启用状态、初始化和诊断摘要；在线状态仍来自连接 |
| projects | 项目级 primaryDeviceId 与 Git remote；GitHub PR 目标独立可空；保留默认执行选择和环境描述引用 |
| project workspaces | projectId + deviceId 的本地仓库路径、准备状态、验证时间与环境版本；与任务 workspace 分开 |
| execution attempts | 记录一次准备/执行/交付的设备、base SHA、branch、workspace、环境快照及 operation；失败后可诊断 |
| sessions | 保留 deviceId/cwd/Agent/model/effort 快照，关联准备好的执行；不把历史会话迁移到新设备 |
| device agent observations | Agent 安装/认证能力和最近额度观察分开；额度失败不能使能力目录失败 |
| deliveries | GitHub repo/head/base/commit/PR、验证证据和交付状态 |

旧项目的 `deviceId/path` 可回填为主设备绑定和主工作区，旧会话的 deviceId/cwd 不改。已有多个设备上的同名项目不自动合并，先由用户核对是否同仓库；不能按 basename 合并业务历史。

模块职责：

- `packages/protocol`：先补示例和测试，再定义设备检查、准备操作、进度/结果、被动额度观察，生成 schema。
- `packages/http`：设备管理、初始化检查、目标选择、准备状态、额度和 PR 的共享契约。
- Server：配对与设备凭据、项目/工作区模型、准备状态机、启动前门禁、调度快照、额度解释与入库、交付记录。
- Dispatcher：安装/配对/doctor CLI、本机检查与准备执行、Agent 原生观察上报、后台运行配置、操作收据；不承担是否允许执行的业务规则。
- Web：独立设备页、添加向导、检查清单、项目准备、Issue/Plan 设备选择、准备进度与失败修复、PR 入口、最近额度。
- 发布/部署：独立二进制下载、WSS 入口与设备注册、不同设备版本兼容和排空升级。

当前协议握手版本必须一致，多机器发布必须考虑滚动升级。应选择明确的兼容窗口/能力声明，或分阶段升级；不能只把 PROTOCOL_VERSION 加一而没有设备恢复路径。

## 11. 建议分期与验收

### 阶段 0：确认产品边界与完成最小技术验证

产品边界已确认：项目主设备、Git remote 起点、阶段性权限检查、原设备恢复及可重复初始化。后续实施时先验证：

- 两台物理 Mac 的网络、后台登录环境和 Agent 协议可用性。
- Claude/Codex 正常回合被动额度事件的有无、单位、回合边界和覆盖范围；没有事件应是有效结果。
- 工作区准备流程使用项目实际工具链能成功，不依赖主设备隐式全局配置。

本轮不执行这些实验，不读取真实凭据或调用真实 Agent。

### 阶段 1：设备接入与诊断

提供独立安装物、配对、逐设备凭据、设备页、基础/Agent 检查、重新检查和后台运行说明。第二台设备没代码也能显示在线，但明确不能运行尚未准备的项目。被动额度可在此阶段沿现有会话接入，不必等远程执行全部完成。

验收：全新 Mac 能接入；缺 git/未登录/代理失败有明确诊断；同名设备不互相顶替；撤销 B 不影响 A；安装中断可继续；服务环境检查与终端检查结果差异可解释。

### 阶段 2：项目与设备解耦、Git 仓库准备

迁移旧项目，确定主设备与仓库，按提交准备子设备本地仓库和独立工作区；检查、依赖安装与验证具有进度和可重试状态。

验收：A/B 用户名和目录不同仍正确；无 gh/未登录 GitHub 仍可通过有效 Git SSH/HTTPS 访问准备仓库；无读取权限、未推送 HEAD、缺 uv/mise/项目配置、安装失败均不启动开发会话；缺写权限只在交付时阻塞；重试不破坏原工作区。

### 阶段 3：Issue 选择设备与跨设备执行 Plan

新增任务设备选择、会话快照与恢复限制，接入可携带的规划上下文和任务交付策略。

验收：选 B 只在 B 运行；A 规划 B 执行有完整 Plan 和可用上下文；B 准备失败时 A 的规划仍可用；掉线不改派；已有会话不被新的默认设备设置改变。

### 阶段 4：PR 交付闭环与双机验收

明确 push/PR 的授权入口与执行策略；实际远端检查，保存 PR 链接和提交证据；处理失败和重复请求。

验收：B 从空目录完成小任务、运行测试、push 并创建一个 PR；主设备工作目录不被改动；PR 超时重试不重复创建；待审阅/验收与合并是不同状态；额度有新值则落库，无值则保留历史并正确标时。

### 必须覆盖的故障场景

- Server 重启、网络中断、Dispatcher 重启、准备中取消及磁盘不足。
- 连接恢复时旧结果、旧额度和旧 session 事件不得覆盖新执行。
- clone 或依赖安装成功但回执丢失；push/PR 成功但 API 回复丢失。
- 主设备离线、子设备离线、Agent 登录过期、GitHub 权限被撤销。
- Claude halt，Codex 继续可用；准备前已通过但启动前保护状态改变。
- 两个 Issue 并行、同名仓库、分支重名、脏工作区、未交付结果。
- 协议不兼容与升级中断；设备凭据与 hello 身份不匹配。
- 额度通知仅部分字段、未知窗口、无数值、乱序、重放、账号变化。

后续开发按仓库规则：数据逻辑 BDD 先行，缺陷 TDD；Web 状态补 Storybook 断言；真实验收要用两台物理 Mac，同机双 Dispatcher 只算路由测试。截图归档并清理验收资源。数据迁移在副本演练，旧会话设备/路径与数据行数必须保持。

## 12. 已确认的产品选择

| 选择 | 已采用方案 | 另一种选择的代价 |
|---|---|---|
| 主设备作用域 | 每项目指定主设备，首期默认同一台 Mac | 全局唯一主设备更简单，但项目分布变化时需迁移模型 |
| 首期代码分发 | 通过 Git remote 获取明确提交；未发布内容明确提示 | 首期同步本地改动需要增加文件/对象传输及冲突与秘密处理 |
| 工作区 | 子设备按任务隔离；原会话留在原设备 | 共用目录无法可靠并行；运行中迁移需要另做会话接续 |
| 环境初始化 | 提供可重复安装模板与检查；账号登录由用户完成 | 全自动操作系统配置和授权无法保证无人值守 |
| PR 交付 | 在已配置的 GitHub 目标仓库创建任务分支和 PR，人审后合并；Git 来源可以独立配置 | fork、自动合并和自动更新主设备扩大授权与冲突范围 |

用户确认以上总体范围，并明确 GitHub 不能成为 Git 获取代码的强制依赖。初始化检查 Git 读取，提交/推送检查 Git 写权限，创建 PR 才检查 GitHub 环境。额度继续采用已确认的被动采集方式。

正式 PRD 大纲：目标与角色 → 设备接入和初始化 → 项目主设备与代码来源 → 设备选择与执行 → PR 交付 → 最近额度展示 → 离线/失败/恢复 → 非目标与验收。完整 PRD 和技术设计见 [多设备 Dispatcher 计划](../plans/2026-10-20-multi-device-dispatcher.md)。用户只授权编写计划，本轮不启动开发。

## 13. 验证边界与相关遗留

本轮只检查代码、测试定义、本机已安装 SDK 的公开类型和官方文档，未运行测试、Agent、浏览器或双 Mac 验收。官方功能存在不等于当前安装版本的所有字段都能返回；特别是被动额度覆盖和后台启动环境必须后续实测。

沿用现有已知问题，不把尚未实现的新功能登记成线上缺陷：

- KI-16.1：worktree 选项未真正隔离，远程执行阶段必须处理。
- KI-29/KI-71：Agent 与 Dispatcher 同用户运行、继承环境或可读配置的秘密隔离问题；逐设备 token 降低影响范围，但不等于操作系统安全隔离。
- [next-up](../next-up.md) 中 2026-10-16 的 Claude 代理/halt 真实补验仍待完成；不因本轮调研自动关闭。
- live 公网入口未补验，不能把本机 HTTPS 通过当作跨机器连接已经可用。

调研抓取材料保存在 `tmp/2026-10-20-multi-device-research/`，不作为可执行安装脚本或正式产品说明发布。
