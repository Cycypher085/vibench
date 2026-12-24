---
created: 2026-12-22
tags:
  - cli
  - login
  - account
  - onboarding
  - support
status: used
used_in:
  - kb/plans/2026-12-22-local-account-and-cli-login.md
---

# 用户名密码与 `vibench login`：各是什么，用户为什么会搞混

起因：一位用户在一台 Mac 上「登录注册」，运行 `vibench uninstall --full`，到另一台 Mac 重新安装，运行 `vibench login`，输入原来的用户名和密码，一直提示不对，问能不能找回密码。这份笔记查清三件事：`vibench login` 是做什么的，这位用户实际走到了哪里，产品里哪些地方把他引向了「云端账号」的理解。结论后面列出可选的改法，等用户定了再写 plan。

## 两样东西，名字都带「登录」

| | 用户名和密码 | `vibench login` |
|---|---|---|
| 是什么 | 这台 Mac 上 Vibench 网页的门禁 | 给一个终端发一张访问这台 Vibench 的通行证 |
| 谁用 | 人，在这台 Mac 的浏览器里 | 会话外的 Agent 或脚本（你自己终端里的 Claude Code、Codex，别的 Mac 经 Tailscale） |
| 在哪里产生 | `vibench setup` 第 1 步在终端里设，存在这台 Mac 的库里 | 终端运行命令，打印验证码和批准链接，在网页账号页批准 |
| 范围 | 只对这一次安装有效。一台主机只有一个账号 | 只对它连的那个 Server 有效，三档权限，可在账号页改名、改权限、撤销 |
| 丢了怎么办 | 终端运行 `vibench user <名字>` 重设，不需要旧密码 | 再运行一次 `vibench login` |
| 需要它才能用 Vibench 吗 | 需要（本机网页只有密码登录） | 不需要。网页、手机、Vibench 启动的会话都不经过它 |

`vibench login` 全程不问用户名和密码。它是设备授权流程：申请 → 打印 8 位验证码 → 用户在已登录的网页上核对并批准 → 终端轮询领到令牌，存进 `~/.config/vibench/credentials.json`。领到令牌后，`vibench overview`、`projects`、`issues`、`issue create`、`comment` 才能在会话外使用。`vibench skill` 生成的 skill 就是让外部 Agent 这样读写 Vibench。

维护者自己的 live 上有 1 个已批准的客户端（权限「读 + 创建 + 启动」，2026-11-18 批准，2026-12-22 当天还在用），所以这个功能一直在被 Agent 使用，只是人不直接碰它。

出处：`apps/cli/src/login.ts`、`apps/cli/src/client-args.ts`、`kb/plans/2026-11-18-cli-client-skill/login-and-read.md`、`kb/docs/glossary.md`「命令行客户端」、`kb/docs/web/login.md`。

## 这位用户实际走到了哪里

确定的部分（对照代码）：

1. `vibench uninstall --full` 删掉了第一台 Mac 的整个安装目录，账号和所有数据都在里面的 `data/vibench.sqlite`，没有云端副本，找不回来。
2. 第二台 Mac 是一次全新安装，和第一台没有任何关系。
3. `vibench login` 打印验证码和「本机浏览器」链接。链接指向批准页，没登录时先到登录页。**他输入用户名密码的地方是这个登录页**，提示是「用户名或密码不正确」。连错 5 次锁 10 分钟。

推测的部分（没有他的终端记录，两种都对得上）：

- **第二台 Mac 上没有账号**。安装脚本会自动进入 `vibench setup`，第 1 步让他设用户名密码。如果他认为「我已经注册过了」而在这一步中断，Server 此时已经启动（`setup` 先启动 Server 再问账号），登录页打得开，但库里没有任何用户，输什么都是「用户名或密码不正确」，页面不会说这台 Mac 还没设账号。
- **第二台 Mac 上设了一组不同的用户名或密码**，他输入的是第一台上的。

两种情况的处理相同，见文末的回复草稿。

## 哪些地方把人引向了「云端账号」

1. **`vibench --help` 把 `vibench login` 放在第一行**。会话外的帮助依次是：客户端命令（`login` 打头）、会话里的命令（给 Agent 看的英文长表）、靠后有一行英文指向 `vibench help --all`。刚装完的人最需要的 `setup`、`status`、`user`、`upgrade`、`uninstall` 一条都看不到，看到的第一条命令叫 `login`。帮助里也没有一句话说明「命令行客户端」是什么。
2. **`vibench login` 的输出没说自己是什么**。只有验证码、链接和「请核对验证码后批准」。链接打开又是一个要用户名密码的登录页，于是「login = 登录账号」的理解被坐实。
3. **登录页不说这组用户名密码从哪来、丢了怎么办**。没有「在这台 Mac 的终端里设的，只对这台 Mac 有效」，没有 `vibench user <名字>`，也分不出「密码错了」和「这台 Mac 还没设账号」。
4. **用词是「账号」「登录」**。`setup` 第 1 步标题是「账号」，文档写「设置登录网页用的用户名和密码」。只有 `privacy.md` 有一句「一台 Mac 一个账号」。安装指南和排障页都没有「数据只在这台 Mac 上，换一台 Mac 是全新安装」这句话。
5. **忘了用户名没有直接的查法**。`vibench user <别的名字>` 报「这台主机已经有另一个账号了……改密码用 vibench user <那个名字>」，不说那个名字是什么（Server 一侧的错误里其实有）。目前只能重跑 `vibench setup`，看第 1 步打印的「已经设置过（名字）」；账号不是经 `setup` 建的时候这里也不显示名字。
6. **公开文档没有 `vibench login`，也没有「换一台 Mac」怎么办**。`phone.md`「更换 Mac」只讲中转名额，不讲数据不会跟过去。

## 可选的改法

用户 2026-12-22 定：做 A–F，暂不做 G。plan 见 [local-account-and-cli-login](../plans/2026-12-22-local-account-and-cli-login.md)。

按「改动小、最对症」排。A–C 不改接口，D 要加接口字段，E 是改名。

- **A. 帮助重排**（`apps/cli`）：会话外的 `vibench --help` 先列「管理这台 Mac 上的 Vibench」的常用几条（setup、status、user、upgrade、uninstall，全部见 `help --all`），再列客户端命令，标题写清「让终端里的 Agent 或脚本读写 Vibench，要在网页上批准」。会话里的帮助不变。
- **B. `vibench login` 开头说一句自己是什么**（`apps/cli`）：例如「为这个终端申请访问 Vibench 的权限，在网页上批准。网页的用户名和密码不在这里输入，忘了用 vibench user <名字> 重设。」
- **C. 登录页加一段说明**（`apps/web`）：密码登录表单下固定一行「用户名和密码是安装时在这台 Mac 的终端里设的，只对这台 Mac 有效。忘了：在终端运行 vibench user <用户名> 重设。」本机入口只在这台 Mac 上打得开，写出命令不泄露什么。
- **D. 登录页认出「这台 Mac 还没设账号」**（`apps/server`、`packages/http`、`apps/web`，要加 `API_VERSION`）：登录方式接口多返回一个「有没有账号」，没有时登录页不显示表单，改成「这台 Mac 还没有设置账号，在终端运行 vibench setup」。只在本机入口返回。
- **E. `vibench user` 不带名字时显示现有用户名，报错里也带上名字**（`apps/cli`）：补上第 5 条。
- **F. 文档**（`landing-design/docs`）：安装指南「账号」一步加一句只对这台 Mac 有效；排障页加「登录页说用户名或密码不正确」「换一台 Mac」两节；术语页加「命令行客户端」。
- **G. 把 `login` 改名**（`apps/cli` 的命令、报错和 `skill.ts`，`apps/web` 文案，文档，测试）：例如 `vibench client login` 或 `vibench connect`，`login` 留作隐藏别名。最彻底，但牵连面最大，已经装出去的 skill 和文档里都是 `vibench login`。做了 A–C 以后是否还需要，可以看之后还有没有人问。

## 给这位用户的回复草稿

> Vibench 没有云端账号。用户名和密码是安装时在那台 Mac 的终端里设的，只存在那台 Mac 上，用来登录它自己的网页。`uninstall --full` 已经把第一台 Mac 上的账号和数据一起删掉了，第二台是一次全新安装，要设它自己的用户名和密码。
>
> 在第二台 Mac 的终端里运行 `vibench setup`：
> - 第 1 步如果让你输入用户名和密码，说明这台 Mac 还没有账号，设一组新的就行；
> - 如果显示「已经设置过（名字）」，运行 `vibench user 名字` 重设密码，不需要旧密码。
>
> 然后用这组用户名密码登录浏览器里的页面。登录页连错 5 次会锁 10 分钟，等一下再试。
>
> `vibench login` 不是登录账号用的，它是给终端里的 Agent 或脚本申请访问权限的，平时用不到。
>
> 另外，如果第一台 Mac 加入过官方中转，准入码是绑在那台 Mac 上的，新 Mac 要用申请邮箱联系 vibench-support@intake.llc 换码（邮件里不要附准入码）。
