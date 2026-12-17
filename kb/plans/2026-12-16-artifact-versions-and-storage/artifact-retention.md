---
created: 2026-12-16
tags:
  - coordinator
  - artifact
  - storage
---

# 第 2 期：Artifact 到期清理

总规划见 [index.md](index.md)。依赖[第 1 期](artifact-versions.md)的表和接口。

## PRD

### 背景

用户 2026-12-16 定（Q121）：Artifact 设期限，「2个月，可以通过 env 改」。现在 Artifact 永久保留，Coordinator 结束后也不删。

### 用户已定

| 问题 | 决定 | 影响 |
|---|---|---|
| Q121 期限 | 2 个月，可以通过 env 改 | 按 60 天算 |
| Q122 从什么时候开始算 | Coordinator 结束时 | 进行中的一个都不清。一直不结束的 Coordinator 也就一直不清 |
| Q123 清哪些版本 | 全部，包括最新版 | 到期后空间全部收回 |
| Q124 清掉后怎么显示 | 只清内容 | 编号、标题、Worker、时间和原路径留着，旧消息里的编号不会失效 |

### 功能与交互

- Coordinator 结束满 60 天，它的所有 Artifact 内容被清掉。「2 个月」按 60 天算。
- 重新打开 Coordinator，就停止计时；再次结束时重新算。已经清掉的内容回不来。
- 编号、标题、提交的 Worker、时间、原路径和大小都留着。编号不会被重新使用。
- 清理后重新打开 Coordinator，再交同一个文件，就是下一版。旧版显示已清理，新版正常。
- 期限可以改，改成 0 就不清理。改了以后重启 Server 生效。改短时，已经超过新期限的会在下一次清理时清掉。

**已清理的样子**（[原型](mockups/artifact-versions.html)的「内容已清理」和「清理后又交新版」）

- **左栏**：一个 Coordinator 的内容是一起清的，所以全部清掉时，只在 Artifacts 小标题下写一行「内容都已清理，只留下编号和记录」，各条的标题变灰，不逐条写。重新打开后又交了新文件，才在最新版已清理的每一条后面写「内容已清理」。两种情况都照样能点开。旧版清没清理，在查看器的版本列表里写。
- **查看器**：原来显示内容的地方写三段，不显示成出错：
  - 「内容已在2月14日清理」。日期和页面别处的写法一样，今天、昨天照写，不是今年的带年份。
  - 「这个 Coordinator 结束后超过了保留期限，内容自动清理，编号和记录还在。」不写天数：期限可以改，页面不知道清理时用的是几天。
  - 「交的时候，原文件在」和原路径。手机的头部不显示路径，所以写在这里。
- 查看器的头部照常写标题、编号、Worker 和时间，大小写成「交的时候 8 KB」。没有「下载」和「新标签页打开」，也不写「显示的是交的时候存下的内容」。
- 版本照常能切换。旧版清理了、新版还在时，照常提示「这是旧版」和「看最新版」。最新版也清理了，就不提示，点过去也没有内容可看。
- 文件标签和文字里的编号不标「已清理」，点开就有说明。

### 不做的事

- 不清用户发给 Coordinator 的附件（现在 8 MB），也不清 Issue 的附件和产物（63 MB）。用户说的是 Artifact。
- 不在网页上提供设置。
- 不删 Worker 机器上的原文件。

### 验收标准

1. 结束满 60 天的 Coordinator，Artifact 内容清掉，记录和编号都在；结束 59 天的不动。
2. 进行中的、重新打开的 Coordinator 不动。
3. 用户的附件和 Issue 的文件不受影响。
4. 设成 0 时不清理；设成别的天数时按新天数。
5. 打开已清理的 Artifact，看到说明，不是报错。托管 Web 上也一样。
6. 已清理 → 重新打开 → 同一路径再交：新版有内容，旧版仍是已清理；再次结束满 60 天，新版也清掉，旧版的清理日期不变。
7. 安装版用 `vibench config set server.artifact_retention_days` 改了期限，重启后 Server 用的是新值。

## Tech Design

### 方案

Server 启动后和之后每 24 小时检查一次。到期的 Coordinator，在一个事务里删掉 `coordinator_files` 中属于它的 Artifact 的行，并给 `crd_artifacts` 写 `cleared_at`。规则只看数据库里的时间，重启或漏跑都不影响结果。

### 数据变动

- 不加迁移，`cleared_at` 在第 1 期已加。
- 新配置 `VIBENCH_ARTIFACT_RETENTION_DAYS`，默认 60，0 为不清理。
- 安装版由 `config.toml` 生成 Server 的环境变量，所以加键 `server.artifact_retention_days`，用 `vibench config set server.artifact_retention_days <天数>` 改。

### 接口变动

没有新接口。第 1 期已加 `clearedAt` 和 410 `artifact_cleared`，这一期开始会出现真实的值。

### 风险与待定

- 删除不可逆，用户已同意（Q122–Q124）。升级前的数据库备份里还有，留最近 5 份。
- 删掉后数据库文件不会马上变小，空出的部分先给新数据用；空闲超过四分之一时，Server 启动会整理一次（现有行为）。
- 首次真正清理在 2027-02-07 之后，发布时看不到效果，靠测试和库的拷贝验证。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- 结束时写 `crd_coordinators.ended_at`，重新打开时清空（`packages/coordinator/src/commands.ts`）。
- 内容的读写在 `apps/server/src/domain/coordinator-files.ts`，Artifact 和用户的附件同在 `coordinator_files`，只能靠 `crd_artifacts.file_id` 区分。
- 现成的定期清理写法：`domain/monitor.ts` 的 `startPurgeTicks`。
- 配置的写法照 `VIBENCH_IDLE_TIMEOUT_MINUTES`：`apps/server/src/config.ts`、`apps/server/.env.example`、`apps/cli/src/admin/config.ts`（键的定义、读取、生成环境变量、变量名对照，共四处）。

### 逻辑变动

**V3 · 到期清理**

| 文件 | 改动 |
|---|---|
| `packages/coordinator` | 给 host 一个函数：标记某个 Coordinator 里还没清理的 Artifact，并返回对应的文件 ID |
| `apps/server/src/domain/coordinator-files.ts` | 找到期的 Coordinator，删内容，记一行日志（几个 Coordinator、几个文件、多少字节） |
| `apps/server/src/runtime.ts` | 启动后和每 24 小时跑一次 |
| `apps/server/src/config.ts`、`apps/server/.env.example`、`apps/cli/src/admin/config.ts` | 新配置 |
| `kb/docs/server-api.md`、`kb/docs/deployment.md` | 规则和怎么改期限 |

网页上的「已清理」由 V2 按上面「已清理的样子」做，只用已有的 `clearedAt`、`path` 和 `size`。V3 不改 `apps/web`。

### 实施步骤

- [ ] 用假时钟写到期规则的测试，看到它失败
- [ ] 清理、定时和配置
- [ ] 在 live 库的拷贝上，把时间设到 2027-03 跑一次，核对清掉的和留下的

### 测试与验证

- 假时钟覆盖验收 1、2、4、6：59 天、60 天、重新打开、再次结束、0、改短。
- 同一个 Coordinator 里既有 Artifact 又有用户附件，清理后附件仍能打开（验收 3）。
- 连续跑两次，第二次什么都不做。
- 配置从 `config.toml` 的键到 Server 的环境变量，再到 Server 读到的天数，有测试（验收 7）。
- 只在库的拷贝上演练，不碰 live 的库。收尾跑 `pnpm test --changed` 和 `pnpm typecheck`。
