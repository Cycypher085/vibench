---
created: 2026-10-16
tags:
  - claude
  - safety
  - plan
---

# Claude 强制代理与 halt 保护

## 结论与范围

- Agent SDK 使用 options.env 配置 Claude 子进程代理；HTTP、HTTPS 代理受支持，SOCKS5 不受原生支持。采用本机 Clash Verge 配置中的 mixed port，默认 http://127.0.0.1:7897。官方网络配置 (https://code.claude.com/docs/en/network-config)、SDK 文档 (https://code.claude.com/docs/en/agent-sdk/typescript)
- 遵循仓库外的停机文件约定：文件存在就禁止运行 Claude，并终止已有 Claude 进程组。
- 按已确认的选择：Codex 继续运行；文件消失后手动恢复 Claude，不自动发送 Continue. 或重发消息。
- 本次实现协作式保护，不承诺系统级零泄漏：文件检测与进程退出存在短暂窗口，工具也可能不遵循代理环境变量。

## Dispatcher：代理与停止

代理

- 配置新增 claude_proxy，环境覆盖项为 VIBENCH_CLAUDE_PROXY；未配置使用上述默认值。显式空值、无效 URL、SOCKS URL 拒绝启动，不允许退回直连。
- 统一构造 Claude 环境：大小写 HTTP_PROXY、HTTPS_PROXY 均设为配置值；清空大小写 NO_PROXY，消除继承的 ALL_PROXY 冲突。
- 同时通过 SDK settings.env 的命令行设置层覆盖普通用户、项目设置中的代理变量；保留其他 Claude 设置。覆盖主会话、Side Agent、恢复、模型目录探测及版本探测。
- 代理不可达时请求失败，不尝试直连；日志中的代理认证信息脱敏。

halt

- 从 HOME 推导固定路径 ~/.halt.claude，不提供关闭保护或替换路径的生产配置。
- 每次启动进程、创建 query、实际投递消息及提交回答前执行 lstat；仅 ENOENT 放行。队列出队时再次检查，避免检查之后积压的消息继续发出。
- Dispatcher 启动即监控，即使没有会话也持续运行。监听 Home 目录变化，并以 1 秒轮询兜底；断开 Server 不影响保护。
- 触发时先封锁输入并标记停止原因，再并行停止所有 Claude，包括初始化中的进程、空闲会话、Side Agent 和临时探测。
- 使用 SDK 中止/关闭释放资源，同时对独立进程组发送 SIGTERM，3 秒后仍存活则 SIGKILL。不等待 interrupt 回执才终止，不只检查父进程退出。
- 持久化会话停止意图，确保 Dispatcher 在停止途中崩溃后仍补报 halt，而不是普通 lost。
- 文件内容只用于显示，保留原文；空文件、目录、断链、读取失败仍暂停。原因读取不得阻塞保护流程，也不解析原因码决定放行。
- 文件消失只解除准入限制；仍在清理进程时不得启动新 Claude。绝不修改或删除 halt 文件。

## 协议、Server 与界面

协议与恢复

- 协议版本从 5 升至 6：握手增加 Claude 保护快照，新增独立 claude.guard 状态消息，包含 clear / stopping / halted、原因原文和变化时间。
- 每次重连重新上报当前快照；Server 在会话恢复协调之前处理保护状态。会话停止事件继续使用现有落盘、确认和重发机制。
- session.ended 与请求取消原因新增 halted，拒绝调用使用 claude_halted。
- Server 将停止后的会话记为 interrupted，清除自动恢复资格，保留原生会话 ID、配置快照、历史和草稿。
- halt 导致的提问与 plan 保持可恢复的 detached 状态，不被 SDK 关闭期间的取消事件误作废。送达未知的输入保持未知，禁止自动重发。
- 收到保护状态时同时撤销该设备 Claude 的待执行自动恢复；Server、Dispatcher 重启后仍保持手动恢复要求。

Server 接口

- 在设备表保存最后保护快照，通过 packages/http 的 Device.claudeGuard、设备查询和现有 device.updated 推送公开。
- 设备离线时保留最后状态，并明确其为最后已知信息；不能因断线推断保护已解除。
- 启动、恢复、发消息、回答、批注提交、执行 Claude plan、Claude 能力探测统一受保护检查。Server 已知暂停时返回 409 claude_halted；在途启动遭 Dispatcher 拒绝时沿用现有 startError 契约。
- 阅读、保存草稿和审阅批注仍可进行；执行目标为 Codex 的操作按原规则处理。

Web

- 手机端与 Workbench 顶部显示持续警示，列出设备名称、原因和阶段：“正在停止 Claude”或“Claude 已暂停”；明确 Codex 不受影响。
- 原因以纯文本展示，保留换行；长内容可展开，不遮挡主要操作区域。
- 禁用会触发 Claude 的按钮及快捷键，保留正在编辑的文字；Server 仍负责最终拦截。
- 解除后显示“保护已解除，受影响会话需手动恢复”，会话保留恢复入口。界面不提供删除 halt 文件的按钮。

## 验证与交付

- 先写行为测试，再实现配置、保护状态与恢复逻辑；协议按“示例和测试 → zod → schema”顺序修改。
- 覆盖空文件、目录、断链、权限错误、原子替换、原因更新，以及启动、初始化、排队发送、回答与 halt 同时发生的竞争。
- 验证所有 Claude 入口使用统一代理；用户/项目代理设置不能覆盖指定值，代理不可达不会退回直连。
- 验证进程组强制退出、Server 断线期间停止、Dispatcher 停止途中崩溃、重连状态补齐、文件消失不自动恢复、Codex 不受影响。
- 补 Storybook 场景和断言：停止中、已暂停、空原因、读取失败、长原因、多设备、离线与解除；验收手机和桌面布局。
- 使用隔离 HOME、临时 halt 文件和 pnpm stack 做真实 Claude 及编译后二进制验收，不触碰用户真实 halt 文件或 live 会话。
- 更新协议、API、行为文档与 kb 记录；截图归档到 tmp/<日期>-claude-proxy-halt/，完成后清理测试资源。
- 在当前分支提交；共享契约及根配置按仓库规则单独提交，其余按模块提交并附相关文档。本次不部署 live。
