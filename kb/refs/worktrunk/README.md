---
created: 2026-10-21
tags:
  - worktrunk
  - git-worktree
  - agent-integration
  - refs
---

# Worktrunk 原始文档（v0.81.0）

[Worktrunk](https://worktrunk.dev)（`wt`）的官方文档、agent skill 和插件文件，原样保存，供接入 Issue 执行时查阅。中文用法摘要见 `kb/docs/worktrunk.md`。

- 来源：<https://github.com/max-sixty/worktrunk>，标签 `v0.81.0`（`e42f0f6`，2026-10-20 发布），2026-10-21 抓取
- 许可：MIT OR Apache-2.0，见同目录 `LICENSE`
- 本机当时装的是 brew 的 `wt v0.80.0`；两版的差异见 `CHANGELOG-0.80-0.81.md`

## 文件来源

`docs/` 取自仓库的 `skills/worktrunk/reference/`，不是站点源 `docs/src/content/docs/`。两者内容相同（都由 `wt <cmd> --help-page` 生成），前者去掉了站点 frontmatter 和演示 GIF；worktrunk.dev 的 `/<page>.md` 地址也软链到它。多出的 `troubleshooting.md` 只存在于 skill 里。站点的 `code-signing` 页讲 Windows 签名，没有保存。

| 路径 | 内容 |
|---|---|
| `llms.txt` | 站点的文档索引，每页一句话说明 |
| `docs/worktrunk.md` | 总览：定位、安装、Quick start |
| `docs/switch.md` | `wt switch`：切换/创建 worktree、`-x` 启动程序、PR 快捷方式、`--format=json` |
| `docs/list.md` | `wt list`：状态符号、`--full`、JSON schema 2 字段说明、statusline |
| `docs/remove.md` | `wt remove`：分支是否可删的六条判断、`--force`/`-D`、后台删除、JSON 的 `branch_outcome` |
| `docs/merge.md` | `wt merge`：commit → squash → rebase → pre-merge → 快进 → 清理的流水线 |
| `docs/step.md` | `wt step`：merge 的分步命令，以及 `copy-ignored`、`for-each`、`prune`、`tether`、`eval` 等工具 |
| `docs/hook.md` | 10 种 hook、三种写法、模板变量与过滤器、审批、手动运行 |
| `docs/config.md` | 用户配置与项目配置、`worktree-path` 模板、环境变量与优先级、`approvals`、`state`（marker、vars、logs） |
| `docs/claude-code.md` | Agent 集成：各 CLI 插件能力表、活动标记、Claude Code/OpenCode 的 worktree 隔离、statusline |
| `docs/tips-patterns.md` | 实践配方：alias、bare repo 布局、每个 worktree 的 dev server 和数据库、agent handoff |
| `docs/extending.md` | hook、alias、自定义子命令三种扩展方式 |
| `docs/llm-commits.md` | 用 LLM 生成提交信息 |
| `docs/shell-integration.md` | shell 包装函数的原理与排错 |
| `docs/faq.md` | 与原生 git worktree 的对比；会创建/删除哪些文件、会执行哪些命令；系统依赖 |
| `docs/troubleshooting.md` | LLM 提交、hook、alias、list 的排错 |
| `agent/skills/worktrunk/SKILL.md` | 给 agent 的 worktrunk skill：命令作用在哪个 worktree、两类配置、非交互下的 hook 审批、并行子 agent 的做法 |
| `agent/skills/wt-switch-create/` | `/wt-switch-create` skill 及其设计说明（Claude Code 的 `EnterWorktree`、权限确认、cwd 行为的实测记录） |
| `agent/plugin/` | Claude Code / Codex 插件：`hooks/hooks.json`（活动标记、`WorktreeCreate`/`WorktreeRemove`）、`hooks/wt.sh`、两份 `plugin.json`、维护说明 |
| `schema/list-v2.json` | `wt list --format=json` 的 JSON Schema |
| `CHANGELOG-0.80-0.81.md` | 上游 CHANGELOG 中 0.81.0 和 0.80.0 两节（0.81.0 含多项 breaking change） |

## 更新

换版本时按同样的来源整体替换，并改上面的版本号：

```bash
tag=v0.81.0; src=$(mktemp -d); dst=kb/refs/worktrunk
git clone -q --depth 1 --branch "$tag" --filter=blob:none --sparse https://github.com/max-sixty/worktrunk.git "$src"
git -C "$src" sparse-checkout set skills plugins docs/public
cp "$src"/skills/worktrunk/reference/*.md "$dst/docs/" && rm -f "$dst/docs/code-signing.md"
cp "$src/skills/worktrunk/SKILL.md" "$dst/agent/skills/worktrunk/"
cp "$src"/skills/wt-switch-create/*.md "$dst/agent/skills/wt-switch-create/"
cp "$src"/plugins/worktrunk/{README.md,AGENTS.md} "$dst/agent/plugin/"
cp "$src/plugins/worktrunk/.claude-plugin/plugin.json" "$dst/agent/plugin/claude-plugin.json"
cp "$src/plugins/worktrunk/.codex-plugin/plugin.json" "$dst/agent/plugin/codex-plugin.json"
cp "$src"/plugins/worktrunk/hooks/{hooks.json,wt.sh} "$dst/agent/plugin/hooks/"
cp "$src/docs/public/schema/list-v2.json" "$dst/schema/"
cp "$src/docs/public/llms.txt" "$src/LICENSE" "$dst/"
```

CHANGELOG 摘录按需重做（上游完整文件约 0.5 MB）。
