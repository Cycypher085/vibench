---
created: 2026-10-29
tags:
  - api-version
  - hosted-pwa
  - specification
---

# 接口版本闸门与旧页面提示

属于 [托管 PWA 与端到端加密中转](index.md)第 1 期；跨期协议以总 plan 的 Tech Design 为准。本期不依赖 relay。以下路径中标「新增」的为拟建文件，不表示代码已存在。

## PRD

### 目标与范围

Web 在使用不匹配的 Server 接口前停下来，避免旧页面继续发送变更操作。接口和隧道分别有版本，统一查询始终可读；结构变化忘记升版本会在测试中失败。本机旧标签页显示刷新提示并保留草稿。托管模式两种方向的文案和一次 reload 状态机在本期用测试/故事做好，第 3 期接真实隧道。

不做隧道、配对、云端发布、live 部署或接口兼容窗口。不修改 Dispatcher 兼容政策。

### 验收标准

1. 不登录也能查询四个固定版本字段；Dispatcher 与构建号变化不阻断业务。
2. 两个参与比较的版本都一致才执行新客户端请求；旧版写请求在业务副作用前被拒绝。
3. 每个请求（包括产物、错误响应）与每次推送建连都核对版本；重连和回前台重新核对，失败不写缓存。
4. 本机页面 mismatch 显示“页面版本已变化，请刷新”；草稿保留。托管页面主机落后/网页落后各有规定提示；网页落后每目标版本仅自动刷新一次。
5. 改 HTTP 类型、SSE/Web Push 类型或请求 schema，未增加 API_VERSION 时测试失败；注释/格式变化不误报。
6. 本机密码登录、已有健康检查与默认测试入口不因引入版本机制失效；基线之前的旧页面需要手动刷新一次，不能把它计作提示机制验收。

## Tech Design

### 现状与方案

`packages/http` 当前只导出类型，`PushEvent` 位于 `src/stream.ts`、`PushNotice` 位于 `src/push.ts`；请求 schema 在 `apps/server/src/http/schemas.ts`，有些路由内联 zod。`createHttpApp` 的中间件先验登录；`PushStream` 忽略 ping，遇 ready 就调用同步逻辑。Web API client 在 send 内捕获所有 fetch 错误并转 network_error，需要保留新的闸门错误分类。`deploy/live.ts:waitHealthy` 使用匿名 `/api/auth/me` 的 401 判活，不能无意改成 428。

本期先交共享契约，再交 Server，再交 Web。新建 `@vibench/connection` 的纯版本入口，避免使 http 类型包依赖运行时。不引入数据库迁移。

### 固定接口契约（Server 与 Web 的交接点）

`packages/http/src/version.ts` 新增并 type-export：

```ts
interface VersionInfo {
  apiVersion: number;
  tunnelVersion: number;
  dispatcherProtocolVersion: number;
  build: string;
}
```

`packages/connection/src/version.ts` 新增值 `API_VERSION = 1`、`TUNNEL_VERSION = 1`，及 `parseVersionInfo(unknown)`、`compareVersions(client, server)`。解析要求恰好上述四字段、三个正安全整数、build 长度 1–128；不接受 null、小数、数字字符串、未知形状。compare 返回 `equal | host_older | web_older | mixed`：两个版本分别比较，均不大于且至少一个小于即 host_older；均不小于且至少一个大于即 web_older；一高一低 mixed。Dispatcher/build 不比较。

| 面 | 固定行为 |
|---|---|
| `GET /api/version` | 200，VersionInfo 原对象；无需登录、不验请求版本；`Cache-Control: no-store`，两版本响应头照常 |
| 请求版本 | `X-Vibench-Api-Version`、`X-Vibench-Tunnel-Version`，十进制正整数；两者都必须有效且相等 |
| 响应版本 | 所有 `/api` 的成功/失败/404/文件/204 都带同名两头；不能仅在成功分支设置 |
| SSE | `/api/stream?apiVersion=1&tunnelVersion=1&sessionId=…`；版本只放无秘密 query，鉴权仍 cookie。第一条 `{type:'ready', versions:VersionInfo}`；后续消息保留现有结构 |
| 原生文件 GET/HEAD | `…/file?apiVersion=1&tunnelVersion=1` 可代替自定义头，供本机 img/iframe/a/download 使用；一般 JSON API 不接受 query 代替头 |
| 缺少版本 | 428 `version_required`；畸形、重复 query 或头/query 冲突为 400 `invalid_version`；有效但不符为 409 `version_mismatch` |

这三种错误信封永久为 `{error:{code,message},versions:VersionInfo}`，不包含 detail/重定向 URL，Web 在未知业务 JSON 解码前识别它。版本中间件位于登录、cookie 续期、body 解析与业务路由之前；版本查询例外。HEAD 的错误无 body，Web 从头获知并重查 `/api/version`。所有版本失败 no-store，不能只在客户端拦截。

健康检查的窄例外：网络本机匿名 `GET /api/auth/me` 没有版本且没有登录 cookie 时，保留 401 unauthorized 并加版本头；有 cookie、带错误版本或隧道来源不豁免。`/healthz`、Dispatcher、`/agent/v1`、`/cli` 不属于 Web API 闸门。e2e/Server 测试 helper 默认注入正确版本，只有明确测试缺失时移除，不能为整个测试环境关闸门。第 3 期传入可信隧道标记后继续同规则。

SSE 在建立时先校验 query；ready 必须先于任何业务事件。扩展 `PushEvent` 的 ready 字段属于本期 API_VERSION=1 基线；旧 EventSource 无法读取 HTTP 409 body，所以 Web 在建流前查版本，在 onerror/超时后再查，发现 mismatch 后 stop，禁止原有 5 秒重试计时器继续拉起。ready 缺失/未知结构也阻断并重新查询，不能当网络恢复去补拉。第 3 期隧道适配器还可直接读 response 版本头。

Server build 由新增受控 `VIBENCH_BUILD_ID` 提供（开发缺省 `dev`，限定字符与长度）；发布脚本生成 git SHA，在第 2 期 live 启动装配中传入。第 1 期测试注入固定 build，不为了这个诊断字段部署 live。Web 构建用相同公开 build id。新增变量不允许从 live.env 覆盖路由/身份。

### 指纹与升版本流程

新增 `packages/connection/contracts/api-history.json`：每项 `{apiVersion, fingerprint, files}`，首次提交为版本 1 基线；新增 `scripts/api-contract.ts` 与相应测试，归共享契约提交。输入包括：

- `packages/http/src/**/*.ts` 的声明（含 VersionInfo、PushEvent、PushNotice）；
- `apps/server/src/http/schemas.ts` 的请求 schema；
- 新增 `apps/server/src/http/api-contract.ts` 的路由/方法/请求类型/状态码清单，以及仍内联在 app 的请求校验表达式。实现时先盘点，不能漏掉内联请求；可将这些请求 schema 搬回 schemas.ts，行为测试保持一致。

使用 TypeScript AST 的规范 token/节点序列排除注释、空白和位置，按相对路径排序，SHA-256。不能直接 hash 整个 app.ts（会把无关业务实现当接口），也不能只 hash导出类型名而忽略成员。新增/删除文件都影响指纹。请求/响应语义变更仍由审阅升版本，不能拿指纹没变当豁免。

流程：改契约 → API_VERSION 增加 → 运行新命令 `pnpm api:contract --record` 追加对应版本记录。普通 test 只读、从不写基线。record 拒绝覆盖既有版本；测试断言历史版本严格递增、当前等于最后记录、指纹一致；另以 Git 基准验证历史前缀不可改（本地对 HEAD，CI 对目标分支 merge-base，脚本明确传 `--base`，无基准不能报告历史保护通过）。用临时 git fixture 测试“同版本重录/改历史”失败。该约束不能对抗有意同时篡改测试的代码，只防日常遗漏。

TUNNEL_VERSION 在第一期保留为 1；第 3 期第一次落地帧作为版本 1 基线，之后 frame schema/语义变更递增。relay 外层有独立的 relayProtocol=1，不混入 API 指纹。

### Web 对接与草稿

新增通用 `VersionGate`（具体文件组织由 Web 任务定），runtime 创建后包装 fetch 和 EventSource。能力包括 `check()`、`inspectResponse()`、`inspectReady()`、`state/watch`；单飞版本查询，状态为 checking/equal/mismatch/unreadable/offline。只有 equal 发业务请求；离线保留数据但禁止写。查询自身用原始 fetch，避免递归。每个返回响应仍重新核对，不能只依赖先前 check。对 401 先处理版本，再触发登录跳转。

`ApiClientOptions` 保留已有注入点；send 捕获时保留 `VersionMismatchError`、`OutcomeUnknownError`（后者本期只预留分类边界，不实现隧道），不得改成 network_error。查询重试函数明确不重试版本错误；mutation 保持不自动重试。产物 URL 加版本 query；fetch 读文本走相同响应检查。可直接访问的文件无法由浏览器元素检查头，但 Server 入口闸门必须阻止不匹配读取。

本机 mismatch：顶部/整页阻止变更、显示刷新按钮与版本，不自动 reload。托管模式对 host_older 直接显示升级主机；web_older 仅在可信版本确认后自动刷新一次（本期用假的可信 transport 测）；mixed 或解析失败只显示无法连接/版本组合。错误提示不得含未验证的主机名。

刷新前持久化现有 issue 编辑、消息/回复、plan 批注、会话创建等草稿；Web 任务先盘点现有草稿 store，统一暴露 flush，不凭空另建一套业务草稿。`sessionStorage` 保存每标签的 reload 标记，IDB/既有草稿持久层保存草稿；标记先写后 reload，键含 hostId+relayOrigin+目标两个版本。页面 reload 后仍 mismatch 不再刷；不同目标版本允许一次。写存储失败显示手动刷新并告知草稿尚未保存，不能直接刷新丢内容。断开主机在后续期清掉这些草稿与标记。

首次启动、online、visibility 回前台（无论后台时长）先 check 再恢复请求/流；对高频事件做单飞。主机重启造成旧响应/旧 ready 迟到时，用连接 generation 丢弃；版本不一致先停止流与正在重试的读，再显示提示。不删除草稿、不注销 passkey。

FakeServer 实现 version 路由/头/ready；通过 world 的版本 fixture 覆盖 mismatch，不直接手改真实 Server 常量看 UI。Storybook runtime 使用同一个闸门接口，浏览器 reload 以可断言假函数代替。

### 实施步骤

- [x] 1. 先写共享版本解析/比较/指纹行为测试、fixtures；实现 connection/version 与 http VersionInfo/ready，生成首次基线。共享包和根脚本单独提交，原因写明“统一版本契约”。
- [x] 2. Server 先写 `test/api-version.test.ts`，补 stream 顺序与 helper；验证错版本 POST 没有副作用，再实现入口/响应头和版本查询、更新 `kb/docs/server-api.md`。
- [x] 3. 签收 Server：给 Web 交付版本查询样例、错误/文件/204 的头、ready JSON、健康检查例外；列出真实测试输出。此时 Web 任务才开始。
- [x] 4. Web 先测版本状态机、reload 持久化、草稿 flush、query retry；再实现 runtime 注入、文件 URL、推送握手与页面提示。新增/改状态写故事断言。
- [x] 5. 相关测试通过后，按改动包各跑一次全量和类型检查（跨包由收尾者统筹一次全量）；Web 故事截图，归档 `tmp/<date>-api-version/`，记录浏览器清理。不得部署 live 验旧页。
- [x] 6. 更新模块 AGENTS、Storybook 文档；协调者勾选步骤并接续第 2 期。

### 测试与验证

| 先写行为用例 | 断言 |
|---|---|
| 查询固定形状 | 未登录、请求携带错误版本仍 200；no-store；invalid payload 不猜方向 |
| 全响应面 | 正常 JSON、401/404/500、204、206/416、HEAD 均有版本头；中间件错误也有 |
| 副作用防护 | 错版本发消息/新建 Issue/密码登录在业务执行前拒绝；库行数、Dispatcher 命令、密码 throttle 不变 |
| 缺失与畸形 | 428/400/409 区别；query/header 冲突、重复 query、0/负/NaN/超安全整数拒绝 |
| 健康兼容 | 匿名无版本 me 仍 401；有 cookie 不豁免；正常 login 先走 version 并带头成功 |
| 流 | query 不匹配不订阅 bus；ready 带版本且在业务事件前；错误不无限 EventSource 重试 |
| 指纹 | 改字段/可选字段/PushNotice/内联请求/schema/路由清单失败；只改注释格式通过；增版本追加通过；覆盖历史失败 |
| 前端状态机 | 每请求校验；请求发出后 Server 升级不消费旧业务；401 mismatch 不跳登录；前台和重连单飞查询 |
| 刷新 | 同目标只一次，重新加载仍不符停住；新目标允许；草稿恢复；存储失败不刷新；mixed 不猜方向 |
| 故事 | equal、本机旧页、主机旧、网页旧且已刷、未知响应、查询断网、草稿无法保存都有断言 |

定向命令由对应包执行：Server `pnpm exec vitest run test/api-version.test.ts test/stream.test.ts`；Web `pnpm test:logic test/version.test.ts`，故事用 `STORIES=<版本故事路径> pnpm test:stories`。新文件名以实施交接为准，记录最终实际命令和通过数。

### 风险与待定

- **基线前旧标签页**：不能让从未含版本代码的页面出现新 UI。首次上线要手动刷新一次；需要协调者在发布说明标出，不因此放行缺版本写请求。
- **现有测试 helper**：广泛增加默认请求头会触及共用设施；收尾只跑一次全量，确认所有故意无版本用例仍真的无版本。
- **草稿盘点**：实现者列出已覆盖的草稿 store 与恢复测试；没覆盖的不能笼统写“已保留全部草稿”。
- **指纹的边界**：结构检测加人工语义审阅；历史基准检查依赖 Git，打包源档无 Git 时只能做当前结构检查并明确报告。
- **Dispatcher 版本**：从现有 `@vibench/protocol` 读取，不写死 10；升级 Dispatcher 不触发 Web mismatch。
