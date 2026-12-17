---
created: 2026-10-11
tags:
  - plan
  - deploy
  - live
  - isolation
---

# KI-62：用 live 分支固定正式版本，并隔离整套运行环境

状态：用户已于 2026-10-12 确认，由主会话通过 Herdr 新开 Codex tab 执行。

执行者：`live-isolation`（Codex）。在 `/Users/alice/Code/vibench` 当前开发分支实现，按本计划完成代码、测试、隔离验收与提交，无需再次确认实现方案；真实 live 停机迁移仍按本文维护窗口规则另行确认。本计划由主会话编写，经用户确认；完成后在 私有会话归档 留下总结及实际验收结果。

## 用户已确定的目标

- 正式环境的代码固定在 `live` 分支。它相当于一个移动的版本标记，记录 live 所跟踪的 master 位置，不在这个分支开发。
- 日常更新只需让 live 同步到 master 的最新提交；安装依赖、构建和重启由部署入口完成。
- live 的代码、配置和数据均位于独立位置，开发工作区的未提交修改不能影响正式运行。
- 用户补充：使用主仓库平行的 Git worktree，建议路径 `/Users/alice/Code/vibench-live`；目录结构沿用现有项目，配置与数据放在该 worktree 自己的 `.live/`，不用 home 目录方案。必须确认两个 Dispatcher 并行时不会串数据。
- 先审阅本计划，确认后才开新 tab 实施。

下述目录、命令和迁移流程是本计划提出的具体方案，随计划一并审阅。

## 现状与问题

2026-10-11 只读检查了受版本管理的脚本和配置，未读取 `.live/`，未启动或停止 live。当前工作分支为 master，尚无本地 live 分支。

- `deploy/live.sh` 从调用它的 checkout 构建 Web、Dispatcher，并运行 Server CLI；Server 的工作目录是该 checkout 的 `apps/server`。
- `process-compose.live.yaml` 和 `deploy/Caddyfile` 也取自开发 checkout。Server 崩溃重启后会加载开发中的文件。
- 数据默认在主仓库 `.live/`，日志与运行目录标记在 checkout 的 `tmp/process-compose/`。从不同 checkout 操作时控制端口相同，但这些标记和日志路径可能不同。
- Dispatcher 没有显式指定 `state_dir`、`worktree_root`，仍使用用户目录下的默认路径；仅移动 `.live/` 不会带走这些状态。
- `build` 先替换 Web，再构建 Dispatcher，后者失败会留下部分更新；更新没有统一的版本记录。
- live 的 Dispatcher shutdown 尚缺 `parent_only: true`。历史文档对 live 是否启用、运行版本存在过期描述，不能当成当前运行状态。

## 目标目录与隔离边界

默认 live checkout 是主仓库平行的 `vibench-live`，本机为 `/Users/alice/Code/vibench-live`。该目录本身就是检出 live 分支的 Git worktree，正式进程以它作为项目工作目录。运行数据默认在它自己的 `.live/`，保留 `VIBENCH_LIVE_HOME` 覆盖用于隔离验证；不再用 git-common-dir 把数据指回开发主仓库。拒绝与 dev 的源码、数据库、事件目录重叠的配置；路径比较要解析符号链接，不能只比字符串。

```text
/Users/alice/Code/
  vibench/                  开发 checkout，master
  vibench-live/             正式 checkout，live 分支
    apps/、packages/、deploy/  与现有仓库一致的代码结构
    process-compose.live.yaml
    node_modules/           本 checkout 独立安装的依赖
    .live/
      live.env              live 专用环境配置与密钥
      dispatcher.toml       地址、身份、事件目录和任务 worktree 路径
      data/                 SQLite、WAL 等数据库文件
      dispatcher/           待确认事件与恢复状态
      worktrees/            live 派发任务的 worktree 根目录
      web/、bin/            已发布 Web 与 Dispatcher
      caddy/、cloudflared/  原有证书、状态、隧道配置和凭据
      run/                  部署锁、版本和迁移状态
      staging/              候选版本的临时源码、依赖与构建产物
      backups/              数据迁移／发布备份
    tmp/process-compose/    本套运行日志与构建日志
```

- `vibench-live/` 是主仓库的外部 worktree，具有独立文件和 `node_modules`，不链接开发目录的源码、依赖或构建产物。Git 对象与引用共享，这是有意的代码管理关系；开发仓库的文件编辑不会改变 live 的检出内容。主仓库的 Git 管理目录仍是依赖，不宣称删除整个主仓库后 live 的版本管理仍可用。
- 正式进程的工作目录、模块 import、迁移目录、Web、Dispatcher 和工具脚本均来自同一发布提交。YAML/Caddyfile 使用 live worktree 里的版本；如需生成运行配置，写入 `.live/run/`，不读开发 checkout 的配置。
- 数据与配置在 live worktree 自己的 git-ignored `.live/`，沿用现有布局；正常快进和更新依赖不得覆盖它们。日志、端口标记、锁也不得落回开发 checkout。
- 显式设置 Dispatcher `state_dir` 与 `worktree_root`。迁移时保留既有 dispatcher id，避免破坏项目绑定；新安装与 dev 使用不同 id。旧环境即使 id 相同，也必须隔离 Server 地址和状态目录。
- 保持 live 现有端口与 dev 分离；测试可覆盖整套端口，绝不连接真实 4639 控制端口。
- 禁用开发目录 dotenv 注入，清理宿主环境里会覆盖 live DB、Server 地址、Dispatcher 状态目录的配置变量；live 专用配置为准。保留用户需要的 PATH、代理、Agent 设置，不能靠清空整个环境解决。
- Claude/Codex 可执行程序、账号登录和用户级配置仍使用本机现有安装。它们的原生记录仍由各自管理；本项不改变登录根目录，不做不同 macOS 用户或安全沙箱。
- 项目仓库仍是用户指定的项目路径；独立 worktree 根目录不等于实现 KI-16.1 的任务隔离。本项不实现 M4。
- 移出开发 checkout 后，清理开发目录不再直接删 live 数据；但在 live worktree 里执行 `git clean -x/-X`、`git stash --all` 或强制移除 worktree 仍会危及数据。继续禁止这些操作，KI-72 更新风险位置但不关闭。备份不能仅依赖同 worktree 内副本，真实切换前提供仓库外的备份去向。
- 同一 macOS 用户仍有权限读取密钥，不据此关闭 KI-71。用户已选择 worktree 内存储，KI-70 应按本次决定重新评估，不能声称已迁到 home。

### 两个 Dispatcher 并行的具体保证

代码核实：`apps/dispatcher/src/config.ts` 的默认事件目录已经包含 dispatcher id 和 Server 的 host:port，因此默认连接 dev 4620、live 4630 时不会使用同一个事件目录；默认 `worktree_root` 仍共享 `~/.vibench/worktrees`。此外环境变量优先于 TOML，单独写配置文件不能防止继承变量把两个实例指向同一位置。

本次要求显式配置并验证：

| 层面 | dev | live |
|---|---|---|
| Server / 数据库 | 4620 / 开发库 | 4630 / `vibench-live/.live/data/` |
| 认证 | dev 密钥 | live 原有独立密钥，不复制 dev 密钥 |
| Dispatcher id | 现有 dev id | 新安装使用 live 专属 id；旧环境保留已有 id 及绑定 |
| 事件与恢复状态 | dev 当前专属目录 | `vibench-live/.live/dispatcher/` |
| 任务 worktree 根目录 | dev 当前目录 | `vibench-live/.live/worktrees/` |
| 运行配置／日志 | 开发 checkout | live checkout |

同 id 连接不同 Server 本身不造成跨库串数据；同 id 连接同一 Server 会互相顶替，所以 Server 地址、密钥和环境污染检查必须一起做。迁移事件目录时必须带走旧 live 的未确认事件，不能只换配置得到空目录。

验收要同时启动两套隔离测试实例，分别制造待确认事件，单独断线／重启其中一套，确认另一套没有收到事件、没有会话被补报 lost、没有重放记录被删除。还要核对两个任务 worktree 的目标路径不同。它们若主动选中同一个用户项目主目录执行，仍可能修改同一份代码，这是 KI-16.1，本项不冒充解决。

## live 分支与更新语义

### 版本规则

1. 首次初始化在主仓库创建 live 分支，并在平行的 `vibench-live/` 检出；实现工作仍在当前 master 上完成，不在 live 上开发。
2. 更新开始时将本地 master 解析为固定 commit SHA，整个部署使用这一 SHA；更新过程中 master 又前进时留待下次发布。
3. 不自动 pull，不包含任何未提交文件，不自动 push live 分支。用户先更新本地 master，再运行更新命令。
4. 常规更新只允许 live 快进到目标 master，不生成合并提交。若 live 有独立提交、worktree 脏、分支在别处被检出，明确失败，不自动 reset、stash 或丢弃文件。
5. 正式进程运行时不得直接在 live worktree 执行 merge/reset/checkout。分支推进必须由部署流程协调停机，避免 Node 延迟加载或自动重启读到混合版本。
6. `status` 同时显示 live 分支 SHA、实际发布 SHA、待更新 master SHA和部署状态；失败时不把分支位置冒充已经成功运行的版本。

### 命令约定

继续保留 `pnpm live` 为入口；从主仓库、普通开发 worktree 或 live worktree 调用时，都解析到同一个 `vibench-live/`，其中数据目录为其 `.live/`。运行控制使用已发布的控制脚本／配置，主 checkout 入口只负责定位与转交；部署准备明确绑定目标提交。需要打破现有脚本“始终使用主仓库 .live”的逻辑，并避免转交递归。`dir` 继续返回数据目录，同时 status 显示代码目录。

| 命令 | 目标行为 |
|---|---|
| `pnpm live init` | 创建独立目录与 live worktree；存在旧 `.live/` 时拒绝静默初始化空库，提示迁移 |
| `pnpm live update` | 将 live 更新到调用开始时的本地 master；准备成功后统一切换整套版本 |
| `pnpm live up` | 启动已发布的 live 版本，不隐式追随 master、不从调用者目录构建 |
| `pnpm live build` | 仅为 live 当前固定提交准备产物，不立即替换在线 Web；输出说明如何激活 |
| `pnpm live status/dir/logs/...` | 只操作独立 live，显示准确的版本与路径 |
| `pnpm live user/import-dev/sync-dev` | CLI 从 live 提交运行；显式 dev 导入才读取开发数据库，不因为 cwd 改变而误选库 |
| `pnpm live migrate` | 显式迁移旧 `.live/` 与其配套状态，支持只检查／预演模式 |

保留已有破坏会话的操作确认规则。新增 update/migrate 若需停 Dispatcher，同样预先说明影响，非交互使用必须有授权；只准备版本不要求停机。

### 更新流程与失败处理

1. 获取部署锁，检查运行实例归属、目录、分支、干净状态与目标 SHA；预检查 Node/Bun 等运行时，使用目标提交的版本配置。
2. 在独立 staging 中取目标提交，`pnpm install --frozen-lockfile`，构建 Web 和 Dispatcher并执行相关检查。禁止本地 clone 的硬链接写入影响开发源码；不复用开发 node_modules。
3. 两项构建全部成功才进入切换。准备失败时，旧 live 的文件、进程与分支都不变。
4. 进入已授权的维护窗口，停止整套受管进程，按顺序先 Dispatcher、后 Server，确保无其他 live CLI 写库。保存旧 SHA、产物与一致性数据库备份。
5. 在停止状态下快进 live worktree，准备该提交独立依赖，安装全部产物与控制配置，再启动整套版本。添加 Dispatcher `shutdown.parent_only: true`，避免进程组信号抢先结束 Agent。
6. 核验 Server 健康、Web、Dispatcher 重连、同版本信息；有已配置隧道时核验其状态。全部成功后记录发布成功；新版本首次运行前保留旧版本恢复材料。
7. 切换前失败不影响旧版本；停止后失败须留下明确的恢复状态与可执行恢复步骤，禁止留下在线的新 Web 配旧 Server。部署锁与状态记录需要覆盖进程意外退出，下一次命令能识别未完成部署。
8. 回退是专门的恢复操作，可以将 live 恢复到上次成功 SHA。不能只退代码：若新 Server 已执行迁移，必须检查旧代码与新 schema 是否兼容；不兼容时在停机状态下恢复发布前数据库快照，并明确恢复后新写入可能丢失。不得自动覆盖仍在接受写入的数据库。

本项采用短维护窗口，不承诺零停机。即使只改了 Web，首版流程也优先保持统一版本，之后再优化按组件更新。

## 旧环境迁移

实现与测试完成后，真实迁移另列为发布步骤，不在写代码时顺手执行。仓库 AGENTS.md 明确要求停止 live／重启 Dispatcher 前询问；用户确认本计划并派发实现不自动等于选择真实停机时间。

1. 先使用受支持的只读状态入口确认旧环境是否运行、实际目录与版本，不采用 9 月记录中的状态断言。通过专用迁移逻辑检查文件存在性与校验结果，输出不含密钥；env 操作使用 envops 技能。
2. 准备新代码和构建产物后，再请求一次具体维护窗口确认，说明会结束 Agent 进程及恢复边界。对旧协议不保证自动恢复；保留用户手动恢复路径。
3. 旧环境停止并确认写入者退出后，备份数据库；妥善处理 SQLite WAL/SHM，不在运行中单独复制主库文件。
4. 将数据库、配置、密钥、CA、隧道凭据与旧 Dispatcher 待确认状态复制到新目录。对状态目录只迁移归属于旧 live 身份／Server 地址的记录，不混入 dev 事件。
5. 保留密钥与证书，禁止启动时重新生成覆盖；路径变化需更新 dispatcher 配置、隧道本地绝对路径和 Cloudflare CA Pool 引用。Cloudflare 侧仍由用户操作，提供明确的新路径，未完成时不宣称公网迁移成功。
6. 迁移生成标记，重跑不得覆盖已有新库或让旧、新两份同时工作。保留旧目录作为回退副本，旧入口检测迁移状态后导向新位置，不能重新拉起旧库。
7. 核对数据库完整性、账号／项目／Issue／会话数量、Dispatcher 身份、证书指纹与状态重放，不输出业务正文或凭据。确认后才把新目录记为正式位置。
8. 原目录与备份不自动删除。需要延迟检查或清理的事项记入 `kb/next-up.md`，写明完成条件。

## 实施顺序与行为测试

先阅读根 AGENTS、部署文档、process-compose 与 envops 技能；修改模块前阅读其 AGENTS。首次阅读 Herdr 技能在主会话派发时完成。以下先写行为测试，再实现脚本；优先用临时 Git 仓库、替身命令和伪造凭据，避免测试依赖真实账号或生产目录。

1. **复现 KI-62**：证明当前入口从调用 checkout 取源码和控制文件；建立验收断言：开发文件改变后，live 重启仍加载固定提交。
2. **目录与分支**：初始化、不同 cwd/worktree 调用、路径含空格、默认路径／覆盖、拒绝与开发环境重叠的路径、live 分叉／脏工作区／分支占用、master 在准备期间前进。live 自己被忽略的数据与日志不能被误判成源码脏，也不能被清理。
3. **更新一致性**：安装失败、Web 成功但 Dispatcher 构建失败都不改变在线版本；成功后源码、产物、迁移与运行配置来自同 SHA；并发 update 被锁拒绝；中途退出可识别和恢复。
4. **隔离**：开发配置环境污染不能改变 live DB／地址／状态目录；日志与控制文件全在独立目录；启停 live 不影响 dev，反之亦然。依赖与 import 不穿回开发目录。
5. **迁移**：以含 WAL 的测试库、模拟凭据和事件积压验证一致复制、密钥／CA 保留、身份保留、目标冲突拒绝、重复执行安全、回退及旧入口不会再启动旧库。
6. **运行验收**：用临时 live 根目录与整套隔离端口运行真实 Server、编译 Dispatcher、Caddy。检查登录、Web、SSE、断线重连、Server 重启后的版本不变，以及一次从旧提交更新到新提交。
7. **Agent 验收**：按 `kb/docs/acceptance.md` 与 stack 文档做真实 Agent 恢复走查；纯假进程测试不能证明 Agent 重启恢复。既有 Claude 额度／补验限制仍有效；无法完成的分支明确记录，不能以 Codex 替代 Claude 结论。
8. **清理**：只停止本次启动的隔离环境；截图存 `tmp/<date>-live-branch-isolation/`，按仓库要求检查 context、清理浏览器资源。测试不得碰真实 live、用户隧道或现有 Agent 会话。

测试脚本放 `deploy/` 的专门测试目录并提供明确执行入口；非平凡临时验证脚本放项目 `tmp/`。不为文档或纯路径字面量写镜像测试。运行相关测试与类型检查，不主动跑 formatter/style lint。

## 改动范围、交付与关闭条件

- 主要实现：`deploy/live.sh`、必要的部署辅助脚本及行为测试；`process-compose.live.yaml`、`deploy/Caddyfile`。
- 根配置变更单独提交并说明原因；各模块测试或最小必要配合改动按模块提交，不顺带改业务逻辑或协议。
- 更新 `kb/docs/deployment.md` 与根 AGENTS 的 live 一节，说明目录、分支、更新、迁移、失败恢复、停机确认和共享 Agent 环境边界。
- 只有真实证明“开发修改不进入 live，重启仍固定版本”才关闭 KI-62；KI-70 按用户最新目录决定评估，KI-72 保留并更新为 live worktree 内清理风险。KI-33 可根据 shutdown 改动与测试评估，KI-32 按实际版本核实；不批量关闭，KI-71 保留。
- 写 私有会话归档 总结，记录测试证据、已迁移／未迁移状态、版本 SHA、限制与操作命令；提交所有本任务改动，不 push。
- 交付先完成实现、隔离验证与提交，再提供真实迁移预演结果供用户确定维护窗口；真实迁移尚未执行时明确报告，不能把“代码完成”说成“生产切换完成”。

## 确认后的派发说明

主会话读取 Herdr 技能，新开 Codex tab，把本计划作为任务入口。执行者在当前开发分支实施；只有用于运行的外部 worktree 使用 live 分支。新 tab 不额外指定模型或 effort，不使用 live 分支写实现提交。先交付代码与隔离验收结果，再按上述规则安排真实迁移。

## 2026-10-12 执行记录

确认提交 `92402d3` 后在 master 实施；根进程配置与 package 脚本单独提交，实现运行版本为 `54a2434e0d361e994cddab94b7f206971c7f2bee`。部署行为测试 22 项与类型检查通过；两个编译 Dispatcher 对协议替身的待确认事件、重放、ACK 和任务 worktree 隔离通过。独立临时环境两套真实 Server/Dispatcher/Caddy 已完成整体 prepare/activate、固定 SHA、用户 CLI、短密码失败解锁、HTTPS 登录、UI 草稿双库隔离、带数据重启与 Web SSE 自动新建连接验证。归属进程、十个端口、唯一浏览器和 Claude stack 均已清理，临时库、日志、截图与原失败记录保留。

指定平行 live worktree 与候选产物已准备，未停止真实 live、未读取真实 `.live/` 敏感文件，未执行生产或公网迁移。一次最小 Claude 回合遇周额度限制，真实 Agent 恢复 blocked，本轮不重试、不以 Codex 替代。完整证据、已修复的验收阻断、维护窗口预演与未完成范围见实施总结（私有归档 2026-10-12-live-branch-isolation.md）；KI-62 保留至真实维护窗口切换验证。
