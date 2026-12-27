# 公网中转与手机工作台联调

2026-12-25 · 试验 · 承接[回环验证](lab.md)，基线 `fccfe4e`。仅使用用户批准的独立测试资源与合成数据。未部署到原站点，未授权任何人接入日常工作环境。测试分支上的 Pages 项目以 lab 作为自己的默认分支。Cloudflare 将这些测试部署显示为 production。

## 结果与限制

| 检查 | 观察 |
| --- | --- |
| 隔离 | 新建 1 个 Worker、1 个 SQLite DO 命名空间、2 个 Direct Upload Pages 项目。测试主站发布三版，沙箱一版。未更改已有 Worker、Pages、域名、订阅和权限。 |
| 分站 | app 的 /、/build.json、/sw.js 与构建文件一致，独立沙箱 /frame.html 经 308 到 200，正文一致。两站响应头 CSP 独立。主站禁止 eval，沙箱不能联网。 |
| WebKit | 390 × 844，模拟 Safari 与 standalone 标志。配对页宽度合适，均未打开 WebSocket。不能替代真机安装、系统通行密钥、键盘、网络切换、锁屏或后台推送测试。 |
| WSS | 普通 HTTP 与错误 Origin 拒绝，一次性邀请和 attach 重放被拒绝。真实协议客户端跑到加密握手并传输记录。曾在静置 15.8 秒后收到控制心跳回复，未单独证明 DO 已被驱逐再唤醒。 |
| 浏览器 | API 195 实验中 Chromium 虚拟通行密钥经真实 Pages、Worker、DO、临时 Mac Server 和两套合成适配器，完成两个目标各一次消息、委派与答复、项目和模型页、离线禁写、重载保留草稿、消息无重复及解除配对。 |
| 异常样本 | 部分 WSS 在建连后约 3 秒异常断开。独立的三条未认证空连接中两条在约 3 秒收到 1006，一条约 5 秒收到预期 4408。不同运行出现过配对未确认、消息未确认与动作回执丢失。统计中也能看到 clientDisconnected 和 responseStreamDisconnected，原因尚未定论。通过的浏览器走查有重连，脚本在写入前等待连接稳定至少 3.8 秒，产品未强制等待。 |
| 费用 | 用户已确认 Workers Free。未开付费、购买资源或绑定现有域名。账户订阅 API 无 Billing Read。请求数、断线次数、SQLite 行操作与账单口径不同，不能据此声称已验证零增量账单。 |

## API 195 与重连

Tunnel 仍为 1。`GET /api/companion/snapshot` 增加可选字段 `confirmedActions`，最多 32 个 UUID。仅包含当前设备和会话代次已确认接受的操作。取消请求被接受后仍需看任务是否到达终态。缺省为空，未知不能算成功。旧版适配器仍可提供快照，Web 与 Server 需同步升级。

```json
{"confirmedActions":["5d164311-d5aa-41f2-bae1-6e82f6ae11a0"]}
```

客户端以请求号与原目标核对，重连时按可见页重读。发送文字或委派任务以同号 run 为证据，只清除对应输入框中未再编辑的原文。答复或取消只认同号确认记录。问题消失可能是其他设备处理，不能单独用来解锁。查不到时保留人工核对，绝不自动重送。咨询记录进程内有效。假 Server 保留无确认字段的兼容样本，合成适配器返回成功记录。

## 复现顺序

仅在获准的隔离环境执行。参考[回环文档](lab.md)创建私有 LAB 和临时项目，保证 `VIBENCH_EDGE_LAB` 与 `VIBENCH_MOBILE_DIR` 属当前用户且均为 0700，全程 umask 077。保留两台站点的真实独立来源，不使用通配符。每次试验使用不同的十位小写十六进制后缀。不能接入真实项目、模型、个人素材或已有配对。

1. 在获准的账号新建两个无 Git 自动发布的测试项目。主站 `vb-mobile-后缀.pages.dev`、沙箱 `vb-frame-后缀.pages.dev`。Worker 名 `vb-relay-后缀`，WSS 为该 Worker 在自己 workers.dev 子域的 /ws。仅为该新 Worker 启用 workers.dev，关闭预览与正文日志。使用 `apps/relay/edge/wrangler.jsonc` 的模块、迁移和绑定，部署前覆盖名称并确认无同名资源。不要修改账户级子域。
2. 在可信本机一次性生成 32 字节随机值，按 base64url 无填充编码并加 `ri_` 前缀，以 0600 写入实验目录的 invite 文件。`INVITE_HASH` 只传 `vibench-relay:invite:v1`、空字节和完整邀请串的 SHA-256 十六进制摘要。`INVITE_UNTIL` 和 `LAB_UNTIL` 分别为邀请和试验结束的 Unix 毫秒时间字符串。本次邀请 20 分钟，实验 27 小时。`WEB_ORIGIN` 只填主站源。未设置 LAB_UNTIL 会沿用回环策略，云测必须设置。
3. 设置 `VIBENCH_SYNTHETIC_EDGE` 为上述后缀。`VIBENCH_WEB_ORIGIN`、`VIBENCH_SANDBOX_ORIGIN`、`VIBENCH_RELAY_URL` 为对应 HTTPS 与 WSS 地址，`VIBENCH_DIRECT_ORIGINS` 为空，`VIBENCH_BUILD_ID` 每版不同，`VITE_COMPANION=1`。同回环文档 build:hosted 和 pages-package 拆包，主站和沙箱单独发布。只上传清单内文件和所属站点的 _headers。核验 Pages 版本标记后再配对。
4. 仅在 Mac 需要且已信任该代理时设置 `VIBENCH_MOBILE_RELAY_PROXY`，格式为 `http://127.0.0.1:端口`。只影响显式移动实例的 WSS 注册、控制和数据连接，TLS 验证保持开启。测试浏览器可使用同一个代理。不要写入全局配置。
5. 在仓库根部执行下列命令。合成分支强制改用全新的测试套接字。预检只看未配对状态。完整验收使用临时私有目录内的一次性链接，需安装该工作区对应的 Chromium 和 WebKit。不要把测试链接发给用户或放进日志。

```sh
node apps/web/build/pages-trial.mjs --preflight
node apps/server/test/support/edge-trial.mjs --join
pnpm --dir apps/server test test/mobile-lab.test.ts
# 另一个同环境终端，在 ready 1 后
node apps/web/build/pages-trial.mjs 1
touch "$VIBENCH_EDGE_LAB/end"
```

6. 使用全新的实验时段单测空闲。确认合成 Server 已退出，设置 `VIBENCH_LAB_UNTIL` 等于 Worker 的 LAB_UNTIL，剩余时间需超过 24 小时。运行 `node apps/server/test/support/edge-trial.mjs --idle`。只保持控制连接和 20 秒一次的心跳，无监听端口、无消息正文、无真实 Agent。若需提前停止，创建 `$VIBENCH_EDGE_LAB/stop-idle`。观测写入同目录 idle.json，包含起止、最近采样、断线、计时缺口与收发数量。到达 24 小时、4,320 次发送、64 次连接尝试、收到设备连接或拒绝时停止。机器休眠或进程被终止会影响覆盖，不能仅凭墙钟认定通过。

## 实测与复查

通过 Cloudflare 连接器部署并读取 GraphQL，无需把用户密钥写入本地项目。时间窗口用 UTC，左闭右开。空闲探针从 2026-12-24 16:09:26 开始，最多 24 小时。云端入口在 2026-12-25 18:20:13 失效。前端静态站点不会随入口自动删除。

| 2026-12-24 UTC | Worker 请求 | DO 调用 / 错误 | DO 时长 GB-s | SQLite 读 / 写行 | DO 出站消息 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 测试资源 15:00 到 16:40，含多轮失败、重试、空闲 | 107 | 1,429 / 54 | 0.4611 | 3,617 / 1,240 | 1,194 |
| 其中空闲 16:10 到 16:40 | 无新完成记录 | 131 / 0 | 0.0791 | 270 / 90 | 90 |

- 首行 DO 的 54 个错误均属于断线，50 个 clientDisconnected、4 个 responseStreamDisconnected。未观察到 CPU、内存超限或致命内部错误。Worker 对同一时段报 0 个 errors，但 status 有 75 次客户端断开、2 次响应流断开。两个层级不能相加。关页、故意断网和异常中断都可能影响这些计数。仍需在不同网络和真机验证短连接。
- 当日 00:00 到 16:40 的账户聚合请求、DO 时长、SQLite 行数与测试窗口读数一致。数据会延迟，未完成的长连接不能按 0 次理解。入站消息使用休眠接口时会反映在调用统计里，平台对入站 WebSocket 消息的计费折算不会改变原始分析数。详见 [DO 分析](https://developers.cloudflare.com/durable-objects/observability/metrics-and-analytics/) 与 [计价](https://developers.cloudflare.com/durable-objects/platform/pricing/)。
- 将这 30 分钟乘以 48，仅作单宿主持续空闲的估算，约 4,320 次写行、12,960 次读行、3.8 GB-s，写行约占 Free 每日上限 4.32%。不能外推活跃流量或替代 24 小时记录。临时 8,000 次上限会与聊天共享，不能据此给正式环境定容量。

复测使用下列只读查询。变量 tag、ns、worker 分别从当前获准的测试账户、独立命名空间与脚本获取。start、end 使用带 Z 的 ISO 时间，分 UTC 日查询。不要把实际变量值提交到仓库。审查 idle.json 时检查最后更新时间、状态、断线、覆盖时间和最长采样间隔。仅依据进程存在或截止日期不能宣布完成。

```graphql
query LabUsage($tag:String!, $ns:String!, $worker:String!, $start:Time!, $end:Time!) {
  viewer {
    accounts(filter:{accountTag:$tag}) {
      workersInvocationsAdaptive(limit:32, filter:{scriptName:$worker, datetime_geq:$start, datetime_lt:$end}) {
        dimensions { status }
        sum { requests errors }
      }
      durableObjectsInvocationsAdaptiveGroups(limit:32, filter:{namespaceId:$ns, datetime_geq:$start, datetime_lt:$end}) {
        dimensions { status }
        sum { requests errors }
      }
      durableObjectsPeriodicGroups(limit:1, filter:{namespaceId:$ns, datetime_geq:$start, datetime_lt:$end}) {
        sum {
          duration cpuTime activeTime rowsRead rowsWritten outboundWebsocketMsgCount
          exceededCpuErrors exceededMemoryErrors fatalInternalErrors
        }
      }
    }
  }
}
```

## 代码回归

- `pnpm typecheck` 和 `pnpm api:contract --base fccfe4e` 通过。R1 已核对，假 Server 保留缺少可选字段的样本，旧 e2e 不依赖助手接口，合成测试覆盖有确认记录的分支。
- 未配置 remoteTestHost，回退本机。`pnpm test --changed fccfe4e` 首轮有 CLI 安装、设备安装、会话环境、herdr 断开重连四项超时。分别补跑 6、35、36、22 条通过。Web 逻辑 5,081 条通过，中转 107 条通过。
- `pnpm test:hosted --changed fccfe4e` 的登录用例首轮超时，停止该轮挂起进程。其余六个托管文件完成，构建 57 条通过。单独跑 hosted.test.ts 的 20 条通过。未将两次运行合记成首次全绿。现场见[偶发记录](../../flaky-tests.md)。
- `pnpm test:stories` 通过 777 条，跳过 8 条。新版回环另跑浏览器配对、隔离助手实机答复、任务、离线草稿与断开清理。未在公网使用真实模型、接管项目或开放生产权限。

## 限额与回滚

云测每天按 UTC 最多接受 8,000 次升级及入站消息合计。到期拒绝入口，同时按闹钟清理已有连接。此上限不包括平台在处理前已计入的请求、失败请求和其他项目。2026-12-25 核对 Cloudflare 全球公开 Free 规则，币种 USD。Workers 每日 100,000 请求，DO 每日 100,000 请求、13,000 GB-s、SQLite 每日 100,000 行写。账户共享，需同时核对 [Workers](https://developers.cloudflare.com/workers/platform/pricing/)、[DO](https://developers.cloudflare.com/durable-objects/platform/pricing/) 和 [Pages](https://developers.cloudflare.com/pages/platform/limits/)。后台聚合值会滞后，需单独核对账期及平台分析。存储行统计见上表，存储总字节数另验。

停用先停实验浏览器和临时 Server，结束探针并确认进程退出，再关闭该 Worker 的公开入口。过期拒绝请求不等于删除资源。按试验标识核对两个 Pages 项目与 DO，保留汇总证据后再处理测试资源，禁止批量删除或碰原项目。回滚前后端必须成对切回同一 API 版本。已使用凭据、临时配对链接、日志、截图均不入库。

## 2026-12-25 · 紧凑布局与第二组真机试验

本轮基线 `f675c97`。复用同一个中转模块和协议，另建独立测试来源及注册，避免替换运行空闲观测的主机。仅在用户授权的免费实验内使用。新入口 2026-12-26 18:00 UTC 到期，静态站需另行清理。只通过所属页面的配对框使用临时链接，不要在配对站输入真实项目资料。

- `VITE_COMPANION=1` 下，首用或恢复默认选择紧凑。保存过的舒展模式继续生效。紧凑顶栏 48、快捷栏 44、输入框单行 46、底栏 54 CSS 像素，底部安全区另计。图形内缩，点击目标至少 44 × 44。展开对话后待办不再向上覆盖状态区。搜索替换操作行，暂时收起输入框，关闭后草稿保留。键盘遮挡按 visualViewport 修正弹窗底边。
- 保留普通托管模式原标识。星蚀的未配对页只有通用字标，独立试验来源注明合成内容。页面和沙箱的摘要、来源、CSP 与本次构建一致。主站、沙箱各新增一次 Direct Upload，均未改动之前的实验站点。
- `pages-trial.mjs` 从首页粘贴链接进入，实测 Chromium 虚拟通行密钥、320/360/390/430 宽度及 844 × 390 横屏、按钮边界和交叠、密度往返、待办与搜索、草稿、双通道和解绑。完整走查通过，期间仍出现约 3 秒断线和重连。WebKit 模拟 Safari 与 standalone 开屏均无配对前中转连接。未覆盖系统剪贴板、真实通行密钥和输入法。
- R2 已确认字标组件和样式均纳入提交。R10 在首次测量后往返大小视口并旋转，另有独立回环测试模拟可见区域缩小、恢复和输入框、弹层可见性。仍需 iPhone 真机和内嵌页面验证。
- 远程测试机未配置，改在本机执行 `pnpm typecheck`、`pnpm test --changed f675c97`（5,081 项通过）、`pnpm test:stories`（777 项通过、8 项跳过）。`pnpm test:hosted --changed f675c97` 的 57 项构建检查通过，五个托管文件的 44 项通过，另一个文件的取消验证用例首轮超时，单文件复测 20 通过、1 跳过，见[现场](../../flaky-tests.md)。未把补测记作整组一次通过。

## 同域中转与主屏幕名称 · 2026-12-25 · 试验

基线 `05cce78`。同一台 Mac 上关闭应用代理后首页可用，独立中转域名超时，开启代理后握手成功。网页也可来自离线缓存。这个现象不能确定某部手机的网络状态。

- 托管构建显式设置 `VITE_COMPANION=1`、`VIBENCH_PAGE_RELAY=1` 和新的构建号。[转发文件生成器](../../../apps/web/build/pages-gateway.mjs)的 `gatewayFiles(build, until)` 只接受成对的试验域名及与中转一致的毫秒到期时间。把 worker 和 routes 分别作为应用站部署的 `_worker.js` 与 `_routes.json` 控制文件提交，不得混入静态清单。只匹配 /ws 与 /host-ws。沙箱和中转无需变更。移除时先撤客户端配置，待旧壳更新或到期再撤转发。
- /ws 只接受同源浏览器，/host-ws 只接受无 Origin 的原生客户端。两者只允许无查询的指定子协议升级。仅传浏览器的 Origin、Upgrade 和固定子协议，不传浏览器 Cookie、授权头或外部指定的目标。浏览器仅为构建指定的中转替换传输入口，升级未成功才在下一次连接切换线路。主机地址直连、配对链接核对、主机公钥校验、加密与请求重放规则不变。「检查连接」只在点击时发起空白握手，随即关闭，不发送任何身份或业务帧，也不能判断 Mac 是否在线。
- 可选的 `VIBENCH_COMPANION_NAME` 与 `VIBENCH_COMPANION_ICONS` 取公开展示名和干净的 PNG 目录，只读 apple-touch-icon、icon-192、icon-512、icon-maskable-512 四个文件，尺寸分别为 180、192、512、512。构建先换 HTML、清单和图标，再生成离线摘要。合成宿主和验收脚本传相同展示名。普通站点保持原有名称。不在这里保存个人图标、目录、账户或站点。旧主屏幕入口需用新版首页重新添加。演示仅回执，保留示例数据说明。
- 2026-12-25，Cloudflare 全球 Free，USD，未新增付费资源。转发额外占用 Functions 请求配额，静态文件不走转发。参考 [Pages 高级模式](https://developers.cloudflare.com/pages/functions/advanced-mode/)、[路由](https://developers.cloudflare.com/pages/functions/routing/)和[计费](https://developers.cloudflare.com/pages/functions/pricing/)。
- `node --test apps/web/build/pages-{gateway,package}.test.mjs` 两项通过。公网 WebKit 模拟 Safari、主屏幕，点击前无长连接，点击后各一次握手。Chromium 虚拟通行密钥在浏览器直连和走代理两种情况下均完成过双路回执、待办、草稿、离线恢复和解绑。前期出现约 3 秒断连，代理注册后等待首页曾超时，独立会话复测通过。随后 Mac 经代理连接独立域名时也出现 TLS 失败，浏览器切换网络仍无法登录。合成宿主也启用 `VIBENCH_PAGE_RELAY=1`，让控制通道和数据通道经同一站点转发，保留原注册与配对 URL。仅在隔离目录、试验编号、站点、已注册中转四者符合条件时生效。最终直连两端仍有超时，代理两端的完整复测通过，期间有短断线。尚未验收实体 iPhone、真实模型和持续稳定性。
- 未配置远端测试机，回到本机。类型、API 195 指纹、777 项故事通过（跳过 8）。单测中 Web 5,082 项通过，Linux 安装脚本一项超时，补跑该文件 35 项通过。托管六文件 55 项通过，取消通行密钥验证用例超时，停止挂起测试后单文件 20 项通过、1 跳过。已记入[偶发失败](../../flaky-tests.md)。构建首轮发现未配对页提前加载校验库触发 CSP 告警，改用编译期类型核对，保留原策略，重跑 57 项全部通过，相关 Web 单测 166 项通过。R2 已检查新增文件。

## 2026-12-25 · 两个真实回答与移动手势

试验。在上一版手机得到的只有合成宿主的收件确认，快照也不提供私人画面。这条路径保留给自动化。真实入口单独构建，要求 `VITE_COMPANION=1`、`VITE_COMPANION_LIVE=1` 和现有展示名、图标选项。构建选项仅控制界面，不授权访问。不要将这个入口接到合成宿主。未接管桌面、用户项目、Claude 会话、正式站点或正式中转。费用与回滚条件沿用上节，未变更 Free 范围、临时上限和到期时间。未取得账单明细，主动咨询占用已有账户额度。

- 主机启动与边界见 [Server 实现说明](../../docs/server-internals.md#手机专用宿主)。保留注册，中转背后的真实主机有独立密钥、通行密钥数据库及本地数据。必须核实主机切换后一次性重新配对。不得迁移演示身份、绕过公钥校验或重放旧消息。停止父进程可停用。手机侧正常断开只清理该设备。回滚时停止真实入口，切回与合成宿主匹配的旧构建和旧目录。
- 首屏 HTML、认证中、登录、存储异常、配对界面共用构建展示名。仅公开品牌图标。私人图像与影片从配对后端按偏移取块，限制 10 MB，校验长度、偏移与 SHA-256。中断时重取本块，拒绝访问不重试。仅用内存 Blob，离开释放，后台与离线暂停。系统减少动态效果时保留静帧，自动播放被拒时允许点按播放。
- 消息按时间排列。只在底部跟随新回复，手指滑动时不强拉，搜索和两路阅读位置分开。仅立绘与把手改变布局，正文用系统滚动。离线或请求未知时不可重复发送。独立咨询一次只接一轮，断开恢复读取快照。等待、失败、空回复与送达分开。
- 端到端在空配置和虚拟通行密钥下执行。真实线上中转、Mac 本机模型和已登录的独立 Codex 回答不同的固定算术题，切换与重载后未串线。另关停并重启同一隔离主机，浏览器无需重新配对，助手答案保留。检查影片时间进度、暂停与播放、减少动态效果、离线禁发与恢复草稿、断开。一次公网等待配对面板超时，独立复测通过。网络抖动仍可能影响连接。
- R10 在已配对页面依次切换 390×844、360×740、430×932、390×844，模拟键盘后复原。为单条回答在浏览器中临时增加高度，真实触摸事件模拟上滑和下滑，首轮滚动位置 680 → 775 → 641。刷新保持位置，回到最新可用。WebKit 模拟浏览器与主屏幕入口均未见旧标题。仍需实体 iOS 的启动快照、键盘、滚动惯性、通行密钥和长期网络验证。
- `pnpm typecheck`、`pnpm api:contract --base 73a2f73` 通过，API 195 和 Tunnel 不变。远端测试机未配置，回退本机。按 73a2f73 增量单测通过，Web 5,082、Server 3,305。故事 777 通过、8 跳过，托管 75 通过、1 跳过，构建 57 通过。追加素材用例单跑 3 条、宿主和中转三文件单跑 37 条通过。已核对 R2 新文件。没有改 Dispatcher 或通用会话逻辑。

## 2026-12-25 · 安装图标与配对结果

试验。手机曾显示单字母，连接恢复后已经配对，不能凭此前的错误标题认定网络异常或链接无效。没有更换登记、站点、应用 ID、密钥、已配对主机及使用上限。沿用本节之前的隔离环境与费用边界。

- 伴随构建将 180 像素 PNG 显式声明为 Apple 主屏幕入口，在根目录提供带尺寸、无尺寸及 precomposed 三个文件。清单图标换用新的专属 URL，旧的页面内小图地址保留。启动名称与离线摘要均在替换后生成。公开图标单独绘制，不能放入私人素材。已有设备无需重新配对，不保证系统刷新已安装的图标。
- 之前版本协商、核对链接与登录凭据缺失共用一个错误标题。现在区分阶段。网络断开导致链接状态未返回时，恢复连接后再次核对主机和链接，绝不重复注册、登录或业务写入。模拟中断后检查只读了两次状态，未调用系统验证、未保存配对。保留身份错误、过期与明确拒绝的现有分支。
- 线上 HTML、清单、启动文件和 7 个图标文件逐字节比对通过。首次 WebKit 请求有一次图片加载错误，增加逐请求诊断后浏览器与独立模式均得到 PNG 响应，解码 180、192、512 和遮罩 512 四个尺寸，无配对连线。没有用户设备截图，旧入口的图标仍待实机确认。
- 基线 b1f7eeb。未配置远端测试机，本机类型、API 195、Web 5,088 项和故事 777 项通过，故事跳过 8 项。托管增量首轮遇到登录与 WebKit 加载样式超时，结束该轮挂起的 Vitest 后分别单文件补跑 20、50 项通过。已记入[偶发记录](../../flaky-tests.md)，不计为托管整轮通过。

## 2026-12-26 · 配对副本与每日版面试验

API 197 的快照可以给出 `projectAccess` 和 `edition`。后者仅含 atlas、bloom 或 noir 和 1 至 999999 的整数种子。示例消息如下。独立咨询省略 project，项目消息可以指定 status、review 或 edit。不能传目录或 shell 选项。

```json
{"target":"codex","generation":"test","threadId":"thread","requestId":"1d6ee6de-ee61-4ff7-a291-dc272d22e23c","project":"review","text":"检查界面入口"}
```

- Mac 手动制备绑定单把配对钥匙、提交、限时清单的 base 与 work。未配置时项目入口消失，拒绝模拟授权。编辑器只把必要代码片段传给独立的 Codex 临时线程，禁用本机工具。文本替换必须唯一且存在于本次已读片段，写后回读。每次最多一次替换。没有合入或执行入口。撤销时移走本机 grant.json 并停止活动请求。移除当前配对会阻止后续请求。
- 在项目菜单切换范围。检查与编辑的草稿单独保存，项目操作不排队、不重播，快照中的 task 区分项目回执。发送状态不使用模型。版本不一致时协调更新主机和网页，回滚时成对恢复 API 196。
- 移动编辑层用文档坐标，重点复核旧偏移残留、候选栏回落、手势、缩放及长文。iPhone 主屏幕与 Safari 的物理键盘遮挡仍需验收。每日界面按受限参数本地绘制，文字只解析加粗和行内代码，不执行模型 HTML。
- 本机验证覆盖类型、API 指纹、受影响单测、浏览器套件、Chromium 与 WebKit 各 22 项，原生 Codex 使用本机回环模拟响应验证读改回读。远程测试入口返回 75，hosted 选择器未命中。本次未更改普通 Dispatcher 会话、Claude 或中转预算。按 kb/docs/verification-steps.md 后续用 stack 核对普通会话的创建、取消、恢复，手机无权附加到该会话。
