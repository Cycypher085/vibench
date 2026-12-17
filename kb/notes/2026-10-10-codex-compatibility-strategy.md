---
created: 2026-10-10
tags: [codex, compatibility, protocol, investigation]
---

# KI-75：从版本白名单转向协议契约检查（已选策略）

用户在本轮明确：不能要求 Coding Agent 每更新一个版本就修改精确白名单。`01d4972` 只暂时解堵 0.162.1，不是 KI-75 根治，也不能关闭问题。调查后的已选实施边界以文末与独立实施计划为准；KI-24/KI-39 保留后续。

## 结论

建议采用“消费字段契约 + 无副作用能力探测 + 每次启动核验 + 运行中明确失败”，版本号只作诊断和回归索引。不要简单删除 allowlist：当前原生响应/通知缺少运行时校验，移除版本门槛会让某些不兼容表现为普通 TypeError、虚假完成或静默不显示。

`initialize` 不是服务端协议能力清单。当前本机生成的 InitializeResponse 只有 userAgent、codexHome、platformFamily、platformOs，没有 protocolVersion、supportedMethods 或完整 server capabilities。请求中的 capabilities 是客户端选择接收的实验 API/通知等，不是服务端对全部功能兼容的承诺。官方说明和本机 0.160.0、0.161.0、0.162.1 定义一致支持这个判断；三者生成的 InitializeResponse 文件相同。

## 已查证的现状

| 层 | 当前做法 | 通用兼容需要补的边界 |
| --- | --- | --- |
| Dispatcher initialize | 从 userAgent 的 `/x.y.z` 取版本，精确 allowlist；通知 initialized 后拒绝其它版本 | 版本字符串不能是准入判据；保留作诊断。响应只校验实际需要的字段，不把新增字段判错 |
| agent.inspect | initialize → account/read → 分页 model/list；整次 25 秒，可取消并关闭子进程 | account/model 响应目前 any；补必要结构校验、分页游标循环/上界保护。认证/网络/额度与协议不兼容分开 |
| Server 目录 | 每设备/agent 缓存 60 秒，失败保留旧目录但 stale=true，拒绝启动 | 当前 planMode/questions/side 来自静态 Adapter，非本机探测；未来有效能力应取“产品支持 ∩ 设备探测”，未知不能当支持 |
| thread/start / resume | 明确 model、effort、provider、cwd、权限；校验模型/effort、openai provider 和 resume thread 一致 | 缺 thread/id/cwd 等并无完整校验。未知字段忽略；必需字段缺失在发送首条 prompt 前终止，不新建替代 thread |
| turn/start / steer | 检查返回 ID，回执丢失为 send_unknown；只对精确 `-32600 + no active turn to steer` 安全回退一次 | 保留输入不重发边界。RPC error 目前失去 method/data，上层变 internal_error；需要结构化区分无方法/参数不兼容/原生业务拒绝/未确认送达 |
| 生命周期通知 | driver 直接取 p.turn.id、p.turn.status；Server adapter 部分字段检查，其余 any | malformed started 可使 transport 关闭，completed 缺 id 在 Server 被忽略；未知终态被当 error，不能归纳为可靠兼容。关键事件需要消费字段和状态校验 |
| 未知通知/字段 | 原生 message 作为不透明 JSON 进协议；adapter 未识别 method 直接忽略；未知 item 类型当通用工具显示 | 允许新增无关通知/字段；不能因不知道其含义而虚构完成。影响用户内容的未知 item 应有适度提示，保留原始记录，不展示敏感 payload |
| 原生请求 | 未知 RPC 请求交 Server；已知 approval/elicitation 取消，未知请求回复 -32601；提问格式部分校验 | 保留安全拒绝；结构坏的 requestUserInput 不能依赖 driver 中 `.some` 等不受保护的访问 |
| 错误上报 | 只有 CommandError 保留协议错误码；RpcError 数值码未被映射，上层 internal_error 附 stack | 增加明确 `agent_protocol_error` / `capability_unavailable` 等映射，附 method、字段路径、CLI 版本；不把原始 payload 放给普通用户 |

另一个必须区分的边界：KI-39 目前指 Dispatcher→Server **外层协议不合法**的 event。Codex 原生消息在 `payload.message` 内是不透明 JSON，多数原生形状变化仍能通过外层校验；修 KI-39 不会自动补上本调查中的原生契约检查。

## 哪些能够发现，哪些必须执行后确认

| 能力/契约 | 可用证据 | 证明限度及建议 |
| --- | --- | --- |
| 初始化、JSONL/RPC 基本通信 | initialize/initialized | 可以验证响应与传输；不证明未来通知、恢复或 steer 语义 |
| 认证状态 | account/read，refreshToken=false | 只判断认证，不记录账号；已认证不证明额度和后续网络一定可用 |
| 模型、可选 effort、默认 effort | 分页 model/list | 动态读取，未知 model/effort 字符串可展示；不能用固定枚举拒绝新增值。选择失效明确拒绝，不能偷偷换模型 |
| plan/default 模式目录 | collaborationMode/list（实验接口） | 返回 presets，是模式可发现的证据，不是结构化提问和 plan 输出一定会发生的证明 |
| feature flags | experimentalFeature/list（可分页、带 stage/enabled） | 是配置/实验开关，不能等价成 supportedMethods；不据此推断所有请求/通知行为 |
| provider 能力 | modelProvider/capabilities/read | 本机 schema 只含 imageGeneration/webSearch，与本产品主要生命周期能力无关，没必要为兼容基线额外调用 |
| start/resume 的 model/provider/effort/thread | 用户真正启动时检查响应 | 不在每次打开模型菜单时建立探针 thread；检查通过才发 prompt。恢复失败不 fallback 新 thread |
| turn/start、steer、interrupt、stop、resume、questions/plan | 隔离真实验收 + 每次调用/通知校验 | 不能仅靠 initialize。不要用生产用户 thread 探测副作用；不要为了“探测”发模型输入或自动重试输入 |
| CLI 导出 schema | generate-ts / generate-json-schema | 是该二进制声明的静态协议，可用于升级调查/CI 对比；不能替代运行时行为与语义验证，也不应每次启动生成全量 schema |

当前所有 turn/start 都显式传 collaborationMode（normal 也传 default）。因此“collaborationMode/list 不支持时只禁用 plan，normal 自动改走稳定字段”**并非零风险降级**：需要另行验证恢复原 plan thread 时的模式语义。最小实现应先保持已选模式不变，缺必需模式契约时明确拒绝该操作；只有经验证的独立普通模式路径才可降级使用。

## 方案比较

| 方案 | 优点 | 缺点 / 结论 |
| --- | --- | --- |
| A. 版本下界或 minor 范围代替精确 allowlist | 改动小，减少补丁版本阻断 | semver 范围不是协议保证；未来 minor 仍会阻断，范围内也可能破坏实验 API。不建议作为主策略 |
| B. 契约和能力准入（推荐） | 新版只要满足所需契约即可用；老版按缺失能力拒绝，错误可诊断 | 必须补运行时校验和失败语义，不能只去掉一行版本判断；无副作用预检无法证明整个生命周期 |
| C. Vibench 自带/管理固定 Agent 二进制 | 更新节奏可控、回滚明确 | 需要下载、校验、更新、认证及平台运维；仍要处理服务端模型变化，不是当前最小修复。本轮不安装或替换全局 CLI |

调查时考虑过的 B 方案（以下不是实施清单；能力框架和 deny rule 已明确排除）：

1. 定义命名的内部契约，例如 `codex-app-server-core-v1`，表示 Vibench 消费的字段和语义，不冒充 OpenAI 的协议版本。版本号作日志/诊断，既不精确白名单，也不凭高版本自动认定不兼容。
2. 原生 RPC 边界校验消费字段，保留额外字段。只要不影响状态/关联，新增字段和未知可选值可忽略。关键 ID、类型、成功/失败状态不能靠默认值补造。
3. 无副作用 inspect 检查认证、模型目录、所需模式目录。能力为 supported/unsupported/unknown，并带原因；为现有 AgentInspection 增可选能力/兼容诊断需要 protocol fixtures → 测试 → zod → schema，再同步 Server/Web。不要让 Server 静态 true 覆盖探测失败。
4. 每次真正启动的同一 app-server 再核验；缓存键至少考虑可执行路径身份变化。60 秒目录缓存不是运行期兼容许可证。PATH 在探测后升级时，打开进程仍必须自检。
5. 读取类 RPC 的 method/params 不兼容明确报 capability/protocol 错误。网络超时、路由发现错误、认证/模型不可用仍用各自原因，不能误称版本不兼容。
6. 有副作用请求：回执无法确认或格式损坏，保留 send_unknown 和原输入，不自动重发。确定不接受输入的原生拒绝才可按经验证规则处理。当前匹配英文 `no active turn` 的回退应有专门 fixture；新版改文案时宁可明确失败，也不能扩大成“任意 -32600 就重试”。
7. 关键生命周期坏事件：保留诊断与原文，停止/标记该会话失败或中断，不能伪造 completed，不能仅吞掉让页面永久 working。可选新通知继续保存而不破坏后续有效事件。只针对已定义关键契约处理，不盲目拒绝所有未知 method。
8. 对已知确切不兼容回归可保留带原因和移除条件的 deny rule；它是应急精确例外，不是准入 allowlist，也不阻止未知新版默认尝试已验证契约。

## 拟实施后的验证矩阵

这些是调查阶段的候选验证范围，不宣称已通过；本轮必做范围以已选实施计划为准。

| 类别 | 场景 | 必须结果 |
| --- | --- | --- |
| 离线新版本 | 任意未来/预发布 userAgent，必需契约兼容，响应多字段、model/effort 新值 | 可用，不因版本拒绝；原文和快照不漂移 |
| 离线旧版本 | 无 collaborationMode/list、核心 model/list 不存在、所需字段/模式缺失 | 区分可选能力关闭与核心启动拒绝；用户知道缺什么，不返回 TypeError |
| 读取边界 | data 不是数组、model 缺 id、重复 cursor、初始化非对象/缺诊断版本 | 有限时间内得到明确结果；诊断版本缺失本身不等于核心协议不可用；无进程泄漏 |
| RPC 错误 | method not found、invalid params、实验门禁、认证失败、原生内部路由超时 | 分类明确，不将所有 -32600 等同无方法，不把 KI-05 归入已修复 |
| 发送边界 | 已接收但响应丢失/缺 ID、错误 turn ID、steer 旧回合竞争、文案变化 | 不重复输入、不另起 turn/thread；send_unknown 明示 |
| 通知演进 | 新字段、新无关通知、新 item 类型；缺 turn.id、错 thread、未知终态 | 无关扩展不阻断；关键损坏不伪造终态；保留安全提示和原文证据 |
| 请求演进 | 未知 server request、损坏 questions、秘密提问、审批 | 明确拒绝或取消、无敏感数据暴露、不悬挂等待 |
| 本机真实旧版 | 独立固定 0.160.0（未在旧 allowlist）、0.161.0 | 先探测并记录支持/拒绝依据；只有真生命周期通过才说旧版兼容。不能因为 TS 文件相似就说通过 |
| 本机真实当前 | 默认 PATH 0.162.1 | 页面目录、创建、追加、interrupt/steer、停止、空闲/工作中恢复、plan 问答；原生 ID、模型/effort、原文、产物核对 |
| 升级窗口 | inspect 后更换隔离 CLI 指向新版本（不改全局） | start 的同一进程重验，不能沿用旧缓存掩盖不兼容 |
| 清理 | 成功/超时/坏协议/拒绝启动 | owned 子进程及临时认证链接均清理，用户原有环境不动 |

初期最低真实门槛建议：当前 0.162.1 完整 Codex 生命周期 + 至少一个未列入旧白名单但满足契约的旧版；未来版本只能用 fixture 模拟结构变化，不能称为真实未来版本验证。跨 Claude 路径按用户要求继续跳过。

## 本轮已有证据与来源

- 当前 PATH `/Users/alice/.local/bin/codex`，`codex-cli 0.162.1`。
- `tmp/2026-10-10-non-claude-reliability/native/`：直接 stdio 三个真实回合（首回合、追加、停止后原 thread resume）、空闲 steer/interrupt 的 `-32600` 拒绝已通过；两个进程均退出，认证符号链接已移除。这只证明当前版本局部基线。
- `ki75-red.log` → `ki75-green.log`、`ki75-types.log`：临时精确 allowlist 回归及类型检查，不能作为通用策略的完成证据。
- 本机三版本 `generate-ts --experimental --out tmp/.../protocol-<version>`，没有修改安装或全局配置。代码/接口生成成功不代表这些旧版本真实模型生命周期验证过。
- 串行验收 tab `w1B:t2N` / `ki75-accept` 已完成 0.162.1 页面基线及只读能力探测；实际启动仅 `codex --yolo`，显示 GPT-6.1-Sol high，不称它为 Astra。`ki75-acceptance/report.md` 记录页面创建/追加/恢复、原文核对、四种视口/主题截图和清理通过；这仍是临时精确版本实现的基线。
- `ki75-acceptance/compat-{0.160.0,0.161.0,0.162.1}/results.json`：三版本实际 initialize 都没有完整能力清单，`collaborationMode/list` 返回 plan/default；未知方法实际返回 `-32600 + Invalid request: unknown variant`，不能只认 `-32601`。feature/list 只取首 100 条（nextCursor=100），不称完整目录。没有发模型输入，三个只读进程与临时 home 均已清理。
- 官方 [App Server 文档](https://learn.chatgpt.com/docs/app-server)：本轮通过 firecrawl 搜索并抓取全文，保存 `app-server-docs.md`。初始化、实验 API、模型与功能目录说明用于区分“客户端 opt-in”“服务端可发现目录”和“行为已验证”。
- 实现依据：`apps/dispatcher/src/agents/codex/{driver,transport}.ts`、`apps/dispatcher/src/dispatcher.ts`、`apps/server/src/agents/codex/{adapter,view}.ts`、`apps/server/src/domain/{agent-directory,agent-selection}.ts`、`packages/protocol/src/commands.ts`。

## 已选策略与剩余边界

协调者依用户授权选择 B，并收窄为核心/所选功能契约校验，沿用既有错误展示。**本轮不建立三态能力框架、不全面改 UI，也不预造坏版本黑名单**；上文能力元数据方案仅保留为调查选项，不是本轮实施要求。未使用的可选探测缺失不能禁用 Codex，只有现有协议确实不能表达必要事实才扩展。正式实施与验收以 [新计划](../plans/2026-10-10-codex-contract-compatibility.md) 为准。当前精确 allowlist 临时补丁不能作为 KI-75 关闭依据；未来版本无法提前真实验证，契约通过不是永远兼容的保证。
