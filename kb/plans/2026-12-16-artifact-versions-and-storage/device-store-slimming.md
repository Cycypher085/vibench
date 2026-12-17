---
created: 2026-12-16
tags:
  - storage
  - device
  - sessions
---

# 第 4 期：设备会话库瘦身

总规划见 [index.md](index.md)。没有界面变化。

## PRD

### 背景

设备会话库 `sessions.sqlite` 保存每条会话的原始事件，用来排查问题。它 5 天从 1.4 MB 涨到 995 MB（2026-12-16 23:45）。原始事件有 717 MB，其中带图片的 Claude 消息占 353 MB（同一张图存了两遍），Codex 反复保存的累计 diff 占 75 MB。

每次设备会话库迁移，还会在旁边自动留一份完整备份，从不删除。live 上有 4 份，最近一份 982 MB，其余 3 份共约 4 MB。

### 目标

设备会话库不再快速变大，已经占用的空间也收回来。会话、时间线和页面显示不变。

### 功能与交互

- 原始事件里的图片只留类型和大小，不留原图。
- Codex 的累计 diff 每个回合只留最后一份。
- 会话结束 7 天后清掉它的原始事件（原来是 30 天）。没结束的会话不清。
- 以前存下的也照此处理，并把空出的空间还给磁盘。文件在旧数据处理完之后的下一次 Dispatcher 重启时才变小，发布当时看不到。
- 迁移前自动留的备份只留最近一份（Q138）。新的迁移成功之后，更早的自动删掉。代价是只能回退到最近一次迁移之前。
- 用命令行排查时，看到的是图片的说明；超过 7 天的会话只有整理后的时间线，命令写明原因。`pnpm coordinator:inspect` 的 Claude 费用也来自原始事件，超过 7 天的会话写明读不到费用的原因。
- 子设备上也生效，但要等子设备的 Dispatcher 升级，见「风险与待定」。

### 不做的事

- 不动时间线（设备上的和 Server 里的副本）。
- 不动 Agent 自己的会话记录。Claude 的记录里还有原图，由 Claude Code 在 30 天后清理。
- 保留期限不做成设置。
- Antigravity 的事件原样存。现有 354 条共 1.9 MB，最大一条 81 KB，没有见到原图。开工时再查一次，有大图就一并处理，并在回报里写明。
- 不清理别的备份：坏库改名留下的 `.corrupt-*`、手工改名的文件（如 `.b13-before-rollback…`）、`backups/` 和 Server 数据库的备份。

### 验收标准

1. 新会话里读图、截图之后，原始事件里没有原图，时间线和升级前一样。
2. 同一回合的累计 diff 只剩最后一份。
3. 会话结束不到 7 天的原始事件还在，超过 7 天的清掉；没结束的不动。
4. 升级后，以前的图片和多余的 diff 也处理掉；处理完再重启一次 Dispatcher，文件变小。按 12-16 的数据，原始事件约少 60%。
5. 升级前开始的会话能继续、能恢复。
6. 处理期间会话照常工作；中途重启能接着做。
7. 磁盘空间不够时不整理，照常启动，日志写明需要多少、还剩多少。
8. 设备库正常打开之后，迁移备份只剩最近一份。打开或迁移失败时，一份都不删。

## Tech Design

### 方案

事件先照常解析成时间线，只在写入 `as_events` 的那一份里去掉图片和旧 diff。旧数据分批改写，做完后在 Dispatcher 下次启动、会话恢复之前整理一次文件。

**发布后的顺序**

1. 发布，Dispatcher 重启。较早的迁移备份这时删掉（live 上约 4 MB）。旧数据还没改写，文件不变。
2. 后台分批改写，做完记一行日志。
3. Dispatcher 再重启一次，文件变小。不为这一步专门中断会话：下一次发布（后台任务详情）本来就要重启。要提前收回空间，先问用户。那次发布带一条设备库迁移，会留一份新的、小得多的备份，成功后删掉 982 MB 的那份。
4. 用存储页面核对前后的占用。

### 数据变动

- 图片的 base64 换成一个说明对象：类型和原来的字节数。`message` 和 `tool_use_result` 两处都换。
- 原始事件的保留期改为 7 天，单独一个常量。
- `as_applied`（命令去重）和已分离会话的清理仍是 30 天。它们现在和原始事件共用 `DEVICE_RETENTION_MS`，要拆开。
- 表结构不变。旧数据处理到哪里，记在 `as_meta`。

### 接口变动

没有。协议和 HTTP 都不变。Server 收到的是时间线和业务通知，不含原始事件，所以不用加 `PROTOCOL_VERSION`。

### 风险与待定

- 删掉的原图在设备库里回不来。用户已同意（Q119）。
- 更早的迁移备份删掉后，不能再退回那些时点。用户已同意（Q138）。`vibench rollback` 之后还原设备库用的是最近一份，不受影响。
- 整理文件最多要多占两份文件大小的磁盘空间（临时文件和 `-wal` 各一份），期间库不能写，所以只在启动时、恢复会话之前做。先看剩余空间，不到文件大小的两倍就跳过，记日志，照常启动。
- **子设备**：协议不变，node 不会自己升级。要么发布后在 node 上重新安装一次，要么等后台任务详情升级协议时一起带上，发布时由用户选。Orbit 是独立主机，单独升级。
- 按字段名查过会话包、Dispatcher 和 Server，没有代码再读这些图片和累计 diff。实现时再确认一遍读 `as_events` 的几处：`requests.ts`、`compaction.ts`、`tasks.ts`，以及 `apps/server/src/cli` 的 `session-inspect.ts` 和 `coordinator-inspect.ts`。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- 写入在 `packages/sessions/src/ingest.ts`，存的是完整事件。
- 清理在 `packages/sessions/src/device/sync.ts` 的 `cleanUp`，每 24 小时一次。
- 设备库从不整理文件，删掉的空间只会被新数据重复使用（`apps/dispatcher/src/session-store.ts`）。Server 的库有现成的做法：`apps/server/src/db/client.ts` 的 `vacuumIfMostlyFree`，空闲超过四分之一时在启动时整理。但它不先看磁盘空间，失败了才记日志，不能照抄。
- 迁移备份由 `session-store.ts` 的 `backUp` 在迁移之前写，文件名是 `sessions.sqlite.bak-<UTC>-before-<迁移名>`，注释和文档都写着从不删除。
- `session-inspect.ts` 的 `cleanedOf` 用 `DEVICE_RETENTION_MS` 判断，文案写死「超过 30 天」；`coordinator-inspect.ts` 的 `deviceCost` 读原始事件算费用，也靠它给原因。

### 逻辑变动

**L1 · 瘦身**

| 文件 | 改动 |
|---|---|
| `packages/sessions/src/stored-event.ts`（新） | 纯函数：事件 → 存下来的样子。Claude 的图片和 Codex 的 diff 各按自己的格式处理 |
| `packages/sessions/src/ingest.ts` | 写入时用它。来了新的累计 diff，删掉同一回合的上一份 |
| `packages/sessions/src/device/sync.ts` | 拆开保留期；分批处理旧数据，每次只做一小批 |
| `apps/dispatcher/src/session-store.ts` | 启动时空闲超过四分之一就整理，先用 `statfsSync` 看剩余空间。整理失败不影响启动 |
| 同上 | 库成功打开（迁移、触发器检查都过了）之后、整理之前，删掉较早的迁移备份。只认 `backUp` 自己写的文件名，按名字里的时间排，不看修改时间；只看自己的 `state_dir`。删掉哪些、多大记一行日志，删不掉也只记日志 |
| `apps/server/src/cli/session-inspect.ts` | 显示图片说明；`cleanedOf` 改用原始事件的保留期和对应文案 |
| `apps/server/src/cli/coordinator-inspect.ts` | 超过 7 天的会话写明费用读不到的原因，合计标明不含它们 |
| `kb/docs` | `deployment.md`「设备库」里写自动备份不删除的地方，以及「设备库迁移后的整批回滚」，写明只能退回最近一次迁移之前；`apps/dispatcher/RELIABILITY.md`；`dispatcher-internals.md`、`server-cli.md`、`glossary.md`，以及 `kb/plans/2026-12-07-runtime-layering/sessions-on-device.md` 里写 30 天的地方 |

### 实施步骤

- [ ] 纯函数和测试
- [ ] 写入时瘦身，拆开保留期
- [ ] 分批处理旧数据
- [ ] 迁移备份只留最近一份
- [ ] 启动时整理
- [ ] 在 live 设备库的拷贝上演练，记录改写用时、整理用时和处理前后的大小
- [ ] 在 `kb/next-up.md` 记一条：下一次 Dispatcher 重启后核对文件变小

### 测试与验证

- 纯函数写 property test：没有图片的事件原样不变；有图片的，除图片外其余字段不变；处理两次和一次结果相同。
- 对照测试：同一串事件在瘦身前后得到的时间线完全相同，Claude 和 Codex 都测。
- 假时钟测 7 天和 30 天两条界线。分批处理中途重开库，能接着做完。
- 在 live 设备库的拷贝上演练，用 `VACUUM INTO` 取拷贝，不碰原库。核对会话数、时间线条数不变。
- 迁移备份：放几份不同时间的备份，加上 `.corrupt-*`、手工改名和名字相近的文件，打开后只少了较早的备份。迁移失败、触发器缺失时一份不少；文件删不掉时照常启动。都用临时目录。
- 剩余空间不够时跳过整理，用可以替换的取值函数测，不真的占满磁盘。
- 命令行：结束不到 7 天和超过 7 天的会话，两个 inspect 命令的输出各有用例。
- **副本和故障测试（R14.1）**：`packages/sessions` 的 `replica-triggers`、`device-store`、`proxy-parity`、`proxy-faults-links`、`proxy-faults-rollback`、`device-sync`，`apps/server` 的 `sessions-items-parity`、`sessions-recovery-parity`、`agent-sessions`。改了设备侧同步，再用 `VIBENCH_PROXY_SEEDS=60` 把故障测试跑一次深的。这几组依次跑，不并行。
- **实机**：`pnpm stack` 加真实的 Claude（Sonnet），走 `kb/docs/verification-steps.md`「Coordinator 的会话」的 C0、C2a、C2b、W2。另外加两步：让 Worker 读一张图，核对设备库里没有原图、时间线照旧；用升级前的版本开一条会话，换成新版后恢复它。
- 收尾跑 `pnpm test --changed` 和 `pnpm typecheck`。发布后按「发布后的顺序」核对占用。
