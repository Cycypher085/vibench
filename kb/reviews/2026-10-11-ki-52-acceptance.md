---
created: 2026-10-11
tags: [review, ki-52, independent-acceptance, web, storybook, partial]
---

# KI-52 独立验收：UI 通过，真实 Claude 回合受额度阻塞

## 结论

验收 `0d22607a9fab3291babb6cded40fe783eec9159a`，整体 **partial**。定向自动测试、Storybook 行为与手机/桌面浅深色视觉矩阵通过；隔离 stack 的登录、项目添加、创建导航、依赖草稿保存和编辑通过。真实 Claude 已接收首条消息，但周额度耗尽，未执行命令或完成正常回合；保存并启动草稿的真实回合也未补跑。**不建议本轮关闭 KI-52**，不修改 known issue。

本轮没有产品修复、全量测试重跑、分支/worktree、派生 agent、push/merge 或 dev/live 操作。仅提交本文；截图、脚本、请求/缓存证据、日志和原生记录归档在 `tmp/2026-10-11-ki-52-acceptance/`，不提交 tmp。既有 todo 改动的 SHA-256 校验为 OK。

## 版本、范围和复用

开始 HEAD 为 `ac9fe91b5bbd95be3de596fa1bc0c29e453bb3ba`；开始与结束时，工作区的 Web、Server、Dispatcher、protocol、e2e 相对目标提交均无差异，见归档的 `target-commit.txt`、`initial-status.txt`、`product-diff-final.txt`。开始前先执行 `agent-inspect-session.sh`，初次百分比未知，浏览器前复查为 12%。中途读数升高时曾准备交接；协调者明确规则只要求开始实机前检查，指示继续本轮，因此未实际交接或开新 tab。

复用实施记录（私有归档 2026-10-11-ki-52-implementation.md）中同版本证据，并核看原日志：红故事 6 fail / 4 pass；Web 完整 713 pass、根默认测试 1,783 pass / 56 skip，Web 与根 typecheck 通过。默认测试没有运行真实 Agent，未把它作为真实走查通过证据。

独立执行 `mise exec -- pnpm --dir apps/web exec vitest run --project stories -t 'Submitting|CreateAndStart'`：**11 pass / 314 skip**，命中全部 10 个新增故事及 CreateAndStart，退出码 0；见 `directed-stories.log`。运行时 Node v24.18.0，真实 Claude Code 2.1.288。验收范围依据[计划 brief](../plans/2026-10-11-ki-52-submitting-dependencies.md)、[验收方法](../docs/acceptance.md)和[隔离 stack 文档](../docs/stack.md)，只补受影响流程。

## 独立行为验收

| 检查 | 结果 | 证据与实际观测 |
|---|---|---|
| 先推送后 HTTP，无候选 pending | pass | 四组合均为 createIssue held=true、writes=1、cache 含新 Issue；提交按钮 disabled，没有依赖 Checkbox 或依赖区。不是只挂起而没有执行创建的假复现。 |
| 已有候选快照 | pass | cache 已含自身 C、新 D 和 A 的新标题/已完成状态；表单仍只有旧 A「草稿」、B「已完成」，A 选中，两项 disabled。自身与 D 不进入本次列表。 |
| 请求受理时原文与依赖 | pass | fake API 入口记录完整 title/description/acceptanceCriteria，dependsOn 仅 dep_a；pending 后继续编辑描述，已受理请求和 fake prompt 未改。证据来自 fake API，不称作真实 Server HAR。 |
| pending 重复提交/键盘 | pass | 新增故事覆盖同 JS turn 连续两次 submit、无 submitter 和 Enter，11 项定向检查通过。另在已 pending 的真实页面事件处理器派发连续 submit 并按 Enter，writes 仍为 1。 |
| HTTP 失败恢复与重试 | pass | held=false 后实时候选恢复到 A 新标题、C/D，A 仍选中；原输入保留，依赖和按钮可用。另独立改标题、选 D、同 turn 双 submit，累计仅 2 次请求，第二次 dependsOn=[dep_a,dep_d]；故事及有效导航截图确认成功跳转。 |
| 全局更新/其他观察者 | pass | query cache 持续接收 C/D/A 更新；另订阅 QueryCache 后经 server.push 注入 E，记录到通知且 cache 有 E，本表单仍只有原 2 项。未冻结全局缓存。此项证明缓存观察者收到更新，不扩大成独立多窗口真实联调结论。 |
| 保存草稿、编辑草稿 | pass（受控故事） | 存草稿期间固定候选，不发 prompt；编辑保存期间排除自身并固定候选。启动 SSE 到来后表单按既有逻辑消失，响应释放后导航；定向断言通过。 |
| startError 返回草稿 | pass（受控故事） | dispatcher_offline 后进入「修改草稿」，自身 C 不在候选，A 保持选中且可改，见 extra-start-error-dependencies-verified。 |
| 无效提交仍实时更新 | pass | 没有请求、没有 held；A 改名及 D 新增进入可选列表。 |
| 成功导航 | pass（受控故事） | 正式有效图已出现「跑一条命令」h1 和会话页，响应已释放、创建计数 1。重试导航有效图也有对应 h1。 |

`story-matrix.mjs`、`story-extra.mjs`、`story-supplement.mjs`、`story-final-shots.mjs` 为本轮可复用浏览器脚本；`evidence-audit.mjs` 对 16 张有效矩阵图的 JSON、pending/cache/请求前置条件、重复/重试、观察者和清理再次独立断言，结果见 `evidence-audit.log`。受控 HTTP 只在假 Server 中释放或失败，不改页面 DOM 的 disabled，不操纵真实 Server 制造竞态。

## 视觉矩阵与证据有效性

唯一 browser session 为 `ki52-acceptance`，独立 Storybook 端口 4712。手机 **390×844**、桌面 **1280×960**，均 DPR **2**、浅/深色。实际用图像查看工具检查 16 张最终有效矩阵图：旧候选标签和状态清楚，选中态可辨，pending 禁用态清楚，依赖区及错误提示无影响使用的溢出或遮挡，导航页标题与固定操作区正常。内容超屏时正常滚动补拍。

有效图完整索引及 SHA-256：`valid-screenshot-index.json`；每张都有同名 `.txt` snapshot 和 `.json` 请求、缓存、held、输入和按钮证据。下列模式中的 `<size>` 为 mobile/desktop，`<theme>` 为 light/dark，共 16 张：

| 状态 | 有效文件名模式 |
|---|---|
| 无候选 pending，配置区直接接预览 | `<size>-<theme>-no-dependencies-lower.png` |
| 有候选 pending，旧 A/B 保持并禁用 | `<size>-<theme>-submitting-dependencies-dependencies.png` |
| 失败恢复，候选可改且错误显示 | `<size>-<theme>-submitting-failure-recovery-dependencies.png` |
| 响应释放后 Issue 导航 | `<size>-<theme>-submitting-success-verified.png` |

补充查看 `extra-retry-navigation-verified.png`、`extra-start-error-dependencies-verified.png`，以及真实登录、额度错误、编辑依赖和保存列表截图。

首轮 `<size>-<theme>-submitting-success.png` 拍到了加载骨架，**无效，不计入通过矩阵**，保留作为取证流程记录；之后等待实际 h1 出现才补拍 `-verified` 图。无候选首轮上半屏图也不足以展示依赖应在的区域，最终用 `no-dependencies-lower` 图替代。脚本中的早期导航等待/模型目录等待不足曾造成浏览器定位失败，补正确等待后完成，未改产品以通过验收；`stack-draft.log` 保留首轮目录未就绪的错误。

## 隔离真实走查

本轮专属 state：`tmp/2026-10-11-ki-52-acceptance/stack.json`；Web 56363，Server 56343，临时项目 `ki52-demo`，git 独立确认分支 main。未使用 dev/live 或用户仓库。全部写入操作从浏览器正常 UI 完成；独立 Server 核对用同源只读 HTTP。

| 流程 | 结果 | 证据 |
|---|---|---|
| 登录、设备在线、0 个项目 | pass | stack-01-login-verified；Mac mini 在线、Claude 2.1.288。首次 login 图还在登录中，采用 verified 图。 |
| 添加临时 git 项目 | pass | stack-02-project、repo-branch.txt；进入 ki52-demo，main 分支。 |
| 创建并启动最小 Issue、导航 | pass（创建与导航） | 浏览器明确选 Claude / claude-sonnet-5 / low，填写带换行和首尾空白的描述/标准，保存页面预览后提交；导航到新 Issue，会话建立。 |
| 最小命令执行、正常回合结束 | blocked | 周额度 429，未出现成功 Bash 工具执行；不把「Agent 已就绪」或页面 observedModel 当作真实模型完成回复。 |
| 原生收到内容 | pass | stack-smoke-transcript-check.log，3 项通过；原生用户消息与页面预览逐字相同，首尾空白、换行与标准保留。该通过只证明送达，不证明命令执行。 |
| 依赖选择、保存草稿、列表更新 | pass | 新建 KI52 依赖草稿，选择最小回合 Issue，保存返回列表；stack-draft-saved.json 验证 dependsOn、status=draft、session=null。 |
| 编辑草稿排除自身、保存原文 | pass | stack-draft-self-exclusion.json 只有所选依赖且 checked；stack-10-draft-edit-ready、stack-11-draft-edit-saved 和 stack-final-server-evidence.json。修改标题、标准后内容原样保存，依赖保留，sessions=[]。 |
| 保存并启动草稿后的真实正常回合 | blocked / 未执行 | 已确认同账号周额度耗尽，不重复启动或切模型试额度。受控故事覆盖保存并启动路径；真实成功回合缺口保留。 |

真实创建 Issue：`iss_01M4N3MG5DZYJGJNRF81K1E30N`；会话：`ses_01M4N3MG5HTB1AG85PK256WNVT`；原生 Claude 会话：`b21142e5-4ec5-4ef1-b1a9-ede70d96eff7`。编辑草稿：`iss_01M4N3Q4CPYFHYE6MQYAEB7X6K`。真实流程只启动这一条最小会话，没有额度错误后重试。

### 供 KI-06 / KI-40 复用的额度阻塞

原生错误逐字为：

```text
You've hit your weekly limit · resets 6am (Asia/Shanghai)
```

发生时间 **2026-10-11 17:10:24.923 +08:00**（原生 `timestamp=2026-10-11T09:10:24.923Z`）。原生字段 `apiErrorStatus=429`、`error=rate_limit`、`quotaLimits.rateLimitType=seven_day`、status=rejected；`resetsAt=1791756000` 对应 **2026-10-12 06:00 +08:00**。这是当时原生记录报告的重置时间，不保证到时额度/账号必然可用。

错误行是 `<synthetic>`，不冒充模型实际回复。原文与元数据见 `quota-blocked.json`；截图 `stack-05-quota-blocked.png`；原生完整记录归档到：

`tmp/2026-10-11-ki-52-acceptance/logs/2026-10-11T09-06-42-339Z/transcripts/-private-var-folders-3n-07t8hb1950j76ryj2whfkc2m0000gn-T-vibench-stack-j49sO7-repos-ki52-demo/b21142e5-4ec5-4ef1-b1a9-ede70d96eff7.jsonl`

按协调者指示，KI-06/40 复用本次已确认阻塞，不重复最小回合。KI-52 后续仅补真实命令完成与保存并启动草稿的正常回合，再判断能否关闭；已有同版本 UI 与自动检查无需重跑。

## 清理与提交边界

同一 state 执行 stack down：全部进程停止、临时目录删除、原生记录移入上述日志目录，`cleanup.json.remaining=[]`；后续 status 显示没有正在运行的环境，state 已删除。独立 PID 核对包括 stack 主进程/Server/Dispatcher/Vite 均消失。

关闭 `ki52-acceptance`，停止本轮自启 Storybook PID 73165，4712 无监听；运行 `mac-dev-cleanup --only browser --min-age 2`（先 dry-run），结果 nothing to clean。见 `resource-check.json`、`resource-process-check.txt`、`stack-down.log`、`stack-after-cleanup.log`、`browser-close.log`、`cleanup-browser.log`。未停止其他会话环境，没有启动 iOS 模拟器。

本轮不改 known-issues、todo、next-up 或产品代码；只提交本验收报告。KI 保持开放，整体 partial 的唯一必做真实缺口是额度阻塞下尚未完成的成功回合。
