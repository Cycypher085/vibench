# 移动工作台 · 外部常驻助手与独立 Codex 会话

2026-12-24 · 提议，尚未实施。基线 reorx/vibench @ 704c6d7027f3f1e937333e9f1a50c2af47095467。用于个人 fork，保留 master 跟踪上游。这里只定义通用接口和合成测试。私有适配、身份、对话、机器路径和主题素材不进公开仓库。

## 用户路径

从主屏幕打开，首屏先呈现待答事项和运行中任务。固定两个可直接进入的目标「常驻助手」「Codex」。每个目标保留独立草稿、上下文和可用性。默认回到上次使用的目标，发送按钮标出收件方。离线时保留草稿，禁止自动改投或重发。保留 Coordinator 列表、项目、Issue、接管与 Recap 入口。助手已有调度器，免经 Coordinator 二次分派。Codex 独立启动，助手崩溃不影响它。

## 先验证的两个条件

1. 阅读根和各模块 AGENTS.md、kb/docs/{glossary,server-api,testing,deployment}.md。用隔离的开发实例、测试项目和合成数据，核对 Apple Silicon、macOS 15+、工具版本和 Codex 登录可用性。跑通原版 Git 项目 Issue 单独启动 Codex、回复、停止、恢复。查清手机是否有同一入口，缺少时复用 Server 现有操作加快捷入口。列出运行时支持的模型和推理档，失效时明确提示。避免假定能接管已有桌面会话。
2. 检查 apps/dispatcher/src/agents/codex/handshake.ts 的 approvalPolicy=never 和 sandbox=danger-full-access。先在隔离环境实现服务端强制的远程只读配置，限制工作目录、网络和工具，检查启动、恢复、换模型、子进程、MCP、终端与既有高权限会话。隔离整个移动实例，禁止借其他 API 启动高权限任务。无法证明限制生效时关闭远程执行。开发写入另开经明确授权的 worktree 会话，验证越界写入及提权会被拒绝，未支持审批时拒绝操作。不得更改原有用户实例。

## 实施顺序

- M1 复用 apps/web 的移动首页、连接版本检查、HTTP 客户端和事件订阅。apps/server 新增默认关闭的本机适配器，固定主机、超时、熔断、独立健康检查。仅支持同 Mac 常驻助手。Web 不连接助手。不同设备支持留待后续，暂不改 Dispatcher 协议。
- M2 在 packages/http 单独提交类型。下列为候选契约，先查现有命名、鉴权和 API 版本规则。Server 运行时严格校验，绑定已配对设备和会话，拒绝未知字段及任意 URL、命令、路径。助手状态故障不能阻断主页面或 Codex。

| 操作 | 输入与返回 | 失败处理 |
| --- | --- | --- |
| GET /api/companion/snapshot | 返回 revision、observedAt、health、threads、waiting、runs、models 的精简快照 | 超时显示最后观测时间，禁写 |
| POST /api/companion/messages | threadId、generation、requestId、text → messageId、state | 同键同内容返回原结果，异内容或代次冲突 409 |
| POST /api/companion/actions | targetId、version、requestId、kind、可选 answer → receipt | 仅允许回答和取消，检查归属与当前状态，重复请求只执行一次 |
| 事件 | 沿用 Server 推送发送 revision 失效提示，前台按需重取 | 丢序、断线、回前台均重取快照，写请求结果不明时先按 ID 核对 |

- M3 复用设备监视页视觉层。模型卡显示来源、可见性、驻留证据、活跃调用、任务短标题、持续时间及数据时间。按调用 ID 关联多对多任务，未归属单列。进程在运行、模型可用、模型在推理分别展示。点击跳到对应对话或任务。
- M4 使用可替换的主题变量、私有本地资源入口及无素材回退。以 390px 为基准，覆盖 360/430px、安全区、软键盘、减弱动态和深色模式。待答可单手完成，动画不遮住文本。
- M5 验证自定义托管 Web 构建。官方站不会自动加载 fork。按 kb/docs/deployment.md 核对 build:hosted、Web/沙箱 origin、relay、版本、配对、推送和更新来源。默认以独立 HTTPS 站点和匹配的自建中转做联调设计，复用 packages/connection 与 packages/noise。官方中转须先核实准入及自定义来源兼容性。不要公开本机 API。未经授权不发布站点、不重启 live、不申请服务。

## 发布验收

每阶段分提交，执行模块测试、类型检查与对应 e2e，按仓库要求记录 Verified。用测试替身覆盖超时、重复点击、跨设备越权、撤销配对、数据过期、版本不符和服务重启。真机分别测试主屏幕冷启动、切网、锁屏、通知点回原问题、拒绝通知后站内可用。通知只给通用提示。检查日志、缓存、静态包均无私有内容。关闭功能开关后恢复原首页及原会话。记录每项实测结果、未测环境和回滚步骤，不把模拟通过写作真机通过。
