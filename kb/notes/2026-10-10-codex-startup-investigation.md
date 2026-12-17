---
created: 2026-10-10
tags: [codex, startup, known-issues]
---

# KI-05：Codex 启动路由超时与更新检查

结论：已确认关闭启动更新检查的受支持参数，但没有证据确认自动升级导致历史路由超时。KI-05 保留，不增加超时或重试，不升级用户 Codex，不改全局配置或 Dispatcher 启动参数。

## 本机与项目实际路径

- `command -v codex` 为 `/Users/alice/.local/bin/codex`，符号链接到 `~/.codex/packages/standalone/current/bin/codex`。current 指向 `releases/0.162.0-aarch64-apple-darwin`；包元数据与 initialize 均报告 0.162.0，入口为 Mach-O arm64 原生程序，不是 npm/shell 自动更新包装器。
- `apps/dispatcher/src/agents/codex/transport.ts` 直接 spawn `codex app-server --listen stdio:// -c service_name="vibench_dispatcher"`，独立进程组；没有调用 update、daemon start/restart/update 或安装器。
- 原生帮助把 `update`、`app-server daemon update` 列为独立子命令，后者提示可能中断运行任务。二进制包含 standalone updater、daemon auto-update 与路由发现的不同诊断字符串；字符串本身不能证明某条代码路径本次执行了。

## 已确认的开关与对照

[官方配置参考](https://learn.chatgpt.com/docs/config-file/config-reference) 记录 `check_for_update_on_startup` 为布尔值，用于控制启动更新检查。CLI 的 `-c` 支持单次覆盖，所以可用：

```sh
codex app-server --listen stdio:// -c check_for_update_on_startup=false
```

独立验收者运行本轮只读脚本 `tmp/2026-10-10-non-claude-issues/probe-codex-startup.mjs`，只调用 initialize、config/read、account/read；没有发起模型回合，也没有打印账号和完整配置。

| 次数 / 启动参数 | initialize | config/read | account/read |
|---|---:|---|---:|
| 1 / 原参数，不加开关 | 68ms | 3ms，该字段 null（未显式配置） | 1368ms，已认证 |
| 1 / 增加上述覆盖 | 46ms | 5ms，false | 1420ms，已认证 |
| 2 / 原参数，不加开关 | 126ms | 4ms，null | 1337ms，已认证 |
| 2 / 增加上述覆盖 | 50ms | 5ms，false | 2168ms，已认证 |

两次独立输出为 `acceptance/codex-startup-probe-{1,2}.json`，根证据目录的 `codex-startup-probe.json` 保留第二次结果。

这是参数生效和本次启动成功的证据，不能据此断言旧故障已修复。官方文档描述的是更新检查；本轮没有找到足以确认该开关统一禁止所有 daemon / 安装方式自动升级的证据，也没有确认可替代它的受支持环境变量。

真实验收的原生 stderr 另报告 `service_name` 被忽略（unrecognized configuration setting）。三回合仍正常完成；这是既有启动参数的兼容性提示，尚无证据表明它造成路由超时。本轮未修改该参数，也不将这条 warning 当作终止的根因：本次终止由验收主动结束隔离子进程触发。

## 仍缺的根因证据

历史 `codex-e2e.log` 的失败约 20 秒出现，错误是 JSON-RPC 返回的 `workspace routing discovery timed out`，调用栈在 transport 的 receive/readFrame，而不是 Vibench 25 秒请求计时器产生的超时。原生二进制存在 `app-server/src/request_processors/account_processor/workspace_routing.rs`、`login/src/auth/manager/workspace_routing.rs` 及对应诊断文本。这些只支持“原生账号/workspace 路由发现失败”的定位，不能证明网络、服务端、升级或其它环境因素中谁是根因。

下次复现需要同一次启动的 RPC method、原生诊断/时间戳、实际可执行文件版本与更新时间，并对照同条件的直接 stdio 启动与隔离 stack；若验证更新假设，还需记录更新检查实际发生的证据，以及开关前后同条件对照。单次重跑成功不足以关闭问题。

证据目录：`tmp/2026-10-10-non-claude-issues/`，包含 `codex-help.txt`、`codex-app-server-help.txt`、`codex-update-strings.txt`、`codex-routing-strings.txt`、`codex-startup-probe.json`。历史失败原件仍为 `tmp/2026-10-09-codex-json-parse-fix/codex-e2e.log`。
