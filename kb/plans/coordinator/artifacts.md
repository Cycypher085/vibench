---
created: 2026-12-03
tags:
  - coordinator
  - artifact
  - files
---

# Artifact：Worker 交的文件、快照、回复里提到的文件、查看器

总 plan 是 [index.md](index.md)。期号未定：`index.md` 原来写的是「排在第 12 期之前」；`tmp/2026-12-01-coordinator-backend/summaries/cb-ui-phasing.md` 建议把它和第 9 期的 9b（附件）并成「文件」一期，放在 Question 之后。期号以用户确认的分期为准。机制的出处是 `kb/docs/coordinator/foundation/` 的 `03`、`04`、`08`、`09`、`10`，决定在 `kb/docs/coordinator/brainstorm-11.md`（D266 到 D276）。

**状态**：Tech Design 初稿（2026-12-03）；2026-12-08 过了 Neon 的设计审阅（`kb/reviews/2026-12-08-rl-att-rev.md`，不通过，5 项阻断、6 项重要，都是内部设计），由 rl-att-back 按审阅改过，改法集中在 Tech Design 的「审阅之后的修订」一节，**和下面「方案」各段冲突时以那一节为准**。本稿自己定的几处列在末尾「风险与待定」，标着「本稿定的」。

**现状（2026-12-12 核对）**：后端、查看器和成套真实走查都已完成（`私有归档·2026-12-08-rl-att-back.md`、`2026-12-08-rl-att-verify.md` 通过），2026-12-09 发到 live 和托管 Web（`2026-12-09-rl-att-ship.md`）；Coordinator 那项冒烟当时要用户在 live 页面做，结果未记。下面实施步骤的勾选按这个对齐。验收标准 3、5 的界面部分（回复里提到的文件可点、Task 上的证据）这一轮没做，见 [artifacts-ui.md](artifacts-ui.md)。

**界面**照 [artifacts-ui.md](artifacts-ui.md) 做（2026-12-08，实现 rl-att-web）：做了哪几处、没做哪几处以那一份为准，下面「功能与交互」第 5、6 条和验收标准里和它不同的，以它为准。

2026-12-07：用户定在重构第 5 期实现前做掉，由重构线的协调者安排（[接手须知](../2026-12-07-runtime-layering/index.md)）。动手前对一遍现在的代码：这份稿子之后 Server 换到了 Bun，测试写法也变了。

> 2026-12-08 用户改分工：Fable 不写代码。界面的 plan 仍是 Fable 写的（[artifacts-ui](artifacts-ui.md)），实现由 Claude 做。下面这段里「然后照着做」作废。

**界面交给 Fable 定，不停下来等用户（用户 2026-12-07 定，rl-p5-talk）**。做到 Web 那一步时，协调者开一个 Fable 的会话（`claude --model fable --effort high`），由它按需求把界面的 plan 写出来（放在这份 spec 里或它旁边），然后照着做。不先画画布，不出设计等用户看。用户的原话：

> 不要把这件事情考虑得太复杂。我们的核心需求是：只要在 Coordinator 会话中看到这个 Coordinator 所产生过的 Artifact 即可，并且能够知道每个文件分别是来自哪一个 Worker 的。能按照时间或者类型进行分组，然后能够方便地查看即可。另外，它在侧栏展示时，方式要比较简洁，避免界面变得太复杂。
>
> 我们不希望把 Artifact 成为我们任务推进中的阻碍。本质上，它也只是在于我们现有的、已经足够成熟的框架上，增加文件查看的功能而已。一切基于已有的 decision、设计理念和 foundation 去做最佳判断。

由此：
- **必须有的**：侧栏里这个 Coordinator 的全部 Artifact，每条看得出是哪个 Worker 交的，可以按时间或类型分组，点开在查看器里看。侧栏的写法要简洁。
- **下面「功能与交互」第 5 条的其余几处**（Thread 回复行尾的标签、答题卡的材料、Worker session 里的标签、`done` 的 Task 上的证据、回复里能点的路径）不再是硬要求：Fable 按核心需求和已有的决定（D266–D276、`foundation/`、`ui/` 的现有画法）判断做哪些、怎么做，取舍写进它的 plan。后端和读模型照本稿做（2026-12-07 已确认），界面用不用随 Fable 定。
- 查看器优先复用 Issue 的 `FileViewer` 和托管那一支。画布事后照实补，不挡合入。

## PRD

### 背景

Worker 做出来要给用户看的东西（plan、设计稿、截图、报告、diff），现在只能留在设备的某个目录里，回复里写一个路径。用户要做判断时，得去 Finder 或终端找文件。这违背第六条纲领「界面就是效率」（D266）。

### 目标

`prd.md` 第 10 节第 36 到 39 条成立。

### 功能与交互

1. **交**：每个 Worker 都有 `submit_artifact`，参数是一个路径和一个标题，一次交一个文件。
   - 路径可以是绝对路径，也可以相对这个 Worker 的目录；可以在项目目录之外。
   - 交成功时工具返回 `A3`，以及一句「回复里用这个 ID 指它」。
   - 路径不存在、不是一个文件、超过大小上限、读的时候文件被改了、设备够不着、读超时：工具当场拒绝，写明原因和下一步，不产生 Artifact（D276）。
   - Router 没有这个工具。
2. **快照**：工具返回之前，程序把文件的字节从设备上读回来、存在 Server 上。之后原文件改了、删了，Worker 被归档了，Artifact 打开的还是交的时候的样子。同一个文件改过再交，是一条新的 Artifact，有新的 ID（D268）。Artifact 交了不改，也不删。
3. **这一回合交了哪些**：附在那个回合的 `worker.turn_end` 上，每个一行（ID、标题、原路径）。Router 在那一批里看得到。交的那一次调用记成 `worker.call`，不送给 Router（D269）。
4. **读**：Router 和每个 Worker 都能用现有的 `list` 列出 Artifact、用 `read A3` 读一条。读到的是标题、谁交的、哪一回合、原路径、类型、大小，读不到快照的内容。`read_status` 现算的那一段里多出最近几条 Artifact（D276）。
5. **界面上的四处**（D271），显示都从「谁在哪一回合交的」推出来：
   - Thread 上 Worker 回复那一行的行尾：每个 Artifact 一个标签。
   - 答题卡的材料（D270）：提问时记下的那个回合交的 Artifact，加上问题和 options 的文字里写到的 `A<n>`。
   - Worker 的 session 里：交的那一刻出现在过程里，回合结束后列在回复下面。
   - 左栏第五节 Artifacts：同一个 Worker、同一个原路径的只显示最新的一条，旧的折在它下面。
   - 另有一处由此推出：`done` 的 Task 上列出认可它的那条回复所在的回合交的 Artifact（D276）。
6. **回复里提到的文件**（D272）：回合结束后，程序从回复的文字里取出像路径的片段，按这条 session 的目录解析，去设备上查它是不是一个文件，是的记下来。
   - 界面上这些路径可以点。打开的是文件**现在**的样子，写明不是快照；文件不在了、设备够不着，照实写。
   - 它们不送给 Router，没有 ID，不进 Artifacts。
   - 一个路径已经交成过 Artifact 时，点了打开那个 Artifact。
7. **查看器**：Artifact 和回复里提到的文件都在页面里打开（`prd.md` 5.4「查看器」）。
   - 关掉回到原处。
   - 头部写着标题、ID、谁交的、什么时候交的、原路径，写明是快照。
   - 按类型显示：HTML 渲染成页面（放在沙箱里），Markdown 排好版，图片直接显示，diff 着色，其余文本原样显示。显示不了的写明，都能下载。
   - 一组里的几个之间能直接切换。手机上铺满屏。
   - 查看的能力复用现有的，样子按画布画。
8. **提示词**（D276）：
   - Worker 一句，写在工具的说明里：做出来要用户打开看的文件交上来，回复里用 ID 指它；改过的源码不算。
   - Router 一句：提到 Artifact 时写它的 ID。
   - `verify`、`review` 的证据交成 Artifact，照 `prd.md` 5.9。

### 不做的事

- 版本：每次交都是新的 ID（D268）。
- 删 Artifact、改标题、Router 交 Artifact。
- 把文件直接挂在 Task 上（`alternatives.md` 第 8 条）。
- 在查看器里直接回答 Question（`alternatives.md` 第 12 条，D275）。
- 早期 D273 要求 HTML 自带全部内容。后续已改为[主文件加引用文件](../2026-12-21-worker-questions-and-artifact-loop/artifact-bundles.md)。
- 一次交一个目录或多个文件。
- 回复里提到的文件存快照：它只读现在的样子。
- 第二台设备上的验证（D234）。

### 验收标准

括号里是 `prd.md` 第 10 节的编号。包和 Server 的测试守着规则（见「测试与验证」）；下面用 `pnpm stack` 对着真实的 claude（Sonnet），在浏览器里走。

1. 一个 Worker 写了两个 HTML，各交一次：工具返回 `A1`、`A2`。
   - Thread 上它那条回复那一行的下面有两个标签；左栏 Artifacts 多两条，各写着这个 Worker 的名字。（session 里回复下面的标签这一轮不做，见 `artifacts-ui.md`「不做的事」。）
   - 点一个，在页面里渲染成页面，关掉回到原处。
   - 改原文件之后再打开：还是交的时候的样子。再交一次是 `A3`，左栏里旧的那条折在它下面（36）。
2. Router 替它提一个 Question：答题面板那一题的「参考文件」一行有这两个 Artifact，「看 … 的回复」能就地展开那条回复的全文；在查看器里两个之间能直接切换。Router 收到的那条回复后面附着这两个 ID（37 的数据和桌面那一半）。手机那一半跟着手机那一期走。
3. **这一轮界面不做**（`artifacts-ui.md`「不做的事」第一条）：后端照常查、记回复里提到的文件，页面上不显示。原文：Worker 在回复里写了一个文件的路径、没有交：这个路径可以点，打开的是现在的样子，写着不是快照。删掉文件再点：写着文件不在了（38）。
4. 交一个不存在的路径：工具当场拒绝并写明原因，Artifacts 没有多一条。把交过 Artifact 的 Worker 归档、把原文件删掉：Artifact 照样打得开（39）。
5. **这一轮界面不做**（左栏的 Task 还没有卡片，`artifacts-ui.md`「不做的事」）：读模型照常给 `evidence`。原文：`verify` 的 Worker 交了截图、Router 用它的回复把 Task 标成 `done`：左栏这个 Task 的卡片上列着这张截图。
6. 记回 `prd.md` 第 12 节的三项观察：Worker 有没有漏交；有没有把改过的源码也交上来；从回复里取路径有没有取错、漏取。

看模型表现的那几条和第 8 期一样对待：改文字最多三轮，改不动的记成机制问题交给用户。

## Tech Design

### 现状

- **读设备上的文件，协议里有**（`packages/protocol/src/commands.ts`）：
  - `fs.stat`：可以带 hash，返回大小、修改时间、sha256。
  - `fs.readBytes`：一块最多 `FS_READ_BYTES_MAX` = 4 MiB，带偏移，返回 `eof`。
  - Dispatcher 对不存在的路径报 `path_not_found`，对不是普通文件的报 `not_a_file`（`apps/dispatcher/src/commands/fs.ts`）。
  - `apps/server/src/domain/file-serving.ts` 已经用这两条命令分块读 Issue 的大文件。
- **Issue 的文件不能直接用**：`files` 表的 `issueId` 不能为空，而且超过 `STORED_FILE_BYTES`（1 MiB）的只存路径、不存字节，那就不是快照（`apps/server/src/db/schema.ts`、`apps/server/src/domain/files.ts`）。
- **9b 已经定了 Server 上存字节的表 `coordinator_files`**（`coordinator-interactions.md`「数据变动」）：`id`（`cfl_…`）、`coordinator_id`、`name`、`mime`、`size`、`sha256`、`width`、`height`、`bytes`、`created_at`。这一期沿用它，不另建表。按扩展名定类型，Server 有现成的 `FILE_TYPES`（`files.ts`）。
- **工具的处理函数是同步的**：在调用方的事务里写（K11、`packages/coordinator/src/tools/table.ts` 的 `ToolDef.handler`），包的 `mcp()` 和 `callTool()` 也是同步的。Server 的 `coordinatorMcp` 本身是异步的（`apps/server/src/http/mcp.ts`）。
- **`worker.turn_end` 上的 `tasks` 是从同一回合的 `worker.call` 推出来的**：同一条会话、同一个 `turn`、没被拒绝的（`packages/coordinator/src/workers/events.ts` 的 `turnRecord`）。Artifact 照这个做法推。
- **Web 的查看器都按 Issue 取文件**：`features/files/FileViewer.tsx`、`features/artifact-embed/ArtifactEmbed.tsx` 都用 `api.fileUrl(issueId, fileId)` 和 `api.embedUrl(issueId, fileId)`。HTML 放在 `sandbox="allow-scripts"` 的框里；托管 Web 经隧道读，HTML 在沙箱站点上跑（`hosted-files.tsx`）。

### 审阅之后的修订（2026-12-08，rl-att-back）

Neon 的设计审阅（`kb/reviews/2026-12-08-rl-att-rev.md`）挑出的都是内部设计和现状没对上，用户看得到的行为一处没改。两份稿子（这份和 `coordinator-interactions.md` 的 9b）并成一批实现，下面是并起来之后的做法；「方案」及 9b 各段和这里冲突时以这里为准。编号是审阅的。

**和现状对齐（I5）**：batch 里 Worker 回复后附的那一行在 `packages/prompts/src/coordinator/worker.ts` 的 `workerTurnText`，不是 `batch.ts`。没有 `changes.ts`，「标哪一部分变了」一律调 `ctx.changed(id)`（粗刷新）。`list`、`read`、`read_status` 分在 `tools/router-tools.ts`、`board.ts` 和 `@vibench/prompts` 的 `coordinator/board.ts`。Worker 的工具文件是 `tools/work-tools.ts`，`pendingForRouter` 在 `control/thread.ts`，`close()` 已经由 Server 在关闭时调。`ArtifactEmbed.tsx` 只给 Issue 的 Plan 用，Coordinator 不动它。试验台是 `apps/e2e/src/coordinator-bench.ts`。托管 Web 的隧道放行全部 `/api/*`（除登录），沙箱站点和 service worker 不按路由过滤：新路由不用在那里登记，安全靠 Server 的路由和 Web 的查看器（第 5 节的红线）。

**设备文件经一条缝（B1、I4）**：

- 会话包加三个函数，放在 `src/files.ts`，只依赖一个窄的 runner（四个文件命令加 `online`）和「关了没有」，不碰 `as_*` 表：`deliverFiles(deviceId, scope, files)`、`statFile(deviceId, path)`、`readFile(deviceId, path, { maxBytes, deadlineMs })`。`Sessions` 上有同名的方法。第 5 期 Server 上留下的「会话的代理」直接复用它们。
- `SessionRunner` 加 `statAttachment`、`writeAttachment`、`statPath`、`readBytes`，参数是包自己声明的（`scope`、`itemId`、`name`、`sha256`、`size`；字节是 `Uint8Array`），都带可选的 `timeoutMs`。`scope` 填进协议 `attachment.*` 的 `issueId` 只在 Server 的 `runnerOf` 这一处。协议和 Dispatcher 不改。
- Coordinator 的包不直接碰会话包：`Ctx` 上加 `files: DeviceFiles`（就是上面三个函数），由 `src/index.ts` 用 `host.sessions` 包一层给出；`CoordinatorsOptions.deviceFiles` 可以换掉它（「脚本」那套环境用假的）。附件、`submit_artifact`、回复里提到的文件都只经 `ctx.files`，边界测试不放宽。
- 路径的解析和规范化（相对 Worker 的目录、`~/`、`.`、`..`、重复的 `/`）写成包里的纯函数 `src/files/paths.ts`，不引用 `node:path`。

**`readFile` 的做法（I1）**：先发不带 hash 的 `fs.stat`，超过 `maxBytes` 直接 `too_large`、不读；按 4 MiB 一块 `fs.readBytes`，每块的大小和修改时间要和 `stat` 一样；读完用 Web Crypto（`crypto.subtle.digest`）算 sha256；再发一次带 hash 的 `fs.stat`，大小、修改时间、hash 有一样对不上就是变了；变了整个重读一次，还变报 `changed`。每条命令带上剩下的期限作 `timeoutMs`，用完是 `timeout`。错误码：`path_not_found`、`not_a_file`、`too_large`、`changed`（明确）；`timeout`、`unreachable`（离线、断线、Dispatcher 正在退出，等一等就好）；别的一律 `unreadable`（明确，带原来的错误码），不归进 `unreachable`，免得一直重试。

**工具表（B2）**：

- `ToolDef` 加 `taskWrite?: boolean`，只标在 `create_task`、`drop_task` 上。`toolsFor` 只对 `taskWrite` 的工具看 `canWriteTasks`、只给它们追加「回复里说明改了哪些 Task」那一句；「记不记 `worker.call`」照旧看 `sideEffect && !silentWorkerWrite`。现在这两组恰好是同一批工具，行为不变。
- `submit_artifact` 像 `add_task_note` 一样有自己的工厂函数（`artifactTool(ctx)`），只注册进 `ctx.workerTools`（advisor 的工具从它继承），不进 Router 的 `ctx.tools`。每个 Worker 都有，不看 `canWriteTasks`。
- `ToolDef` 加可选的 `prepare(ctx, context, args): Promise<Prepared>`，处理函数多一个参数 `prepared`。新入口 `callToolAsync`，`mcp()` 用它（`mcp()` 改成异步，JSON-RPC 的一批**按先后一条一条**执行，不并发）。没有 `prepare` 的工具直接走同步的 `callTool`，行为不变；`callTool` 遇到有 `prepare` 的工具当场报错（只给测试和别的工具用）。
- 有 `prepare` 的一次调用：
  1. 先看一遍 Coordinator 是 `open`、调用者是这个 Coordinator 现在的会话、有这个工具、参数对。身份和状态不对：照 `callTool` 第 1 步，**不记 entry**；没有这个工具、参数不对：照现有做法记一条被拒绝的 `worker.call`。这两种都直接交给 `callTool` 去办，不另写一份。
  2. 事务外等 `prepare`。
  3. 一个事务里重查 Coordinator 还是 `open`、调用者还是现在的会话（K25）：不成立就什么都不写，字节丢掉，返回写明原因（和第 1 步的拒绝一样，不记 entry）。成立：`prepare` 失败的，记一条被拒绝的 `worker.call`，原因是它的文字；成功的，记 `worker.call`，在 savepoint 里跑处理函数（写字节、写 `crd_artifacts`），处理函数抛错照旧回滚它写的、调用记成被拒绝。

**回复里提到的文件按不透明的编号读（B3）**：`crd_reply_files` 的主键是（Coordinator、`n`），`n` 在一个 Coordinator 里从 1 递增；（Coordinator、`entry`、`path`）另有唯一约束。路由是 `GET /api/coordinators/:id/reply-files/:n` 和 `GET /api/coordinators/:id/reply-files/:n/state`，和 `/files/:fileId` 一样只认路径里的编号，绝对路径不进 URL。API 174 只为已保存的 Artifact 快照增加 `GET /api/coordinators/:id/artifacts/:key/tree/*`，相对路径只在同一 Coordinator、同一版本的快照里查，找不到返回 404，不读设备。读模型里 `replyFiles` 每条是 `{ n, path, name, artifact }`。`reply-file` 读的是设备上现在的文件，没有快照的 hash：响应不带 `X-File-Changed`，`/state` 只发不带 hash 的 `fs.stat`，回 `live`（带大小和修改时间）、`gone`、`offline`、`unreadable`。

**Thread 的水位、`tick` 和界面（B4）**：

- `pendingPredicate` 排除 `held` 是 `dropped` 的（保留 `attachments` 的：它在送到或放弃之前本来就该拉住 `stableSeq`）。
- `threadState` 的 `stableSeq` 另外停在第一条「是 `worker.turn_end`、`files_checked_at` 为空」的前面：查完之前它的 `replyFiles` 还会变，Web 的 Thread 缓存不会重读水位以内的 entry。为了不让它平白拉住水位：写 `worker.turn_end` 的那个事务里先用纯函数取一遍路径，**取不出路径的、回合不是 `completed` 的，当场写 `files_checked_at`**；只有真有要查的才留空。迁移把已有的 `worker.turn_end` 都补上 `files_checked_at`。过了 24 小时放弃时同样写 `files_checked_at`，`crd_reply_files` 里没有它的行。
- `tick` 对所有 `open` 的 Coordinator（不只是 Router 空闲的）做两件事：附件到了重试时间的再送；回复路径没查完的再查，按 `replyFilesRetryMs`（默认 60 秒）退避，设备不在线时 `statFile` 当场返回、不发命令。`recover()` 和 `reopen()` 提交之后也各排一次这两件事。
- Web 的 Thread 上，`submit_artifact` 的 `worker.call` 不再画成「建了」，`dropped` 的 `user.message` 不进「排着」那一区。这两处随后端一起改，合入时就能发布。

**设备的 `$HOME`（B5）**：`CoordinatorsHost` 加 `deviceHome?(deviceId)`，Server 给 `devices.home`（不是 `vibenchHomeOf` 的 `~/.vibench`）。给不出时：取路径跳过 `~/` 开头的片段；`submit_artifact` 遇到 `~/` 拒绝，提示改用绝对路径。

**存字节（I2）**：host 的 `files.put(tx, coordinatorId, { name, bytes, sha256, mime?, width?, height? }) => { id, mime }`。不给 `mime` 时 Server 先按内容认图片（`attachmentMime` 的魔数），再按扩展名（`FILE_TYPES`）。`FILE_TYPES` 补上 `.diff`、`.patch`（`text/x-diff`）和常见的文本、代码后缀（`.ts`、`.tsx`、`.js`、`.py`、`.yml`、`.yaml`、`.toml`、`.xml`、`.sql`、`.sh`、`.css`，都给 `text/plain`），查看器才打得开。Markdown 排版和 diff 着色现在的 `FileViewer` 没有，加不加由 Artifact 界面的 plan 定。附件不走 `files.put`：上传时已经认过类型和宽高，收下附件时 host 直接把暂存的行搬进 `coordinator_files`。

**合并之后的契约（I3）**：

- `API_VERSION` 只加一次（91 → 92），迁移只生成一份（`coordinator_files`、`crd_attachments`、`crd_artifacts`、`crd_reply_files`，`crd_entries` 加 `held`、`held_detail`、`files_checked_at`）。
- `POST /api/coordinators/:id/messages` 加可选 `attachments: string[]`（上传的 ID），带了附件时 `text` 可以是空白；响应照旧 `{ rev, entry }`。
- `held`、`heldDetail` 放在 entry 现有的 `placement` 上，类型从 `null` 改成 `'attachments' | 'dropped' | null` 和对应的结构；不在 `user.message` 上另放一份。
- `attachments`（`user.message`）、`replyFiles` 和 `replyFilesChecked`（`worker.turn_end`）挂在 entry 的顶层，不进 `content`：内容写了不改，也不会被 64 KiB 的预览截掉。
- `CoordinatorArtifact` 的编号字段叫 `n`（显示 `A<n>`），和 Task、Decision、Flag、Question 一样。
- 明确送不过去时记的 `system.event` 是 `attachment_delivery_failed`，在 `@vibench/http` 和 Web 的 `systemWords` 里登记。
- 加了必填字段之后 Web 的 FakeServer、Storybook 的数据由后端这一步一起补上（`artifacts: []`、`materials: []`、`evidence: []` 之类），合入时 `pnpm typecheck` 是绿的。

**9b 的补洞（I4 第 3 条）**：收下附件时逐个核对暂存的行是这个人的（`ownerId`），别人的当成不存在（409 `attachments_invalid`）。Issue 的 `bindAttachments` 没有这道检查，不照抄。

**读 Artifact 和链接（I6 第 5、6 条）**：`record_decision`、`open_flag` 的 `links` 认 `A<n>`，存在性检查跟着加。`materials`、`evidence` 的纯计算放在包的 `reads.ts`，Server 只拼。`materials` 扫问题、影响、options 的名字和说明里的 `A<n>`，按词边界取，只留这个 Coordinator 里确实有的编号（「A4 纸」不算）。

**MCP 实测之后定的（`私有归档·2026-12-08-rl-att-mcp.md`）**：

- **等待上限维持 30 秒**（`artifactReadMs`），从调用到达时算起：排在同一会话前一个提交后面等的时间也算在内。claude 的 MCP 调用默认 60 秒超时，codex 300 秒，这一批不配超时、不改 Dispatcher。以后不要提到 45 秒以上；超过 60 秒必须同时给 claude 配 `timeout`。
- **会重发，是模型发起的**：超时或拒绝之后模型多半用同样的参数再调，请求 ID 每次不同。处理函数做最小的幂等：同一会话、同一回合、同一解析后的绝对路径、同一 sha256、同一标题已经有了，就返回原来的 `A<n>`，记一条 `worker.call`、不新建。不用请求 ID 去重。
- **`turn` 在 `prepare` 之前取**（`callToolAsync`）：打断之后 Server 照常读完、提交（`notifications/cancelled` 不处理），迟到的提交记在发起调用的那个回合。那个回合的 `worker.turn_end` 多半已经写了，它的 `artifacts` 里没有这一个：可以接受，左栏和 `artifacts` 部分照样列出。
- **等一等可能好的拒绝**（`timeout`、`unreachable`）写「最多再试一次，还不行就在回复里说明，不要排定时任务」，不写「过一会儿再交」：后者招来连续重试（每次占 30 秒）和 `ScheduleWakeup`。
- **Bun 的 idleTimeout 不用处理**：Server 的监听不是 `Bun.serve`，挂 130 秒的请求都不切。以后换成 `Bun.serve` 要重测。
- 每个会话的提交本来就一条一条处理（`inTurn`），一批 JSON-RPC 也按先后执行；两家对同一条回复里的两个调用本来就是串行发的。

### 给 Web 的接口（2026-12-08，rl-att-back 实现）

API 92。类型都在 `packages/http/src/coordinators.ts`，路由在 `kb/docs/server-api.md`「Coordinator 的文件（API 92）」。rl-att-upload、rl-att-ui 只用下面这些，不改接口。

**发送带附件的话**（rl-att-upload）：

- 先 `POST /api/attachments?name=…&width=…&height=…`（原始字节）拿上传 ID（`upl_…`），和 Issue 的一样，复用 `features/attachments/` 的 `use-attachment-draft`、`AttachmentStrip`。
- 再 `POST /api/coordinators/:id/messages`，正文 `CoordinatorMessageInput`：`{ text, attachments?: string[] }`。最多 20 个，同一个登录上传的，名字不重复；带附件时 `text` 可以是空白。不对整条 `409 attachments_invalid`（中文说明在 `error.message`），什么都没写、上传还在。成功 201 `{ rev, entry }`，`entry.placement.held` 是 `'attachments'`，`entry.attachments` 每个 `delivered: false`。
- 占位符：正文里写 `![[名字]]`，和 Issue 一样；没写的附件跟在话后面。

**Thread 上显示**（rl-att-ui）：

- `entry.placement.held`：`'attachments'` 还在往设备上放（它和后面的话都排着）；`'dropped'` 没放上去、不会发（不进「排着」那一区，`lib/coordinator-thread.ts` 已改）；`null` 正常。`heldDetail`：`{ kind: 'retrying', code, at, tries, file?, message? }` 或 `{ kind: 'attachments_failed', code, at, file?, message? }`。状态变了经 `coordinator.updated` 让页面重读。
- `user.message` 的 `entry.attachments`：`CoordinatorAttachment[]`（`fileId`、`name`、`mime`、`size`、`width`、`height`、`delivered`），按给的顺序；`content.attachments` 只是 ID，不用它。
- `system.event` 的 `attachment_delivery_failed`：`{ entry, code, file, message }`，`entry` 是没发出的那条话的 `seq`；`systemWords` 已登记。
- `worker.turn_end` 的 `content.artifacts?`：`{ id: 'A3', title, path }[]`，这一回合交的；顶层 `replyFiles?: CoordinatorReplyFile[]`（`n`、`path`、`name`、`artifact`）和 `replyFilesChecked?`（`false` 时还会多出来；`stableSeq` 停在它前面，缓存不用特殊处理）。
- `worker.call` 的 `submit_artifact`：`links` 里有 Worker 名和 `A<n>`；`BetweenRow` 已改成「交了 A3」，被拒的写「没交成 Artifact」。

**全貌**（`GET /api/coordinators/:id`，`CoordinatorDetailVNext`）：

- `artifacts: CoordinatorArtifact[]`，旧的在前，全部：`n`、`title`、`worker`、`sessionNumber`、`turn`、`turnEndEntry`、`entry`、`path`、`name`、`mime`、`size`、`fileId`、`createdAt`。Thread 上的 `A3` 按 `n` 对上。
- `questions[].materials: string[]`（Artifact ID）、`tasks[].evidence: string[]`。
- 新 Artifact、回复文件查完都只发粗粒度的 `coordinator.updated`，没有新的推送类型。

**读文件**：

- 附件和 Artifact：`GET /api/coordinators/:id/files/:fileId`，`?view=page|embed` 和 Issue 的 `files/:fileId` 一样（HTML 片段补外壳、内嵌预览），字节不变、可以长缓存。`mime` 用 entry 或 `artifacts` 里的。
- 回复里提到的文件：`GET /api/coordinators/:id/reply-files/:n`（现在的样子，不是快照；410 `file_gone`、503 `device_offline`、502 `file_unreadable`）和 `…/reply-files/:n/state`（`CoordinatorReplyFileState`：`live` 带 `size`、`modifiedAt`，或 `gone`、`offline`、`unreadable`），不带 `X-File-Changed`。
- 查看器要把 `FileViewer` 的地址从「`issueId` 加 `fileId`」改成一个文件来源（原文件、`view=page`、`state` 三个地址）；Coordinator 的文件没有 `state`（快照不会变），回复文件的 `state` 形状和 Issue 的 `FileState` 不同。`api` 客户端的方法（发送带附件、两种文件地址）由 Web 任务加，Server 这边不再动。
- 托管 Web：隧道放行全部 `/api/*`，新路由不用登记；查看器在托管里怎么读 HTML 照 Issue 的那一支（这一步没改托管代码）。

**共用文件归谁**：`packages/http/src/coordinators.ts`、`apps/server/**`、`packages/{coordinator,sessions,prompts}` 归后端（这次已提交）；`apps/web/src/lib/coordinator-thread.ts`、`features/coordinator/ThreadColumn.tsx` 的 `BetweenRow`、`storybook/coordinator/build.ts`、`project.ts` 的新字段默认值这次只做了最小改动，之后归 rl-att-ui；输入框和 `lib/api` 的上传归 rl-att-upload。

### 方案

**总的做法**：

- 会话包加两个读设备文件的函数（`foundation/03`：读设备上的文件属于会话包，在 Artifact 这一期和使用者一起做）。
- 工具表加一种「先在事务外准备、再在事务里写」的工具，`submit_artifact` 是唯一的一个。
- 快照的字节存进 `coordinator_files`，和 Artifact 的那一行、那条 `worker.call` 同一个事务提交。
- 回复里提到的文件在回合结束之后单独查，结果记在一张旁表上，不改 entry 的内容，也不推迟叫醒 Router。

**会话包：`statFile`、`readFile`**

- `statFile(deviceId, path)`：发 `fs.stat`，返回大小、修改时间，或者错误码。
- `readFile(deviceId, path, { maxBytes, deadlineMs })`：
  （这四步审阅 I1 改过，见「审阅之后的修订」。）
  1. 先 `fs.stat`（带 hash），超过 `maxBytes` 就不读，直接报 `too_large`。
  2. 按 4 MiB 一块用 `fs.readBytes` 读完；每块的修改时间和第一次 `stat` 的不同，就是 `changed`。
  3. 读完自己算 sha256，和 `stat` 的 hash 不一样也是 `changed`。`changed` 重读一次，还变就报 `changed`。
  4. 整个过程超过 `deadlineMs` 是 `timeout`。
- 两个函数都先问 `runner.online(deviceId)`，不在线就不发命令（和 9b 的 `deliverFiles` 一样）。不过「Claude 被暂停」那道门：读文件不碰会话。
- 两个函数都是异步的，不能在事务里调，不落库。`close()` 之后在路上的结果丢掉。
- 错误码：`path_not_found`、`not_a_file`、`too_large`、`changed`、`timeout`，以及等一等就好的那几种（`dispatcher_offline`、`dispatcher_disconnected`、`command_timeout`、`shutting_down`，归成 `unreachable`）。

**工具表：先准备、再写**

`ToolDef` 加一个可选的 `prepare(ctx, toolContext, args): Promise<P>`，处理函数的签名变成 `handler(tx, context, args, prepared)`。有 `prepare` 的工具这样走：

1. **事务外，先过便宜的检查**（哪些拒绝记 entry，审阅 B2 改过，见「审阅之后的修订」）：按 K25 认出调用者；校验参数；Coordinator 是 `open`；这个工具给这个调用者。任何一样不过，就照现有的做法记一条被拒绝的 `worker.call`。
2. **事务外，等 `prepare`**：`submit_artifact` 在这里把路径解析成绝对路径（相对的按 Worker 的目录），然后调 `sessions.readFile`。读不成就记一条被拒绝的 `worker.call`，返回写明原因和下一步（拒绝的文字在 `@vibench/prompts` 的 `workRefusalText` 里加）。
3. **一个事务里重查再写**：Coordinator 还是 `open`；调用者的会话还是这个 Worker 现在的会话（K25：换掉的旧会话的调用不算数）。都成立，才在同一个事务里做三件事：
   - 经 host 的 `files.put` 把字节写进 `coordinator_files`；
   - 写 `crd_artifacts` 的一行；
   - 记 `worker.call`（`links` 里有 `A<n>`）。
   重查不过就什么都不写，字节丢掉，返回写明原因。

包的 `mcp()` 改成异步，因为 `tools/call` 有时要等。别的工具照旧同步执行，只是包进一个 Promise。`callTool` 保持同步，给没有 `prepare` 的工具和测试用；对有 `prepare` 的工具调 `callTool` 直接报错。

一次交最多等 `artifactReadMs`（默认 30 秒，本稿定的），超过就拒绝，写明「设备上的文件读不回来，过一会儿再交」。这是「所有工具立刻返回」的唯一例外，D276 已经写明。

**`worker.turn_end` 上的 `artifacts`**

`turnRecord` 里和 `tasks` 用同一个查询：同一条会话、同一个 `turn`、`tool` 是 `submit_artifact` 的 `worker.call`。

- `content` 加 `artifacts: { id, title, path }[]`，`links` 加上这些 ID。
- 被打断的、出错的回合也带，它们照样是 `worker.turn_end`。
- 给 Router 的那一批里，Worker 回复后面附一行，列出这一回合交的 Artifact（文字在 `packages/prompts/src/coordinator/batch.ts`，逐字快照跟着改）。

**读 Artifact**

- `list` 加一类 `artifacts`：ID、标题、谁交的、多久之前，新的在前，最多 20 条，另给总数。
- `read` 认 `A<n>`：标题、谁交的、哪一回合（会话第几条、第几个回合，Thread 上那条 `worker.turn_end` 的 `#seq`）、原路径、类型、大小、交的时间。读不到内容；工具的说明里写明「要看内容，按原路径自己读，读到的是现在的样子」。
- `read_status` 现算的那一段：最近 5 条 Artifact（ID、标题、谁交的）。

**回复里提到的文件**

- **什么时候查**：每条正常结束的 `worker.turn_end` 写入之后，用微任务排（和「看一眼」同一个机制），在事务外处理：取路径、逐个 `statFile`、在一个新事务里写 `crd_reply_files`。不推迟叫醒 Router：这些路径本来就不送给 Router（D272）。
- **重启之后**：`recover()` 和 `tick` 把「是 `worker.turn_end`、`files_checked_at` 为空、不超过 24 小时」的接着查。查过就填 `files_checked_at`，查不了（设备够不着）的下次 `tick` 再试，过了 24 小时就放弃。
- **怎么取**（纯函数，放在 `packages/coordinator/src/files/mentions.ts`）：
  - 候选来自三处：行内代码 `` `…` ``、Markdown 链接的目标 `[x](…)`、正文里的空白分隔的片段。
  - 一个片段算像路径：以 `/`、`~/`、`./`、`../` 开头，或者含 `/` 并且最后一段有扩展名。
  - 去掉末尾的标点、成对的括号和引号、`:行号` 或 `:行号:列号`。
  - 含 `://` 的（URL）不算；含空白的不算（行内代码里的除外）。
  - 按 Worker 的目录解析成绝对路径，规范化，去重，一条回复最多 20 个（`mentionLimit`，本稿定的）。
- **记什么**：`statFile` 说是一个文件的才记。同一个 Coordinator 里，原路径相同、在这个回合结束之前交的 Artifact，记最新的那个的 ID，界面点了打开它。
- **怎么读**（审阅 B3 改为按编号读，见「审阅之后的修订」）：~~`GET /api/coordinators/:id/reply-file?entry=<seq>&path=<绝对路径>` 和 `…/reply-file/state?…`~~。
  - 只认 `crd_reply_files` 里登记过的（这一条 entry、这个路径），别的一律 404。理由：托管 Web 经中转也能调这条路由，它不能变成读这台 Mac 上任意文件的口子。
  - 读法照 `FileServer` 读设备上文件的那一半：`stat` 之后分块流出去，带 `X-File-Changed`；文件不在了、设备不在线，按 `state` 的几种取值回。

**存字节和读快照**

- host interface 加 `files.put(tx, { coordinatorId, name, bytes, sha256 }) => { id, mime }`（签名和定类型的做法审阅 I2 改过，见「审阅之后的修订」）。Server 按扩展名定类型（`FILE_TYPES`），9b 的附件走同一个函数。
- `GET /api/coordinators/:id/files/:fileId`（`http-and-push.md`「不做的事」里留着的那一条），附件和 Artifact 共用；`view=page|embed` 照 Issue 的做法。
- 把 `file-serving.ts` 里和 Issue 无关的部分（响应头、ETag、Range、页面片段加骨架、`embed`）拆成接收「一个有字节的文件」的函数。`FileServer` 和新路由都调它，不复制一份。Coordinator 的文件字节都在库里，所以没有「从设备上分块读」的那一支。
- dump 和 load：字节在同一个 SQLite 库里，导出就带着，导入之后照样打得开（`prd.md` 第 10 节第 23 条）。

**读模型**（接到第 11 期，`http-and-push.md`「各个部分」）：

- 新的部分 `artifacts`：每条 ID、标题、谁交的、会话第几条和第几个回合、`worker.turn_end` 的 `seq`（回合没结束是空）、交它的那条 `worker.call` 的 `seq`、原路径、文件名、类型、大小、`fileId`、交的时间。全部给，不分页：按 D289 是几天、几十条的量。
- `worker.turn_end` 的 entry 上，读的时候带回复里提到的文件 `replyFiles: { path, artifact }[]` 和是否查过。和 `placement` 一样，读的时候现取：entry 的内容写了就不改。
- `questions` 每条加 `materials`（Artifact 的 ID）：提问时记下的那条 `worker.turn_end` 的 `artifacts`，加上问题和 options 的文字里写到的 `A<n>`，去重。由 Server 算，界面不自己解析文字。
- `tasks` 每条加 `evidence`（Artifact 的 ID）：认可它的那条 entry 是一条 `worker.turn_end` 时，它的 `artifacts`。
- `changes.ts`：`crd_artifacts` 标 `artifacts` 和 Thread（那条 `worker.call`）；`crd_reply_files` 标 Thread（那条 `worker.turn_end`）。还没有精确推送时，走粗粒度的 `coordinator.updated`。
- 推送：Worker 的 session 里「交的那一刻」那一项，就是会话的 item 里那次 MCP 调用本身，现有的 `session.item.*` 会发它。界面按工具名和返回里的 `A<n>` 去 `artifacts` 里对上，不另加事件。

**Web**

- 查看器：把 `FileViewer`、`ArtifactEmbed` 和托管那一支从「`issueId` 加 `fileId`」改成接收一个文件来源，里面有原文件、内嵌预览、`state` 三个地址。Issue 的现有调用改成传 Issue 的来源，行为不变。查看器的位置和样子等画布。
- 托管 Web 的沙箱站点、隧道、service worker 下载，都要认新的两条路由。这属于托管专属的改动，要跑 `pnpm test:hosted --changed`。
- 四处显示和 `done` 的 Task 卡片上的证据，都直接读上面的 `artifacts`、`materials`、`evidence`、`replyFiles`。

### 数据变动

包的表（迁移由 Server 生成，写都经 `src/store.ts`）：

| 表 | 主键里其余的列 | 别的列 |
|---|---|---|
| `crd_artifacts` | `n` | `worker`（名字）；`session_id`、`turn`；`entry`（那条 `worker.call` 的 `seq`）；`title`；`path`（设备上的绝对路径）；`name`、`mime`、`size`、`sha256`；`file_id`（`cfl_…`）；`created_at` |
| `crd_reply_files` | `entry`、`path` | `artifact`（`n`，可以空） |

已有的表加列：`crd_entries.files_checked_at`，只对 `worker.turn_end` 有意义。

Server：沿用 9b 的 `coordinator_files`。如果这一期在 9b 之前合入，就由这一期建表，9b 直接用。

`packages/http`：`coordinators.ts` 加 `CoordinatorArtifact`、`worker.turn_end` 内容里的 `artifacts`、entry 上的 `replyFiles`、`questions` 的 `materials`、`tasks` 的 `evidence`；新路由的类型；加 `API_VERSION`。

### 逻辑变动

| 位置 | 内容 |
|---|---|
| `packages/sessions` | `statFile`、`readFile`；SessionRunner 加 `statPath`、`readBytes` 两个方法；Server 的 `runnerOf` 实现它们 |
| `packages/coordinator/src/tools/table.ts`、`mcp.ts` | `prepare`；`mcp()` 改成异步；重查 |
| `packages/coordinator/src/tools/work-tools.ts` | `submit_artifact` |
| `packages/coordinator/src/tools/router-tools.ts`（和 Worker 共用的读工具） | `list` 的 `artifacts`、`read` 认 `A<n>`、`read_status` 的最近几条 |
| `packages/coordinator/src/workers/events.ts` | `turnRecord` 的 `artifacts`；排上查回复里提到的文件 |
| `packages/coordinator/src/files/` | `mentions.ts`（取路径的纯函数）、`reply-files.ts`（查和写）、`artifacts.ts`（读） |
| `packages/coordinator/src/host.ts` | `files.put`；选项 `artifactMaxBytes`（默认 16 MiB，和附件单个的上限一样）、`artifactReadMs`、`mentionLimit` |
| `packages/prompts/src/coordinator/` | `submit_artifact` 的说明和返回；拒绝的几种文字；Worker 和 Router 的那几句；batch 里那一行。逐字快照跟着改 |
| `apps/server` | `files.put`；`coordinator_files`（若 9b 还没建）；两条路由；`file-serving.ts` 拆出共用的函数；`api-contract.ts` |
| `apps/web` | 查看器的文件来源；托管的那一支；四处显示 |

### 实施步骤

每步先写测试。

- [x] 会话包：`statFile`、`readFile`（分块、变了重读一次、上限、超时、不在线不发命令、`close()`）
- [x] 取路径的纯函数：例子加 property test（固定的种子）
- [x] 工具表的 `prepare`、`mcp()` 改成异步、重查；`submit_artifact` 和它的每种拒绝；字节和行在同一个事务里，回滚了都没有
- [x] `turnRecord` 的 `artifacts`；batch 里那一行；逐字快照
- [x] `list`、`read`、`read_status`
- [x] 回复里提到的文件：排队、`recover()` 和 `tick` 补查、24 小时放弃、对上 Artifact
- [x] `packages/http` 的类型，单独提交
- [x] Server：`files.put`、两条路由、`file-serving.ts` 拆分（Issue 文件的测试不改也要过）、读模型的四样、`api-contract.ts`、`API_VERSION`、记指纹
- [x] Web：查看器的文件来源（Issue 现有的故事不变）、托管那一支、四处显示、核心页面的故事（照 [artifacts-ui.md](artifacts-ui.md)，rl-att-web，2026-12-08；成套的真实走查交给验证任务）
- [x] 验收标准 1 到 6，用 `pnpm stack` 和浏览器
- [x] 文档：`kb/docs/agent-messages.md`、`kb/docs/server-api.md`、`kb/docs/glossary.md`；`foundation/08-thread.md`「回复里提到的文件」里「记在 `worker.turn_end` 上」改写成本稿的旁表（见「风险与待定」）

### 测试与验证

| 规则 | 测试 |
|---|---|
| `readFile`：一块以内、跨三块、恰好 4 MiB 的整数倍、空文件；超过上限的没发 `fs.readBytes`；读的途中修改时间变了重读一次、还变就报 `changed`；hash 对不上；不在线一条命令都没发；超时 | 会话包，假 SessionRunner |
| 取路径：给定的例子（行内代码、链接、`:行号`、末尾标点、URL、`~/`、相对路径）；property test：任意文字取出来的都是规范化的绝对路径、不含 `://`、不超过上限、同一段文字结果一样 | 纯函数 |
| `submit_artifact` 成功：返回 `A<n>`；`coordinator_files`、`crd_artifacts`、`worker.call` 三样都有，而且在同一个事务里，事务回滚了三样都没有 | 「脚本」，假的 host 的 `files.put` |
| 拒绝：不存在、是目录、太大、变了、设备够不着、超时，各一条被拒绝的 `worker.call`、没有 Artifact，文字带下一步 | 「脚本」，假 SessionRunner 报对应的错误 |
| 读的途中 Coordinator end 了、调用者的会话被换掉：什么都没写 | 「接缝」，扣住 `fs.readBytes` 再放行 |
| 同一回合交两个、一个被拒绝：`worker.turn_end` 的 `artifacts` 只有成功的两个，顺序按交的先后；batch 里那一行逐字对得上 | 「接缝」 |
| 回复里提到三个路径，一个是文件、一个是目录、一个不存在：只记了一个；其中一个路径之前交过 Artifact：`artifact` 指向最新的那个；查之前 Server 重启：重启之后查了，而且只记了一次 | 「接缝」，假 SessionRunner 的 `fs.stat` |
| `materials`：提问时那个回合交的，加上文字里写到的，去重；`evidence`：认可的 entry 是 `user.message` 时为空 | Server |
| 两条路由：别的 Coordinator 的 `fileId` 是 404；`reply-file` 没登记的路径是 404；Range、ETag、`view=page` 和 Issue 的一样；Issue 文件的现有测试全过 | Server |
| 查看器：Issue 的故事不变；Coordinator 来源的 HTML、Markdown、图片、显示不了的各一条 | Storybook；托管的那一支跑 `pnpm test:hosted --changed` |

真实的走查用 `pnpm stack`、Sonnet，项目克隆进 stack 的目录，按 `kb/docs/verification-steps.md` 记。这一期改了 Server 的接口、Web 的查看器和托管 Web 的沙箱。收尾在根目录跑 `pnpm test --changed`、`pnpm typecheck` 和 `pnpm test:hosted --changed`。

### 风险与待定

- **2026-12-07 已定（rl-p5-talk）**：下面 1–6 条照本稿做。用户看得见的第 2、3、4 条由用户确认；第 1、5、6 条是技术取舍，交给独立审阅挑，没有反对就照做，不用再问用户。另外两条：
  - **D300 并进这一批**（用户确认）：advisor 写进 `<VIBENCH_HOME>/coordinators/<ID>/plans/` 的 plan 用 `submit_artifact` 交上来。advisor 是 Worker 的一种，本来就有这个工具，改的只是 advisor 提示词里「在回复里给路径」那一句（`packages/prompts`，逐字快照跟着改）。
  - **`materials` 这一批照做**：Question（含成组提问）已经实现，提问时记着最近的 Worker 回复定位，下面「和 Question 的先后」那条不再成立。
- **本稿定的，需要 review 或用户确认**（已按上一条定）：
  1. **回复里提到的文件记在旁表 `crd_reply_files`**，不写进 `worker.turn_end` 的内容。理由：entry 写了不改（`foundation/08`）；查文件是异步的，等它查完会推迟叫醒 Router；而这些路径本来就不送给 Router。代价是 `foundation/08` 那一句「记在 `worker.turn_end` 上」要改成「记在它旁边」。被否决的另一种做法是「点的时候才查」：最省事，但会把不存在的路径也画成链接，违背 D272 选的「在设备上确实是文件的」。
  2. **单个上限 16 MiB**，和附件一样；一个 Coordinator 的总量不设上限（D289：几天、几十条的量）。第 15 期按实测再调，记回 `prd.md` 第 12 节。
  3. **`submit_artifact` 最多等 30 秒**。在网络正常的本机上，16 MiB 是四块，远用不了这么久。claude 的 MCP 调用自己的超时比这个长，但没有实测（见下）。
  4. **`reply-file` 只认登记过的路径**，不开一个「读设备上任意文件」的口子。
  5. **读 Artifact 用现有的 `list` 和 `read`**，不加新工具。
  6. **`materials`、`evidence` 由 Server 算**，界面不自己解析文字。
- **没有实测的**：
  - claude 和 codex 对一个要等几秒的 MCP 调用会不会超时、会不会重发。第一步先用 `kb/plans/coordinator/spikes/` 的办法各测一次。
  - Worker 会不会漏交、会不会把改过的源码也交上来。
  - 取路径的规则在真实的回复上准不准（`prd.md` 第 12 节）。
- **托管 Web**：沙箱站点和隧道要放行两条新路由，属于安全上敏感的改动（`hosted-files.tsx` 写着安全 review 11），review 时专门看一遍。
- **和 9b 的先后**：两期共用 `coordinator_files`、`files.put`、`/files/:fileId` 和查看器。哪期先合，就由哪期建，另一期直接用。cb-ui-phasing 建议并成一期做。
- **和 Question 的先后**（2026-12-07：Question 已合入，这条不再成立，留作出处）：`materials` 依赖 Question 在提问时记下那条 `worker.turn_end`（`foundation/08`，属于 Question 那一期）。如果这一期先于 Question 合入，`materials` 这一项留到 Question 那一期再加。
- **画布**：查看器、标签、答题卡的材料、左栏第五节都没画（`ui/README.md`「还没画的」）。2026-12-07 起不等画布：界面交给 Fable 定（见开头），画布事后照实补。
