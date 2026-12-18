<p align="center">
  <img src="apps/web/public/icons/favicon.svg" width="64" height="64" alt="Vibench logo">
</p>

<h1 align="center">Vibench</h1>

<p align="center">
  <strong>把你的 AI 订阅，打造成自主工作团队</strong>
</p>

<p align="center">
  Vibench 在你自己的 Mac 上同时跑几个 Claude Code、Codex、Antigravity 等 Agent。<br>
  你只跟 Coordinator 对话：它负责拆任务、分派下去、盯住进度，需要你拿主意时才来找你。
</p>

<p align="center">
  <a href="#安装与试用">安装与试用</a> ·
  <a href=".github/CONTRIBUTING.md">贡献指南</a> ·
  <a href=".github/SECURITY.md">安全政策</a> ·
  <a href="#许可证">许可证</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/coordinator-dark.png">
  <img src=".github/assets/coordinator-light.png" alt="Vibench Coordinator 界面：先出方案，再分给多个 Worker 并行执行">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/deck-dark.png">
  <img src=".github/assets/deck-light.png" alt="Vibench 工作台（Deck）：集中查看所有项目中等待处理和进行中的任务">
</picture>

<p align="center"><sub>截图中的项目、任务和对话均为虚构演示数据。</sub></p>

## 核心特性

- **先出方案，再分给几个 Worker 同时做**：每个 Worker 都是独立的 Agent，只负责一块。规划、写代码、做设计、检查，可以各选各的模型，Claude Code、Codex、Antigravity 混着派。
- **要你定的事，攒成几道题一次问完**：Agent 交的设计稿和方案就摆在题目旁边，边看边想，在一个地方完成思考和决定。
- **想插手，直接跟那个 Worker 说**：平时不用管；想看进展或调整方向，在对话里 `@` 它，或者点开它的会话直接聊——补一句、打断它，或自己接管聊完再交回去。
- **你睡了，它还在往下走**：方案、进展和你定过的事都单独记着，不靠单次对话的记性。上下文满了就换一条新会话接着做，不丢进度；哪个 Worker 卡住了，Coordinator 会去处理。
- **不用翻记录，点一下 Recap 就能接上**：把你上次说话以后的事整理成一页，要你处理的排最前面，每一条都能点回原记录。
- **离开 Mac，手机上也能推进**：要你定的事会推到锁屏，打开网页就能答题、看进展、派新任务，不用装 App。手机和 Mac 之间端到端加密，中转服务器只能看到密文。
- **多项目工作台（Deck）**：所有项目里谁在等你、哪几件在做，一眼看全。突然想到的事按 `⌘↵` 先记成 Issue，以后挑一条就能开工。

## 在你的 Mac 上跑，用你自己的账号

- **代码和记录存在本机**：Agent 直接改你本地的仓库，对话、进展和交付文件也都存在这台 Mac 上（Agent 仍会与对应的模型服务商通信）。离开时让 Mac 保持开机、不睡眠，手机就能随时连回来。
- **用现成的订阅**：Claude Code、Codex、Antigravity，登录了哪家就用哪家，几家都有就混着派，不用再买一份额度。

## 安装与试用

### 环境要求

- **设备与系统**：Apple Silicon 芯片的 Mac（macOS）
- **Coding Agent**：已登录 [Claude Code](https://docs.anthropic.com/en/docs/claude-code)、[Codex](https://github.com/openai/codex)、Antigravity 中的任意一个

### 当前状态

**稳定版安装包即将发布。** 如果你想现在就试用或参与开发，可以从源码运行（需要 [mise](https://mise.jdx.dev/)、[pnpm](https://pnpm.io/) 与 [process-compose](https://f1bonacc1.github.io/process-compose/)）：

```bash
git clone https://github.com/reorx/vibench.git
cd vibench
mise install
pnpm install
process-compose up -D
```

更多本地开发说明和模块结构见 [AGENTS.md](AGENTS.md)。

## 贡献

欢迎提交 Issue 和 Pull Request。

在 Pull Request 合并前，需要同意 [Vibench Contributor License Agreement（CLA）](.github/CLA.md)（在 PR 描述中勾选确认即可），你保留对自己贡献的著作权。详见 [CONTRIBUTING.md](.github/CONTRIBUTING.md)。

## 安全

如发现安全漏洞，请**不要**提交公开 Issue，请按照 [SECURITY.md](.github/SECURITY.md) 通过邮件联系 `support@intake.llc`。

## 许可证

Vibench 采用 **GNU Affero General Public License v3.0（AGPL-3.0-only）** 授权，并附带 **AGPLv3 第 7 条的额外许可（Claude Agent SDK 例外）**，允许将 Vibench 与 `@anthropic-ai/claude-agent-sdk` 组合分发。

由于包含该第 7 条额外许可及商业授权说明，GitHub 侧栏目前会将许可证显示为「Other」，完整条款请直接查阅 [LICENSE](LICENSE)。

- 按 AGPL-3.0-only 条款可以免费自用或在公司内部使用；通过 Vibench 运行 Agent 产出的代码和文档归你所有，不受 AGPLv3 约束。
- 如需脱离 AGPLv3 义务的商业授权，见 [COMMERCIAL.md](.github/COMMERCIAL.md)。
- 名称与 Logo 使用规范见 [TRADEMARK.md](.github/TRADEMARK.md)。
