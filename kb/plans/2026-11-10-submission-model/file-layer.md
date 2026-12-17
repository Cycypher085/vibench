---
created: 2026-11-10
tags:
  - refactor
  - files
  - schema
  - migration
  - server
---

# 文件单独成层：产物、证据、附件的字节都存在同一张文件表里

总 plan：[把 Agent 交上来的东西统一成「提交」，文件单独成一层](index.md)。这是 A 期，没有前置。用词见总 plan「各期共用的概念」。

## PRD

### 背景

现在一个文件只能作为「某个 item 的某一版」存在：字节、大小、所在设备都挂在版本上。证据并没有版本的概念，为了能存文件，每个证据文件都要先造一个 item 和一个第 1 版。B 期要让证据直接属于一条提交，前提是文件能脱离 item 的版本单独存在。

### 目标

文件有自己的身份。item 的版本指向一个文件，B 期的提交也能直接指向文件。这一期做完，用户和 Agent 看到的一切都和之前一样。

### 功能与交互

没有用户可见的变化。下面这些行为必须保持不变：

- 产物、验收和 Code Review 的报告与证据、Issue 描述里的附件，都能照常查看和下载，地址不变。
- 不超过 1 MiB 的文件看到的是交上来那一刻的内容；更大的文件从它所在的设备读，设备离线、文件被改过、文件不在了时的提示不变。
- Agent 在会话里用命令行读产物、验收和 Code Review 的文件，文件照常送到它所在的设备上。
- 草稿里删掉附件、删除会话、重跑独立验收时，对应的文件一起删掉，别的文件不受影响。
- 升级时已有的每个文件都保留，内容、大小、所属的版本都不变。

### 不做的事

- 不改接口、页面、命令行和 Dispatcher 协议。
- 证据在这一期仍是 item，B 期才拿出来。
- 不去重：内容相同的两个文件仍各存一份。
- 保存 Issue 之前暂存附件的那张表不动。

### 验收标准

- [x] 升级后，升级前的每个产物、证据、报告、附件都能打开，内容和升级前一致。
- [x] 升级后新交的产物和证据、新加的附件能查看和下载。
- [x] 大文件从设备读取，以及离线、已改、不在三种情况的表现不变。（主设备上实机验证；Orbit 离线，子设备读取未测，见 `kb/next-up.md`「Orbit 下次在线时」）
- [x] 删除会话、重跑独立验收、草稿删附件之后，库里不留没人指向的文件。
- [x] Web 和命令行不用改动，全部现有测试通过。

## Tech Design

### 现状

- **表**（`apps/server/src/db/schema.ts`）：`issue_item_files` 的主键就是 `versionId`，一行文件只能属于一个 item 版本。文件的名字在 `issue_items.name`，在设备上的路径在 `issue_item_versions.filePath`，字节、大小、sha256、`deviceId`、`modifiedAt`、`width`、`height` 在 `issue_item_files`。文本文件的文字另存一份在 `issue_item_versions.content`。
- **写入**有两处：
  - `domain/issue-items.ts` 的 `addFileVersion`（`addArtifactVersion`、`addEvidenceVersion` 都走它），由 `domain/reports.ts` 的 `applyArtifacts`、`applySubmission` 调用。
  - `domain/attachments.ts` 的 `bindAttachments`，保存 Issue 时把暂存的附件变成 item、第 1 版和文件。
- **读取**：
  - `issue-items.ts` 的 `getVersionFile`（给 `domain/artifact-files.ts` 的 `ArtifactFiles.state` / `serve`）和 `versionViews`（版本视图里的 `file`）。
  - `domain/acceptance.ts` 的 `artifactRefs`（批次里的文件引用，`path` 取自 `filePath`）。
  - `domain/reports.ts` 的 `applyArtifacts`（按最新一版的 sha256 判断产物有没有变）。
  - `domain/agent-api.ts` 的 `agentFile`。
  - `domain/attachments.ts` 的 `attachmentRows`，`domain/attachment-delivery.ts` 的 `deliver`（把文件送到 Agent 所在设备，大文件只核对原路径）。
- **删除**：`domain/sessions/removal.ts` 按版本删文件；`cli/acceptance-remove.ts` 用原始 SQL 查、删 `issue_item_files`；`domain/attachments.ts` 的 `deleteAttachments`。`domain/removal-references.ts` 的 `removalTables` 和两张策略表里登记了 `issue_item_files.versionId->issue_item_versions.id`，`test/session-removal.test.ts`、`test/acceptance-remove.test.ts` 的外键盘点会核对。
- `attachments.ts` 的 `attachmentBytes` 没有调用方。

### 方案

新建 `files` 表，文件有自己的 id；`issue_item_versions` 加 `fileId` 指向它；删掉 `issue_item_files`。接口输出的形状不变，所以 Web、命令行、协议都不用动。

关键决定：

- **文件带上名字、路径和所属 Issue。** B 期的证据没有 item 和版本，名字和路径只能放在文件上；`issueId` 让「这个文件属于哪个 Issue」不必绕回 item 去查，下载鉴权和清理都用它。产物的名字同时还在 `issue_items.name`，那是产物的身份；文件上的是交上来时的名字，两者写入时相同。
- **有文件的版本，路径只存在文件上。** 迁移把这些版本的 `filePath` 抄到 `files.path` 后置空，`filePath` 之后只表示 plan 的存放位置。接口里版本的 `filePath` 由视图用 `filePath ?? file.path` 补上，输出不变。被否决的做法：两边都留。那样读文件的代码有两个来源可选，B 期还要再清一次。
- **`content` 这一期不动。** Web 现在按版本读报告正文，B 期改成按文件读之后再清。
- **清理用「没人指向就删」一条规则。** 新增 `deleteUnreferencedFiles(tx, issueId)`：删掉这个 Issue 下没有任何版本指向的文件。删会话、重跑独立验收、草稿删附件都在删完版本后调它，不再各自算要删哪些文件。B 期把「提交指向的文件」加进同一条规则。
- **不去重**，不按 sha256 合并文件：两处引用同一个文件会让「谁能删它」变复杂，这次不值得。
- **新文件的 id 是 `fil_` 加 ULID**；迁移出来的文件 id 用 `'fil_' || substr(版本 id, 5)`，这样不需要临时列就能把版本对回文件。

### 数据变动

`schema.ts`：

```ts
export const files = sqliteTable('files', {
  id: text().primaryKey(),                       // fil_…
  issueId: text().notNull().references(() => issues.id),
  name: text().notNull(),                        // 交上来时的名字
  mime: text().notNull(),
  size: integer().notNull(),
  sha256: text().notNull(),
  bytes: blob({ mode: 'buffer' }),               // 不超过 1 MiB 才存
  deviceId: text(),
  path: text(),                                  // 在设备上的绝对路径；附件为 null
  modifiedAt: text(),
  width: integer(),
  height: integer(),
  createdAt: text().notNull(),
}, (t) => [index('files_issue').on(t.issueId)]);
```

- `issue_item_versions` 加 `fileId: text().references(() => files.id)`，加唯一索引 `issue_item_versions_file`（`WHERE fileId IS NOT NULL`）。
- 删除 `issueItemFiles`。`IdPrefix`（`src/ids.ts`）加 `fil`。

迁移 `<时间>_file_layer`，在 drizzle-kit 生成的语句基础上手写搬数据的部分（库里列名是驼峰）：

```sql
INSERT INTO files (id, issueId, name, mime, size, sha256, bytes, deviceId, path, modifiedAt, width, height, createdAt)
SELECT 'fil_' || substr(v.id, 5), i.issueId, coalesce(i.name, ''), f.mime, f.size, f.sha256, f.bytes,
       f.deviceId, v.filePath, f.modifiedAt, f.width, f.height, v.createdAt
FROM issue_item_files f
JOIN issue_item_versions v ON v.id = f.versionId
JOIN issue_items i ON i.id = v.issueItemId;
--> statement-breakpoint
UPDATE issue_item_versions SET fileId = 'fil_' || substr(id, 5), filePath = NULL
WHERE id IN (SELECT versionId FROM issue_item_files);
--> statement-breakpoint
-- 一行都不能少：不相等时 CHECK 失败，整个迁移撤销
CREATE TABLE __file_layer_check (ok integer CHECK (ok = 1));
--> statement-breakpoint
INSERT INTO __file_layer_check SELECT (SELECT count(*) FROM files) = (SELECT count(*) FROM issue_item_files);
--> statement-breakpoint
DROP TABLE __file_layer_check;
--> statement-breakpoint
-- vibench:removes-rows issue_item_files
DROP TABLE issue_item_files;
```

- `client.ts` 的行数检查只允许写明的表变少，删掉的表算全部变少，所以 `DROP TABLE` 前要有 `-- vibench:removes-rows`。
- 生成迁移按 `apps/server/AGENTS.md`「迁移」：不在主 checkout 里直接 `pnpm db:generate`，对拷贝生成，先放迁移目录再换 `schema.ts`。

### 逻辑变动

都在 `apps/server`。

| 文件 | 改动 |
|---|---|
| `src/domain/files.ts`（新） | 文件层的读写：`NewFile`（原 `issue-items.ts` 的 `ArtifactFile`）、`StoredFile`（从 `issue-items.ts` 搬来）、`insertFile(tx, issueId, file, timestamp)` 返回 id、`fileOf(tx, fileId)`、`deleteUnreferencedFiles(tx, issueId)`。 |
| `src/domain/issue-items.ts` | `addFileVersion` 先 `insertFile` 再写带 `fileId` 的版本，`filePath` 写 null；`getVersionFile` 经 `fileId` 读，返回的 `StoredFile` 形状不变（`name`、`path` 取自文件）；`versionViews` 改成 join `files`，多取 `path`。 |
| `src/domain/views.ts` | `toIssueItemVersionView` 的 `filePath` 输出 `row.filePath ?? file.path`。 |
| `src/domain/acceptance.ts` | `artifactRefs` 经 `fileId` join `files`，`path` 取 `files.path`。`artifactFile` 返回 `NewFile`。 |
| `src/domain/reports.ts` | `applyArtifacts` 查最新一版 sha256 的 join 换成 `files`。 |
| `src/domain/agent-api.ts` | `agentFile` 的 join 换成 `files`。 |
| `src/domain/attachments.ts` | `bindAttachments` 用 `insertFile`；`attachmentRows` join `files`；`deleteAttachments` 删版本和 item 后调 `deleteUnreferencedFiles`；删掉没人用的 `attachmentBytes`。 |
| `src/domain/attachment-delivery.ts` | `deliver` 经 `fileId` 读文件。送达目录用的键不变（附件是 item id，其余是版本 id）。 |
| `src/domain/sessions/removal.ts` | 删版本之后调 `deleteUnreferencedFiles`，不再按 `versionIds` 删 `issue_item_files`。 |
| `src/cli/acceptance-remove.ts` | 预览里查文件的原始 SQL 改成经 `fileId` 查 `files`；`erase()` 的删除顺序里把 `issue_item_files` 换成「删版本后清理没人指向的文件」。 |
| `src/domain/removal-references.ts` | 开头的说明表、`removalTables`、`referencePolicies`、`sessionRemovalPolicies`：去掉 `issue_item_files`，加 `files` 和 `issue_item_versions.fileId->files.id`。 |
| `apps/server/AGENTS.md` | 「开发」表里 `issue-items.ts` 一句和「迁移」末尾讲产物读取的一段，把 `issue_item_files` 换成文件层的说法，加上 `files.ts`。 |

对外接口没有变化：HTTP 的路由、请求、响应，`/agent/v1`，推送，协议，命令行都不动，不加 `API_VERSION`。

### 实施步骤

- [x] 征得用户同意后，对 live 最近一份部署备份的拷贝运行 `tmp/submission-survey.sh <拷贝路径>`（只读、只输出计数），把结果记到本文件「风险与待定」。第 2 项的 orphans 或第 3 项不为 0 时先停下来和用户商量。
- [x] 写迁移测试（`test/migration.test.ts`，照「Reporter」那一组的写法）：迁移前造附件、存了字节的产物、只在设备上的产物、证据各一个，迁移后断言见「测试与验证」。此时测试失败。
- [x] 加 `files` 表、`fileId` 列和迁移，迁移测试通过。
- [x] 加 `src/domain/files.ts`，按上表改各处读写，删掉 `issueItemFiles` 的全部引用。相关测试文件逐个跑通。
- [x] 改删除路径和 `removal-references.ts`，`test/session-removal.test.ts`、`test/acceptance-remove.test.ts`、`test/reporter-removal.test.ts`、`test/attachments.test.ts` 通过。
- [x] 对 `data/dev.sqlite` 的拷贝演练迁移（脚本写法见 `私有归档·2026-09-30-plan-review-server.md`）；用户同意时对 live 备份的拷贝再演练一次，对比迁移前后的计数。
- [x] 改 `apps/server/AGENTS.md`。
- [x] 收尾：`apps/server` 跑一次 `pnpm test` 和 `pnpm typecheck`，再按「测试与验证」做实机走查。

### 测试与验证

| 验收标准 | 怎么验 |
|---|---|
| 升级前的每个文件都能打开 | 迁移测试：`files` 行数等于迁移前 `issue_item_files` 行数；每个版本的 `fileId` 指向的文件，`mime`、`size`、`sha256`、`bytes`、`deviceId`、`modifiedAt`、`width`、`height` 与迁移前一致，`name` 等于 item 的名字，`path` 等于迁移前的 `filePath`；plan 版本的 `fileId` 为 null、`filePath` 不变；`foreign_key_check` 为空，备份存在。 |
| 新交的产物、证据、附件能看 | `test/reports.test.ts`、`test/reporter-files.test.ts`、`test/report-file-types.test.ts`、`test/attachments.test.ts`、`test/acceptance-data.test.ts`、`test/agent-records.test.ts` 里直接查 `issueItemFiles` 的断言改成查 `files`，行为断言不变。 |
| 大文件从设备读，三种异常不变 | `test/reporter-files.test.ts`（`ArtifactFiles` 的 state、serve、Range、304、中断）和 `test/tunnel-artifact.test.ts` 不改断言就通过。 |
| 删除后不留没人指向的文件 | 在 `test/session-removal.test.ts`、`test/acceptance-remove.test.ts`、`test/attachments.test.ts` 各加一条：删除后 `files` 里没有不被任何版本指向的行，别的会话的文件还在。两处外键盘点测试通过。 |
| Web 和命令行不用改 | `apps/web`、`apps/cli` 没有改动；`apps/e2e` 的 `test/hosted-artifacts.e2e.test.ts` 和 `test/api-version.test.ts` 通过。 |

实机走查用 `pnpm stack`（不用 dev 组），按 `kb/docs/acceptance.md`：

- 第 6 步「回合结束」和第 19 步「重放 vocalflow #1」：Reporter 交报告、截图和产物，页面上都能打开。
- 另加两项：一个带图片附件的 Issue，附件在页面上显示、Agent 用 `vibench issue` 能拿到本机路径；一个超过 1 MiB 的证据文件，能从设备读，改掉和删掉原文件后提示正确。
- 设 `VIBENCH_E2E=1` 跑 `apps/e2e` 的 S19 到 S22。
- 子设备上的文件读取只在 Orbit 在线时做，不在线就在总结里写明没做。

### 风险与待定

- **live 的数据形状**：dev 库里没有任何文件行。2026-11-10 用户同意后，对 live 的在线备份（`.live/backups/<snapshot>/`，live 在 `206a1f95`）的拷贝运行了 `tmp/submission-survey.sh`（输出存在 `tmp/2026-11-10-submission-model/sm-a-dev/survey-live-copy.txt`）：
  - 1 item：artifact 209、attachment 7、evidence 12、plan 18。
  - 2 文件：`issue_item_files` 252 行，只在设备上的 4 行，存的字节 27,364,981（约 26 MiB），**orphans 0**。
  - 3 只在 `content` 里有文字的文件版本：**0**。
  - 4 提交：只有 acceptance 16 条，都有结论和报告，10 条带验收方案，没有作废或未生效的；没有 review。
  - 5 各关联指向的 item 类型：证据关联 artifact 167、evidence 9；报告 artifact 13、evidence 3；验收方案 artifact 10；产物批次 artifact 42。
  - 6 被多处关联的版本：0。7 没有提交指向的 evidence 版本：0。8 同时被验收批次和产物批次指向的 artifact item：11。
  - 9 产物批次 7、回报 8（生效成验收 3、Review 0、产物 1）。10 要改名的活动：`acceptance_plan_uploaded` 11、`acceptance_requested` 14、`acceptance_submitted` 16、`artifacts_uploaded` 7，带 `uploads` 的 `agent_reply` 6。11 用到改名变量的提示词和模板：0、0。12 仍指向验收方案的会话：0。
  - 结论：第 2、3 项都是 0，A 期迁移按原方案做。第 5、8 项（老证据多是 artifact 类型的 item；11 个产物同时出现在验收批次和产物批次里）是 B 期合表时要处理的形状。
- **迁移演练**（2026-11-10，`tmp/2026-11-10-submission-model/sm-a-dev/rehearsal/`）：live 备份的拷贝 252 个文件迁成 252 行 `files`，逐个文件的 id、Issue、名字、mime、大小、sha256、字节、设备、修改时间、宽高、路径、创建时间都对上，其余 35 张表逐行不变，`foreign_key_check` 为空；dev 库的拷贝（先补上落后的 `to_merge`、`session_kinds`）没有文件行，同样全部通过。
- **迁移要复制全部文件字节**，库会变大。live 拷贝上实测：迁移 1.2 秒，库从 312 MB 变成 340 MB（删掉的旧表的页留在库里，之后写入会复用，`VACUUM` 才会缩回）；Server 迁移前的自动备份和部署备份各是一份约 312 MB 的快照。
- **部署和回滚**：`pnpm live deploy` 要先问用户。这一期改了表结构，回滚要按 `kb/docs/deployment.md` 用部署前的备份替换数据库，备份之后写入的数据会丢。2026-11-10 已和 #51 一起部署 `dd1c2bd1`（托管 Web 同步发布），迁移成功，部署备份 `.live/backups/<snapshot>/`，见 部署总结（私有归档 2026-11-10-sm-a-deploy.md）。
- **在主 checkout 里开发会让 dev 的 Server 立刻执行迁移。** 建议在 worktree 里做，用 `pnpm stack` 验收；是否开 worktree 由用户决定。
