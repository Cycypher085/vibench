---
created: 2026-10-11
tags: [ki-40, acceptance, independent, partial, blocked]
---

# KI-40 独立验收：partial，Claude 必做范围 blocked

Codex 独立验收 Server `f8f6901` / Web `602789f` / e2e `7e94aa2`；验收 HEAD `91895ac` 仅多交接文档，三个产品目录 diff 均为空。没有发现新增产品问题；迁移流程偏差保留，不能关闭 KI。未改产品代码、known-issues、todo 或 next-up，未派生、未操作常驻进程、未访问 live。

证据统一在 [tmp/2026-10-11-ki-40-acceptance/](../../tmp/2026-10-11-ki-40-acceptance/)（下述文件均相对此目录）。实机前一次 context 检查 **27%**；Node **24.18.0**、Bun **1.4.2**、Codex CLI **0.162.1**。浏览器按 agent-browser 技能，唯一 session `ki40-acceptance`；报告按 kb 技能。

## 自动检查与语义复核

复用同产品版本全量 **1840 pass**：Server 696 / Web 728 / Dispatcher 261 / 协议 107 / e2e 工具 48；真实测试 22/34 skip 不计通过。依据交接目录 `root-test-green.log`、`root-typecheck.log`、`web-final-typecheck.log`；本轮 `reused-counts.txt`、`reused-evidence.sha256` 和三个 `*-version-diff.txt` 固定版本及证据，不重复全量。

| 独立命令（均 `mise exec --`） | 结果 / 退出码 | 证据 |
|---|---|---|
| `pnpm --dir apps/server test` 定向 waiting-summary、waiting-performance、stale-question、restart、answer-request、plan-review-requests、codex-business、migration、issue-items 九文件 | 303 pass / 0 | `server-directed.log`，其中摘要 21、性能 12、stale 15 |
| `pnpm --dir apps/web test --project logic test/sync.test.ts test/stream.test.ts` | 78 pass / 0 | `web-logic.log` |
| `pnpm --dir apps/web test --project stories -t 'WaitingSummaries\|FiftyBusyNoTimeline\|ReturnFromDetailNoTimeline'` | 6 pass、333 筛选 skip / 0 | `web-stories.log` |
| `pnpm --dir apps/server exec vitest run --config ../../tmp/2026-10-11-ki-40-acceptance/vitest-before.config.ts` | 无新索引矩阵 12 pass / 0 | `performance-before.log`；仅临时测试副本 DROP INDEX |
| `VIBENCH_SKIP_CLAUDE_E2E=1 VIBENCH_CODEX_E2E=1 pnpm --dir apps/e2e e2e test/codex.e2e.test.ts -t 'C2:\|C3:\|C5:'` | 3 pass、2 skip / 0 | `codex-e2e.log`、`codex-e2e-artifacts/` |

源码审阅与行为测试共同确认（细节 `contract-audit.md`）：

- **lazy repair 保留**：`SessionService.get/getRequest/listItems/getItem` 和提交检查仍调用 repair；Issue GET/项目列表/摘要投影只读。旧 detached 用例先证明原始行不变，再以 session GET 修成 cancelled/continued。
- **unknown 不猜、不重发**：request 的 answerDelivery=pending/unknown 或后续不确定回答保护仍生效，重复提交仍 409 `request_delivery_unresolved`；只有 started 不作受理证据。答案/plan 批注不算独立继续，旧 JSON 保守阻塞，nonblocking 不等待。
- **摘要不授予操作权限**：question > plan > other；idle Codex Plan 有效；有效 detached 跨中断/启动保留，主状态文案优先。superseded 不污染最新会话，真实 QueryClient 乱序 GET/旧会话推送回归通过。
- **busy 不变也推送**：首次提问、回答、取消、未存答案的工具结果、request_not_found 与执行失败 restorePending 都更新摘要；冻结时钟测试验证 updatedAt 严格递增。ingest 在写前取 beforeView；setRequestState 推版本→条目→session.updated。
- **恢复顺序正确**：recovery 先结束工具、detach 请求，再投影会话并推 session.updated；hello 丢进程回归验证等待摘要不丢，恢复 started 不清除请求。

## 迁移偏差与数据保全

**流程偏差已独立确认**（Asia/Shanghai）：17:46:23 副本生成，17:47:11 合成迁移测试结束；17:47:25 迁移进入主 checkout；17:47:26.610 自动备份、.615 dev 自动迁移成功；**dev 数据副本演练到 17:51:06 才完成**。违反“副本演练后再放迁移”的先后顺序，后补演练不能消除偏差。依据原文件 birth/mtime、交接 `dev-auto-migration.log` 与本轮 `migration-audit.log`；不描述成“实现未触及 dev”。

独立脚本 `migration-audit.ts` 退出 0：SQL **仅一条 CREATE INDEX**，无新业务列、表重建或回填。迁移前原备份只读 integrity=ok、FK=[]、无新索引，文件 SHA256 `698a0dc58d891b1e19af7b21e6e2998a6672c0f0c8d8199a5eb37020306fbab6` 前后不变。复制至本轮 tmp 后，经正式 openDatabase 路径备份、迁移；新索引存在，**13 张业务表计数及逐行内容 SHA256 全部相等**（5 sessions / 288 items / 2699 events），自动新备份也完整、数据相等。当前 dev 只读检查 integrity=ok、FK=[]、索引存在；未把正在使用的 dev 全量内容与旧备份混作一致性结论。只输出计数/哈希，原库和原备份保持不动。

## 查询与浏览器证据

独立重测 1/10/50 会话 × 50/10000 历史 × Plan/detached，共索引前后各 12 组，见 `performance-independent.json`。HTTP 含鉴权固定 **6/7 SQL**，选出总行数 **5/32/152**，pending 行数=会话数；不返回历史、plan 全文或保存答案。Plan 响应 **1721/16652/83092 bytes**、detached **1729/16732/83492 bytes**，均不随历史增长。

| detached 会话数 | 每会话历史 | 无索引 → 有索引（ms） |
|---:|---:|---:|
| 1 | 50 / 10000 | 2.35 → 4.95 / 3.79 → 3.11 |
| 10 | 50 / 10000 | 2.57 → 1.54 / 10.27 → 2.69 |
| 50 | 50 / 10000 | 2.88 → 3.26 / 35.39 → 3.65 |

pending EXPLAIN 始终用既有 session_items_request；detached 证据由 session_items_session 换成 session_items_continuation。单次内存合成测量，不能推断 SLA、生产磁盘成本或大量真实 continuation/已关闭请求的性能；Plan 小样本并未普遍变快。

Storybook 自建 4710，六故事 × 手机 **390×844** / 桌面 **1280×960** × 浅/深色，**DPR2**：24 组截图+snapshot+计数 JSON，另 8 张摘要全页、6 张手机看板目标列补拍。实际查看四张 contact sheet、浅深色 visible sheet 与关键原图：等待白灯无呼吸，idle Plan/other/nonblocking/旧字段回退及 detached 状态优先符合预期，无新增遮挡/文字溢出。见 `story-matrix.json`、`story-capture.log`、`stories/`。

摘要和 50 busy 故事 **timelineReads=0**，包括故意 listItems 失败；超过 2500ms 后仍为 0，busy/request 推送后 URL 历史不变（本轮 `/api/stream` 两次初始化，无 sessionId）。返回故事仅详情读 1 次；URL `/api/stream?sessionId=…` 返回后变为 `/api/stream`，再等 2700ms 无新增读取。

隔离真实 Codex stack 通过页面创建→阻塞提问→强杀/同线程自动恢复→detached 回答→idle Plan→发送整体意见→V2→正常重启/冷却限制→手动恢复→执行 V2→返回看板。API 证明 busy=false/plan；第二次重启 interrupted/plan/detached，snapshot 文案为“会话已中断”，手动恢复仍等审阅。中断截图 `stack-14` 未露出目标列，文案证据用同名 snapshot+API，视觉以专门故事补拍为准。推送隧道约 25/50 秒取证，50 秒进入 connecting，恢复后 open、列表订阅 connected=[]。证据 `stack-04`–`stack-18`、各 `stack-*-api.json`、`stack-*-stream.json`。

`native-verification.json` 通过：原始第一条输入、detached 回答和修订意见逐字相等；按完整 V2 与规划记录路径独立重建执行提示词，过滤 environment_context 后**首条实际 user.text 严格相等**；原生模型 gpt-6.1-sol/low，自动/手动恢复同线程，执行新线程，版本关联与 Issue 默认值正确；执行时规划记录可读，产物精确 `HI\n`（3 bytes）。`native/` 与 stack 归档保留原生记录。定位/过早等待的失败轮在 `attempt-notes.md` 和 `attempt-*`，不计产品失败。

## blocked 范围与清理

复用 [KI-52 已确认额度阻塞](2026-10-11-ki-52-acceptance.md#供-ki-06--ki-40-复用的额度阻塞)：10-11 17:10:24.923 +08 原生 429 / rate_limit / seven_day，报告重置 10-12 06:00 +08（不保证届时可用）。本轮强制跳过 Claude，不运行版本探测或试额度。

**Claude 真实 e2e、走查 4–10、14–18 的成功回合/提问/Plan/恢复/重放均 blocked，跨 Agent C1/C4 blocked；11–12 认证及恢复启动未执行，不认定通过。13 的 Codex idle 页面重连已测，Claude 工作中补齐仍 blocked。公共步骤 1 登录、3 git 项目已过；2 非 git 目录入口未执行。** Codex C2/C3/C5 与页面链路不替代这些 Claude 必做项；额度恢复后由协调者补齐缺口再判断关闭。

已先归档再清理：stack/e2e cleanup.remaining=[]，stack 临时目录和 state 删除；自建 Storybook PID88730、stack/Server/Dispatcher/Vite PID 均消失，4710 无监听；唯一浏览器关闭，`mac-dev-cleanup --only browser --min-age 2`（先 dry-run）nothing to clean。见 `resource-check.json`、`stack-down.log`、`stack-after-cleanup.log`、`cleanup-browser*.log`。用户原有 todo diff 完全不变；仅提交本报告。

相关：[计划](../plans/2026-10-11-ki-40-server-waiting-summary.md)、实现交接（私有归档 2026-10-11-ki-40-implementation.md）。
