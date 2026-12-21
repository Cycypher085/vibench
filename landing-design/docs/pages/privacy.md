---
title: 隐私与数据
summary: 什么存在哪、什么会离开你的 Mac、谁看得到、Agent 在你的 Mac 上能做什么
order: 7
group: 查阅
---

<!-- 意图：每条讲事实，不说「我们很安全」「我们重视隐私」。每条都有代码或配置作出处，找不到出处的不写。读者可能是谨慎的开发者，也可能是要给公司解释的人：清单式、可核对。 -->

<!-- 意图：开头一句话说这页回答什么。 -->
Vibench 在你的 Mac 上运行，这页逐条列出数据存在哪、什么会离开你的 Mac，以及 Agent 在你的 Mac 上能做什么。

## 存在你的 Mac 上

<!-- 事实：Vibench 的数据都在 ~/.vibench（可用 VIBENCH_HOME 改），目录只有你能读：库、日志、Agent 交上来的文件、worktree、备份、程序、配置（facts: P1） -->
<!-- 事实：Coordinator 的配置文件在 ~/.agents/coordinator.yaml，项目里的 .agents/coordinator.yaml 整份替换它（facts: P1b） -->
<!-- 事实：Agent 直接改你本地的仓库；各家 Agent 自己的会话记录留在它们自己的目录（facts: P1c；README「在你的 Mac 上跑」） -->
- **`~/.vibench`**（可用 `VIBENCH_HOME` 改位置，目录权限仅自己可读）：数据库、日志、Agent 交上来的文件、worktree、备份、程序和配置都在这里。
- **`~/.agents/coordinator.yaml`**：Coordinator 和各角色的模型配置（如果项目里有 `.agents/coordinator.yaml`，会整份替换它）。
- **你的本地项目和各家 Agent 目录**：Agent 直接读写你添加的本地仓库或项目文件夹；各家 Agent 自己的会话记录留在它们各自的目录里。

## 会离开你的 Mac 的

<!-- 意图：逐条列全。每条写：去哪、带什么、能不能关。 -->
<!-- 贯穿：G1 -->
<!-- 事实：Agent 和它自己的模型服务商通信，和你平时用它一样；Vibench 不转发你和 Agent 的对话（facts: H1、P2） -->
<!-- 事实：每天查一次新版：向 app.vibench.dev/release.json 发一个普通请求，不带版本、设备 ID、账号，对方看得到 IP；可以关：vibench config set update.check false（facts: C-upd-1、C-upd-2、C-upd-3） -->
<!-- 事实：升级时从 GitHub Releases 下载安装包（facts: C-up-7） -->
<!-- 事实：加入中转后，Mac 主动连 relay.vibench.dev，手机经它连回来；内容端到端加密（facts: P2、P3） -->
<!-- 事实：你开了通知时，通知加密后经 Apple 等推送服务送到手机，推送服务只看得到地址、时效、时间和大小这类元数据（facts: P4b） -->
<!-- 事实：你在设置里测试 Claude API Key 时，会请求 api.anthropic.com（facts: P2） -->
<!-- 事实：Agent 交上来的网页如果引用了常见的 CDN（cdnjs、jsDelivr、unpkg 等），你打开时浏览器会去加载（facts: P2c） -->
<!-- 事实：没有用量统计，没有错误上报（facts: P2b，全仓库搜索） -->
- **Agent 与自己的模型服务商通信**：Claude Code、Codex、Antigravity 照常连各自的模型服务商，和你平时在终端里用它们一样。Vibench 不转发你和 Agent 的对话。
- **每天查一次新版**：向 `https://app.vibench.dev/release.json` 发一个普通请求，不带版本、设备编号和账号（对方能看到 IP）。可以在终端运行 `vibench config set update.check false`，再运行 `vibench service restart server` 重启主服务后生效。
- **升级下载**：运行升级命令时从 GitHub Releases 下载安装包。
- **手机中转**：你主动加入中转后，Mac 会连上 `relay.vibench.dev`，手机经它连回来；内容端到端加密。
- **手机通知**：你开了通知时，通知加密后经 Apple 等推送服务送到手机，推送服务只看得到地址、时效、时间和大小这类元数据。
- **测试 Claude API Key**：你在设置里测试 Claude API Key 时，会请求 `api.anthropic.com`。
- **外部 CDN**：Agent 交上来的 HTML 网页如果引用了常见 CDN（如 cdnjs、jsDelivr、unpkg、Google Fonts 等），你打开时浏览器会去加载。

没有用量统计，也没有错误上报。

## 中转看得到什么

<!-- 意图：用户最担心的一环，单独写清楚：看得到什么、看不到什么。 -->
<!-- 事实：手机和 Mac 之间用 Noise 协议端到端加密，手机记住 Mac 的公钥，对不上就拒绝连接；中转不解密，只转发（facts: P3） -->
<!-- 事实：中转看得到：Mac 的编号、加入和最近在线的时间、流量的字节数、连接方的 IP（用于限流）、每一帧的时间和大小；看不到内容（facts: P3b） -->
<!-- 事实：app.vibench.dev 只提供网页的代码，你的数据不经过它（facts: P3c） -->
手机和 Mac 之间用 Noise 协议端到端加密：手机记住 Mac 的公钥，对不上就拒绝连接；中转不解密，只原样转发。`app.vibench.dev` 只提供网页的代码，你的数据不经过它。

| 中转看得到 | 中转看不到 |
|---|---|
| 这台 Mac 的编号、加入和最近在线的时间 | 你和 Agent 的对话内容 |
| 流量的字节数 | 项目代码、方案、提问和交上来的文件 |
| 连接方的 IP（用于限流）、每一帧的时间和大小 | 任何经加密隧道传输的业务内容 |

## Agent 在你的 Mac 上能做什么

<!-- 贯穿：G3 -->
<!-- 事实：Vibench 里的 Agent 有完整权限，不会每一步停下来问你，和你在终端里放手让它做一样；例外是计划模式和几种只读的整理会话（facts: P6） -->
<!-- 事实：它能碰到什么，取决于你给 Vibench.app 的系统授权；每项授权的作用和代价见第一次设置第 1 步（facts: U-perm-0…U-perm-8） -->
<!-- 事实：完全磁盘访问的代价：所有会话里的 Agent 都能读你的邮件、信息和 Safari 数据（facts: U-perm-2） -->
<!-- 事实：Vibench.app 不申请麦克风和摄像头，也不申请定位（facts: P5） -->
<!-- 事实：通讯录、日历、照片要等 Agent 第一次用到时由 macOS 单独问你，授权后对别的 Vibench 会话也生效（facts: U-perm-8） -->
执行任务的 Worker 在你的 Mac 上有完整权限，不会每一步停下来问你，和你在终端里放手让它做一样。部分会话会收窄范围或工具：Coordinator 默认隔离项目、不给项目读写环境；即使允许它读项目（在开工选项把「读项目」切成「可以读」，或在配置文件 `coordinator` 下设 `read_project: true`），三家 Agent 也都会具备查项目文件和执行命令的能力，且不逐次询问权限，禁止改文件靠提示词约束。只读角色（如内置的 advisor 用 Claude 运行时）、计划模式和几种只读的整理会话也会限制内置工具或行为。Agent 能碰到哪些系统资源，取决于你给 `Vibench.app` 的系统授权，每项授权的作用和不开的后果见[第一次设置](setup.md#第-1-步系统授权)。

**打开「完全磁盘访问」的代价是：所有会话里的 Agent 都能读你的邮件、信息和 Safari 数据。**

`Vibench.app` 不申请麦克风、摄像头和定位。通讯录、日历、照片不会预先打开，要等 Agent 第一次用到时由 macOS 单独问你；授权后对其他 Vibench 会话也生效。

系统授权随时可以在 macOS 的「系统设置」→「隐私与安全性」里关掉，也可以从右上角的菜单进「设备」，点这台 Mac 的名字，在「系统授权」里查看和补开。

## 登录

<!-- 事实：Mac 上的浏览器用你在终端设的用户名和密码登录，一台 Mac 一个账号（facts: C-setup-1、P4） -->
<!-- 事实：手机用通行密钥登录，敏感操作要 5 分钟内再验一次；删掉一把通行密钥，用它的设备立刻失去访问（facts: P4；apps/web/src/features/account/PasskeySection.tsx:33） -->
<!-- 事实：改密码：vibench user <名字>，改完原来的登录都会退出（facts: C-user） -->
- **Mac 上的浏览器**：用你在终端里设的用户名和密码登录，一台 Mac 一个账号。
- **手机**：用通行密钥登录，敏感操作要求 5 分钟内再验一次；删掉一把通行密钥，用它的设备会立刻失去访问。
- **改密码**：在 Mac 的终端运行 `vibench user <名字>`，改完后原来的登录都会退出。

## 我们收到的

首页不收邮箱。当前（Vibench {version}）官方中转已开放申请：只有在你前往[调查页](/survey)填写新版调查并勾选同意说明时，才会按以下方式处理你的申请——答卷和邮箱保存在 Vibench 的 Cloudflare 数据库里；维护者用回答了解大家如何使用 Agent，用邮箱发放准入码、管理中转资格，并在你同意后发送重要的服务通知。提交申请不会订阅任何更新邮件。

- **邮件服务 Resend**：只处理收件地址和包含准入码的邮件正文，不会收到你的调查回答。系统对每个邮箱和全站设有发信限额，且不承诺每封邮件都能送达。
- **官方中转**：只通过成员编号关联主机，不接收答卷或邮箱。一个邮箱限一台主机。

开放自动发码前提交的旧版答卷和邮箱仍保存在 Vibench 的 Cloudflare 数据库里，由维护者人工核对，不会自动转交邮件服务 Resend，也不会自动补发。

## 删除

<!-- 事实：卸载默认留数据和 Mac 的身份；加 --purge-data --yes 全删，之后手机、其他设备要重新配对，中转要新邀请码（facts: C-un-1…C-un-4） -->
<!-- 事实：卸载不删 PATH 那一行、不清系统授权的记录（会提示你自己运行 tccutil reset All dev.vibench.host）、不动 ~/.agents/coordinator.yaml（facts: C-un-5） -->
要删除答卷、邮箱或邮件投递记录，请用申请邮箱写信给 `vibench-support@intake.llc`，注明是否同时退出中转，请勿在邮件中附上准入码。

普通卸载默认保留本地数据和主机身份，详见[安装 · 卸载](install.md#卸载)。运行 `vibench uninstall --purge-data --yes` 会删除本地数据和这台 Mac 的身份，之后手机和其他设备都要重新配对；本地清理不会释放官方中转名额，如需重新加入，请联系维护者撤销旧主机资格后再发新码。

两种卸载都不会删掉 `PATH` 那一行、清除系统授权记录（可自行运行 `tccutil reset All dev.vibench.host`）或改动 `~/.agents/coordinator.yaml`。
