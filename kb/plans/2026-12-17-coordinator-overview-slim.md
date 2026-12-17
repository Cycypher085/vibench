---
created: 2026-12-17
tags:
  - coordinator
  - performance
  - relay
---

# Coordinator 页面数据瘦身：只传变了的，压缩后再传

> 状态：用户已确认（2026-12-17，Q152）。规划 T81，实施 T84、T85。打开 Worker 会话慢的问题另见 [Worker 会话页：马上显示最新消息](2026-12-17-worker-session-open.md)，两份可以分别认可。

## PRD

### 背景

在手机上经中转看 Coordinator，新内容要等好几秒才出现。2026-12-17 用正在使用的这个 Coordinator（127 个 Worker、82 个 Task、151 个提问）实测：

- 页面每收到一次“有变化”，就把整个 Coordinator 的概况重新下载一遍，每次 656 KB，没有压缩。一个 Worker 换一步也是这样。
- 经中转下载一次，中位 5.3 秒；从有变化到页面更新完，中位 7.2 秒，最长 12.5 秒。
- 更新很密，忙的时候每分钟约 43 次，页面一直在重新下载，还占住线路，拖慢同时打开的其他内容。
- 概况里大部分内容页面上看不到：Task 的完整正文和全部进度备注要点开才显示，Worker 的最后一条消息只显示第一行。

中转线路绕了远路（Clash 的直连规则没有生效）是另一个原因，单独处理。线路修好后每次下载约 1 秒，但数据量还会随 Coordinator 变长继续增加，所以两件事都要做。

### 目标

经中转打开和使用 Coordinator 时，变化在约 1 秒内出现，流量降到现在的百分之几。

### 功能与交互

1. **平时的更新**：页面内容和现在一样，只是更快。Worker 的当前步骤最多每秒更新一次，中间闪过的步骤可能看不到；停下来以后显示的一定是最新的。
2. **自己的操作**（发消息、回答提问、归档等）：立即更新，不受每秒一次的限制。
3. **打开 Task 详情**：标题、状态、依赖和最新一条备注立即显示；正文和全部备注随后读到，读的时候显示“正在读取正文”。读不到时显示原因和“重试”。详情开着时 Task 有变化，内容跟着更新，不闪回读取状态。
4. **Task 的预览卡**：和现在一样显示最多三行正文。
5. **断线重连、从后台回到页面**：和现在一样补齐所有变化，没变的部分不重新下载。

### 不做的事

- 不减少页面上能看到的内容：已归档的 Worker、已回答的提问、已完成的 Task 都照常显示。
- 不改中转服务，不改 Clash。
- 不改 Signal Box（旧版）的数据。它经中转时也会得到压缩。
- 不做逐条推送（见「方案」第 2 条）。

### 验收标准

1. 同一个 Coordinator，首次打开经中转下载的概况不超过 110 KB（现在 656 KB）。
2. 一个 Worker 换一步引起的更新，下载不超过 10 KB。
3. 线路有 500 KB/s 以上时，从有变化到页面更新完，中位不超过 1 秒，十次里九次不超过 2 秒。
4. Task 详情、Task 预览、Worker 列表、提问、Artifact 显示的内容和改之前一致。
5. 断线重连后，页面内容和重新打开页面看到的一致。

## Tech Design

### 方案

四项改动一起发布。前三项减体积，第四项减次数。

| 场景 | 现在 | 瘦身后 | 再压缩 |
|---|---|---|---|
| 首次打开 | 656 KB | 420 KB | 96 KB |
| Worker 换一步 | 656 KB | 6.9 KB | 3.1 KB |
| 写一条 Task 备注 | 656 KB | 83 KB | 24 KB |
| 交一个 Artifact | 656 KB | 49 KB | 11 KB |
| 提一个问题 | 656 KB | 214 KB | 55 KB |

以上是对 live 数据实算的。延迟是推算：按现在绕路的约 140 KB/s，首次打开的传输从 4.7 秒降到 0.7 秒；直连按 750 KB/s 算约 0.13 秒，另加往返。平时的更新只剩一两次往返和 Server 读取（中位 61 ms），估计 0.3–0.5 秒。

1. **概况去掉大字段，正文按需读。** Task 的 `content` 和 `notes` 移出概况，换成 200 字以内的摘要和最新一条备注；完整 Task 用新接口读。Worker 的 `lastMessage` 只留第一行，200 字以内。
2. **概况分成几份，只发变了的。** 页面读概况时带上手里每一份的摘要值（内容的哈希），Server 只回不一样的几份。
   - 以前定过：延迟超过门槛就做逐条推送（`stream-subscriptions.md`）。现在确实超了，但这里建议先做“只发变了的”。理由：Server 不用记每个页面有什么，断线重连沿用现有的补读；逐条推送要给每种数据各定一个事件，还要处理丢失和乱序。
   - 发布后重新测量。仍然超过原来的门槛，再做逐条推送，这次的分份可以直接沿用。
3. **隧道内压缩。** 托管 Web 声明支持 gzip，Server 在加密之前压缩 JSON。实测瘦身后的概况压缩用 3.6 ms。中转只看到更小的密文，不用改。不选中转或 WebSocket 层压缩，因为那里已经是密文，压不动。
4. **合并过密的更新。** 第一次推送立即读，之后由推送引起的读取至少间隔 1 秒。用户自己的操作不等。不选“固定延后再读”，它会让单次变化也变慢。

### 数据变动

没有数据库迁移，不改存储的内容。

### 接口变动

`API_VERSION` 加一。`TUNNEL_VERSION`、`PROTOCOL_VERSION` 不变。

`GET /api/coordinators/:id?have=<份名.摘要值,…>`，`have` 可省略，省略就回全部：

```ts
interface CoordinatorOverviewRead {
  rev: number; lastSeq: number; stableSeq: number; readSeq: number | null;
  /** 每一份现在的摘要值，包括没有随这次回答发送的。 */
  digests: Record<CoordinatorPart, string>;
  /** 只有和 `have` 不同的几份。 */
  parts: Partial<CoordinatorParts>;
}
type CoordinatorPart =
  | 'summary' | 'meta' | 'router' | 'status' | 'tasks' | 'decisions' | 'flags' | 'reminders'
  | 'workers' | 'workerStates' | 'archivedWorkerStates' | 'questions' | 'artifacts';
```

`recap` 放在 `status` 一份里。已归档 Worker 的观测单独一份，因为它有 88 KB 而且几乎不变。`have` 里不认识的份名忽略，格式不对回 400。

概况里的 Task：去掉 `content`、`notes`，加 `summary: string` 和 `latestNote: { by; at; text } | null`。

`GET /api/coordinators/:id/tasks/:n` 回完整的 Task，包括 `content` 和全部 `notes`；Task 不存在回 404。

压缩：请求头加 `accept-encoding: gzip`，回答头加 `content-encoding: gzip`，并去掉 `content-length`。只压缩经隧道的 GET、状态 200、内容是 JSON、不小于 1 KB，且路径在 Coordinator、会话、Issue、项目、Deck 之下。登录、凭据、配对、命令行授权、文件和推送都不压缩；以后新增的接口默认不压缩。浏览器没有 `DecompressionStream` 就不声明，照旧收未压缩的内容。

### 风险与待定

- **压缩会从密文长度泄露一点内容特征。** 只有攻击者既能往同一份回答里塞文字、又能看到密文长度时才有用。所以用允许列表，把带密钥的接口排除在外。
- **摘要值和手里的内容对不上，会一直显示旧内容。** 这是最要防的错。命令的回答或推送改了某一份，页面就丢掉那份的摘要值，下次一定重读；用随机操作序列的测试守住。
- **首次打开的体积仍随 Coordinator 变长而增加。** 已回答的提问（约 130 KB 未压缩）和已归档的 Worker 是下一批可以按需读的内容，等首次打开又超过 200 KB 时再做。
- **大文件下载仍可能挡住小请求。** 单条连接里积压的数据最多 512 KiB，这次不调。
- **托管 Web 和 Server 要一起发布**，版本不一致时页面会停用，等两边都更新。中转不用发布。升级 live 会结束正在运行的会话，发布前先问用户。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- `apps/server/src/domain/coordinator-views.ts` 的 `coordinatorDetail` 每次拼出整份概况。各份的大小（未压缩）：`tasks` 287 KB、`questions` 131 KB、`workerStates` 117 KB、`workers` 59 KB、`artifacts` 42 KB，其余合计约 20 KB。
- `apps/server/src/domain/coordinator-push.ts` 合并 40 ms 内的变化，推送 `coordinator.updated`。页面收到后由 `apps/web/src/lib/coordinator-sync.ts` 的 `single()` 读整份概况（`readCoordinator`），再读 Thread；同时只有一轮，期间来的推送合并成再读一轮。
- `storeDetail` 按 `summary`、`meta`、`router`、`questions`、`rest` 各记一个版本，防止旧的读取盖掉新的命令回答。
- Task 的 `content` 只有 `features/coordinator/RecordDetail.tsx` 用（详情和预览）；全部 `notes` 只有详情用，别处只用最新一条（`lib/coordinator-work.ts` 的 `latestNote`）；`lastMessage` 只用第一行（同文件 `workerLine`）。
- `expandAttention` 在手机首页也读概况。CLI 不读概况。
- `apps/server/src/relay/ingress.ts` 丢掉 `accept-encoding`，并拒绝带 `content-encoding` 的请求和回答。
- 测量脚本和原始结果在 `tmp/2026-12-17-relay-latency/`（`sizes.ts`、`measure.mjs`）。

### 逻辑变动

**任务一：隧道压缩**

- `apps/server/src/relay/ingress.ts`：读设备声明的 `accept-encoding`，不传给接口；业务接口自己带 `content-encoding` 仍然拒绝。过滤完回答头之后，符合条件的正文经 gzip 再交出去。请求方向仍然拒绝 `content-encoding`。
- `apps/server/src/relay/http-tunnel.ts`：没有 `content-length` 的回答按实际字节发送，流量和额度按压缩后的字节算。
- `apps/web/src/lib/tunnel/http.ts`：有 `DecompressionStream` 时加请求头；按回答头解压，并从给上层的回答里去掉 `content-encoding`。取消和中途断开要传到解压流。
- `apps/web/src/lib/traffic-recorder.ts` 现在记的是上层读到的字节，压缩后会是解压后的大小。改成同时记线上的字节，否则发布后量不出压缩的效果。

**任务二：概况瘦身、分份和合并更新**

- `packages/http/src/coordinators.ts`：按「接口变动」改类型。
- `coordinator-views.ts`：拆成按份构造，对每份的 JSON 取摘要值；`coordinators.ts` 加读单个 Task；`http/app.ts`、`http/schemas.ts` 加 `have` 和新接口，同步 `api-contract.ts`。
- `coordinator-sync.ts`：
  - 缓存里记每份的摘要值；读取时带 `have`，按份合并，合并后仍给界面一份完整的概况，已归档的观测并回原位。
  - `storeParts`、`storeQuestion` 改到的份，丢掉摘要值。现有的版本比较保留；旧的读取没有被采用的份，摘要值也不能记。
  - 推送引起的轮次至少间隔 1 秒，`command()` 和重连不等。
  - `expandAttention` 走同一条读取，复用手里的摘要值。
- `RecordDetail.tsx`：打开详情时读完整 Task，缓存键带 Task 的 `updatedAt` 和最新备注时间，换键时保留旧内容；预览用 `summary`。
- `lib/coordinator-work.ts`：`latestNote` 改读新字段。
- 假 Server（`apps/web/src/storybook/fake-server/coordinators.ts`、`storybook/coordinator/project.ts`）同步改。
- 文档：`kb/docs/server-api.md`、`kb/docs/web/data.md`；把新的测量和结论写进 `kb/plans/2026-12-07-runtime-layering/stream-subscriptions.md`。

### 实施步骤

认可后建两个 Task，各自带验证，一起发布。

- [x] **Task A：隧道压缩。** 只改上面任务一的四个文件和测试。和 T78 没有共用文件，认可后就能开始。
- [x] **Task B：概况瘦身、分份和合并更新。** 等 T78 合并后开始：两者都改 `packages/http/src/coordinators.ts`、接口指纹和 `API_VERSION`。T78 用 132，这里用下一个。
- [ ] 两个都合并后发布 Server 和托管 Web，再重新测量，核对验收标准 1–3，决定是否还要做逐条推送。

T79 和 T73 已经合并，没有冲突。和 Worker 会话页那份 plan 只共用假 Server，可以并行。

### 测试与验证

| 验收标准 | 测试 |
|---|---|
| 1、2 | Server：固定的大 Coordinator 数据，断言首次和“换一步”的回答大小上限；隧道测试断言线上字节数 |
| 3 | 发布后用页面自带的记录器（`?vibench-record=on`）经中转测 10 分钟，和 12-17 的结果对照 |
| 4 | `coordinator-api.test.ts` 对照完整 Task 和概况；`coordinator-fake-contract.test.ts` 保证假 Server 一致；详情的读取中、出错、更新各一个故事 |
| 5 | 固定种子的 property test：任意顺序的变化、命令、迟到的读取和重连之后，分份合并的缓存等于一次完整读取 |

- 压缩：`tunnel-direct-parity.test.ts` 断言解压后和直接读取逐字节相同；覆盖不声明压缩的旧页面、允许列表之外的接口、小回答、中途取消。
- 合并更新用假时钟：单次变化立即读；连续推送每秒最多一轮；最后一次变化一定被读到；用户的操作不等。
- 收尾按根目录 `AGENTS.md`。Task A 改了托管专属的代码，另跑 `pnpm test:hosted --changed`；Task B 改了核心页面，另跑 `pnpm test:stories`。
