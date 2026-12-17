# herdr 0.9.5 实测样本

2026-11-06 在隔离命名 session `vb-hd1-disp` 采集，socket 协议号 22。通过 PTY 启动 `herdr --session vb-hd1-disp`，启动环境清除了全部 `HERDR_*`。未访问默认 session。

- `session-snapshot.json`：`session.snapshot` 原始 result；一个 workspace、两个 tab，一个空闲 Codex（`codex --yolo`，未发任务）。HOME 路径替换为 `/home/tester`，无凭据。
- `subscription-started.json`：全局生命周期订阅的确认响应，subscriptions 只含 type、不带 pane_id。
- `lifecycle-event.json`：上述订阅在 `tab.create` 后收到的首个事件，验证实际信封为 `{ event: "pane_created", data: ... }`，不依赖 spec 推测。
- `pane-not-found.json`：按 pane 订阅一个不存在的 pane 时的真实 RPC 错误，用于保证假 herdr 的拒绝行为一致。

`test/herdr-bridge.test.ts` 直接用 snapshot 核对 normalize，用事件样本核对 socket 原样透传及去抖触发；假 herdr 复用真实确认和错误响应。

采集脚本及命令输出留在仓库忽略目录 `tmp/herdr/work/hd1-disp/`。采集后经该命名 socket 调 `server.stop`，结束测试客户端，等待 server 落盘退出再删除 `~/.config/herdr/sessions/vb-hd1-disp/`，并用 `pgrep -fl 'herdr.*vb-hd1-disp'` 核对无残留；具体输出见交付总结。
