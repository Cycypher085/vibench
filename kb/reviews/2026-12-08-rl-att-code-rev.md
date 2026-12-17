---
created: 2026-12-08
tags:
  - review
  - coordinator
  - artifact
  - attachments
  - router
  - web
  - runtime-layering
---

# 附件与 Artifact 剩余部分代码审阅（rl-att-code-rev）

## 协调者摘要（rl-att-code-rev）

- **结论**：通过（0 项阻断，5 项建议）。五个提交均符合对应 spec、决定 9 与安全/兼容约束，无凭据/登录态泄漏、无数据丢失、无 Issue 回归、无测试弱化，可进入走查与发布。
- **审阅对象**：`58cb6b2c`（输入框上传）、`12df64c0`（版本闸门）、`9e2fcb4c`（Router 自动重试一次）、`31c03f7f`（Artifact 界面）、`c3313051`（自动重试措辞）；只读审阅，不提交。
- `S1`（建议）`apps/web/src/lib/coordinator-thread.ts` L294-329：`retriedStops`/`lostAttemptOf` 仅按 `endedAt <= at` 跨全部块找最近一次 `session_lost`，没有时间窗口限制与一一消费，前块曾丢过会话时，后块摘要缺失、超过 10 次尝试或摘要落后（连丢两次停下）会误报成「已自动重试」。
- `S2`（建议）`apps/web/src/features/coordinator/MessageFiles.tsx` L64-66：托管页下 `SentTile` 未先查 `hostedPlan(file) !== 'download'` 就挂 `PreviewThumb`，10–16 MB 图片附件会经隧道白读 10 MB 后才退回图标（`FileViewer.tsx` `Tile` L179 已过滤）。
- `S3`（建议）`apps/web/src/features/files/FileViewer.tsx` L476,L509：`DownloadButton` 与 `FileBody` 仍以 `url` 为 React `key` 而非已定义的 `source.key`，在假 Server 两个图片共用同一 `SAMPLE_IMAGE` 地址时切换不会重置状态。
- `S4`（建议）`apps/web/src/features/coordinator/ThreadColumn.tsx` L848：`Composer` 的 `refused`（超限拒收提示）为本地状态，发完一条消息后未自动清空，直到下次选文件才消失。
- `S5`（建议）界面文案两处可更直白：`coordinator-draft.ts` L60「附件上传中」建议补为「附件上传中，传完才能发」；`coordinator-thread.ts` L275 `heldWords` 直接拼后端英文原因/错误码（如 `the device is offline`），常见码可转为中文。
- **证据**：逐提交全量核查源码、共享组件全部调用方及 6 处旧测试改动；定向跑三包单测全绿——`packages/coordinator` 7 文件 161 pass（3588 expects）、`apps/server` 4 文件 37 pass（407 expects）、`apps/web` 10 文件 216 pass。
- **未验证**：未跑全量单测、未跑 `test:stories` / `test:hosted`、未跑 `pnpm stack` 真实走查（交由 `rl-att-ship` 发布前按清单验收）。
- **交给协调者**：无阻断项，可派发 `rl-att-ship`；`S1` 影响连丢两次停下时行内措辞准确性（不影响 Router 停下横幅与状态），建议发后或下一批顺手收掉。

---

## 一、按 6 项重点逐条核查

### 1. 查看器和文件地址的安全

核查文件：`apps/server/src/http/version.ts`、`app.ts`、`file-headers.ts`、`apps/web/src/features/files/FileViewer.tsx`、`hosted-files.tsx`、`source.ts`、`lib/file-view.ts`、`lib/tunnel/preview.ts`、`components/Markdown.tsx`、`features/timeline/parts.tsx`、`features/coordinator/MessageFiles.tsx`。

- **HTML（本机与托管）**：
  - 本机查看器：`FileViewer.tsx` L585 使用 `<iframe src={source.pageUrl} sandbox="allow-scripts">`，无 `allow-same-origin`，处于不透明源，拿不到父页 DOM、Cookie 和 Vibench API。
  - 本机「新标签页打开」：指向 `/api/coordinators/:id/files/:fileId?view=page&apiVersion=…&tunnelVersion=…`，Server 经 `FileServer.serveFile` → `fileHeaders()` 强制下发 `Content-Security-Policy: sandbox allow-scripts; frame-ancestors 'self'`、`X-Frame-Options: SAMEORIGIN`、`X-Content-Type-Options: nosniff`，顶层新标签页同样处于不透明源，无法读取登录 Cookie 或调同源接口。
  - 托管 Web：≤ 10 MiB 经 `bodyOf` 走 `HostedView` → `SandboxedPage`（独立沙箱源壳 + 内层不透明 iframe，无沙箱站时退到 `sandbox=""` + 严格 `ARTIFACT_DOCUMENT_CSP`），头部无「新标签页打开」按钮；> 10 MiB 经 `bodyOf` 落入 `too_large`，仅提供经 service worker `/__download/<id>` 的下载，不会落入文本读取分支。
- **SVG（本机与托管）**：
  - 本机查看器走 `<img src={url}>`（`<img>` 内 SVG 不执行脚本）；新标签页由 `fileHeaders()` 下发 `sandbox allow-scripts`（不透明源）。
  - 托管 Web：缩略图经 `PreviewThumb` 栅格化为 PNG；查看器走 `PreviewView`（`plan === 'svg'`）→ `svgDocument` 装入 `<iframe sandbox="">` + `ARTIFACT_DOCUMENT_CSP`；> 10 MiB 仅下载。
- **Markdown（本机与托管）**：
  - `FileViewer.tsx` L739 `<Markdown text={text.data.text} components={DOCUMENT} />` 不带 `rehype-raw`（原始 HTML 转义为纯文本），`DOCUMENT = { img: Described }` 把所有图片替成纯 `alt` 文字（零外部/主机图片请求），`a` 使用 `ExternalLink`（`isLocalHref` 拦截相对路径与被 `react-markdown` 清空的 `javascript:`/`file:`/`data:` 为 `<DeadLink>`，外链带 `target="_blank" rel="noreferrer noopener"`）。托管页文本经 `readCoordinatorFileText` 走隧道。
- **版本闸门（`12df64c0`）**：
  - `version.ts` `OPENED_FILES` 仅精确放行 `GET`/`HEAD` 访问 `/api/issues/[^/]+/files/[^/]+`、`/api/coordinators/[^/]+/files/[^/]+`、`/api/coordinators/[^/]+/reply-files/[^/]+` 在 query 中传版本；`…/state`、更深子路径、其他路由及 `POST`/`DELETE` 仍回 428。
  - `versionGate` 位于 `app.ts` L238，在 L240 鉴权中间件之前，仅校验版本号，未跳过或放宽任何鉴权逻辑：`api-version.test.ts` 已实测匿名带合法 query 版本返回 401，`tunnel-artifact.test.ts` 已实测隧道头与 query 一致 200、冲突 400。
- **发现 `S2`（建议）**：`MessageFiles.tsx` L64-66 在托管页对所有 `kind === 'image'` 附件直接挂 `<PreviewThumb>`，未像 `FileViewer.tsx` `Tile` L179 那样先判 `hostedPlan(file) !== 'download'`。用户附带 10–16 MB 图片时，缩略图会经隧道白读 10 MB 撞 `readCapped` 上限再回退图标，建议加上 `(!tunnel || hostedPlan(file) !== 'download')`。

### 2. Issue 现有行为有没有变

核查文件与全部调用方：`FileViewer.tsx`、`hosted-files.tsx`、`source.ts`、`AttachmentStrip.tsx`、`use-attachment-draft.ts`、`lib/files.ts`、`IssueForm.tsx`、`IssueAttachments.tsx`、`PlanDocument.tsx`、`PendingAction.tsx`、`ArtifactEmbed.tsx`、`FileChip.tsx`。

- `FileDialog` 委托 `SourceDialog`，`issueSource` 的 `url`、`pageUrl`、`textKey`、`state.key`、`staleTime`、`enabled` 与原 `useFileText`/`useFileState` 完全一致，`rich` 未开（Issue Markdown/diff 仍保持 `<pre>` 原样）；`Tile`、`FileGrid`、`opensInViewer`、`useStanding` 签名与行为不变；`<Dialog.Description asChild>` 保持相同类名与无障碍描述。对 Issue 唯一可见变化是 plan 验收标准 10 已明确接受的「本机破图变为『读不到这个文件』+『再试一次』」。
- `hosted-files.tsx` 仅将 `file: FileRef` 放宽为 `ShownFile = Pick<FileRef, 'name' | 'mime' | 'size' | 'stored'>`，运行时代码零变动。
- `AttachmentStrip` 默认参数 `place = ISSUE_PLACE, compact = false, picker = true` 与改前等价；`useAttachmentDraft` 仅将主体抽为 `attachmentDraft`，原样转出 `KeptAttachment`/`keptAttachments`，`IssueForm` 调用方式与行为不变。
- `lib/files.ts` 的 `fileKind` 仅追加 `text/x-diff`，Issue 的 `FILE_TYPES` 不产生该 MIME，零影响。
- **发现 `S3`（建议）**：`FileViewer.tsx` L476、L509 仍以 `key={url}` 挂载 `DownloadButton` 与 `FileBody`，未用 `source.key`。生产环境每文件 `fileId` 唯一不冲突，但假 Server 中多个图片 Artifact 共用 `SAMPLE_IMAGE` 地址时切换不会重挂，建议改为 `key={source.key}`。

### 3. Router 自动重试（`9e2fcb4c` + `c3313051`）

核查文件：`packages/coordinator/src/control/delivery.ts`、`kick.ts`、`router-harness.ts`、`commands.ts`、`apps/web/src/lib/coordinator-thread.ts`、`ThreadColumn.tsx`。

- **不会无限重试**：`retriesByItself` 仅在 `routerReason?.code === 'session_lost'` 且存在 `processing` batch 时，按 `crd_batch_attempts` 顺序推演 `automatic = lost(prev) && !automatic`，仅当最后一次为 `session_lost` 且 `!automatic` 时返回 `true`。首次丢失自动建第 2 次尝试后状态变为 `processing`；自动那次再丢时 `automatic === true`，返回 `false` 停下找用户；用户手动 `retryRouter` 建第 3 次（`automatic === false`）后再获一次自动机会；`end`/`reopen` 不会多触发；`routerDir` 缺失会以 `start_failed` 终止，无循环。
- **不会两次交错、不会重复开 Worker 或建 Task**：`pump` 在单事务内查 `status === 'open' && routerState === 'stopped'` 后直接调现有 `retry()`，同事务将状态切为 `processing` 并经 `replace` 停掉并关闭旧 Router 会话（`endRouterSession`）、开启新会话且附带本 batch 已做过的调用记录；旧会话晚到事件在 `router-harness.ts` L259 被 `currentRouterSession !== event.sessionId` 直接忽略；`tick` 只 kick `retriesByItself` 为真的 `stopped` Coordinator。
- **不会绕过 Claude 暂停**：`session_halted` 不在自动重试范围内；自动重试发生时若 Claude 已暂停，仍走 `sessions.open` / `sessions.send`，启动命令被会话包与 Dispatcher 暂扣至解除暂停（Router 宽限后进入 `waiting/claude_halted`），`retry.test.ts` 已实测覆盖。
- **发现 `S1`（建议）**：`apps/web/src/lib/coordinator-thread.ts` L294-329 的 `retriedStops` / `lostAttemptOf` 通过「在所有已加载且尝试完整的块中，找 `endedAt <= entry.at` 且最晚的 `session_lost` 尝试」来匹配某条 `router_stopped` 记录，但未限定时间接近度、也未做一对一消费。由此存在两种误判：
  1. 若块 1 曾有一次 `session_lost` 并自动重试成功，而之后的块 2 尝试数超过 10（`attempts.length !== block.attemptCount` 被跳过）或块 2 摘要尚未读到，当块 2 因连续丢失真正停下时，`lostAttemptOf` 会错匹配到块 1 的旧尝试并因为 `index + 1 < attempts.length` 误标成「Router 的会话没了，已自动重试」。
  2. 同一块连丢两次停下时，若 `entries` 已收到两条 `router_stopped` 而块摘要仍停留在 `[attempt 1 (lost), attempt 2 (进行中)]`，第二条（真正停下的）也会错匹配到 attempt 1 并误标成「已自动重试」。
  - 建议：同事务写入的 `attempt.endedAt` 与 `entry.at` 仅差毫秒级，可限定 `0 <= Date.parse(at) - Date.parse(endedAt) <= 5000` 并记录已匹配的 `(block.n, index)` 避免复用。此问题只影响 Thread 行内系统文案，Router 状态栏与重试按钮不受影响，不构成阻断。

### 4. 输入框：发送失败、刷新、切换 Coordinator

核查文件：`apps/web/src/lib/coordinator-draft.ts`、`pages/CoordinatorPage.tsx`、`features/coordinator/ThreadColumn.tsx`、`features/attachments/use-attachment-draft.ts`、`app/runtime.ts`、`app/use-logout.ts`。

- **发送失败**：`settled(..., false)` 原样保留 `text` 与 `attachments`，仅清 `sending`；`CoordinatorPage` 将失败展示在输入框上方 `commandError`，可继续编辑、重试或删除。
- **发送成功与在途新增**：`went` 锁定发出时的附件 key，成功时只移除并释放 `went` 集合内的附件与 object URL，等回执期间新加的附件保留；若期间改过文字，文字也不被清空。
- **切换 Coordinator / 登出 / 换主机**：`CoordinatorPage` L34 `<Work key={coordinatorId}>` 切换时彻底重挂组件；`coordinatorDrafts` 按 `id` 隔离，上传中切走后回调仍写回原 `id`，不串草稿；登出（`use-logout.ts` L56）和断连换主机（`runtime.ts` L313）均调用 `coordinatorDrafts.clear()` 释放全部 object URL，迟到的上传回调因原 key 不存在而空过。
- **刷新交接**：`createKeptDraftStore` 在版本刷新前将已上传完（`status === 'done'`）的附件与文字一并写入 `unsent()`（无附件时仍写字符串，兼容旧格式），刷新后经 `fromKept` 还原，畸形数据安全降级。
- **发现 `S4`（建议）**：`ThreadColumn.tsx` L848 的 `refused` 状态（例如某文件超 16 MB 的拒收提示）仅在下次 `addFiles` 或卸载时覆盖，同 Coordinator 发完消息后不会清空，建议在成功发送或清空附件时顺带清空。

### 5. 测试有没有被悄悄弱化

逐一核对了全部 5 个提交中修改的既有测试文件：

| 文件 | 提交 | 改动核查结论 |
|---|---|---|
| `apps/server/test/coordinator-claude-provider.test.ts` | `9e2fcb4c` | 重连 Dispatcher 后 Router 依决定 9 自动换新会话重试；测试改为跟踪新 `routerSession` 并新增断言验证 `sessions.length === 2` 与 `session.start` 为新会话。**严格度提高，未弱化。** |
| `packages/coordinator/test/events.test.ts` | `9e2fcb4c` | 「lost with the input handed over」改断言 2 次尝试（第 2 次 `replace` 开着）、1 条 `router_stopped`、`processing`。行为变化所必需。**未弱化。** |
| `packages/coordinator/test/waits.test.ts` | `9e2fcb4c` | 「after a Decision…」去掉手动 `w.retry(id)`，改断言自动开第 2 次尝试（`replace`、`routerSession: 2`）。行为变化所必需。**未弱化。** |
| `packages/coordinator/test/states.test.ts` | `9e2fcb4c` | `it.each` 移出 `session_lost` 后单写完整用例覆盖首次自动重试与连丢两次停下；「leaves out an error…」改用 `session_failed` 恰恰避免了 `routerReason` 被自动重试清空为 `null` 导致断言空过。**未弱化。** |
| `packages/coordinator/test/messages.test.ts` | `9e2fcb4c` | 换会话快照用例改用 `session_failed` 触发手动重试以继续测同一份 `retry-new-session.txt` 快照。**未弱化。** |
| `packages/coordinator/test/reports.property.test.ts` | `9e2fcb4c` | 模型独立维护 `auto` 集合并新增断言校验自动重试的尝试编号与 `via`。**严格度提高，未弱化。** |
| `apps/web/test/*.test.ts`、`apps/server/test/*.test.ts` | 其余 4 提交 | 全部为新增用例或适配新增参数形状（`[ID, text, []]`），无任何旧断言被删减或放宽。**未弱化。** |

### 6. 界面文字是否不言自明

逐处核查了五个提交引入的全部界面文案：

- 清晰直白、无需改动的：`按时间` / `按类型`、`Worker 交的文件会出现在这里`、`同一文件之前交的 N 个`、`显示其余 N 个`、`显示的是交的时候存下的内容`、`参考文件`、`这种类型的文件在页面里显示不了，可以下载后查看`、`读不到这个文件` / `再试一次`、`Router 的会话没了，已自动重试`、`有附件上传失败：重试或删掉之后才能发`、`一句话最多 20 个附件`、`插入到消息`、`未在消息中引用`、`没送出：…没能放到设备上…。要发就重发一次`。
- **发现 `S5`（建议）**：
  1. `apps/web/src/lib/coordinator-draft.ts` L60：`'附件上传中'` 建议改为 `'附件上传中，传完才能发'`（与 L61 `'有附件上传失败：重试或删掉之后才能发'` 对齐），直接解释为何此时按回车发不出去。
  2. `apps/web/src/lib/coordinator-thread.ts` L275：`heldWords` 将 `detail.message ?? detail.code` 原样拼在中文句尾（如 `附件还在送。a.png 上次没送到（第 1 次）：the device is offline`），可对常见后端错误码（`unreachable` →「设备离线」、`command_timeout` →「设备没有及时回应」）转成中文。

---

## 二、验证记录

只跑与本次五个提交直接相关的定向单测（顺序执行，未跑全量与浏览器故事）：

- `pnpm --dir packages/coordinator test test/retry.test.ts test/states.test.ts test/events.test.ts test/waits.test.ts test/messages.test.ts test/reports.property.test.ts test/boundaries.test.ts` → **161 pass, 0 fail**（3588 expects）
- `pnpm --dir apps/server test test/api-version.test.ts test/coordinator-files.test.ts test/tunnel-artifact.test.ts test/coordinator-claude-provider.test.ts` → **37 pass, 0 fail**（407 expects）
- `pnpm --dir apps/web test test/coordinator-artifacts.test.ts test/diff-lines.test.ts test/file-view.test.ts test/files.test.ts test/coordinator-thread.test.ts test/coordinator-draft.test.ts test/attachments.test.ts test/api-client.test.ts test/coordinator-fake-contract.test.ts test/coordinator-sync.test.ts` → **10 files, 216 pass, 0 fail**
