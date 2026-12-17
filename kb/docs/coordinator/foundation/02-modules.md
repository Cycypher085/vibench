---
created: 2026-11-26
updated: 2026-12-13
tags:
  - coordinator
  - foundation
---

# 02 模块拆分

## 包之间

```
Server（Bun）
  packages/coordinator ──import──> packages/sessions 的代理（remote/）
                                      │  读：副本（设备推上来的会话和 item）
                                      │  写：待送的命令（as_commands）
              sessions.open / send / interrupt / stop ↓   ↑ sessions.replica / sessions.event
                                      │
Dispatcher（Bun，设备上）
  packages/sessions 的设备侧（device/）+ 会话包本身 ──本地 runner──> SessionManager ──> claude / codex
                       设备库 <state_dir>/sessions.sqlite
```

`apps/server` 把两个包接到现有的 Server 上。会话包见 `03-sessions.md`。**第 5 期起会话跑在设备上**：Coordinator 包照旧调会话包向上的那一组接口（开、送输入、打断、停；事件、读），但 Server 里背后的实现是代理，不再是会话包直接在 Server 的库里运行。Coordinator 包不知道这件事，它只认接口；改动只有一处：引用一条输入的键是输入 ID（字符串），不是 item 编号。

## Coordinator 包里的四块

| 块 | 内容 | 依赖 |
|---|---|---|
| 控制层 | Thread、送达、agent loop、Router 的工具 | 工作层、Composer、Components、会话包 |
| 工作层 | Worker 的登记和生命周期、role | Composer、Components、会话包 |
| Composer | 拼所有送进 session 的东西：启动参数、第一条输入、batch | Components、`@vibench/prompts` |
| Components | Status、Tasks、Decisions、Flags、Questions、Artifacts 的数据 | 无 |

依赖只向下，向上只发事件。工作层报「某个 Worker turn end 了」，不知道有 Thread；控制层收到后记成一条 entry。

## 两个入口

- **MCP 工具**给 Agent 调。包提供协作工具，host 可以给 Router、Worker 或两者补充工具。包统一识别调用者、按角色列出工具、执行调用并记入 Thread，见 [MCP 端口](04-mcp.md)。
- **命令和读取**：给 Server 的 HTTP handler 调，对应用户在界面上的操作。

## host interface

包要用的外部能力由包声明，host（宿主）实现。包不引用 `apps/server`。会话包同理：它向 host 要的东西（时钟、库、Server 的地址、Claude API 凭证、拒绝请求的文字……）在 Server 上由代理的 host 给，在设备上由设备侧的同步和本地 runner 给（`packages/sessions/AGENTS.md`）。

| 接口 | 包向 host 要什么 |
|---|---|
| 数据库 | 一个连接。表的定义在包里（Drizzle + SQLite），迁移文件由 host 生成 |
| 通知 | 数据变了推给界面；要用户处理的事发推送 |
| 时钟 | 现在的时间、定时 |
| 文件 | 存一份文件的字节、按引用取回（附件和 Artifact 的快照）。包只记引用 |
| 背景和工具 | host 可在新 session 的系统说明里补背景，也可在组装时注册工具，提供参数定义、处理逻辑和适用角色 |

## Server 做什么

Server 挂 HTTP 和 MCP 路由，实现 host interface。它用 Coordinator 的 `hostTag` 找到 Project，提供项目背景和 Issue 工具。Issue、看板、Issue 执行会话和开工时的关联都归 Server，Coordinator 包只看见通用的标记、文字和工具。

从 Deck 开工时，Server 在同一事务里创建 Coordinator、交第一条消息给 Router、记下关联并给每个 Issue 写开始动态。End 和 Reopen 也把 Coordinator 的变化与关联 Issue 的动态一起提交，保留 Issue 的状态和 `planned` 标记。事务提交后才派发命令、通知页面，回滚时两边都不留半份结果。

实现见 [包的入口](../../../../packages/coordinator/src/index.ts)、[Server 的 Coordinator 服务](../../../../apps/server/src/domain/coordinators.ts) 和 [Issue 工具](../../../../apps/server/src/domain/coordinator-issues.ts)。
