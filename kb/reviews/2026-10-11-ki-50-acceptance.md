---
created: 2026-10-11
tags: [review, acceptance, ki-50, projects, devices]
---

# KI-50 独立验收：6c1c4f3 / eda6151

**结论：本轮约定范围 PASS，无需产品返修，可供协调者判断关闭；本报告不关闭 KI。** 独立验收者 Codex，当前 master / HEAD `c9d412f`，产品目录相对 `eda6151` 无差异；仅提交本报告。证据按计划归档至 [tmp/2026-10-11-ki-50-acceptance/](../../tmp/2026-10-11-ki-50-acceptance/)。

## 测试与截图

复用同产品版本 [实现证据](../../tmp/2026-10-11-ki-50-implementation/)：根 `pnpm test` 全量通过（Web 753、Server 698、Dispatcher 261、协议 107、e2e 设施 48；真实场景默认跳过 56），`pnpm typecheck` 各包 Done。原红测记录保留：Web 契约 7 失败、故事 17 失败，以及错误刷新／首台上线补测；Server 新测试在原产品上直接通过，未伪造红测。

本轮 Node `v24.18.0`、Bun `1.4.2`，以下命令均经 `mise exec --`，退出码 0：

| 独立定向命令（对应包目录） | 结果／证据文件 |
|---|---|
| Web `pnpm exec vitest run --project stories -t 'AddProject\|NoDevice'` | 18 通过，337 非目标跳过；`web-stories.log` |
| Web `pnpm exec vitest run --project logic test/fake-projects.test.ts test/api-client.test.ts` | 28 通过；`web-contract.log` |
| Server `pnpm exec vitest run test/projects.test.ts` | 11 通过；`server-projects.log` |

Server 两条新增测试使用完整且不同 hello ID 的 WS FakeDispatcher：选 B 只向 B 发命令并保存 B；同路径跨设备允许、同设备 409；离线 B、缺 ID、未知 ID 不改发 A。故事覆盖单台显式 ID、零台／加载／读取失败、只有 A 在线仍需选择、同名／长名、出现／失效／重连、提交冻结与防重、400／404／503 保留输入并手动重试。

浏览器 `ki50-acceptance`，390×844 / 1280×960、浅／深色、DPR 2。40 个状态组合（未选、选 B、离线、读取失败、提交中及推送、400／404／503、同名、长名）加 4 张长名设备区补图，另有 6 张真实走查图；全部配 snapshot。已查看 5 张汇总图及重点原图，未发现溢出／遮挡，选择、错误和提交按钮可辨识。`screenshot-index.json` 与各图 JSON 保存原文输入、ID、请求次数与禁用状态：禁止提交状态零请求；pending／错误各一条 B 请求，重复提交未增发。`embed=true` 已确认不执行 play，截图通过实际控件操作形成。

## 隔离真实路由

`start-stack.mjs` 复用本轮编译的 Stack 和 e2e 启动帮助器，第二个真实 Dispatcher 纳入同一 Run 收尾；A=`dsp_stack`、B=`dsp_ki50_b`，state_dir 分离。Claude 路径强制指向不存在的文件，未运行 Claude，也未发 Agent／inspect 命令。

页面登录、选择 B、提交非 Git 目录得到 422 `not_a_git_repo`，原始错误与独立 `git rev-parse` 一致；保留 B 和名称后改填临时仓库添加成功。两次实际 POST 均含 `deviceId: dsp_ki50_b`；名称首尾空格、请求路径末尾 `/` 原样保留。201、GET、项目页与归档只读 SQLite 均确认唯一项目绑定 B，保存规范仓库根路径、分支 `main`；A command=0，B 两条均为 `project.validate`。两设备均在线且 `claude=null`，仍可添加。证据：`real-non-git.json`、`real-routing.json`、`logs/*/dsp_*.log`、`audit-cleanup.json`。

**边界：两个实例在同一物理 Mac，仅证明连接／命令路由隔离，不证明跨机器文件系统。真实 Agent 回合不适用；数据库 Issue／Session 均为 0。**

## 取证偏差与清理

首次实机前 context 检查 22%；一次冗余采样为 31%（`context-before-real.txt`），遵循本轮“不自行派生”限制未开新 Agent，记录此流程偏差。工具失败均非产品失败：误用 Vitest `unit` 过滤器、读取 fieldset 继承禁用属性、误按 JSON 行解析 Dispatcher 日志、误用数据库列名；原失败日志保留，修正后定向通过。日志解析修正仅重新采集既有成功页面与日志，没有再次创建项目。

先归档后 `stack down`：双 Dispatcher／Server／Vite 停止，临时目录及 stack state 删除，cleanup 的 killed／remaining／transcriptsMoved 均为空。自建 14610 Storybook 停止，唯一浏览器关闭，执行 `mac-dev-cleanup --only browser --min-age 2`；只读审计确认自建 PID 无残留、50 张图均有 snapshot。产品无改动，todo diff 与开始时逐字一致；未操作 dev／live，无派生、分支／worktree、push／merge，KI 保持开放。

相关：[计划](../plans/2026-10-11-ki-50-project-device-selection.md)、实现交接（私有归档 2026-10-11-ki-50-implementation.md）。
