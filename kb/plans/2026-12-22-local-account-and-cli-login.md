---
created: 2026-12-22
tags:
  - cli
  - login
  - account
  - onboarding
  - web
  - docs
---

# 让人看得出：用户名密码只属于这台 Mac，`vibench login` 不是登录账号

调研和出处见 [用户名密码与 vibench login](../notes/2026-12-22-login-and-account-semantics.md)。

## PRD

### 背景

一位用户在一台 Mac 上装好 Vibench，设了用户名和密码，以为这是在云端注册了账号。他运行 `vibench uninstall --full`，换到另一台 Mac 重新安装，运行 `vibench login`，在打开的登录页里输入原来的用户名和密码，一直提示「用户名或密码不正确」，于是来问能不能找回密码。

实际情况是：

- 用户名和密码只存在安装它的那台 Mac 上，只用来登录那台 Mac 的 Vibench 网页。彻底卸载后就没有了，另一台 Mac 是一次全新安装。
- `vibench login` 不问用户名密码。它为一个终端申请访问 Vibench 的权限，供终端里的 Agent 或脚本使用，要在网页上批准。用 Vibench 本身不需要它。

产品里有几处把人往「云端账号」上引：

- 在终端运行 `vibench --help`，第一条命令就是 `vibench login`，设置、查看状态、改密码这些命令一条都不显示。
- `vibench login` 的输出不说自己是做什么的，它给的链接打开又是一个要用户名密码的页面。
- 登录页不说这组用户名密码是哪来的、忘了怎么办；这台 Mac 还没设账号时，提示也是「用户名或密码不正确」。
- 忘了用户名没有直接的查法，用户名也改不了。忘了密码其实可以在终端重设（`vibench user <用户名>`，不需要旧密码），但没有地方告诉用户，容易以为只能卸载重装。
- 安装文档没有说账号只属于这台 Mac，也没有说换一台 Mac 是全新安装。

### 目标

用户在终端帮助、`vibench login`、登录页和文档这四处，任何一处都能看明白：用户名和密码只属于这台 Mac，用户名和密码都忘了也能在终端重设，不用卸载重装；`vibench login` 是给终端里的 Agent 申请权限，不是登录账号。

### 功能与交互

**1. 终端帮助**

在 Vibench 启动的会话之外运行 `vibench --help`，内容按这个顺序：

```
管理这台 Mac 上的 Vibench：
  vibench setup             第一次设置，或补完没做完的步骤（账号、中转、后台服务）
  vibench status            版本、后台服务和设备是否正常
  vibench user [<用户名>]   查看登录网页用的用户名；带上用户名可重设密码或改名
  升级、回滚、卸载、日志、配置等全部命令：vibench help --all

命令行客户端：让你自己终端里的 Agent 或脚本读写 Vibench。
先运行 vibench login，再到 Vibench 网页上批准。它不是网页登录，只用网页和手机时不需要它。
  vibench login …
  （其余客户端命令，和现在一样）

Vibench 启动的会话里，Agent 使用的命令：
  （和现在一样）
```

- 会停掉后台服务的命令（升级、回滚、卸载等）只写名字，用法仍然只在 `vibench help --all` 里。
- 会话里的帮助不变，仍然不列客户端命令和管理命令。
- `vibench help --all` 的内容不少，顺序跟着上面调整。

**2. `vibench login` 的输出**

发出申请、显示验证码之前，先说明这是什么：

```
为这个终端申请访问 Vibench 的权限，供终端里的 Agent 或脚本使用，要在 Vibench 网页上批准。
这里不用输入用户名和密码。网页的登录密码忘了，在装 Vibench 的那台 Mac 上运行 vibench user <用户名> 重设。
验证码：ABCD-EFGH
本机浏览器：…
请核对验证码后批准，也可在 Web 账号页输入验证码。
```

- 续等上一次的申请时同样显示这两行。
- 已经登录、只显示当前身份时不显示。

**3. `vibench user` 和 `vibench setup` 的账号一步**

- `vibench user`（不带用户名）：
  - 有账号时显示「这台 Mac 上 Vibench 的用户名：alice」，下一行「重设密码：vibench user alice」。
  - 还没有账号时显示「这台 Mac 还没有设置账号。运行 vibench setup 完成设置。」
- `vibench user <用户名>`：
  - 名字和现有账号相同，或还没有账号：和现在一样（重设密码并退出原来的登录，或建账号）。
  - 这台 Mac 已经有账号、名字不同：在问密码之前先确认「这台 Mac 已经有账号 alice（一台 Mac 只有一个账号）。把它改名为 bob 并设新密码吗？原来的登录都会退出。」
    - 确认后问两次新密码，改名并设密码，显示「账号已改名为 bob 并设了新密码，原来的登录都已退出。」项目、Issue、手机上的通行密钥都还在，手机不用重新配对。
    - 不确认：什么都不改，不问密码。
    - 没有终端可以确认时拒绝，提示加 `--yes`。
  - 所以用户名和密码都忘了时，一条 `vibench user <想用的用户名>` 就能重新设好，不用卸载重装。
- `vibench setup` 第 1 步「账号」：
  - 问用户名之前先说一句「这组用户名和密码只保存在这台 Mac 上，只用来登录这台 Mac 的 Vibench 网页，和别的 Mac 无关。」
  - 这台 Mac 已有账号：显示现在的用户名（以库里的为准，改过名也对得上），不再写「vibench user <名字>」这种要用户自己猜名字的提示。`setup` 自己不改名。

**4. 登录页（在 Mac 自己的浏览器里，用密码登录的那个）**

- 这台 Mac 已有账号：表单和现在一样，登录按钮下面固定一段小字：
  「用户名和密码是安装时在这台 Mac 的终端里设的，只对这台 Mac 有效。忘了：在终端运行 vibench user 查看用户名，运行 vibench user <用户名> 重设密码。」
- 这台 Mac 还没有账号：不显示表单，显示：
  「这台 Mac 还没有设置账号。在这台 Mac 的终端运行 vibench setup，设好用户名和密码后回到这里。」下面一个「重新检查」按钮；设好以后回到这个页面，或点按钮，就出现登录表单。
- 手机和托管页面的通行密钥登录不变。

**5. 公开文档（vibench.dev/docs）**

只写当前稳定版已有的行为，不等上面的改动发版。

- 安装页「终端里会问什么」的账号一步：加一句这组用户名和密码只保存在这台 Mac 上。
- 排障页新增两节：
  - 「忘了用户名或密码」：开头明说不用卸载重装；密码只属于这台 Mac；怎么确认有没有账号、怎么看用户名、怎么重设密码；登录页连错 5 次锁 10 分钟。改名是这次新加的，等它发版后再写进这一节。
  - 「换一台 Mac」：Vibench 没有云端账号，数据都在原来那台 Mac 上；新 Mac 是全新安装，要设自己的用户名和密码；官方中转的准入码要按「在手机上用 · 更换 Mac」处理。
- 术语页新增「账号」和「命令行客户端」两条；手机页「更换 Mac」加一句数据不会跟过去，链到排障页的新小节。

### 不做的事

- 不改 `vibench login` 这个名字，不加别名。上面几处上线后还有人搞混再考虑。
- 不做云端账号，不做把一台 Mac 的数据搬到另一台的功能。
- 不做网页上的「忘记密码」流程，重设只在终端里做。
- 不改通行密钥登录、批准页和账号页。
- 不加单独的「重置」命令：`vibench user` 一条命令管查看、重设密码和改名。
- 不做一台 Mac 多个账号。

### 验收标准

1. 会话外运行 `vibench --help`：最先看到的是 setup、status、user 三条和指向 `help --all` 的一行；客户端命令上面有一段话说明它是给终端里的 Agent 或脚本用的、不是网页登录。会话里的帮助和改动前一样。
2. 运行 `vibench login`：验证码之前有两行说明，写明不用输入用户名和密码、密码忘了怎么重设。已登录时再运行，不出现这两行。
3. 有账号的 Mac 上运行 `vibench user`：显示用户名和重设密码的命令。没有账号时：提示运行 `vibench setup`。
4. 有账号 alice 的 Mac 上运行 `vibench user bob`：先问是否把 alice 改名为 bob。答否，什么都没改，也没问密码。答是并设密码后，用 bob 和新密码能登录，alice 登不上，原来的项目和 Issue 都在，手机上原来的通行密钥还能登录。
5. 全新安装时，`vibench setup` 问用户名之前出现「只保存在这台 Mac 上」那句话。
6. 打开有账号的 Mac 的登录页：表单下面有那段小字。
7. 打开还没有账号的 Mac 的登录页：没有表单，提示运行 `vibench setup`；在终端设好账号后回到页面或点「重新检查」，出现表单，能登录。
8. 手机上的通行密钥登录页和改动前一样。
9. 文档站预览里，安装页、排障页、术语页、手机页有上面列的内容，生成检查通过。

## Tech Design

### 方案

五处文字和一个小接口改动，按模块分三块，各自能单独合入：

- **登录页**（Server、HTTP 契约、Web）：`GET /api/auth/methods` 多返回一个布尔字段，说这台主机是不是还没有账号；Web 的密码登录按它显示表单或说明。
- **命令行**（CLI 和它调用的 Server 脚本）：帮助重排、`login` 的说明、`user` 不带名字、`setup` 账号一步的文字。
- **文档站**（`landing-design/docs`）：四页的补充。

关键决定：

1. **「还没有账号」用登录方式接口的一个新字段表达，不用新的登录错误码。** 这样页面一打开就知道，不用等用户输错一次。只在本机入口为真；设备通道里固定为假，不读库。子设备入口（4631）不放行这个接口，所以只有主入口和浏览器入口（默认只监听 127.0.0.1）能读到。备选「登录失败时返回 `no_account`」：同样要加 `API_VERSION`，而且用户要先输一次才看得到，不选。
2. **Server、契约和 Web 在同一个 Task 里做。** 字段是必填的，加了以后 Web 的假 Server 不改就过不了类型检查；`API_VERSION` 一加，Server 和 Web 也必须一起发。
3. **读用户名走 owner socket 的主机命令，和 `set_user` 同一条路。** 管理命令的进程不打开 SQLite（`apps/cli/AGENTS.md`），Server 在运行时由它回答，不在运行时由脚本在 owner 锁下自己读。
4. **普通帮助里列出用法的管理命令只有 setup、status、user。** 现有约定是只有完整帮助列出会停主机的命令的用法（`main.ts` 的 `HOST_POINTER` 注释，2026-12-15 定），保留；升级、回滚、卸载只出现在指向 `help --all` 的那一行里。用户已同意改 `apps/cli/AGENTS.md` 里「会话外先列客户端命令」的约定。
5. **文档只写 1.2.5 已有的行为**，所以文档这一块不依赖另外两块，可以先发。文档里写「运行 vibench setup 看第 1 步显示的用户名」，不写还没发版的 `vibench user`（不带名字）；下次发版核对文档时再换。
6. **`login` 不改名**（用户定）。
7. **改名并进 `vibench user <用户名>`，不另加命令**（用户 2026-12-22 补充：忘了用户名密码要能重置，不用卸载重装）。重设密码本来就有，缺的只是查看用户名和改名。一台主机只有一个账号，`vibench user bob` 的意思没有歧义，名字不同时多一步确认就够。备选 `vibench user --reset` 或单独的 reset 命令：多一个要记的入口，做的事一样，不选。改名只改那一行的用户名，用户 id 不变，所以项目、Issue、通行密钥、外观设置都不动；和重设密码一样，结束所有登录、撤销命令行客户端。

### 数据变动

无。不改表，不改配置项。

### 接口变动

- **HTTP**（`packages/http/src/auth.ts`）：`AuthMethods` 加 `accountMissing: boolean`。本机入口：库里没有用户时为 `true`。设备通道：固定 `false`。`API_VERSION` 加一（现在是 163；合入时取当时的下一个数）。
- **owner socket**（`apps/server/src/relay/rpc.ts` 的 `hostCommands`）：新增 `{ command: 'get_user' }`，回答 `{ username: string | null }`。Server 没运行时在 owner 锁下离线回答，和 `set_user`、`pair_link` 一样。`set_user` 加可选的 `rename: boolean`：为真且库里已有一个别的名字的用户时，把它改成新名字并设新密码；不带时和现在一样返回 `user_exists`。
- **Server 脚本**：`set-user --show`（`apps/server/src/cli/set-user.ts`），标准输出一行 JSON `{"username":"alice"}` 或 `{"username":null}`，不读标准输入。`set-user <用户名> --rename`：允许改名，密码照旧从标准输入读。
- **CLI**：`vibench user [<用户名>] [--yes]`，不带用户名时只读；`--yes` 跳过改名的确认。`vibench --help`（会话外）的顺序和文字见 PRD 第 1 条。
- **文档站生成检查**（`landing-design/docs/build.py` 的 `check`）：允许正文出现 `vibench login`。

### 风险与待定

- **`API_VERSION` 和契约记录会和别的在做的工作撞车。** 模型页面那条线（`kb/plans/2026-12-22-model-refresh/`）的后端也可能加版本号。`packages/connection/src/version.ts`、`contracts/api-history.json`、`apps/server/src/http/api-contract.ts` 是共享路径：后合入的一方取下一个数，重新运行 `pnpm api:contract --record --base HEAD`，不改写对方已提交的记录。
- **发版顺序**：`API_VERSION` 变了，用户要先在 Mac 上 `vibench upgrade`，手机网页才会换新版。更新记录里照常写这一句。
- **登录页的说明用到 `vibench user`（不带名字）**，它和登录页同一版发出才成立。两块在同一个版本里发；如果只发了登录页，小字里「运行 vibench user 查看用户名」要换成「运行 vibench setup 查看」。
- **改名后手机上通行密钥的显示名还是旧用户名**（登记时写进去的「用户名 @ 主机名」），不影响登录，接受。实现时确认通行密钥登录在改名后仍然通过。
- **dev 环境没有 `vibench setup`**（账号用 `pnpm user:set` 建）。没有账号时登录页的提示在 dev 里不准确，接受：dev 的账号一直存在。
- **文档站发布会改公开页面**，发布前要用户同意，文案按 `landing-design/AGENTS.md` 的定稿流程走。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- **登录方式**：`apps/server/src/http/app.ts` 的 `GET /api/auth/methods` 只按是不是设备通道返回 `ingress`、`password`、`passkey`、`webOrigin`，在 `ANONYMOUS_PATHS` 里。`AuthService.login`（`apps/server/src/auth/service.ts`）对不存在的用户名和错误的密码返回同一个 401 `invalid_credentials`，库里一个用户都没有时也一样。连错 5 次锁 10 分钟（`VIBENCH_LOGIN_MAX_FAILURES`、`VIBENCH_LOGIN_LOCK_MINUTES`）。
- **登录页**：`apps/web/src/pages/LoginPage.tsx`，`methods.data.ingress === 'local'` 时渲染 `PasswordLogin`。`useAuthMethods`（`apps/web/src/app/queries.ts`）的 `staleTime` 是无限，不会自己重读。假 Server 的默认值在 `apps/web/src/storybook/fake-server/account.ts` 的 `LOCAL_METHODS`。登录页没有故事。
- **帮助**：`apps/cli/src/main.ts` 的 `usage()`，会话外是 `CLIENT_USAGE`（`client-args.ts`）+「会话里的命令」+ `USAGE`（`args.ts`）+ `HOST_POINTER`（英文，一行指向 `help --all`）+ 工作报告。`help --all` 再接 `ADMIN_USAGE`、`OPS_USAGE`（`admin/cli.ts`）。测试：`test/client-mode.test.ts`（会话内不出现 `vibench login`，会话外出现）、`test/admin/refusal.test.ts`（会话外有 `vibench help --all`，会话内没有）。
- **`login`**：`apps/cli/src/login.ts` 的 `showAuthorization` 打印验证码、链接和一行「请核对验证码后批准…」。已有有效令牌时 `login()` 直接打印身份，不经过它。
- **`user`**：`admin/cli.ts` 的 `dispatch` 没有名字就报用法错误；`ops.ts` 的 `userCommand` 先问两次密码，再经 `serverScript(ctx, 'set-user', …)` 调脚本。已有别的用户时 Server 抛 `there is already a user: <名字>`（`AuthService.setUserHash`），`auth/owner-commands.ts` 把它换成 `user_exists`，名字到不了命令行，也没有改名的路。用户名只存在 `users.username`，别的表都按用户 id 关联；通行密钥登记时的显示名用了它（`auth/passkeys.ts`）。`readsOnly()` 不含 `user`。
- **`setup` 的账号一步**：`admin/setup.ts` 的 `account()`。`run/setup.json` 的 `user` 是名字（这次 setup 建的）、`null`（主机已有账号，setup 没改）或没有（还没做）。`null` 时打印「这台主机已经有账号了。改密码：vibench user <名字>」。`setup` 在问账号之前已经启动 Server（`prepare()`），所以在账号一步中断后登录页打得开、库里没有用户。
- **文档站**：源文件在 `landing-design/docs/pages/`，`uv run landing-design/docs/build.py` 生成 `docs/html/`。`check()` 拒绝正文里不在 `ADMIN_COMMANDS`（`apps/cli/src/admin/commands.ts`）中的 `vibench <命令>`，`login` 不在其中。事实出处写在 HTML 注释里。

### 逻辑变动

**登录页这一块**

- `packages/http/src/auth.ts`：`AuthMethods` 加字段和注释。
- `apps/server/src/auth/service.ts`：加一个读「这台主机的那个用户名，没有就是 null」的方法（下面写作 `username()`）。命令行那一块的 `get_user` 也用它，由登录页这一块加。
- `apps/server/src/http/app.ts`：`accountMissing: !tunnel && auth.username() === null`。
- `apps/server/src/http/api-contract.ts`、`packages/connection/src/version.ts`、`contracts/api-history.json`：按 `packages/connection/AGENTS.md`。
- `apps/web/src/pages/LoginPage.tsx`：本机入口且 `accountMissing` 时渲染说明和「重新检查」（重读 `authMethods`；页面重新获得焦点时也重读一次），否则 `PasswordLogin`；`PasswordLogin` 的按钮下加小字。命令用 `<code>`，和 `CliAuthorizePage.tsx` 的写法一致。
- `apps/web/src/storybook/fake-server/account.ts`：`LOCAL_METHODS` 加 `accountMissing: false`；按 `kb/docs/storybook.md` 判断登录页不算核心页面，不强制加故事，要截图可以加一个放两种状态。
- `apps/e2e` 里构造或断言 `AuthMethods` 的地方跟上（`test/tunnel.test.ts`、`test/hosted-pairing.test.ts`、`src/hosted/sandbox-pages.ts`，R1）。
- 文档：`kb/docs/server-api.md`「登录」那张表的 `GET /api/auth/methods` 一行；`kb/docs/web/login.md`「两种入口，两种登录」加本机入口的两种样子。

**命令行这一块**

- `apps/server/src/relay/rpc.ts`、`relay/host.ts`（`execute` 的名单）、`auth/owner-commands.ts`（`runHostCommand`）、`cli/owner.ts`、`cli/set-user.ts`：`get_user` 和 `--show`。`--show` 时不要求用户名参数，不读密码。`set_user` 的 `rename` 和脚本的 `--rename`：`setUserHash` 在同一个事务里改用户名、换密码、删登录和命令行客户端，提交后照旧关掉那些登录的流。
- `apps/cli/src/admin/ops.ts`：`currentUser(ctx)` 调 `set-user --show`；`userCommand` 不带名字时打印；带名字时先读现有名字，不同就先确认（`io.ts` 的 `confirm`，没有终端又没 `--yes` 就拒绝），再问密码，带 `--rename` 调脚本。`setUser` 不带改名时遇到 `user_exists` 的返回不变（`setup` 还在用，`setup` 不改名）。
- `apps/cli/src/admin/cli.ts`：`user` 没有名字不再报用法错误；`readsOnly()` 把不带名字的 `user` 算只读；`OPTIONS.user` 加 `yes`；`ADMIN_USAGE` 的 `user` 一行改成 `vibench user [<名字>] [--yes]`，说明写查看、重设密码或改名。会话内仍然拒绝（`commands.ts` 的 `allowedInSession` 不动）。
- `apps/cli/src/admin/setup.ts`：`account()` 问用户名前加一句；已经做过这一步（`record.user` 是名字或 `null`）和 `setUser` 返回 false 时都用 `currentUser` 显示库里现在的名字，不用 `run/setup.json` 里记的（改过名就旧了）。
- `apps/cli/src/main.ts`：`usage()` 会话外的顺序改成「管理这台 Mac」短块 → 客户端 → 会话里的命令 → licenses → 工作报告；`HOST_POINTER` 里指向 `help --all` 的那句并进短块，改成中文，「Inside a session…」那句删掉（会话内另有帮助）。短块写在 `main.ts` 或 `admin/commands.ts`，不要为它静态引用 `admin/cli.ts`（读命令的启动不能变慢）。
- `apps/cli/src/client-args.ts`：`CLIENT_USAGE` 的标题换成 PRD 里的两行说明。
- `apps/cli/src/login.ts`：`showAuthorization` 开头加两行。
- `apps/cli/package.json`：升版本号（`apps/cli/AGENTS.md`「版本号」）。
- 文档：`apps/cli/AGENTS.md`「管理命令（安装版）」开头讲帮助的那一句和「会话外的命令行客户端」；`kb/docs/cli-internals.md`「会话外的命令行客户端」第 1 条；`kb/docs/deployment.md`「安装版」里 `vibench user` 的两处（约 273、451 行）。

**文档站这一块**

- `landing-design/docs/build.py`：`check()` 的允许名单加 `login`（写成一个小的客户端命令名单，注明出处是 `apps/cli/src/client-args.ts`）。
- `pages/install.md`、`troubleshooting.md`、`glossary.md`、`phone.md`：按 PRD 第 5 条，每条事实带出处注释。排障页新节放在「浏览器打不开 Vibench」之后。
- 重新生成 `docs/html/` 并提交，包括 `.source-hash`。

### 实施步骤

- [x] 登录页：契约字段、`API_VERSION`、Server 返回值和测试
- [x] 登录页：Web 两种状态、假 Server、e2e 辅助代码、两篇文档
- [x] 命令行：`get_user`、`set-user --show`、`set_user` 的改名（Server 目录，单独提交）。离线的 `get_user` 只读打开库，没有库就回答 `null`，不建库也不迁移
- [x] 命令行：`user`（查看、确认后改名）、`setup` 账号一步。`setup` 先读库再决定问不问，所以已有账号时不再白问一遍用户名和密码，`run/setup.json` 也不再记 `user`
- [x] 命令行：帮助重排、`login` 的说明、版本号、三处文档。`help --all` 里完整的管理命令排在最前，代替普通帮助的短块
- [x] 文档站：生成检查放行 `login`，四页补充，生成并提交（`b892380d8`）
- [x] 文档站发布（2026-12-22 已发布到 vibench.dev，记录在 `7f933bd58`）
- [ ] 命令行这一块发版时：排障页「忘了用户名或密码」里查用户名的一步，从「运行 vibench setup 看第 1 步」改写成 `vibench user`（不带用户名）的新用法，并加上改名；源文件 `landing-design/docs/pages/troubleshooting.md` 里有注释标着这处

### 测试与验证

| 验收 | 怎么验 |
|---|---|
| 1 | `apps/cli/test/client-mode.test.ts`、`test/admin/refusal.test.ts`：会话外帮助里 `vibench setup` 出现在 `vibench login` 之前，有说明那句；会话内帮助不含 `vibench login`、`help --all`、`vibench setup`（原断言保留）。 |
| 2 | `apps/cli/test/login.test.ts`：新申请和续等的输出含说明两行；已登录时不含。 |
| 3、4 | `apps/cli/test/admin/ops.test.ts`：有账号、没账号、名字不同三种；名字不同时答否没有问过密码、没调脚本，答是带 `--rename` 调脚本，没有终端且没 `--yes` 拒绝。假包里的 `set-user` 脚本（`test/admin/support/fake-package.ts`）要认 `--show` 和 `--rename`。Server 的测试：改名后旧名字登不上、新名字能登录，用户 id 不变，登录和命令行客户端被清掉，通行密钥还在；不带 `rename` 时仍是 `user_exists`。`apps/server/test` 里 owner 命令的测试加 `get_user`（Server 运行和离线两条路）。 |
| 5 | `apps/cli/test/admin/setup.test.ts`：账号一步的输出含那句；已有账号时输出含现有名字。 |
| 6、7 | `apps/server/test/ingress.test.ts`、`tunnel-ingress.test.ts`：本机入口没用户是 `true`、建了用户是 `false`，设备通道恒为 `false`。Web 各截一张图（有账号、没账号）。`pnpm stack` 启动时就建好了用户（`apps/e2e/src/server.ts`），没账号的样子用假 Server 把 `authMethods` 改成 `accountMissing: true` 的故事截，或对着一个空库起的 Server 看。 |
| 8 | `pnpm test:remote hosted --changed`。`apps/e2e/src/hosted-changes.ts` 把 `apps/server/src/cli/set-user.ts`、`owner.ts` 算作托管相关的文件，命令行这一块改了它们也要跑。 |
| 9 | `uv run landing-design/docs/build.py --draft`、不带 `--draft` 各一次，检查通过；预览里打开四页看一眼。 |

- 命令行这一块改了帮助和 `setup`，编译后再跑一次（`apps/cli/AGENTS.md`「测试通过不等于二进制可用」）：`pnpm build` 后用临时 `HOME` 运行 `dist/vibench --help`、`help --all`。
- 没有改会话逻辑、Dispatcher 和协议，不需要按 `kb/docs/verification-steps.md` 对着真实的 claude 走查。
- 收尾各自跑 `pnpm test:remote unit --changed` 和根目录 `pnpm typecheck`，按 `kb/docs/reliability-checklist.md` 对 R1（登录页这一块）、R7（「还没有账号」的文字在 Web 和 CLI 各写了一处，核对说法一致）、R11（命令行这一块的 `setup`）。
