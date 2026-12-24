# 移动工作台 · 回环联调记录

2026-12-24 · 试验 · 基线 `771bea1` · API 194，Tunnel 1。见[计划](index.md)。仅用于独立、单人、临时实例。不要把以下变量放进用户日常服务。没有创建云资源、配置自动发布或改动现有站点。

> 本页保留 12 月 24 日回环环境的结果。后续 API 195、独立站点、公网故障与费用口径见[12 月 25 日联调](edge-trial.md)。

## 复现

使用仓库要求的 mise、pnpm、Bun 和已登录的 Codex。实测 Apple Silicon，Node 24.23.0、pnpm 10.15.0、Bun 1.4.5。先按仓库说明安装工作区依赖。以下命令在仓库根执行，用同一 shell 环境，工具单独安装在工作区外。不要向其他人传递实验目录、邀请或配对 URL。

```sh
umask 077
export LAB="$(mktemp -d)"
export VIBENCH_EDGE_LAB="$LAB/edge" VIBENCH_MOBILE_DIR="$LAB/s"
mkdir -m 700 "$LAB/tools" "$VIBENCH_EDGE_LAB" "$VIBENCH_MOBILE_DIR"
git init -q "$VIBENCH_EDGE_LAB/example"
printf '{"private":true}\n' > "$LAB/tools/package.json"
pnpm --dir "$LAB/tools" add -D miniflare@5.20261217.1 wrangler@4.177.0 @cloudflare/workers-types
export EDGE_TOOLS="$LAB/tools/package.json" WRANGLER_SEND_METRICS=false
node apps/relay/edge/check.mjs
"$LAB/tools/node_modules/.bin/wrangler" deploy --dry-run -c apps/relay/edge/wrangler.jsonc --outdir "$LAB/out"
```

先启动同机常驻助手适配器。缺少此服务时仍可进行 Codex 咨询。用下面的环境构建，通过环回地址测试。只用新建的 Git 目录和合成问题。保持 Unix socket 路径短于系统限制。

```sh
export VITE_COMPANION=1 VIBENCH_WEB_ORIGIN=http://localhost:4623
export VIBENCH_SANDBOX_ORIGIN=http://127.0.0.1:4701 VIBENCH_DIRECT_ORIGINS=''
export VIBENCH_RELAY_URL=ws://127.0.0.1:15987/ws
pnpm --dir apps/web build:hosted
node --test apps/web/build/pages-package.test.mjs
node apps/web/build/pages-package.mjs "$LAB/sites"
node apps/relay/edge/check.mjs --lab & relay=$!
bun apps/dispatcher/src/consult-service.ts & consult=$!
pnpm --dir apps/web preview:hosted --port 4623 &
# 等待 loopback relay ready 和浏览器预览就绪
pnpm --dir apps/server test test/mobile-lab.test.ts
```

最后一条在前台等待。Server 使用真实配对与隧道、临时项目和替身 Dispatcher，测试 Issue 仅用于列表。另一个终端在同一个实验目录取 `pair-1` 交给本机临时浏览器，用通行密钥注册。不要把链接写到日志。若过期可在本机创建空文件 `new1` 取 `pair-2`。在实验目录创建 `end` 文件结束 Server，最多运行一小时。按启动时的进程号和工作目录确认后关闭各自的预览、适配器、咨询和中转。通过 `kill -USR2 "$relay"` 查看本地合计。不要在真实服务设置实验目录。咨询程序继承本机登录，可能消耗已有模型额度。需要代理时仅为它设置已信任的 HTTPS_PROXY。

## 接口与边界

- VITE_COMPANION 只切换 hosted 根页面。移动 Server 单独设置 VIBENCH_MOBILE_DIR，对隧道 HTTP 仅开放版本、登录配对、退出及五个接口。无配对、非隧道、套接字或密钥不属当前用户、权限过宽或数据过期均拒绝。助手和 Codex 服务分别提供 assistant.sock 和 codex.sock，各配同名 .key。勿把该变量直接套在已有的多用户服务上。
- `GET /api/companion/snapshot?target=assistant` 或 `target=codex` 返回 threadId、generation、revision、observedAt、runs、waiting、models。`GET /api/companion/desk` 按项目展示 Issue 和 Coordinator 的进度、待答数与短摘要。仅预填新任务，用户检查后另行提交。禁止借这里接管、重启已有高权限会话。
- `POST /api/companion/messages` 和 `POST /api/companion/actions` 严格检查字段。前者带 text 和可选任务种类，后者带 kind、targetId、version，回答另带 answer。共用服务端给出的 threadId、generation，目标 target 和客户端新建的 requestId。响应带 requestId、messageId、state。409 时复核，不明结果冻结发送，前台恢复先查快照。示例中的版本和标识需要从当前快照取得。

```json
{"target":"assistant","threadId":"mac","generation":"generation-from-snapshot","requestId":"13f2f07a-4610-4b39-bd78-cf325115b3f9","text":"先问我出发日期，再拟行程","task":"draft"}
```

- `GET /api/companion/asset?slot=poster&offset=0` 仅允许 poster、film 和 icon 三种槽位。解密后分块校验长度和 SHA-256，在浏览器内存中用 Blob 播放，缺失时纯色渐变回退。构建目录不接受个人主题包。聊天、手记和待核对键使用标签页存储，按主机及配对代次隔离，解除配对清理。外观偏好单独保存。减弱动态时不加载视频。
- Codex 采用独立进程、临时空目录、临时线程与只读沙箱。禁止常规启动参数、恢复、动态工具、MCP 和自动提权。核对启动返回值，不支持时关闭。由首次发言的设备绑定，单进程保留最近 40 条、1024 个请求键。进程重启失去会话。上游普通 Issue 走不同权限链，未开放给手机。模型及推理档来自运行时目录，当前只展示。项目执行、模型切换和跨进程恢复需另验。未对正常 Dispatcher 的安全边界作推断。

## 中转与费用

入口只接受 /ws 升级，固定 Origin，主机凭证单独校验。同一 SQLite DO，使用休眠 API，临时路由随连接保存。只保留主机标识、凭证摘要、撤销状态和 14 天聚合数。一次性邀请在本地生成。云端另配 WEB_ORIGIN、INVITE_HASH、INVITE_UNTIL，默认无公开路由。管理接口仅供内部绑定。每连接每秒最多 128 帧、1 MiB，单对象每日 8 万次升级与入站消息合计上限。70% 与 90% 仅返回内部预警等级，尚无账户级自动降频。平台收取的请求、CPU、读写、时长与该计数口径不同。

本地独立协议测试 7 次升级、12 条消息、1,428 字节。最后一次全流程样本 10 次升级、798 条消息、7,680,107 字节，含动效与重载。Wrangler 仅 dry-run，压缩 123.52 KiB。上述数据无法证明真实费用。上线前核实 Workers Free、共享用量和现有资源，未确认时停止。按账户汇总测 24 小时空闲与活跃、限流、慢读背压、对象休眠唤醒、告警和故障恢复。超额只允许停止远程服务。2026-12-24 核对 [Workers 计价](https://developers.cloudflare.com/workers/platform/pricing/)、[DO 计价](https://developers.cloudflare.com/durable-objects/platform/pricing/)、[休眠](https://developers.cloudflare.com/durable-objects/best-practices/websockets/)、[Pages 限额](https://developers.cloudflare.com/pages/platform/limits/)。

## 交付检查

1. 通过 pnpm typecheck、独立 Worker 类型检查、`pnpm api:contract --base 771bea1`、协议客户端握手/错误来源/重放/超限/重连/撤销、打包负例、Web 逻辑和 57 条构建测试。模拟手机 360/390/430，验证配对、真实两轮咨询、对话隔离、项目摘要、委派追问与计数、断网草稿、减弱动态及断开清理。咨询在助手套接字离线时可继续，单独验证中断。模型目录可见不等同于驻留或推理。
2. 无 remoteTestHost，远程测试返回 75。改用本机。`pnpm test --changed 771bea1` 中安装、会话环境测试补跑通过，herdr-bridge 不同用例仍有约 2 秒超时。stories 中键盘用例补跑 14 条通过。补齐浏览器后，hosted 配对 20 通过 1 跳过、推送 8 通过、沙箱 4 通过。未宣称全套通过，见[偶发失败](../../flaky-tests.md)。
3. PWA 主站仅取新目录 app，sandbox 站点仅取 sandbox。构建前替换两个 HTTPS 来源、WSS 地址和唯一 VIBENCH_BUILD_ID。打包脚本只接受可信本地构建，检查摘要、独立来源与 CSP，分别生成 [_headers](https://developers.cloudflare.com/pages/configuration/headers/)。不上传父目录。授权后验证 /frame.html 跳转、CSP、离线壳、版本回滚、预览分支白名单和账户限额。未部署。iPhone 加到主屏幕、冷启动、锁屏切网、键盘与通知待验。现阶段为前台轮询，支持 ?question= 问题定位，未接入助手后台推送。
4. 在获准的独立环境按[走查](../../docs/verification-steps.md)用 pnpm stack 验证真实 Claude 的第 1、3、4 至 8 步，并对照普通 Git Issue 的 Codex 启动、追加、停止与恢复。此次未连接正式项目。回滚时先停止独立实例、撤销临时配对，移除实验开关，按原版前后端成对恢复，避免 API 版本混用。不要通过解除移动限制让现有实验配对进入普通实例。
