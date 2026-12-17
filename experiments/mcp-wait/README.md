# mcp-wait：要等几秒的 MCP 调用

claude 和 codex 对一个迟迟不返回的 MCP 工具调用怎么表现：超时、重发、打断。结论见 `私有归档·2026-12-08-rl-att-mcp.md`（2026-12-08，claude 2.1.337 / Agent SDK 0.3.283，codex-cli 0.174.0）。

和上一层别的脚本不同，这里经 `apps/dispatcher` 的 `SdkDriver`、`CodexDriver` 起 `PATH` 里的 claude 和 codex，所以用 Bun 跑，要先装好根目录的依赖。claude 走 `~/.vibench.dev/dispatcher.toml` 的代理；codex 用现有登录（临时 `CODEX_HOME` 里放一个软链接，跑完删掉）。

```bash
cd experiments/mcp-wait
mise exec -- bun run matrix.ts <输出目录> [场景名前缀…]   # 全部或挑几个；已经有结果的跳过
mise exec -- bun run claude.ts --label c --out <输出目录> --wait 90 [--timeout 毫秒] [--env-timeout 毫秒] [--mode ok|error|drop] [--interrupt-after 秒]
mise exec -- bun run codex.ts  --label x --out <输出目录> --wait 90 [--timeout 秒]   # 其余同上
#   两者另有 --goal（交上去才算完，看模型会不会自己再调）、--parallel（要求同时交两个，看是不是并发发出）
mise exec -- bun run bun-listener.ts [秒…]                 # Server 的监听方式挂得住多久（不调模型）
```

| 文件 | 内容 |
|---|---|
| `server.ts` | 只有一个 `submit_artifact` 的 MCP 服务，等够了才回；记每次调用的时间、参数、客户端断开、`notifications/cancelled`。用 Node 跑。 |
| `claude.ts`、`codex.ts` | 一次运行一个场景，写 `<label>.summary.json`（两边各看到什么）、`.mcp.jsonl`、`.events.jsonl`。 |
| `lib.ts` | 两者共用的部分。 |
| `matrix.ts` | 场景表，三个一起跑。全部约 30 分钟。 |
