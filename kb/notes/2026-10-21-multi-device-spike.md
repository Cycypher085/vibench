---
created: 2026-10-21
tags:
  - multi-device
  - risk-spike
  - codex
  - rsync
  - ssh
---

# 多设备任务 R：风险实测

写给 coordinator 及 B、C、D、F：哪些接口已经实测，哪些主计划假设需要修改。

**R 的六项取证及笔记交付全部完成，但风险并未全部排除。最重要的发现是 Codex 0.163.0 的 `thread/resume.developerInstructions` 在本次实验里没有应用新说明；原 thread 的说明会保留。D 应先按协调记录把这一结果交给 coordinator，由用户决定，不能把“重复旧暗号成功”当作恢复参数生效。** `/usage` 同时刻对照未验证，按任务允许的例外交接。

依据：[协调记录](../plans/2026-10-21-multi-device-coordination.md)、[主计划](../plans/2026-10-20-multi-device-dispatcher.md)。只新增本笔记，不修改代码、共享文档或其他执行者的内容。全部脚本及原始证据根目录为 `tmp/2026-10-21-multi-device/r/`，下文的证据路径均相对此目录。

实验前 `agent-inspect-session.sh` 显示 context 19%。没有启动浏览器、实机界面验收、辅助 tab 或子 agent。

## 1. Codex 追加 developer 说明

### 本机协议与实验方法

- CLI：`codex-cli 0.163.0`；使用真实模型 `gpt-6.1-sol`、effort `low`。
- `codex app-server generate-json-schema --experimental --out <证据目录>/codex-schema` 导出成功。
- `v2/ThreadStartParams.json` 和 `v2/ThreadResumeParams.json` 都有顶层 `developerInstructions?: string | null`。不是 `systemAppend`，也不是 `turn/start` 的用户消息字段。
- 照 `apps/dispatcher/scripts/codex-real.ts`，为每组实验建临时 Git 仓库及 `CODEX_HOME`，只用 `auth.json` 符号链接复用登录，不读取或复制凭据。通过现有 `StdioTransport` 与 `initialize` 驱动 app-server。
- 每一步使用**新的 app-server 进程**，先关闭上一步进程再恢复同一 thread；read-only sandbox，不调用工具。用户问题不包含暗号值。

### 结果

第一组 thread：`01a15def-3a8b-7610-bdb2-42c7e0492e36`。

| 操作 | developerInstructions | 实际回答 |
|---|---|---|
| start | 定义 `R_CEDAR_7319` | `R_CEDAR_7319` |
| resume，不传字段 | 无 | `R_CEDAR_7319` |
| resume，重传原文 | 同 start | `R_CEDAR_7319` |
| resume，替换对照 | 明确改为 `R_AMBER_4826`，取代旧值 | **仍为 `R_CEDAR_7319`** |

前三项满足原定实验，但历史里已经出现过暗号，不能独自证明恢复时的新字段被使用。因此再开独立 thread `01a15df0-7431-7493-b7e9-d5dd8dbd5631`：

| 操作 | 方法 | 实际回答 |
|---|---|---|
| start | developer 定义 baseline code `R_BASE_9402`，用户只要求回答 READY | `READY` |
| 新进程 resume | developer 新定义 resume-only code `R_NEW_6528`，用户只问 resume-only code，不存在则 UNKNOWN | **`UNKNOWN`** |
| 再新进程 resume，不传字段 | 用户首次询问 baseline code | `R_BASE_9402` |

原生 rollout 只记录了 start 时的暗号 developer 消息，没有新增/替换对照的 developer 消息。与模型回答一致：**start 的说明保留在历史中；resume 新传的说明未呈现给模型。** 本结论限于本机版本、本实验的按 threadId 跨进程恢复方式，不扩张为所有版本或所有恢复方式的结论。

对于主计划“systemAppend 永久保存，恢复时原样重传”，初次注入后保持原文的可见行为成立，但不能声称恢复参数重新生效；给已有 thread 补注说明或改说明不能依赖该字段。这不是 R 自行批准替代实现的依据。

证据：

- `codex-spike.ts`、`codex-run.log`；`codex-1792577320147/{start,resume-omitted,resume-repeated,resume-replaced-control}.jsonl`：请求、返回、事件、PID 和 threadId。
- `codex-control.ts`、`adjust-control.py`、`codex-control.log`；`codex-1792577400463/control-*.jsonl`。
- 两个 `codex-*/home/sessions/2026/10/21/rollout-*.jsonl`：原生记录；`final-evidence.json` 提取 developer 消息并记录进程清理。
- 第一组脚本退出 1：故意断言“替换暗号会生效”的假设被实测推翻，前三项通过；不是把失败改成通过。第二组观测脚本退出 0，三个回合全部 completed；它记录观测结果，不把 UNKNOWN 称为新说明生效。

## 2. Codex account/read

`account/read { refreshToken: false }` 的真实结果结构：

```json
{
  "account": {
    "type": "chatgpt",
    "email": "r***@…",
    "planType": "prolite"
  },
  "requiresOpenaiAuth": true,
  "workspaceRouting": {
    "chatgptAccountId": "<脱敏>",
    "backendOrigin": "https://chatgpt.com",
    "accountRoutingOverride": "NO_CONSTRAINT"
  }
}
```

B 可读取 `account.email` 和 `account.planType`；当前真实套餐字符串是 **`prolite`**，不要硬编码只有 free/plus/pro/team。账号标签只取需要的字段，不返回 workspaceRouting。`requiresOpenaiAuth: true` 不是“未登录”，它与非空 account 同时出现。

导出的 `v2/GetAccountResponse.json` 还定义了 `apiKey` 分支及可空 account：不能要求每种已认证状态都有邮箱/套餐。API key 分支及 Codex 未登录没有另做运行实验；这里只将 schema 作为结构证据，不冒称真实样本。

证据：两组 `codex-*/account.json`（完整身份只留 tmp），及 `codex-schema/v2/GetAccountResponse.json`。主计划的字段名正确。

## 3. Claude accountInfo()：登录与未登录

通过现有 `SdkDriver.inspect()` 执行，用构造器已有的 queryFactory 包装真实 SDK，只截获 `accountInfo()` 原始返回；没有重写 inspect，也没有直接启动 claude。版本查询和 SDK 子进程均走现有 `spawnClaude`、`ClaudeGuard` 与 `http://127.0.0.1:7897` 代理覆盖。登录样本复用本机现有登录；未登录样本使用临时 HOME、空 CLAUDE_CONFIG_DIR，去掉脚本继承的显式认证变量，不注销真实账号。探测不发送用户 prompt，`persistSession: false`。

Claude CLI **2.1.300**，两次 inspect 都正常返回：

| 状态 | accountInfo() 原始结构（身份脱敏） | inspect |
|---|---|---|
| 已登录 | `{ email: "r***@…", organization: "<组织标识，脱敏>", subscriptionType: "Claude Pro", apiProvider: "firstParty" }` | authenticated = true |
| 未登录 | `{ tokenSource: "none", apiProvider: "firstParty" }` | authenticated = false；error.code = `agent_not_authenticated` |

`email`、`organization`、`subscriptionType` 都是可选字段。登录样本没有 tokenSource；未登录时邮箱/组织/套餐是**缺失**，不是空字符串或 null。主计划 `email ?? organization`、`subscriptionType` 的映射可用，但两者均缺失时应返回账号未知，不能把 `apiProvider: firstParty` 单独当作已登录。

证据：`claude-inspect.ts`、`claude-inspect.log`、`claude-{logged-in,logged-out}-account.json`、`claude-inspect-result.json`。原生类型对照：`apps/dispatcher/node_modules/@anthropic-ai/claude-agent-sdk/sdk.d.ts` 的 `AccountInfo`。

## 4. Claude utilization 单位

使用 `sqlite3 -readonly apps/server/data/dev.sqlite`，只选取最新 5 条 `payload.message.type = rate_limit_event` 的事件，没有读其他会话内容，没有写数据库。

| 时间（UTC，2026-10-21） | five_hour.utilization | seven_day.utilization |
|---|---|---|
| 07:22:15.009 | 0.16 | 0.10 |
| 07:21:51.153 | 0.15 | 0.10 |
| 07:19:45.402 | 0.14 | 0.10 |
| 07:18:52.391 | 0.13 | 0.10 |
| 07:17:03.347 | 0.12 | 0.10 |

字段路径是 `message.rate_limit_info.unifiedWindows.{five_hour,seven_day}.utilization`，两个窗口各自带 `resetsAt`；本批样本 status 为 allowed。

**数值确实落在 0–1，且与按比例解释一致；单凭这些数值不能证明它们语义上必然是比例。** 没有在这些事件发生的同一时刻取得交互 `/usage`，所以“0.16 对应界面 16%”仍未验证，不能把 0.16% 与 16% 的区别说成已完成交叉确认。按 R 明确允许的方式交给 coordinator；F 可保留主计划乘 100 的假设，但应标明此项待交互对照确认。本次没有为了查额度发起 Claude 会话。

证据：`local-readonly.sh`、`claude-rate-limit-events.json`；SQL、时间、seq 和原始 payload 均保留。

## 5. rsync 参数与实际互通

### 安装与版本

用户已授权永久安装，`brew install rsync` 成功，退出 0。新装 rsync 3.5.1 及其依赖；**当前 `command -v rsync` 是 `/opt/homebrew/bin/rsync`，默认 PATH 已改用 3.x。** 系统 `/usr/bin/rsync` 不受替换。

| 二进制 | 自报版本 |
|---|---|
| `/usr/bin/rsync` | openrsync，protocol 29，rsync 2.6.9 compatible |
| `/opt/homebrew/bin/rsync` | rsync 3.5.1，protocol 33 |

证据：`brew-install-rsync.log`、`versions.txt`。

### 26 个参数样本

`rsync-spike.py` 给两种客户端各跑 13 个案例：单文件、目录、多源、`-a`、`-av`、`-avz`、`-r`、两个 `--exclude`、空格路径、`~` 路径、相对路径、`-L`、`--copy-links`、`-k`、反向推送。部分选项合在同一案例，具体命令逐个保存在 `rsync-capture-results.json`。

假 `-e` 只记参数，不连接、不运行远端命令，主动退出 97；26 个调用均到达记录器并以 97 结束，这是预期结果。每个 `rsync-<客户端>-<案例>.jsonl` 同时保存远程 shell 收到的 argv 和按 SSH 参数连接规则形成的命令字符串。

代表性远端命令：

```text
# openrsync -a
rsync --server --sender -g -l -o -p -D -r -t --dirs . /project/one.txt
# rsync 3.5.1 -a
rsync --server --sender -logDtpre.iLsfxCIvu . /project/one.txt
# openrsync -avz
rsync --server --sender -g -l -o -p -D -r -t -v -z --dirs . /project/dir/
# rsync 3.5.1 -avz
rsync --server --sender -vlogDtprze.iLsfxCIvu . /project/dir/
```

C 的解析需要注意：

- openrsync 是分开的短选项，还包含 `--dirs`，没有 `e.` 后缀；不能只支持一整个短选项串。
- rsync 3.x 常规 `-a` 的 `e.` 后缀本身含大写 `L`；不能扫描整个串看到 L 就拒绝。实际 `-L`/`--copy-links` 变成 `-lLogDtpre.iLsfxCIvu`，`-k` 变成 `-lkogDtpre.iLsfxCIvu`，危险选项在 `e.` **之前**。openrsync 则额外传独立 `-L`/`-k`，同样必须拒绝。
- 推送命令没有 `--sender`，两种客户端都如此，闸门应拒绝。
- 多源时 `.` 后有多个路径，每个都要验证。
- `--exclude` 没出现在这些远端命令中；不能据此认为客户端没有排除选项。补充实际传输确认排除生效，过滤信息在传输协议里交付，不能把 shell 参数看作完整选项来源。
- `~/Code/project/` 和 `Code/project/` 在捕获中原样出现。直接 spawn 不会自动展开 `~`；主计划应明确按主设备 HOME 解析，或只允许绝对路径并给出清楚的错误，不能假设登录 shell 会替闸门处理。

### 四种组合、8 次实际传输

另一个 `-e` 模式用 `/bin/sh -c` 在临时目录执行捕获的远端命令，并将命令头 rsync 换成选定服务端的**绝对路径**。没有 SSH 网络连接，没有接入真实项目。每次比较三个文件的内容，其中一个文件名带空格。

| 客户端 → 服务端 | `-a` | `-avz` |
|---|---|---|
| openrsync → openrsync | 退出 0，内容一致 | 退出 0，内容一致 |
| openrsync → rsync 3.x | 退出 0，内容一致 | 退出 0，内容一致 |
| rsync 3.x → openrsync | 退出 0，内容一致 | 退出 0，内容一致 |
| rsync 3.x → rsync 3.x | 退出 0，内容一致 | 退出 0，内容一致 |

证据：`rsync-transfer-results.json`、`rsync-transfer-commands.jsonl`、`rsync-run.log`、`remote-shell.sh`。这证明所测选项的协议互通，不证明将来 ssh-gate 的白名单与路径检查已正确实现，也不覆盖所有 rsync 选项组合。

### 空格路径的额外对照

主计划“只认普通词和单引号”的分词规则与 3.x 默认转义不匹配：

```text
# openrsync，源参数作为一个本地 argv 传入，但远端命令没有转义空格
... . /project/space name/
# rsync 3.x 自动加反斜杠
... . /project/space\ name/
```

对同一临时源文件进行真实 shell 传输（服务端固定 openrsync）：

| 写法 | openrsync 客户端 | 3.x 客户端 |
|---|---|---|
| argv 中的 `fakehost:src/space name.txt` | 退出 23，未取到文件 | 退出 0，成功 |
| argv 中包含字面单引号的 `fakehost:'src/space name.txt'` | 退出 0，成功 | 退出 23，未取到文件 |
| 两个源文件 | 退出 0，两文件到齐 | 退出 0，两文件到齐 |
| `--exclude two.txt` | 退出 0，只排除指定文件 | 退出 0，只排除指定文件 |

因此不能提供一条对两个客户端都盲目加远端单引号的示例。建议 C 的安全词法解析支持已测的反斜杠转义，解析后以 argv 执行，**不要用 shell/eval 执行不可信的 SSH_ORIGINAL_COMMAND**；D 的命令示例明确客户端及引用方式。或者由 coordinator 明确收窄首版路径支持并暴露错误；R 不擅自收窄 PRD。

证据：`rsync-path-check.py`、`rsync-path-results.json`、`rsync-path-commands.jsonl`、`rsync-path.log`。8 个补充案例中 6 个成功，2 个预期暴露引用不兼容，不是传输矩阵失败。

## 6. sshd 只读调查

- `ssh -V`：**OpenSSH_10.3p1, LibreSSL 3.3.6**。
- `/etc/ssh/sshd_config` 有效声明 `AuthorizedKeysFile .ssh/authorized_keys`。
- `PermitUserEnvironment no` 仅是注释默认值，没有发现启用它的活动配置。
- 主配置及 `sshd_config.d/*` 没有活动的 `AllowUsers`、`ForceCommand` 或 `Match`；文件底部的 Match/ForceCommand 是注释示例。
- 唯一匹配的片段 `/etc/ssh/sshd_config.d/100-macos.conf` 设置 `UsePAM yes`、`AcceptEnv LANG LC_*`，并 Include `/etc/ssh/crypto.conf`；后者只有 Ciphers、KexAlgorithms、MACs 的设置，没有上述限制。
- 主配置注明 sshd 编译 PATH `/usr/bin:/bin:/usr/sbin:/sbin`，不含 Homebrew。闸门及其子命令应使用绝对路径。当前互通实测支持在此机器用 `/usr/bin/rsync` 作为固定服务端；不要推断登录 shell 一定会使用 Homebrew 版本。
- 普通用户可读全部四个 `ssh_host_*_key.pub`，权限均 0644。ECDSA、ED25519、RSA 可被 `ssh-keygen -lf` 识别；遗留 DSA 公钥文件可读，但当前工具报 `is not a public key file`。不能把 glob 中每个文件都当成当前 sshd 可用算法。
- 普通用户运行 `/usr/sbin/sshd -T` 报 `no hostkeys available -- exiting`，因此没有获得完整生效配置输出。没有为此 sudo，也没有读取私钥。

证据：`local-readonly.sh`、`sshd.txt`、`sshd-crypto.conf.txt`。没有改配置、authorized_keys 或启动 sshd。真实受限 SSH 登录、restrict/forced-command 实际效果和 TCC 目录可访问性仍由 C/V 验证。

## 资源、执行记录与交接边界

- Codex 共 7 个真实回合、7 个独立 app-server；两组 `result.json`/`final-evidence.json` 的 PID 检查均为空，全部结束。两个临时 auth 符号链接均已移除，保留原生记录和 schema。
- Claude 共 2 次真实 inspect，均退出 0；走 inspect 的 finally 关闭进程，最终没有 `claude --sdk` / `stream-json` 探测进程。没有创建持久会话。
- rsync：26 个只捕获案例、8 个互通传输、8 个路径/排除对照；脚本均结束。输入/输出文件只在本任务 tmp 目录内。
- 没有启动浏览器或模拟器，无需运行清理其他会话资源的命令。没有动 dev 服务、live、真实 SSH 授权或 Vibench 用户配置。Homebrew rsync 安装按授权永久保留。
- 没有运行全仓测试/typecheck：R 没有代码变更，且 A 正在同一 checkout 修改代码。本笔记是唯一提交文件，提交使用显式路径。
- 脚本执行命令：`mise exec -- bun tmp/2026-10-21-multi-device/r/{codex-spike,codex-control,claude-inspect}.ts`；`uv run python tmp/2026-10-21-multi-device/r/{rsync-spike,rsync-path-check,final-evidence}.py`；`bash tmp/2026-10-21-multi-device/r/local-readonly.sh`。命令中的花括号表示分别执行各脚本，不是一次把多个文件交给解释器。

## 对主计划的影响

### 已排除的风险

1. **Codex start 找不到追加字段**：字段是 `developerInstructions`，start 的真实模型回答和 developer rollout 均证明生效；原说明在跨进程恢复后仍保留。
2. **账号字段无法取得**：Codex 的 email/planType、Claude 的 email/organization/subscriptionType 均有真实样本；Claude 未登录结构也已取得。B 可按这些样本实现，保留缺失字段处理。
3. **两种 rsync 基础传输不兼容**：四种组合在 `-a`、`-avz` 的 8 次传输全部成功；无需因该风险强制两端都装 3.x。
4. **本机 host 公钥普通用户不可读**：已排除，三个现代算法公钥可读且可解析；不意味着 DSA 文件应纳入授权。

### 需要 coordinator 修改或决策的条目

1. **Codex 恢复的新说明没有生效**：把风险项改为上述实测限制，并给 D 设置签收前置条件。不能把重传同一字符串解释成“恢复字段已验证有效”。在用户决定之前，不改成用户消息、不自动另开 thread，不悄悄改变 A11。原说明持久化可能足够支持固定快照的方案，是可供用户判断的选项，而不是 R 已批准的结论。
2. **rsync 分词规则与示例**：C 的白名单至少覆盖独立短选项、`--dirs`、3.x `e.` 后缀以及多路径；拒绝 `L/k` 要同时处理两种布局。调整“只认普通词和单引号”的表述，使 3.x 的已测反斜杠转义有明确处理；D 的示例区分客户端的空格引用，明确 `~`/相对路径如何解析。未知组合仍拒绝。
3. **固定可执行路径与 host key 筛选**：将闸门子进程的绝对路径落实为显式选择；不要依赖安装后的交互 PATH。收集 hostKeys 时排除当前不支持的遗留算法，C 的真实 SSH 测试确认服务器实际提供的 key 与 known_hosts 匹配。
4. **F 的 utilization 证据强度**：当前仅确认原始数值在 0–1；主计划中“乘 100”仍缺同一时刻 `/usage` 对照，不能标为完全验证。将此项留给 coordinator 安排交互取证。

### 仍未验证

- 同一时刻 Claude `/usage` 显示值与事件 utilization 的换算；本次已有事件时间早于实验，不能事后拿不同时间的值当作确认。
- 真实 SSH 登录后的 restrict、forced-command、登录 shell PATH、实际服务器 host key、TCC 权限；R 明确只做只读检查，交 C/V。
- Codex 其他 CLI 版本、按 path/history 的恢复、压缩后说明保留；API key 账号运行样本；Claude 第三方 provider 账号样本。这些没有被本次局部结论覆盖。
- rsync 全部选项组合、真实 ssh-gate 的安全性、双物理设备互通；样本是 C 的测试输入，不是对尚未实现的闸门验收。
