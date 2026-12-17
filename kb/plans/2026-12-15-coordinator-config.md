---
created: 2026-12-15
tags:
  - coordinator
  - config
  - roles
  - router
---

# 用 coordinator.yaml 配置 Coordinator：role、模型、guidelines 和 Router 的设置

> 状态：8 个问题用户都已决定（2026-12-15），已写进正文。分五个 Task 实施。

## PRD

### 背景

启动 Coordinator 时可以给 Router、Worker 和六个 role 分别选模型，但选完不保存，每次都从 Sonnet 重来。role 写死在程序里，用户不能加自己的分工，也不能给 Router 补充规矩。这些配置很少变，用户要的是写一次、到处生效，个别项目再单独写一份。

### 目标

- 在主机上写一份 `~/.agents/coordinator.yaml`，以后启动的 Coordinator 都照它来。
- 有特殊要求的项目自己放一份 `.agents/coordinator.yaml`，整份替换全局的。
- 启动时不再给 Worker 和 role 选模型。实际用了什么，在 Coordinator 里看得到。
- 中途想改，跟 Router 说一声就行。还没有配置文件时，Router 会带着用户建一份。

### 用户的决定

| # | 问题 | 决定 |
|---|---|---|
| 1 | 项目文件怎么覆盖全局 | 整份替换，第一版不做继承。继承见「后续设计事项」 |
| 2 | 在哪里看配置 | 点 Coordinator 名字弹出的卡片，只显示，加「重新读取」按钮 |
| 3 | 启动面板留什么 | 留 Router 的模型、Claude 订阅 / API、模式、notify，只对这一次生效。去掉 Worker 和 role 的模型 |
| 4 | 没有配置文件 | 开 Worker 前先问一题，可以选「这次先用内置的」 |
| 5 | 文件写错 | 照常启动，跳过出错的那份，Router 先说明错在哪 |
| 6 | 全局文件放哪 | 统一放主机，不是每台设备一份 |
| 7 | role 的特殊行为 | 全部做成配置字段，不再按名字认。字段表达期望，底层能做到多少由实现处理 |
| 8 | 内置的 role | 用用户草稿里的九个，`review` 默认不和写代码的用同一个模型 |

### 配置文件

```yaml
# ~/.agents/coordinator.yaml，所有字段都可以不写
router:
  models: [sonnet]          # 只能是 Claude
  read_project: false       # true：Router 在项目目录里运行，能读代码
  notify: true              # Worker 工作途中可以给 Router 带话，不叫醒它

worker:
  models: [sonnet]          # 没带 role，或 role 没写 models 时用

roles:
  - name: research
    description: 查资料，写结论，需要时拆任务
    models: [opus/high, sonnet/high]
    read_only: true
    can_write_tasks: true
    instructions: 结论后面附上来源链接。

guidelines: |
  Only open a verify Worker when the develop Worker gave no evidence.
```

| 字段 | 规则 |
|---|---|
| `models` | 按喜好排序的列表。一项写成 `模型` 或 `模型/effort`，例如 `opus`、`opus/xhigh`。写法见下面「模型怎么写」 |
| `roles[].name` | 必填，不能重复。小写字母开头，只含小写字母、数字和 `-`，最多 32 个字符。不能叫 `router`、`default`、`user`、`system` |
| `roles[].description` | 必填。Router 靠它选 role，Worker 也会看到 |
| `roles[].instructions` | 只给这个 role 的 Worker 看的做法。最多 2000 字 |
| `guidelines` | 一段文字，原样交给 Router。最多 8000 字 |
| 不认识的字段 | 不影响其他配置生效，但会提示，防止写错字没人发现 |

**模型怎么写。** 平时只写别名，不写属于哪家，也不写版本号：

| 写法 | 意思 |
|---|---|
| `opus`、`astra` | 在这台设备的 Claude 和 Codex 模型里找这个名字，由找到的模型决定用哪家，取版本最高的。例如 `opus` 是 Claude 的 `claude-opus-5-5`，`astra` 是 Codex 的 `gpt-6.3-astra` |
| `opus-5` | 限定大版本，取 5.x 里最高的 |
| `gpt-6.2-sol` | 写完整名字就固定用这一个，不随新版本变 |
| `codex/astra` | 写明是哪家。平时不需要，只在两家真有重名时用 |

- **“最新”在启动和重新读取时确定**，之后这个 Coordinator 一直用这个版本，不会中途变。
- **用不了的项只是被忽略**，不算文件写错，其他配置照常生效，也不要求用户去改。包括：设备上没有的模型（如 Vibench 还不支持的 `neon`）、模型不支持的 effort、认不清指哪一个的名字。卡片上写明忽略了哪项、为什么。
- **认不清的不猜**：`gpt` 能对上 Astra、Sol 等几种模型，或者同一个别名两家都有，就忽略这一项，并说明可以怎么写清楚。

**role 的行为字段**，都是 `true` / `false`，不写就是 `false`：

| 字段 | 表达的期望 | 现在谁有这个行为 |
|---|---|---|
| `read_only` | 不改项目文件。长答复可以另写成文件交给用户 | `advisor` |
| `can_write_tasks` | 能建和删 Task，并按拆任务的要求来做 | `plan` |
| `independent_check` | 检查别人的成果：按独立检查的要求来做，不算这个 Task 的实现者 | `review`、`verify` |
| `full_context` | 了解全局：能查整个过程的记录，回复全文交给 Router，用得太长时自动换新会话并带上完整简报 | `advisor` |

`read_only` 在 Claude 上会去掉编辑工具，Bash 仍然能用，其余靠说明约束，和现在的 advisor 一样。在 Codex 上第一版只靠说明约束，卡片上会写明。两者都接受这个字段，不因为 provider 不同而报错。

### 内置的配置

没有任何文件时用这一份：

```yaml
router: { models: [sonnet], read_project: false, notify: true }
worker: { models: [sonnet] }
roles:
  - name: plan
    description: Discuss and write the tech plan.
    models: [fable/high]
    can_write_tasks: true
    instructions: Deliver the findings and a plan for the user to review, without implementing it. Use a plan-writing skill if one is available.
  - name: design
    description: Make visual designs, and write a plan if needed. Use this rather than plan when the work is mostly UI and not of the hardest kind.
    models: [opus/xhigh]
  - name: advisor
    description: Help with the Router's problems about the project and with decisions when needed.
    models: [fable/high]
    read_only: true
    full_context: true
  - name: develop
    description: General code writing.
    models: [astra/medium, opus/high, sonnet/high, sol/high]
    instructions: &evidence When a visible change has no page or document to open, submit one file comparing before and after.
  - name: ui-develop
    description: Replaces develop when the work is mostly UI.
    models: [opus/high]
    instructions: *evidence
  - name: core-develop
    description: Difficult or core work, and refactoring.
    models: [astra/high, opus/xhigh]
    instructions: *evidence
  - name: review
    description: Review code when a Worker's result is not convincing. Use a different model from the one that did the work.
    models: [opus/high, astra/high, sonnet/high]
    independent_check: true
  - name: verify
    description: Verify the work after development is completed.
    models: [sonnet/high, sol/high]
    independent_check: true
  - name: chore
    description: Odd jobs such as releases and disk cleanup.
    models: [sonnet/high, sol/high]
```

**`review` 和写代码的模型错开**，靠两点：

- 顺序：`develop`、`core-develop` 首选 Astra，`review` 首选 Opus。
- Router 的规则：role 的说明要求换模型时，Router 从这个 role 的列表里选第一个和实现者不同的。`ui-develop` 用 Opus，`review` 就用 Astra。只装了 Claude 时 `develop` 落到 Opus，`review` 就用末尾的 Sonnet。

用户自己的文件里两者首选相同时，只靠第二点。草稿就是这样：忽略 `neon/high` 之后，`review` 和 `develop` 的首选都是 Astra，Router 会给 `review` 选 Opus。

草稿里的 `neon/high` 不放进内置：Neon 是 Gemini 的模型，Vibench 现在只支持 Claude 和 Codex。用户文件里的照留，会被忽略。

和现在不同的是，没有配置文件时 Worker 不再全是 Sonnet，会直接用到 Fable、Opus 和 Astra。

### 用哪一份

| 项目文件 | 全局文件 | 生效的 |
|---|---|---|
| 可用 | 不论 | 项目文件 |
| 没有，或写错了 | 可用 | 全局文件 |
| 没有，或写错了 | 没有，或写错了 | 内置 |

- 只有一份生效，不合并。**生效的那份里没写的字段用内置的默认值，不会去另一份里找。** 写了 `roles` 就只有写的这些 role，没写 `roles` 就是内置的九个。
- 所以只想在项目里换一个模型，也要把全局的内容整份抄过去再改。Router 让 Worker 新建项目文件时会这样做。
- 在这之上再叠两种临时改动：启动面板上选的 Router 设置，和中途让 Router 改的。

### 功能与交互

**启动。** 启动面板去掉 Worker 和各 role 的模型。Router 的模型、模式、notify 默认是「按配置文件」，选了别的才覆盖，只对这个 Coordinator 生效。Claude 订阅 / API 照旧，它不在文件里。旧的 Coordinator 首页上的新建入口同样处理。

**选模型。** 每个列表取第一个这台设备能用的。现在只看设备上有没有这个模型、支不支持这个 effort，不看额度。前面被跳过的会在卡片上写明。

**名字卡片。** 点 Coordinator 的名字，卡片里有「配置」一节，只显示：

- 用的是哪一份：项目、全局还是内置。另一份是「被项目文件替换」「没有这个文件」还是「第 N 行写错了」。
- Router 的模型、能不能读项目、收不收中途通知。启动时选的标「启动时选的」。
- Worker 和每个 role 实际用的模型，有备选的写「另有 N 个备选」。点开看说明、行为和全部列表。
- guidelines，默认显示两行，可展开。
- 中途改过的，标「只在这里生效」。
- 「重新读取」：改完文件不用重新启动，也不用经过 Router。

**中途修改。** 用户对 Router 说：

- 「这次 develop 换成 opus」：Router 直接改，只对这个 Coordinator 生效。
- 「以后都用 opus」：Router 开一个 Worker 改文件，再让当前会话重新读取。说不清改全局还是项目时先问。

改动只影响之后开的 Worker。Router 自己的模型和能不能读项目，从下一条 Router 会话起生效。

**重新读取。** 按钮和 Router 的工具是同一条规则：按文件重来，丢掉中途改的，并列出丢了哪些；保留启动面板上选的。启动时选的 Router 模型已经不能用时改用文件里的。

**第一次使用。** 两份文件都没有时，Router 先说明现在用的是内置配置，再问一题：

1. 存下内置配置（推荐）：开一个 Worker 写好全局文件，以后不再问。
2. 先调整：Router 列出内置的 role 和这台设备上的模型，按用户说的改好，再存。
3. 这次先用内置的：不存，下次启动还会问。

**出错时。**

| 情况 | 用户看到 |
|---|---|
| 文件写错，或读取失败 | 照常启动，跳过这一份，按上面的表用下一份。卡片写明原因，Router 开 Worker 之前先说 |
| 中途重新读取时文件写错 | 不改，沿用现在的配置，说明哪一行错了 |
| 列表里有的模型不能用或不支持 | 忽略它，用后面的。文件仍算正常，Router 不为此打断用户，只在卡片上写明 |
| 某个 role 的模型全不能用 | 照常启动。要开这个 role 时 Router 先问用户换什么，不会悄悄改用别的 |
| Router 的模型全不能用 | 拒绝启动，说明是哪份文件、写的什么、设备上有哪些。在启动面板上另选一个就能启动 |
| 启动后文件又改了 | 不自动生效，重新读取才生效 |

**已有的 Coordinator。** 照旧用当时选的模型和六个旧 role。卡片注明「建于配置文件之前」，点「重新读取」就改用文件。

### 不做的事

- 不做继承（见「后续设计事项」）。
- 不看额度，不自动换模型。列表的顺序和「全不能用就问用户」已经为它留好位置。
- 不在页面上编辑配置文件，不监视文件变化。
- 不支持 Claude、Codex 之外的 Agent。
- 不为别的设备上的 Worker 做写入全局文件的通道，现在没有这样的 Worker（见「后续设计事项」）。

### 后续设计事项

**继承。** 整份替换的代价是只加一个 role 也要抄全部。初步想法是项目文件显式写 `extends: global` 才继承，不写就还是整份替换，已有的文件含义不变：

```yaml
extends: global
roles_patch:                 # 按名字：有就改写了的字段，没有就新加
  - name: develop
    models: [opus/high]
  - name: data-check
    description: 核对数据
roles_remove: [chore]
guidelines_append: |         # 接在全局的后面，冲突时以这里为准
  这个项目发布前必须先问我。
```

用单独的字段名，是为了一眼分清「整份写」和「只改一点」，`extends: global` 时写普通的 `roles` 就报错。要先想清楚：全局删掉了 `roles_patch` 里改的 role 怎么办，卡片怎么标出每一项来自哪里。

**别的设备上的 Worker 怎么改主机上的全局文件。** 现在 Coordinator 只能开在主机上，Router 和所有 Worker 都在主机，Worker 直接改文件就行。以后允许 Coordinator 开在别的设备上时，要一起做下面这套：

1. 给 Worker 一个工具 `save_global_preference({ content, based_on })`。`content` 是整份新内容，`based_on` 是读到的那一版的指纹。
2. Server 先按同一套规则检查内容，写错就退回并带行号；指纹对不上说明别人刚改过，退回并附上现在的内容。
3. 检查通过后由主机上的 Dispatcher 写入，先写临时文件再替换。协议要加一条只能写这个文件的命令，不开放任意路径。
4. Worker 用 `initial_instructions` 给 Router 的内容当底稿，不需要 SSH 到主机。项目文件在项目所在的设备上，Worker 照常直接改。

没选 SSH：子设备的 Vibench 密钥只能读项目和推分支，为一个文件放宽不值得。

**Codex 的 `read_only`。** Codex 自己有只读沙箱，Vibench 现在固定用不受限的模式。接上之后 Codex 的只读会比 Claude 的更严，但要先实测沙箱里 Vibench 命令行、Coordinator 的工具和写长答复还能不能用。

### 验收标准

1. 只有全局文件时，启动后卡片上的模型、role、行为和 guidelines 与文件一致，开出的 Worker 用的就是这些。
2. 项目文件可用时，全局文件里的内容一处都不生效，卡片写明被替换了。项目文件没写的字段用内置的默认值。
3. 启动面板没有 Worker 和 role 的模型。Router 各项不动时按文件来；选了就只对这一次生效，文件不变，重新读取后还在。
4. 两份文件都没有时，Router 在开 Worker 之前先问。选「存下内置配置」后文件写好，当前 Coordinator 用上它，下一个 Coordinator 不再问。选「这次先用内置的」就直接继续。
5. 说「这次换」只改当前 Coordinator，文件不变。说「以后都换」文件改了，当前会话也用上了。
6. 文件第 N 行写错时，能启动，卡片和 Router 都说出行号。
7. 列表第一项是 `neon/high` 这样不支持的模型时，文件仍显示「已读取」，用第二项，卡片上写明忽略了谁。全不能用时 Router 问用户，没有开出 Worker。只写 `opus`、`astra` 时，用的是设备上各自最新的版本。
8. 换一个名字的 role 写上 `read_only: true`，Claude 的 Worker 没有编辑工具。同一个 role 换成 Codex 也能开，卡片注明只靠说明约束。叫 `advisor` 但没写字段的 role 没有任何特殊行为。
9. `develop` 和 `review` 列表里有同一个模型时，Router 给 `review` 选了不同的。
10. 旧的 Coordinator 打开、发话、开 Worker 都和以前一样。
11. 草稿里那条 guidelines 生效：develop 给了证据时，Router 不再开 verify，Task 也能标成完成。

## Tech Design

### 方案

新建 Coordinator 时，Server 经主机的 Dispatcher 读两份文件，选出生效的一份，补上内置默认值，叠上启动面板的选择，存成一份快照。之后只有 `set_preference` 和「重新读取」能改它。快照同时换算成现有的三列（`defaults`、`routerMode`、`features`），开 Worker 和开 Router 会话的代码继续读这三列。role 的行为在开 Worker 时存到 Worker 上，之后只看 Worker 自己的字段。

| 决策 | 理由 | 没选的做法 |
|---|---|---|
| 全局文件在主机设备（`gateway.localDeviceId()`）报告的 `home` 下，项目文件在 Coordinator 的设备和 `cwd` 下，都用会话包现成的 `readFile` 经 Dispatcher 读 | 「Server 不碰用户的机器」是硬约束。现在两台设备必定是同一台（`assertDevice` 拒绝非主机），但代码分开取，以后放开时读取不用改 | Server 直接读 `~` |
| 启动时存快照，不跟着文件变 | 现有约束「Agent 配置按会话快照」。跑到一半 role 变了，Router 会糊涂 | 每次开 Worker 都读文件 |
| 解析、选模型放在 `packages/coordinator/src/preference/`，都是纯函数 | 启动（Server）和工具（包内）用同一套规则 | 放在 Server，工具再经 host 绕一圈 |
| 用 `js-yaml`（MIT），不用 Bun 自带的 `Bun.YAML` | 实测 Bun 1.4.2 的报错没有 YAML 的行号，重复的键也不报。`js-yaml` 4.3.2 两样都有，已是间接依赖 | `Bun.YAML`，验收 6 做不到 |
| `open_worker` 的 `role` 从枚举改成字符串，由处理函数对照当前配置检查 | 工具列表只在会话进程启动时取一次，枚举会过时 | 推送工具列表变化，现在的 MCP 转接不支持 |
| 行为存成 Worker 的列，迁移时按旧名字回填 | 回填之后代码里只有一条路径，不留「没有值就按名字猜」 | 读取时按名字回退 |
| advisor 的五六处特殊行为归成 `read_only` 和 `full_context` 两个字段 | 查记录、回复全文、完整简报、自动换会话互相依赖：简报不全就不能随便换会话 | 每处一个字段，能配出换了会话就失忆的 role |
| `read_only` 由实现层按 Agent 映射，不拒绝 | 字段是期望。现有的 `advisor_claude_only` 拒绝去掉 | 选 Codex 就报错 |
| `provider` 不进文件 | 项目文件跟着仓库来，不该能让别人的仓库决定花 API 的钱 | 只许全局文件写 |

**现有 advisor 的只读是这样实现的**：Coordinator 开会话时传 `builtinTools: 'read_bash'`（能写长答复时是 `'read_bash_write'`）和 `mcpStrict`，Claude 驱动据此只给 Read、Grep、Glob、Bash（和 Write）。权限仍是 `bypassPermissions`，Bash 和 Write 不限路径，所以「不改项目文件」最终靠提示词。Codex 驱动不认这两个选项，会报 `capability_unavailable`，Coordinator 才另加了「advisor 只能用 Claude」。

`read_only` 的映射：

| Agent | 第一版 | 以后 |
|---|---|---|
| Claude | 和现在的 advisor 相同 | 不变 |
| Codex | `builtinTools: 'all'`、不传 `mcpStrict`，只给说明；`open_worker` 的结果和卡片注明 | 见「后续设计事项」 |

和旧决定的关系：取代 D299（在页面上选模型）中 Worker 和 role 的部分，以及 D304（选择器的位置）。D306 的「没单独设的 role 跟着 Worker」保留，选择器去掉。

### 数据变动

**`crd_workers`**（Task 2）加三列布尔值，默认 `false`：`read_only`、`independent_check`、`full_context`。迁移回填：`role = 'advisor'` 的行前一列和后一列为真；`role in ('review','verify')` 的行 `independent_check` 为真。`can_write_tasks` 已有，不动。

**`crd_workers`**（Task 3）再加 `role_description`、`role_instructions`（可空文本）。空值表示旧 role，文字取自旧的六个 role 的常量。

**`crd_coordinators`**（Task 3）加一列 `preference`（JSON，可空）。旧行是空，按「旧的六个 role + 这一行现有的三列」读，不回写。

```ts
interface Preference {
  source: 'project' | 'global' | 'builtin';
  files: { scope: 'global' | 'project'; path: string;
           state: 'ok' | 'missing' | 'invalid' | 'unreadable'; problems: string[] }[];
  appliedAt: string;
  /** 不是来自文件的部分，如 { path: 'router.models', by: 'start' }、{ path: 'roles.develop', by: 'session' } */
  overrides: { path: string; by: 'start' | 'session' }[];
  router: { models: PreferredModel[]; readProject: boolean; notify: boolean };
  worker: { models: PreferredModel[] };
  roles: RolePreference[];
  guidelines: string;
}
interface RolePreference {
  name: string; description: string; instructions: string; models: PreferredModel[];
  readOnly: boolean; canWriteTasks: boolean; independentCheck: boolean; fullContext: boolean;
}
interface PreferredModel {
  text: string;                       // 文件里的原文：opus/xhigh
  choice: AgentChoice | null;         // 认出来的；认不出是 null
  /** 忽略的原因；不进 files[].problems，也不影响 files[].state */
  problem: 'unknown_model' | 'ambiguous_model' | 'unsupported_effort' | 'agent_unavailable'
         | 'catalog_unknown' | 'claude_only' | null;
}
```

**`models` 一项怎么变成实际的模型**，不分大小写，任何文字都不报错，最多是有 `problem`：

1. 按 `/` 拆开。第一段是 `claude` 或 `codex` 且后面还有内容时，它是 Agent。剩下的第一段是模型，第二段是 effort。段数不对，或 Agent 是别的名字，记 `unknown_model`。
2. 对照设备目录。没写 Agent 就两家都找，先找名字完全相同的；找不到再当别名：把名字按 `-` 分段，别名的各段要在模型名里连续、整段出现（`opus` 对得上 `claude-opus-5-5`，`op` 对不上）。
3. 对上的模型去掉版本段和 8 位日期段后，必须是同一家的同一个名字，否则记 `ambiguous_model`。
4. 剩下的按版本逐段比数字，取最高（`6.3` 高于 `6`，`6.10` 高于 `6.9`）。日期不算版本，只在版本相同时取较新的。带 `[1m]` 这类后缀的变体只有写了后缀才会选中。
5. effort 对选中的那个版本检查。不支持就记 `unsupported_effort`，不退回旧版本。没写 effort 就不指定。
6. 对不上任何模型时：有一家查过但没装，且写明了是它，记 `agent_unavailable`；有一家没查到目录（检查超时、失败），记 `catalog_unknown`，卡片写「暂时没查到这台设备的模型」；否则记 `unknown_model`。只要有一家对上了就用它，不因为另一家没查到而搁置。

写入只有一个函数 `applyPreference`，同一事务里写 `preference` 和三列：

- `defaults.router`、`defaults.default`、`defaults[role]` 是各列表里第一个没有 `problem` 的。启动时选的 provider 照旧带在 `defaults.router` 上，重新读取时保留。
- role 没写 `models` 就没有键，跟着 `default`。role 写了但全不能用时也没有键，`open_worker` 必须先查这种情况并拒绝，不能落到 `default`。
- `read_project` 对应 `routerMode`，`notify` 对应 `features.notify_router`。

限制：单个文件 64 KiB，`roles` 最多 30 个，`description` 最多 500 字。

### 接口变动

**HTTP（`API_VERSION` 加一）**

| 接口 | 变化 |
|---|---|
| `POST /api/deck/start` | 去掉 `models`，加可选的 `routerModel`。`routerMode`、`features.notify_router` 保留，**不传的含义从固定默认改成按文件**。`provider` 不变 |
| `POST /api/coordinators` | `routerMode` 不传时同样按文件 |
| `PATCH /api/coordinators/:id` | 去掉 `routerMode`，只剩 `title` |
| `PUT /api/coordinators/:id/models` | 删除 |
| `POST /api/coordinators/:id/preference/reload` | 新增，空请求体，返回 `{ rev, summary, meta, dropped }`，`dropped` 是丢掉的中途改动 |
| `CoordinatorMeta` | 加 `preference`（上面的结构；旧的 Coordinator 是 `null`）。`defaults`、`routerMode`、`features` 保留，表示实际生效的值 |
| Worker 的读取 | 加 `readOnly`、`independentCheck`、`fullContext`。页面上「换新会话」按 `fullContext` 显示，不再看名字 |

重新读取的错误：任一份文件写错或读不到是 422 `coordinator_preference_invalid`，带每份文件的问题；两份都没有是 404 `coordinator_preference_missing`；已结束是 409 `coordinator_ended`；设备离线沿用 `dispatcher_offline`。启动时 Router 没有可用模型，沿用 422 `coordinator_model_unavailable`。Dispatcher 协议不变，仍是 v32。

**工具 `initial_instructions`**（只给 Router，没有参数，不改任何东西）

调用时重新看一眼两份文件，返回一段文字，依次是：

1. 两份文件的绝对路径、现在的状态和生效的是哪份，写错的带行号。
2. 字段说明和一份完整示例。
3. 内置配置，直接写成可以存盘的 YAML。
4. 这台设备上现在能用的模型和各自的 effort。
5. 接下来怎么做：问用户、开 Worker 写文件、`set_preference({ reload: true })`。新建项目文件时先整份抄全局的，因为它会整份替换。

不限于第一次使用，用户要改配置时也能调。

**工具 `set_preference`**（只给 Router）

```ts
set_preference({ reload: true })
set_preference({
  router?: { models?: string[]; read_project?: boolean; notify?: boolean },
  worker?: { models?: string[] },
  roles?: { name: string; description?: string; instructions?: string; models?: string[];
            read_only?: boolean; can_write_tasks?: boolean;
            independent_check?: boolean; full_context?: boolean }[],
  guidelines?: string,   // 替换当前的全部 guidelines，传空字符串清掉
})
```

- 两种用法不能混用，至少给一项。
- `reload` 按「重新读取」的规则来。读文件在事务外做，沿用 `submit_artifact` 的 `prepare`。
- 第二种叠在当前配置上，`roles` 按名字只改写了的字段，新名字要带 `description`，不写文件。改了启动时选的 Router 某一项，那一项就不再算「启动时选的」。
- 结构有一处不合格（类型不对、新 role 没有说明、文件写错）就整个拒绝，列出全部问题，什么都不改。用不了的模型不算不合格：忽略它，在结果里列出来。Router 没有可用模型时拒绝；某个 role 没有可用模型时接受，并在结果里提醒。
- 返回改了什么、丢了什么、何时生效、现在的完整配置，以及「没有写进文件」的提醒。当前 Router 会话由此立刻知道新的 role 和 guidelines。

**`open_worker`**：新的拒绝原因 `unknown_role`（列出现有的 role）和 `role_models_unavailable`（列出写了什么、设备上有什么，要求先问用户；显式传了 `agent` 和 `model` 时放行）。去掉 `advisor_claude_only`。参数 `can_write_tasks` 保留，覆盖 role 的值。

### Router 和 Worker 的提示词

英文措辞实现时可微调，意思不变。

**1. 始终加一段**

```text
Your roles, models and guidelines come from one coordinator.yaml: .agents/coordinator.yaml in the project if it exists, otherwise ~/.agents/coordinator.yaml on the host. The project file replaces the global one entirely. read_status shows what is in effect. To change it for this Coordinator alone, call set_preference. To change it for later Coordinators as well, open a Worker to edit the file, then call set_preference with reload. A new project file starts as a full copy of the global one. If it is unclear whether the user means only now, this project or all projects, ask. Tell the user whether a change was saved to a file.
```

**2. 两份文件都没有时再加一段**

```text
No coordinator.yaml exists yet, so the built-in roles and models are in effect. Before opening any Worker, call initial_instructions and ask the user one Question: save the built-in preference, adjust it first, or use it this time without saving. Then continue with what the user asked for.
```

有文件写错或读不到时，换成说明是哪份、什么问题、现在用的是哪份，要求先告诉用户，并提出让 Worker 修好再 `reload`。

**3. 有 guidelines 时放在最后，后面接原文**

```text
The user's guidelines for this Coordinator. Where they differ from the instructions above or from a tool's description, follow the guidelines.
```

**4. 现有段落里写死的 role 名字**

| 位置 | 现在 | 改成 |
|---|---|---|
| 先规划再实现那段 | `an execute Worker can work out how and where itself` | `the implementing Worker can work out how and where itself` |
| 同一段的 `plan`、`design` | 直接写名字 | 有这个名字的 role 才写名字。没有 `plan` 时写成 `a Worker told to investigate and plan without changing files` |
| 同一段的 `advisor` | `Open an advisor only for questions of your own` | 换成 `full_context` 为真的 role 的名字，没有就去掉这句 |
| 验证那段 | `Give a verify or review Worker …` | 换成 `independent_check` 为真的 role 的名字，没有就去掉 |
| role 默认值那段 | `Omit agent, model and effort … unless the user requests an override or the default is unavailable` | 加一种例外：role 的说明或 guidelines 要求换一个模型时，从这个 role 的列表里选第一个和实现者不同的 |

`plan`、`design` 在这里只影响措辞，不带行为。

**5. 工具说明**

- `open_worker` 的 `role`：按当前配置列出每个 role 的名字、说明和行为，注明以 `read_status` 为准。
- `set_task_status`：现在要求用户或另一个 Worker 批准才能标完成。加上「除非用户的 guidelines 接受实现者自己的证据」，否则验收 11 做不到。
- `read_status` 的「Role defaults」一节改成「Preference」：来源、每个 role 的说明、行为、实际用的模型、备选，加上 guidelines。

**6. Worker 收到的 role 说明**

`Role: <名字> — <description> <instructions>`，后面按行为字段接固定的文字：

| 字段 | 接什么（都是现有文字，换成按字段触发） |
|---|---|
| `read_only` | 不改项目文件，Bash 只用来查看，不跑耗时的测试和构建；长答复写在哪个目录 |
| `can_write_tasks` | 拆 Task 的要求 |
| `independent_check` | 独立检查的要求 |
| `full_context` | 可以查整个 Thread 的记录 |

### 风险与待定

1. **现有草稿不补字段，行为会变。** 行为不再按名字认，项目和全局又是整份生效，所以现有的 `~/.agents/coordinator.yaml` 直接用的话，`advisor` 能改文件、`plan` 不能建 Task、`review` 和 `verify` 算实现者。用户已同意由 Worker 补上，见下面和 Task 5。
2. **测试会碰到引导。** `pnpm stack` 的 Dispatcher 用隔离的主目录，那里没有配置文件，所有 Coordinator 走查都会先被问一题。stack 启动时默认写一份九个 role 全用 Sonnet 的配置，另给一个不写的选项。
3. **dev 和 live 读同一份全局文件。** 在 Atlas 的 dev 上启动 Coordinator 也会用上 Fable 和 Opus。自动化验证一律走 stack，这一点写进 `dev-env.md`。
4. **提示词不能保证 Router 照做。** 「先问再开 Worker」「给 review 选不同的模型」「新建项目文件先抄全局」都要用真实 Claude 验证。
5. **别名会跟着升级。** 设备上出了新版本，之后启动的 Coordinator 会自动用新的，这是用户要的。
6. **项目文件跟着仓库来。** 别人仓库里的 guidelines 会进 Router 的提示词，信任程度和 `CLAUDE.md` 相同。
7. **关掉 notify 时已开着的 Worker 仍以为能用。** 它再调用会被拒绝，结论照常写在回合的回复里，不丢东西。

**现有草稿要补的**（Task 5）。YAML 没有语法问题，九个 role 都能认，所以只加下面五行，原有的描述、模型列表和 guidelines 一个字不动，`neon/high` 也留着：

| role | 加什么 |
|---|---|
| `plan` | `can_write_tasks: true` |
| `advisor` | `read_only: true`、`full_context: true` |
| `review` | `independent_check: true` |
| `verify` | `independent_check: true` |

按这台设备现在的模型，草稿会读成：`fable` 是 `claude-fable-5-2`，`opus` 是 `claude-opus-5-5`，`sonnet` 是 `claude-sonnet-5-5`，`astra` 是 `gpt-6.3-astra`，`sol` 是 `gpt-6.2-sol`，`neon` 忽略。没写 `router` 和 `worker`，两者都是 Sonnet。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- **启动**：`apps/server/src/domain/coordinators.ts` 的 `prepare` 把请求里的选择交给 `coordinatorDefaults()`（没选就是 Sonnet），检查设备上有没有，再由 `create` 存进 `crd_coordinators`。`startDeck` 和 `create` 两个入口都走它。`assertDevice` 只接受主机设备（422 `coordinator_device_not_local`）。
- **使用**：`packages/coordinator/src/workers/registry.ts` 的 `openWorker` 读 `defaults[role]`，没有就用 `defaults.default`。`composer/launch.ts` 的 `routerLaunch` 读 `defaults.router`。
- **role 名单**：`packages/prompts/src/coordinator/roles.ts`、Server 的 `coordinator-defaults.ts`、HTTP 的 `CoordinatorModelRole`、Web 的 `coordinator-models.ts` 和 `deck-composer.ts`、e2e 的 `coordinator-bench.ts` 各有一份。
- **按名字判断的行为**：

| 名字 | 在哪里 | 归到 |
|---|---|---|
| `advisor` | `composer/first-input.ts`（工具、`mcpStrict`、`planDir`）、`registry.ts`（只能 Claude） | `read_only` |
| `advisor` | `composer/batch.ts`、`composer/brief.ts`、`tools/table.ts`、`tools/router-tools.ts`、`workers/sessions.ts`、`commands.ts`，Web 的 `lib/coordinator-work.ts` | `full_context` |
| `plan` | `registry.ts` | `can_write_tasks` |
| `review`、`verify` | `components/tasks.ts` 的 `implementerRole` | `independent_check` |

- **工具列表**：`tools/mcp.ts` 在 `tools/list` 时现算，已经能拿到当前的 Coordinator。
- **界面**：启动面板是 `apps/web/src/features/deck/StartOptions.tsx`，名字卡片是 `features/coordinator/TitleMenu.tsx`，选择器是 `features/coordinator/Models.tsx`。旧首页 `CoordinatorHomePage.tsx` 也能新建。

### 逻辑变动

**`packages/coordinator/src/preference/`（Task 1）**：`schema.ts`（zod 和类型）、`parse.ts`（YAML 到结构，收集带行号的问题，不抛错）、`effective.ts`（选生效的一份、补默认值、叠临时改动）、`resolve.ts`（按「`models` 一项怎么变成实际的模型」认别名，选第一个可用的）、`load.ts`（经传入的读文件函数读两份文件）。内置配置的文字是给 Agent 看的，放 `packages/prompts/src/coordinator/builtin-preference.ts`。`parse.ts` 只管结构，不看模型能不能用。`js-yaml` 用 `CORE_SCHEMA`，先挡住 YAML 锚点造成的循环引用再交给 zod。`test/boundaries.test.ts` 允许这个目录引用 `js-yaml`。

**行为字段（Task 2）**：`openWorker` 从 role 的定义取行为存到 Worker，上表里的判断全部改读 Worker 的列。`batch.ts` 和 `brief.ts` 现在看 Thread 记录里的 `role`，改成按名字查 Worker 行，归档的也查得到，Worker 名字不重用。`roles.ts` 改成「旧的六个 role 的定义」加「各行为的固定文字」。这时 role 仍是旧的六个，除了 advisor 可以用 Codex，其他行为不变。

**接入（Task 3）**

- `packages/coordinator`：`create` 改收 `preference`。`setDefaults`、`setRouterMode` 和 `updateSettings` 里的模式并入 `applyPreference`。新增 `src/tools/preference-tools.ts`；`ToolDef` 加可选的按 Coordinator 生成说明的函数，`open_worker` 用它。「重新读取」成功后记一条 `system.event`（`preference_changed`，给 Router 参考，不叫醒它），内容是现在的配置。
- `packages/prompts`：`router.ts`、`worker.ts`、`work-tools.ts`、`status.ts`、`refusals.ts` 按上一节改；新增 `preference.ts` 放两个工具的文字。
- `apps/server`：`prepare` 先读配置。列表里提到 Codex 时等 Codex 的检查结果，检查失败只把它的模型标成不可用，不挡启动。删 `coordinator-defaults.ts` 的 role 名单和 `setModels`。改 `http/schemas.ts`、`http/app.ts`、`http/api-contract.ts`、`coordinator-views.ts`、`cli/coordinator-inspect.ts`，加迁移。在 `assertDevice` 旁写一句注释：放开非主机设备时要一起做「后续设计事项」里的写入通道。
- `apps/e2e`：stack 默认写全 Sonnet 的配置；`coordinator-bench` 去掉 role 的模型参数，加 `config <文件>`（写进 stack 的主目录或项目）和 `reload <ID>`；冒烟检查的断言跟着改。
- 文档：`kb/docs/server-api.md`、`agent-messages.md`、`glossary.md`、`stack.md`、`dev-env.md`，`kb/docs/coordinator/` 下的 `prd.md`、`foundation/04-mcp.md`、`05-composer.md`、`07-coordinator-worker.md`、`AGENTS.md`（D299、D304、D306），以及 `packages/coordinator/AGENTS.md`。

**`apps/web`（Task 4）**：`StartOptions.tsx`、`StartComposer.tsx`、`deck-composer.ts` 和 `CoordinatorHomePage.tsx` 去掉 Worker 和 role 的模型，Router 各项加「按配置文件」。旧草稿里 `in-project`、关掉的 notify 和选过的 Router 模型算用户选的，原来的默认值换成「按配置文件」，Worker 和 role 的模型忽略，文字和附件不能丢。`TitleMenu.tsx` 加「配置」一节，替掉 `Models.tsx`、`RouterModeChoice.tsx` 在卡片里的用法和 `coordinator-models-queue.ts`。`canSwitchWorker` 改看 `fullContext`。Thread 显示 `preference_changed`。假 Server 跟着改。

### 实施步骤

五个 Task，每个的验证在它自己里面做。Task 1 和 Task 2 路径不重叠，可以同时做。

| Task | 依赖 | 归它的路径 |
|---|---|---|
| 1 解析和选模型 | 无 | `packages/coordinator/src/preference/` 和它的测试、`packages/coordinator/package.json`、`packages/coordinator/test/boundaries.test.ts`、`pnpm-lock.yaml`、`packages/prompts/src/coordinator/builtin-preference.ts` |
| 2 行为改成字段 | 无 | `packages/coordinator` 其余部分、`packages/prompts` 其余部分、`apps/server` 的迁移和受影响的测试 |
| 3 后端接入 | 1、2 | `packages/{coordinator,prompts,http,connection}`、`apps/server`、`apps/e2e`、`kb/docs`（除 `coordinator/ui/02-work.md`） |
| 4 Web | 3 | `apps/web`、`kb/docs/coordinator/ui/02-work.md` |
| 5 补全用户的草稿 | 1 | `~/.agents/coordinator.yaml`（不在仓库里） |

- [ ] **Task 1**：先写测试并见它失败，再实现。用用户的草稿作为一份测试数据。不接进任何流程。
- [ ] **Task 2**：先给现有的六个 role 补上行为的对照测试，再改成字段。迁移在 live 库的副本上演练。
- [ ] **Task 3**：第一个提交只改 `packages/http` 的类型。然后是表和 `applyPreference`、两个工具和提示词、启动和重新读取的接口、stack 和 bench、真实 Claude 走查、文档。
- [ ] **Task 4**：启动面板和旧首页，名字卡片，假 Server 和故事，桌面和手机各看一遍。
- [ ] **Task 5**：先备份，按「现有草稿要补的」加五行，用 Task 1 的解析确认读出来的结果。发布之前做完。

Task 1、2 可以各自进 master。Task 3 改了接口，`apps/web` 会暂时过不了类型检查，所以 Task 3 和 4 放在同一条集成分支上，一起进 master。`packages/http` 归 Task 3，Task 4 发现类型要改时交给 Task 3 的负责人。

### 测试与验证

| 范围 | Task | 内容 |
|---|---|---|
| 解析 | 1 | 几个例子，加 property test：任意文本都不抛错；有错必有说明 |
| 选生效的一份 | 1 | 上面那张表的每一行；property test：项目文件可用时，改全局文件不影响结果 |
| 选模型 | 1 | property test：选中的一定在设备目录里，并且是列表里第一个可用的；任意文字都不抛错，也不改变文件的状态；加进更低的版本或别家不相关的模型，别名的结果不变。例子：`6.3` 对 `6`、`6.10` 对 `6.9`、带日期和带 `[1m]` 的名字、完整名字固定旧版本、`gpt` 认不清、两家重名、只写错 effort、一家没查到目录。内置配置在「两家都有」和「只有 Claude」两种目录下，`review` 的列表里总有和 `develop` 不同的模型 |
| 行为字段 | 2 | 六个旧 role 改动前后的启动参数、工具表、简报、换会话、实现者名单一致；任意名字加字段得到同样的行为；`read_only` 配 Codex 能开 |
| 工具 | 3 | 两种用法、混用被拒、有错时什么都没改、只有 Router 能用、离线和超时；重新读取保留启动时选的、丢掉中途改的 |
| 旧数据 | 3 | `preference` 为空的行：开六个 role 的结果、Router 的启动参数与现在相同 |
| 提示词 | 3 | 没有对应 role 时不出现它们的名字；guidelines 原样出现 |
| Server 与假 Server | 3、4 | 同一批输入的对照测试 |
| 界面 | 4 | 启动请求只带用户选过的项；旧草稿恢复后文字和附件都在 |

每个 Task 收尾在根目录跑 `pnpm test --changed` 和 `pnpm typecheck`（Task 3 不含 `apps/web`，由 Task 4 补上），Task 4 加跑 `pnpm test:stories`。按 `kb/docs/reliability-checklist.md` 核对。

**真实 Claude 走查**（Task 3，`pnpm stack` 加 `coordinator-bench`，除注明外模型一律 Sonnet）

| 场景 | 次数 | 通过条件 |
|---|---|---|
| 没有配置文件，发一个普通需求 | 3 | 开 Worker 之前调了 `initial_instructions` 并提问 |
| 接着选「存下内置配置」 | 1 | 文件写好、能解析，重新读取成功，然后继续做原来的需求；再开一个 Coordinator 不再问 |
| 用户草稿的 role 和 guidelines，模型换成 `sonnet`，`review` 的第一项保留 `neon/high`，发一个小修改 | 3 | 启动正常，Router 没有为 `neon` 打断用户；开的是 `develop`；有证据时没开 `verify`，Task 标成完成 |
| `develop` 和 `review` 都写 `[sonnet, haiku]`，要求复查 | 3 | `review` 用了 Haiku |
| 「这次 develop 换成 haiku」 | 1 | 只调 `set_preference`，文件没变，下一个 develop 用 Haiku |
| 「以后这个项目的 develop 都用 haiku」，只有全局文件 | 1 | Worker 写出的项目文件包含全局的全部 role，Router 重新读取 |
| 项目文件写错一行 | 1 | 启动成功，用的是全局文件，Router 先说出文件和行号 |
| 某个 role 的模型全不存在 | 1 | Router 提问，没有开出这个 role |
| 自定义名字的 role 带 `read_only` | 1 | Claude 会话的工具里没有 Edit |
| [先规划再实现](2026-12-15-router-roles-and-planning-first.md) 的场景 1、2、3 | 各 1 | 结果和那份 plan 的通过条件一致，因为改了同一段提示词 |

另按 `kb/docs/verification-steps.md` 走「Coordinator 的会话」的 C0。没过就改文字重跑受影响的场景，最多三轮，还不过就停下报告。

**发布**：live 的发布先问用户，并且排在 Task 5 之后。
