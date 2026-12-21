---
created: 2026-12-21
tags:
  - coordinator
  - preference
  - sessions
---

# coordinator.yaml 配置 Coordinator 自动换会话阈值（context_limit）

> T144。用户原话：Coordinator YAML 能配置 Router 自动换会话的上下文大小；内置默认从 150K 调到 300K；我们自己的配置文件设为 350K。与[拖动阈值的计划](2026-12-20-router-switch-threshold/index.md)（A23、D32，已实施）衔接：滑块只改当前这条会话，本计划改的是滑块的「默认」从哪里来。
>
> 用户已定：Q138 批准本计划；Q140 只收整数；Q141 文件优先于环境变量；Q142 名字用 `context_limit` / `contextLimit`；Q143 数据库列名一起改（加一次改列名迁移），其余统一范围按推荐。

## 名字与统一范围（Q142、Q143）

一个概念「Coordinator 的 context limit」，界面上仍叫「自动换会话阈值」。

| 层 | 旧名 | 新名 |
|---|---|---|
| 配置文件（`coordinator:` 段） | 无 | `context_limit` |
| 主机选项 `CoordinatorsHost`、`Limits`、`DEFAULTS` | `switchTokens` | `contextLimit` |
| `VIBENCH_COORDINATOR_LIMITS` 的 JSON 键（变量名不改） | `switchTokens` | `contextLimit`，旧键不留别名，写了启动报错 |
| 配置快照 `Preference.router` | 无 | `contextLimit: number \| null` |
| 会话覆盖：库列 / TS 属性 | `switch_tokens_override` / `switchTokensOverride` | `context_limit_override` / `contextLimitOverride` |
| advisor 的两个（只改名，行为不变） | `advisorSwitchTokens`、`advisorCacheSwitchTokens` | `advisorContextLimit`、`advisorCacheContextLimit`（后者也是环境变量的 JSON 键） |
| 包内函数 | `routerThreshold`、`RouterDescription.switchTokensOverride` 等 | 按新名改（如 `routerContextLimit`、`contextLimitOverride`），具体由实施者定，只要不再出现 `switchTokens` |
| HTTP `contextSwitch`（`defaultTokens`、`overrideTokens`、`tokens`、`measured`；Worker 的 `tokens`、`cacheTokens`） | 不改 | 不改：它是「换会话」这件事的读数，Router 和 advisor 共用 |
| 界面文字 | 「自动换会话阈值」 | 不改；术语表写明代码和文件里叫 `contextLimit` / `context_limit` |

历史 plan 和已执行的迁移目录里的旧名不改。主机的 `contextLimit` 仍同时作用于 advisor（现有的耦合，只改名）；文件里的 `context_limit` 只管 Coordinator。

## 现状

- 阈值只有一处来源：主机选项 `switchTokens`（`packages/coordinator/src/host.ts` 的 `DEFAULTS.switchTokens = 150_000`，Server 可经 `VIBENCH_COORDINATOR_LIMITS` 覆盖，live 不设）。进 `ctx.limits.switchTokens`，全机所有 Coordinator 共用。
- 读它的三处：`control/delivery.ts` 的 `plannedSwitch`（投递和可复用重试是否按用量换）、`commands.ts` 的 `setRouterSwitchThreshold`（提交值等于默认时归一为 null）、`index.ts` 的 `routerThreshold(override)`（Server 的 `coordinator-views.ts` 用它给出 `router.session.contextSwitch.defaultTokens`，滑块的灰色手柄和浅色刻度就是它）。
- `host.switchTokens` 被设置时，advisor 的阈值也跟着用它（`context.ts` 的 `advisorSwitchTokens: host.switchTokens ?? 400_000`），并校验 `advisorCacheSwitchTokens < switchTokens`。
- 会话覆盖存在 `crd_router_sessions.switch_tokens_override`（迁移 `20261220053343_router_switch_threshold` 加的可空整数列，没有索引、约束或外键引用它）。
- `coordinator.yaml`（项目 `.agents/coordinator.yaml` 优先，否则全局 `~/.agents/coordinator.yaml`，整份二选一，再与内置 YAML 的 `coordinator` 段合并）解析成 `Preference`，开 Coordinator 时存进 `crd_coordinators.preference`，「重新读取」（`reloadPreference`、Router 的 `set_preference reload`）时整体重读文件。`coordinator` 段现有 `models`、`read_project`、`notify`、`worker_messages`。
- 「我们自己的配置文件」：本仓库没有项目级 `.agents/coordinator.yaml`，生效的是 `~/.agents/coordinator.yaml`（dev 和 live 共用这一份），里面没有阈值字段。

## 方案

### 文件里怎么写

```yaml
coordinator: { models: [...], read_project: false, notify: true, context_limit: 350000 }
```

- 值：正整数 token 数（Q140），至少 1000、至多 10,000,000，不要求整 K（滑块已能精确显示非整 K 默认）。不检查是否超过窗口容量：超过时滑块已按「窗口外」显示，等于关掉按用量换。写错（小数、`"350K"` 这类字符串、越界）按现有规则报行号，文件判为 invalid。
- 只管 Coordinator（Router）。advisor 的 400K、缓存低线 30K 不受影响，所以不做与 advisor 缓存低线的大小比较。
- 内置 YAML（`packages/prompts` 的 `BUILTIN_PREFERENCE_YAML`）**不写**这个键，内置默认留在代码里，这样主机选项仍能覆盖没写这个键的文件。
- Router 的 `set_preference` 不接受它（参数是 strict，写了就被拒）：换会话的时机归用户，不归 Router。`initial_instructions` 给 Router 的字段说明加半句，让 Router 帮用户写配置时知道有这个键。

### 生效顺序（Q141）

当前 Router 会话的阈值 = 会话覆盖（滑块，`context_limit_override`）→ 本 Coordinator 配置快照里的 `context_limit` → 主机 `contextLimit`（`VIBENCH_COORDINATOR_LIMITS`）→ 内置 `DEFAULTS.contextLimit`（改为 **300,000**）。

- 配置值存进 `Preference.router.contextLimit: number | null`（null：文件没写）。老行没有这个键，只在读取时按 null 补齐（包的规则「旧记录缺键只在读取时补齐」）。`legacy()` 给 null。
- 包内用一个函数按 Coordinator 行和会话覆盖算出 `{ defaultTokens, overrideTokens, tokens }`，三处读取都改用它；`Coordinators` 上对应方法的签名加上 Coordinator（只有 Server 的 `coordinator-views.ts` 调用）。
- 改了文件要「重新读取」才对已开的 Coordinator 生效，和其他配置项一样；滑块的会话覆盖不受重读影响，重读后浅色刻度移到新默认。文件删掉这个键后重读，回到主机/内置默认。
- 内置默认改 300K 后，**升级时已开着、文件没写这个键的 Coordinator 立刻按 300K 判断**（以前同样是读时取主机值）。这正是用户要的，不做数据迁移。

### 改列名的迁移（Q143）

- 只有一条语句：`ALTER TABLE \`crd_router_sessions\` RENAME COLUMN \`switch_tokens_override\` TO \`context_limit_override\`;`。不重建表、不搬数据、行数不变；SQLite 3.25 起支持，Bun 自带的版本满足（实施时在测试里实际执行一次确认）。
- 按 `apps/server/AGENTS.md`「迁移」：改 `packages/coordinator/src/schema.ts` 后，在本任务临时目录对 `drizzle/` 的拷贝生成（临时配置列全三份 schema 的绝对路径）。drizzle-kit 遇到列消失又出现会交互问是改名还是删建，在非交互会话里答不了时，用 `generate --custom` 生成空迁移手写上面这条，并确认 `snapshot.json` 里是新列名；最后对拷贝再跑一次 `generate` 必须报没有变化，证明快照与 schema 一致。读一遍 SQL，不许出现 `__new_crd_router_sessions` 这类重建。
- 演练：`pnpm migration:drill` 在 `apps/server/data/dev.sqlite` 的拷贝上跑，核对耗时、外键与完整性检查、各表行数不变，已有的覆盖值原样留在新列里。迁移目录先放进 `drizzle/`，再换上新 `schema.ts`（顺序见 `apps/server/AGENTS.md`），因为 dev 组的 Server 重启就会执行。
- `test/migration.test.ts` 加一条：带覆盖值和 NULL 的旧行，迁移后值在新列、旧列名不存在。按惯例在 live 执行过之后删掉这条（只常留机制本身的测试），写进 `kb/next-up.md`。

### 回滚

改列名之后，旧版代码按 `switch_tokens_override` 查不到列，`crd_router_sessions` 的读写会直接报错，所以**回到旧版必须连库一起回到迁移之前**，不能只换二进制：

- **live**：`vibench rollback` 本来就恢复升级前快照和旧二进制（`kb/docs/deployment.md`「出错时与回滚」）。快照之后写入的数据会丢失，命令会说明并保留当前库。升级前确认快照可读即可，本任务不需要新机制。
- **dev**：Server 迁移前自动写 `dev.sqlite.bak-<时间>-before-<迁移名>`，按 `apps/server/AGENTS.md`「恢复到迁移之前」四步：停 Server、换回备份、把迁移目录移出 `drizzle/`、再启动。
- 不做「向前兼容」的双列过渡：用户选了统一列名，这一列只存滑块的覆盖值，回滚丢掉升级后新调的覆盖代价很小。
- 验证（归 Task A）：在 dev 库的拷贝上演练「升级 → 用迁移前备份恢复 → 旧代码能读写 → 再升级」，记下命令和结果；不在 live 上演练回滚。

### 接口与界面

- `packages/http` 的 `CoordinatorPreference.router` 加 `contextLimit: number | null`（Server 原样输出 `row.preference`，不加类型就成了未声明的字段）。`router.session.contextSwitch.defaultTokens` 的含义从「主机默认」变为「本 Coordinator 的默认」。二者都算接口改动：取合并时最新的 `API_VERSION` 加一，更新 `apps/server/src/http/api-contract.ts`（`routerThreshold`、preference 的说明），根目录 `pnpm api:contract --record --base HEAD` 只追加指纹；`packages/http` 单独提交并写明原因。
- Web：类型补齐（假 Server、故事数据、`running-preference.ts` 等构造 Preference 的地方）。标题下拉 ⓘ（`TitleMenu.tsx` 约 285 行「下一条恢复默认的 …」）后接一句默认值可在 coordinator.yaml 的 `context_limit` 设置。配置区（`PreferenceSection.tsx`）这一轮**不加**新行：滑块的「默认 350K」已经能看到是否生效。

## 实施

### Task A · context_limit：配置字段、统一改名、改列名迁移、300K 默认与接口

一人负责，独立 worktree。范围：

- `packages/coordinator`：`preference/schema.ts`（router 段加字段；`patchSchema` 的 router 去掉它）、`effective.ts`、`runtime.ts`（`legacy`）、`host.ts`（改名、`DEFAULTS` 改 300K、注释）、`context.ts`、`delivery.ts`、`commands.ts`、`index.ts`、`schema.ts` 与 `store.ts`（列和属性改名）、`control/router.ts`、`control/router-harness.ts`、`test/support/scripted-router.ts`；advisor 两个名字的改名；包的 `AGENTS.md` 里 host 一段的阈值说明。
- `packages/prompts`：`initial_instructions` 字段说明，录快照（`VIBENCH_UPDATE_SNAPSHOTS=1`），改前读 `kb/docs/agent-messages.md`。
- `apps/server`：新迁移目录、`test/migration.test.ts`、`config.ts` 的白名单与 `test/coordinator-limits.test.ts`、`coordinator-views.ts` 的调用点、`api-contract.ts`、指纹；`packages/http`、`packages/connection`（版本号）。
- `apps/web`：类型补齐、ⓘ 一句、FakeServer 与故事数据。
- 文档：`kb/docs/glossary.md` 第 757 行「自动换会话阈值」（「跟随主机默认」改为跟随本 Coordinator 的默认，写明来源顺序和代码名）、`kb/docs/server-api.md`（`contextSwitch` 的说明、`VIBENCH_COORDINATOR_LIMITS` 的键、coordinator.yaml 字段处）、`kb/docs/coordinator/foundation/12-sessions-clock-faults.md` 第 38 行一段、`kb/docs/coordinator/foundation/07-coordinator-worker.md`（配置字段处加一条）、`kb/docs/agent-messages.md` 第 241 行、`kb/docs/stack.md` 若举了旧键；`kb/next-up.md` 记「live 执行迁移后删回填测试」。

不做：Dispatcher、协议、设备库、advisor 的行为、滑块交互、HTTP `contextSwitch` 的结构、landing 文档、`~/.agents/coordinator.yaml`、发布与 live。

测试（先写、先见失败）：

- 解析：合法整数；999、10,000,001、小数、`"350K"` 各报错带行号；不再出「不认识的字段」。
- 生效顺序：文件值 > 主机值 > 300K；两个 Coordinator 不同文件值互不影响；文件写了值时 advisor 阈值仍是 400K（或主机值）。
- 重读：改值、删键后重读，下一次投递按新默认；会话覆盖保留；提交值等于**本 Coordinator 的**默认时归一为 null。
- `set_preference` 带 `router.context_limit` 被拒。
- 两种 Router 实现（`both.test.ts`）结果一致。
- Server：环境变量用新键生效、旧键 `switchTokens` 启动报错；详情的 `contextSwitch.defaultTokens` 和 `preference.router.contextLimit` 反映文件值；老行（没有键）给 null 和主机默认。
- 迁移：见上「改列名的迁移」；回滚演练见上「回滚」。
- 现有以 150K 为前提的用例按 300K 改数，不改断言的含义。改完 `git grep -n 'switchTokens\|switch_tokens_override'` 只剩历史 plan 和已执行的迁移目录。

验证：按 `kb/docs/verification-steps.md` 对真实 claude（Sonnet）走一次换会话：`apps/e2e` 里 `pnpm stack up`，`pnpm stack config` 写入 `context_limit: 20000` 的配置，开 Coordinator，确认下拉卡片默认显示 20K；用量过 20K 后空闲时再发一句，只换一次、原因 tokens、新会话有简报；改成 30000 重新读取，默认刻度随之移动；在已调过滑块的会话上确认覆盖值经迁移后仍在（stack 起的是新库，这一项用迁移测试和 dev 拷贝演练代替，注明）。不用 dev、live。用完 `stack down`。收尾 `pnpm test:remote unit --changed`，改了 ⓘ 跑 `pnpm test:remote stories`；按 `kb/docs/reliability-checklist.md` 对一遍，三行总结。

合并顺序：T142（1.2.3 发布）完成并经 Router 通知前不合进 master。T143 也改 API 版本、指纹、`packages/http`、`TitleMenu.tsx`；它先合时 rebase，取当时最新 `API_VERSION` 加一、重录指纹；若期间 master 另有新迁移，重新生成本迁移使时间戳排在最后并重做演练。

### Task B · 我们的配置设为 350K

依赖 Task A，且 live 已升级到含 Task A 的版本（升级本身另经用户批准，不在本 Task）。先备份 `~/.agents/coordinator.yaml`，在 `coordinator` 段加 `context_limit: 350000`，其余原样。用 live 的开工前预览确认文件 `ok`、没有警告。已开着的 Coordinator 不自动重读：报告给用户哪些需要点「重新读取」才用 350K（不点也已按 300K）。

在 live 升级之前写入的话，旧版解析会把它当「不认识的字段」警告（不影响使用），所以放在升级之后。
