# vibench.dev 整站

用 Node 24，在本目录执行 `pnpm --ignore-workspace install --frozen-lockfile`。Worker 独立锁定 typeid-js 1.2.0（Apache-2.0），间接依赖 uuid 10.0.0（MIT，上游已停止维护）。页面测试还用仓库已有的 Playwright。调查页文案、题目、选项和意图都在 `../survey/form.json`。改题或改邮箱旁的同意说明要递增 version，保留旧选项编号的含义。旧版答卷按原始编号显示，按 Git 历史查当时的文字。

## 准入码格式

默认继续签发 `ri_`。只有 Worker 变量 `ACCESS_CODE_FORMAT` 严格等于 `typeid` 时，公开和受限申请的新授权才会签发 29 字符的 `vb_` 码。用 TypeID 编码独立的 16 字节随机数，不使用带时间戳的默认生成器。手工邀请不变。邮件模板仍为 v2，无需迁移数据库。

发布本版调查站及开启新格式均须另行批准。先确认兼容中转已部署，兼容稳定版及匹配的托管 Web 已公开，安装、升级均可用，双格式兼容矩阵已通过。1.1.1、1.1.2 或仅 live/nightly 都不满足条件。还要用原反馈的邮件客户端打开本地纯文本样信，分别双击前缀和后缀，复制粘贴均得到完整 29 字符才可切换。未验或选区截断时保持关闭。

回退只移除 `ACCESS_CODE_FORMAT`，保留双格式接收、D1 和原密钥。排队、重试和重发仍使用原码与原七天期限。已有新码的收件人仍需兼容版本。切换前后只核对登记、投递、失败汇总，不记录明文码。

## 只在本地预览

整站包含文档。拼站前先按[文档说明](../docs/README.md)生成正式版。草稿或过期时拼站会退出，原有 dist 不会更新。只看文档草稿用 `uv run ../docs/build.py --draft --serve`。

```sh
uv run --no-project python -B assemble.py
node --test test/*.test.ts
pnpm dlx wrangler@4 d1 migrations apply DB --local
pnpm dlx wrangler@4 dev --local --port 8787
```

打开 [首页](http://127.0.0.1:8787/) 或 [调查页](http://127.0.0.1:8787/survey)。只看样式可直接打开 dist/survey.html。改了源文件要重新拼站。构建只读已生成的首页、共享样式和字体，不带校对页与文案清单。dist 会清空重建。

用全新本地状态，在另一个终端运行 `node test/local.ts`。默认验证跨源 403、无效字段 400、超长 413、重发和两次提交均 403、共享限流 429，答卷不变。停掉预览进程后可做如下对照。用同一份 Wrangler 4 本地可执行文件（`WRANGLER` 指向其 node_modules/.bin/wrangler）和同一全新状态目录，首次迁移和 dev 均加 `--persist-to "$STATE"`。只传测试目录，禁用远程绑定。

```sh
mise exec -- node --test test/trial.test.ts test/access.test.ts
mise exec -- node --test test/survey.test.ts test/mail-template.test.ts test/survey-ui.test.ts
mise exec -- node test/local-d1.ts "$WRANGLER" "$STATE"
# Wrangler 会持久化上轮限流。停服后只复制测试 D1 到另一个全新目录。
mkdir -p "${PUBLIC_STATE:?}/v3"
cp -R "${STATE:?}/v3/d1" "$PUBLIC_STATE/v3/"
"$WRANGLER" dev --local --port 8787 --persist-to "$PUBLIC_STATE" --var SURVEY_MODE:public
# 在另一终端
mise exec -- node test/local.ts --public-paused
```

在 publish 目录运行 `WRANGLER="$WRANGLER" mise exec -- node --test test/workerd.mjs`，用 Wrangler 随附的 Miniflare、workerd 和内存 D1 验证签名登记、Cron 首试与假投递。可指定 `TRIAL_BUNDLE` 为本地预演生成的 Worker 入口文件。所有出站都由测试接管。受限试发在首试前只记录固定异常类别 `trial_unseal`、`trial_render`、`trial_sql_depth`、`trial_consume`，不写原始异常。首试提交后的异常仍按可能已发处理。

问卷 v4 的 `tools` 和 `orchestration` 选填，提交时必须带数组。统计时将这两题的空数组与旧版的 `["none"]` 都计为「都没用过」。`personal_agents` 必须非空，`none` 只能单选。未来意向 `personal_agent_intent` 独立必答。旧答卷不回填，统计新增题目或选项时排除未提供它们的版本。邮件模板仍为 v2。

local-d1 通过 Wrangler 的本地 D1 绑定跑真实 SQL、签名请求和假发送器，验证漏写回滚、并发、时间戳和一次投递，然后模拟兑换并切本地 public。公开暂停时 v4 三次业务请求均为 503，多两份答卷，任务数不变。每轮用新目录。

## 1.2.4 官网发布

2026-12-21 从 `d9712976f` 组装整站，版本 `ec6037ed` 全量上线，回退点 `96bc80eb`。没有 D1 迁移，Worker、问卷 v5、绑定和每分钟 Cron 与上一版相同，只换了静态文件：首页（版本号 1.2.4、分享图 meta）、新增 `og.png`，以及术语、安装、手机、隐私、排障、卸载、升级七页文档。发布前后核对 D1：0006 迁移仍只有一条，在途任务 0，容量 300、已用 3，公开状态 open。

回读首页 `og:image`、`twitter:image`、`twitter:card`、`og:site_name` 四项 meta 都在，图片地址是完整网址。`https://vibench.dev/og.png` 返回 200，PNG，1200×630，与仓库里的文件逐字节相同。首页、文档各页和调查页与组装结果逐字节相同，安装地址单跳到 app 站。

## 1.2.3 官网发布

2026-12-21 从 `30b05baf8` 组装整站。确认投递和中转回传均无在途任务后，在 D1 留下恢复点，执行一次 `0006_queue.sql`，随即从 `fa18c086` 切到 `96bc80eb`。全程开放收件。问卷 v5 的十条业务路由、每分钟 Cron、到达序号、首码期限和安装跳转均已核对。

公开模式继续发 `ri_`，保留邮件投递，滚动 24 小时防洪上限为 2000 封。绑定里的 `MAIL_DAILY_LIMIT=8` 只对受限试发生效。启用 300 后保留四条中转接口和 D1 数据，恢复同版或向前修复。严重故障才用 v5 受限包止损，届时 claim 返回 503，容量上报暂停。

## 1.1.2 官网发布

2026-12-21 从 `1038a01ea` 组装首页和文档，版本 `c554d46e` 全量上线，回退点为 `326f3427`。两版的 Worker、问卷 v3 和开放配置相同。已核对 D1 public、邮件投递开启、滚动 24 小时限额 8、四条业务路由和每分钟 Cron。安装地址仍单跳至 app 站。

## 1.1.1 正式开放与停发恢复

2026-12-20 09:15:59.644 UTC 开放。`c1912d763` 的隔离发布副本使用 `SURVEY_MODE=public`、`MAIL_ENABLED=true`、`MAIL_DAILY_LIMIT=8`，Worker `d9211e16` 承接全部流量。官方中转常开同步，不加载试发观测。仅保留 `/survey/submit`、`/survey/resend`、`/access/claim` 和 `/access/ack` 四条业务优先路由。每分钟执行一次 Cron，`GET /_ops/clock` 已撤除。

- **后续发布**请先核对线上版本、变量和 D1 状态。仓库默认值仍为 restricted、false/0。沿用正式配置时在隔离副本显式设置获批值，核对预演差异。滚动 24 小时的 8 个任务包含显式重发，入队和首试分开计数。开放时三轮历史占入队 3 个、首试 2 个，尚可新增 5 个任务。
- **应急停发**先发布已验的无取时受限包，静态源取 `17f1b5702`，Worker 取 `dfaf09ebc`。核对单版、restricted、false/0、暂停页、双入口 403、取时 404 和每分钟任务，再由中转维护者停同步并核重连。不要直接回退到含取时入口的 `16635a67`。保留 D1 和中转数据，核对在途、租约、晚到结果及普通待发任务，未对清不得重开。
- **D1 public 是终态。** 0005 已应用，不能重置或重复执行下文的首次开放 SQL。此后换回公开配置即会重新开放，须另获授权。重新启用同步所需的时钟证据和窗口也须重新确认。

## 人工发码（历史流程）

并行人工签发已冻结。以下工具只保留作存量核对，不得与自动发码并行使用。

```sh
node answers.ts list
node answers.ts done 12
```

默认只看本地。正式使用时分别执行 `node answers.ts list --remote` 和 `node answers.ts done 12 --remote`，把 12 换成实际答卷编号。答卷只在终端查看，不转存。作者看过再按中转管理说明使用 `invite create --note '调查 #12'`，备注不放邮箱。发邮件时才生成，一码一台 Mac，七天有效，发完再标记。暂不接 listmonk。以后要同步前先征得用户同意，更新隐私说明，再确定如何用 invited_at 筛选和同步邮箱。

迁移 0002 保留旧答卷，不回填成员或发信任务。list 和 done 仅处理 v1，已进入成员流程的地址不再列入。对旧人工签发的邀请逐笔核对，已标记的地址提交新版时列为 legacy_conflict，不猜测主机归属。官方自动流程启用前须停止并发手工签发，核清已发未标记的记录。保留旧人工工具用于存量核对。

## 受限切站和分轮试发（首次开放前）

**默认暂停普通收卷。** `SURVEY_MODE=restricted`、`MAIL_ENABLED=false`、`MAIL_DAILY_LIMIT=0`，D1 初始为 locked。两个调查 POST 都先检查协议、同源、限流、大小和字段。受限拒绝一律空体 403、no-store，答卷、成员、授权、任务均不写入。协议错误和限流仍按原码。不要把 503 当作隔离。签名同步独立，停发时签名 claim 503，状态 ack 仍可 204，签名错误或 nonce 重放 401。无公网开关。

`survey/src/index.html` 是唯一表单入口。仓库中的默认配置仍会拒绝新申请和重发，线上状态以发布记录为准。正式换版前先在仍提供取时的版本完成同版核时及同步启用。开放包使用获批的公开配置，受限恢复包必须使用停发版的暂停页、首页和文档，不能只把开放版的变量改回默认值。两个包都不含临时取时分支和第五条优先路由。

### 停发切站

1. 1.1.1 由 Router 逐项授权。锁定站点来源和回退版本，核旧答卷、邀请、旧版兼容、未标记人工记录，停人工签发、保持同步关。先备份 D1，核迁移历史，保留 0001，先后应用 0002、0003。确认旧答卷内容不变、零回填，控制行唯一且 locked，迁移中的触发器齐全。任何差异都停下核对。
2. 组合已核准的隔离提交、暂停页和临时取时分支。核单版本 100%、四条业务路由及临时取时路由、每分钟定时、日志关闭、restricted 和 false/0。用虚构地址及无效身份对两个入口核 403，对照前后行数与控制行，确认旧页也无法提交。换版后重取香港三组时差。禁止用真实申请验证停发。
3. 试发前确认历史冲突和其他活动任务为零、站内过去 24 小时没有其他入队或首试（下文限额 2 的已核历史除外），核对目标无撤回记录，已有成员只允许下述旧资格已释放的情况。备妥停发权限、异常停同步安排，核准两个独立安装、发件域和唯一收件人。外部维护者负责同步开关和重启。

### 0004、0005 与试发历史

按序应用迁移。每轮先备份并核对旧任务，远程预演确认仅新增预期迁移。0004 冻结首轮 `survey_trial`，0005 冻结第二轮 `survey_trial_next`，两行都须 locked 或 stopped。原表与触发器保留。新控制行 `survey_trial_current` 初始 locked。三轮都经 `survey_trial_all` 排除在普通领取、重发和投递之外，并计入滚动配额。禁止重置旧轮次、删除原尝试、覆盖旧资格或复用标识。

各轮单独批准。只有中转以新版本回传 open、旧授权已关闭且无活动授权时才能复用该成员。仅站点到期或单方面改库均不算双方确认。保持单轮一封、零重发、零重试。限额 1 要求滚动 24 小时没有占用。另批限额 2 时，首轮须已停发且仅尝试一次，标记 manual/uncertain、无邮件 ID。若第二轮已使用，还须为同一成员、已停发并登记、manual/uncertain、无首试时间、无请求摘要、无邮件 ID、尝试 0 次。两轮旧资格均须已关闭并清除密文，第三轮从 open v4 开始。按两次历史入队、一次实际尝试核算，第三轮最多新增一次，其他任务不得占用。先核对历史与滚动占用，再换最终配置、重新采集香港三组。五分钟试发窗口从主库条件更新开始计算。

### 私有开窗

保持 locked。用 envops 单独生成 32 随机字节，转为 64 位小写 hex 文本。只由执行人持有原令牌。Worker secrets 新增 `TRIAL_TOKEN_HASH`（令牌文本的 SHA-256）、`TRIAL_EMAIL`（唯一目标）。`TRIAL_ID` 用新的小写 UUID v4。绑定值为上述 ID、摘要、去首尾空白转小写的目标地址，依次用单个 LF 连接、末尾无 LF 后取 SHA-256。摘要均按 UTF-8 输入、小写 hex 输出。不要复用同步、加密或发信凭据。禁止在页面、查询、历史、日志或报告里放敏感值。

保留 restricted，按下节备齐常规发信配置，发件人严格匹配 wrangler.jsonc，改为 true/1 或上述获批的 true/2。此时仍不可收卷或投递。复验拒绝与时差，通过后才由外部维护者开同步、验重连。以下开窗 SQL 仅适用限额 1。限额 2 须在私有执行器中同时核对上述旧任务、成员和释放条件，禁止直接放宽时间范围。SQL 只在获批私有 D1 通道绑定参数执行，时间均为服务端 UTC Unix 毫秒。登记起止，最多 600000 毫秒，含起不含止。开窗必须恰好返回一行。

```sql
UPDATE survey_trial_current SET state='armed', round_id=?, binding=?, starts_at=?, ends_at=?
WHERE id=1 AND state='locked'
AND NOT EXISTS (SELECT 1 FROM mail_jobs WHERE state IN ('waiting','claimed','ready','sending')
  OR created_at>round(unixepoch('subsec')*1000)-86400000
  OR first_attempt_at>round(unixepoch('subsec')*1000)-86400000)
AND NOT EXISTS (SELECT 1 FROM survey_trial_all WHERE queued_at>round(unixepoch('subsec')*1000)-86400000
  OR attempted_at>round(unixepoch('subsec')*1000)-86400000)
RETURNING state, starts_at, ends_at;
```

专用 HTTPS 客户端仅发一次同源新版合格申请，带 `Authorization: Bearer <令牌文本>`，禁跳转、日志、重试。凭据只证明持有者，泄露即停。只有成功预留唯一首发并核对答卷、成员、授权和任务才回 204、进入 queued。重发始终 403。签名 claim 只取这一项，登记 ack 后才可发。按 claimed_at、registered_at、attempted_at、任务状态和对端观测核次序，时间可相同。单靠 ready 不证明对端收到 204。剩余时间不足或等于 10 秒不发。

### 首试即停、对账及回退

首次占用即 spent。首试、异常、超时、版本变化或证据失效立即停，不延窗。用本轮 ID 条件停发，零行先回读状态，不能据此认定已停。

```sql
UPDATE survey_trial_current SET state='stopped', stopped_at=round(unixepoch('subsec')*1000)
WHERE id=1 AND round_id=? AND state IN ('armed','queued','spent')
RETURNING state, claimed_at, registered_at, attempted_at, stopped_at;
```

立即恢复 restricted、false/0。清理试发凭据及轮次配置。抢先占用的一次视为在途，已发起请求无法撤回。attempted_at 记的是机会消耗，即使随后越窗未调用也不能重试。未发任务停止，sending 不重领，租约过期后转 manual。超时、冲突、临时故障、迟到响应、进程中断、写回失败均人工对账，不重置行、不补发。核服务商受理、实收、七天期限、首次兑换、拒绝复用和原主机重连。保留签名状态回传、有效已发码和耗用事实。异常协调外部停同步并验重连，保留 v2、D1 和快照，恢复已验受限停发版，禁止退到忽略控制表的代码。退人工版会恢复收卷并失去同步，须另批、无在途、已停同步且旧版兼容。

首次正式开放前，先确认无积压、已兑换或双方已确认失效、试发配置已清除，核正式额度及页面。D1 保持 stopped，先换 Worker 为 public，回读单版本、四条业务路由、表单、取时 404、双入口 403 和签名轮询。全部通过后才执行私有条件更新，核主库恰好一行变为 public。public 为终态，试发任务和授权永久排除在重发、回收、投递之外，24 小时内仍占额度。紧急关闭收卷须换回 restricted、false/0。仅停发仍会保存答卷。

开放包与受限恢复包都必须只保留四条业务优先路由，原 `GET /_ops/clock?n=…` 应为 404。预演后可在受限配置的源码目录用 `OPENING_BUNDLE` 和 `RECOVERY_BUNDLE` 指定两个预演产物的入口文件，运行上述 workerd 测试。两包共用隔离测试库，验第三轮停止、成员释放、正式开放与恢复。已 public 的库保持 public，恢复 restricted 时 Cron 不会立即把普通待发任务全转为 manual。先核实在途和租约，未处理完毕不得重新开放。

```sql
UPDATE survey_trial_current SET state='public' WHERE id=1 AND state='stopped' AND round_id=?
AND NOT EXISTS (SELECT 1 FROM mail_jobs WHERE state IN ('waiting','claimed','ready','sending'))
AND NOT EXISTS (SELECT 1 FROM grants WHERE id IN (SELECT grant_id FROM survey_trial_all) AND state!='closed')
RETURNING state;
```

## 公开模式的新版申请和投递

以下行为仅在 Worker 与 D1 同为 public 时生效。

- 同源 JSON POST /survey/submit 保留原字段，version 与 `../survey/form.json` 一致。v1 永远不自动投递，v2 起必须额外传 `consent: true`。旧页面收到 400 且 fields 含 form 时提示刷新。POST /survey/resend 只收 `{email}`。两个入口共享按 IP 的每分钟五次限制，超限返回 429。地址去首尾空格、忽略 ASCII 大小写，保留点和加号。
- 204 表示已收请求。重复、停用、已兑换、可疑、超过邮箱或全局配额等统一回应。诱捕字段非空或用时不足三秒只进待核。暂停时新版答卷仍入库，两个入口均返回 503，不积压补发。恢复后须重新申请或对现有资格显式重发。
- 邮件配置读取表单顶层 `mail: {version: 2, subject: string, text: string}`，每次改文案递增邮件版本。换版前核对旧模板的在途任务，版本不匹配时投递会转入人工核查（manual/configuration）。正文只允许 `{{code}}` 和 `{{expiresAt}}` 各一次，码独占一行，到期时间为 UTC ISO 字符串，地址写成固定文字。模板只接收这两个值。测试用 `createWorker({version, template, now, send})` 注入假时钟、模板及发送器，见 test/access.test.ts。
- 发信默认关闭。`wrangler.jsonc` 中的 `MAIL_FROM` 为 `Vibench <vibench@intake.llc>`。`intake.llc` 是维护者的公司，其基础设施可供旗下各产品共用。先核对中转、备份和调查说明已就绪，在 Resend 确认发件域 `intake.llc` 已验证，受限试发仍要配置获批的 MAIL_DAILY_LIMIT；公开模式不读它。通过 Worker secrets 分别提供仅发送的 RESEND_API_KEY、中转专用 ACCESS_SYNC_SECRET 和独立随机 32 字节的小写 hex ACCESS_KEY。ACCESS_KEY_VERSION 与临时副本匹配，轮换前处理存量七天有效码。环境文件操作只用 envops。经授权完成指定收件人测试后再开启正式 MAIL_ENABLED（字符串 true）。保持请求日志关闭，禁止记录请求体、签名、邮箱、码和服务错误原文。
- 每个邮箱五分钟一次，滚动 24 小时最多三次。登记和显式重发使用同一有效码，重发另建投递任务。每次发送前中转重新确认。每分钟定时处理最多五封。超时、限流和临时故障以 1、2、4、8 分钟退避，最多五次，首试后 24 小时前一分钟截止。任务 ID 是 [Resend 幂等键](https://resend.com/docs/dashboard/emails/idempotency-keys)。重试核对完整请求摘要。关闭发信后保留定时清理，待发任务转 manual，不自动追发。中转状态回传仍开启。停用与投递同时发生时可能收到一封已经无法使用的邮件。

### 核对和删除

在私密终端运行。以下命令默认本地，可追加 `--persist-to <本地状态目录>` 与 Wrangler 对齐。正式操作单独授权后用 `--remote`，不与本地目录混用。lookup 和 erase 从标准输入读一个邮箱，另起一行按 Ctrl-D 结束输入。不要把邮箱放在命令参数或 shell 历史里。

| 命令 | 用途 |
|---|---|
| `node answers.ts review` | 列出新版待核编号和原因。suspect、paused、legacy_conflict、budget 分别是可疑、暂停、历史冲突、配额限制。核实后请本人重新提交，不能把旧答卷改成自动申请。 |
| `node answers.ts lookup` | 按邮箱看迁移后答卷编号、成员、资格及投递状态。迁移前答卷仍用人工路径。用 member_id 在中转私有管理工具查主机。waiting、claimed、ready、sending 依次为待核对、租约中、已确认、投递中。accepted 仅代表受理。failed 停止重试，manual 需人工核查服务记录，cancelled 已失效。时间戳单位为毫秒。 |
| `node answers.ts delete-answer 12` | 仅删除指定未标记答卷，不改变成员、邮件和主机。已人工发码的旧记录须先单独核对资格关联。 |
| `node answers.ts erase` | 核实本人确实要求退出后，按成员编号先在中转停用。等 lookup 确认 suspended 再执行。删除同地址答卷、收件地址、资格副本和投递记录，保留不可用于发信的地址 SHA-256 摘要以防绕过停用。摘要仍属敏感数据。另行处理邮件服务已有记录及备份保留期，不会关闭主机自己的直连。 |

## 中转队列（迁移 0006，随队列版发布）

一条队列，成员唯一：`queue` 表每个成员一行，状态 `unchecked`（容量未知，保留原顺序）、`waiting`、`offering`（通知已排队、未获受理）、`held`（名额保留，`hold_until` 到期不再占位）、`timeout`、`failed`（通知未能送出，等运维核对）。顺序全在 `worker/queue.ts` 的 `order()`：优先队列是 `apply_seq <= 300` 且 `now < first_expires_at` 的成员，按 `pkey`、入队时间；其余按普通排位时间，其中从优先转来的是 `first_expires_at`（从队尾开始），其余是入队时间。`first_expires_at` 只在首次建成员时写，之后换码、重填都不改。`reference()` 是按时间线重放的独立实现，测试用固定种子对照。

- **入队**：提交时中转已满（容量报告 3 分钟内有效，且已用数达上限、没有未许诺空位，或已有人在等）就入队；报告过期则记 `unchecked`，之后报告到达时按原顺序转 `waiting` 或在未满时删除。有效码到中转遇满由 `POST /access/admit` 入队。同一成员只有一行，重复请求不多排。
- **放行**：`POST /access/admit` 只回 `admit` 或 `queued`。有未过期保留的人、或没有人排在前面且有未被许诺的空位的新人可放行，其余入队。样例见中转仓库 `apps/relay/test/fixtures/admission-sync.json`（只读，两端共用）。`POST /access/capacity` 报告上限和已用数。
- **递补**：每分钟 Cron 先结束到期保留，再按「上限 − 已用 − 已许诺」通知对应人数。通知经邮件服务受理才开始 48 小时；没受理不占时间。通知失败转 `failed`，名次保留，用 `node answers.ts queue` 看数量，核对后 `node answers.ts queue-retry <成员编号>`。
- **查看申请**：`POST /survey/lookup`（始终 204，只有该邮箱的主人收到 6 位验证码，15 分钟，最多错 5 次，单次有效；同邮箱 2 分钟冷却、每小时 5 次）、`POST /survey/status`（邮箱 + 验证码，或票据；票据 15 分钟）、`POST /survey/act`（`resend`、`replace`、`resume`）。失败回应一律相同的空 403。`POST /survey/capacity` 只回 `full`/`open`/`checking`，提交的 204 在响应头 `X-Queue` 里带同一个值，旧页面不读它。
- **邮件**：验证码和放行通知在 `notices` 表，用同一个 Cron、同一个 Resend 和 `Idempotency-Key`；模板在 `form.json` 的 `notices`，只含验证码或不含占位符，不含准入码。
- **去掉固定任务门槛**：公开模式不再读 `MAIL_DAILY_LIMIT`（它只用于受限试发）。保留同邮箱 5 分钟冷却、24 小时 3 封、每 IP 每分钟 5 次、服务商退避和受限停发；另有全站 24 小时 2000 封的防洪上限（`Settings.ceiling`），只防刷，不是配额。
- **迁移 0006** 为成员回填到达序号 `apply_seq`（按成员行先后，排除试发成员）和首枚码期限（该成员最早一枚码的到期时间）。不入队、不发信、不改答卷。重复执行会因列已存在而失败，不会重新编号。恢复旧备份后执行本迁移得到同样的编号。
- **同步已使用与撤销**：中转的 `redeemed`、`suspended` 事件删除该成员的排位；`erase` 删除成员时排位、验证码、票据、通知随外键一起清除。

## 官方中转同步 v1

两端测试共用 [test/access-sync.json](test/access-sync.json)，仅含虚构数据。中转主动向固定站点 HTTPS POST，禁止跟随跳转，Content-Type 为 application/json，无查询参数。用 UTF-8 文本专用密钥 ACCESS_SYNC_SECRET（至少 32 个随机字节生成）作 HMAC-SHA256，签名输入按下列顺序用单个 LF 连接，结尾无 LF。请求头 X-Access-Time 是十进制 Unix 毫秒，X-Access-Nonce 是每次新生成的小写 UUID v4，X-Access-Signature 是小写十六进制签名。样例 body 用 JSON.stringify 紧凑序列化。

```text
v1
POST
/access/claim 或 /access/ack（只写实际路径）
X-Access-Time 的值
X-Access-Nonce 的值
原始 JSON
```

时差最多 60 秒，D1 跨路由去重，签名错误、过期或重放返回 401。业务重试重新签名并更换 nonce。未知版本或结构错误返回 400。服务未配置返回 503。

- /access/claim 发送 claim.body。200 返回 claim.response 格式，grants 最多 5 条，可为空。每条租约 60 秒，所有 ID 均为小写 UUID v4。七天期限以 UTC ISO 毫秒表示。tokenHash 沿用中转 hashSecret('invite', code)，即 SHA-256(UTF-8("vibench-relay:invite:v1" + NUL + code)) 小写 hex。code 为 ri_ 加 32 随机字节的无填充 base64url。
- /access/admit 和 /access/capacity 是同一份签名与重放保护：[中转仓库的样例](../../apps/relay/test/fixtures/admission-sync.json)含请求体、签名和答复形状，只有编号和计数。admit 的 body 严格五个字段，不认的成员或资格回 404，从不猜一个答案。
- /access/ack 每次发一个对象。登记成功发 ack.body，revision 必须为 expectedRevision + 1。重发、重试或租约回收会再次领取相同 grantId、摘要、期限和原始 expectedRevision。先核对原请求内容和当前资格，仍然有效才按原 revision 回 registered。其余发 rejected（带当前 revision，允许 0），结束本次申请。若版本更高，Worker 记为 unknown，允许同版本的状态事件补全，只有新提交才能使用新版本登记。丢回执后不得重新创建资格。
- events 是独立的成员状态回传，不带租约和 grantId。兑换发 redeemed，停用发 suspended，恢复、撤旧换机或撤销后允许新申请发 open。若主动推进版本处理到期也发 open。状态变更必须在中转持久化后逐条重试至 204。revision 为成员单调递增安全整数，登记以外事件从 1 起。Worker 只应用更新的版本，清除旧码且不自动申请。成功、重复、已删除、迟到或租约失效均回 204。失效租约由下一次 claim 恢复。

## 发布任务使用

正式站 `vibench.dev` 已绑定 Worker `vibench-site`，D1 为 `vibench-survey`。远端答卷命令使用 `cf` 的登录身份，先用 `cf auth whoami` 核对账号。本地仍用 Wrangler。更换配置里的数据库 ID 后，本地库也会换，重新执行上面的本地迁移即可。线上每分钟五次是每个 Cloudflare 节点的近似限额，计数传递期间可能多放行请求。

发布前取得授权，按上文核对现行配置。有新迁移时先备份和预演，确认后运行 `cf d1 migrations apply "$(jq -r '.d1_databases[0].database_id' wrangler.jsonc)" --dir worker/migrations`。不要重复建库或绑定域名。

运行 `uv run --no-project python -B assemble.py`。首发用 cf 1.1.0，在独立临时目录按原结构复制 publish 下的 dist、worker、wrangler.jsonc、package.json、pnpm-lock.yaml 和相邻 survey 下的 form.json。在副本的 publish 目录先运行 `pnpm --ignore-workspace install --frozen-lockfile`，另备 cf 和 wrangler 4，执行 `cf migrate`，在生成的 cloudflare.config.ts 中设置 worker.domains 为 `["vibench.dev"]`。迁移目录通过上述命令的 --dir 指定。核对转换提示、原兼容日期和唯一兼容开关 `fetch_redirect_error`、四条业务优先路由、每分钟定时任务、获批的模式及投递开关和额度、绑定和依赖后移除生成的迁移阻断语句。执行 `cf deploy --dry-run`，确认只有原有七个文件、首页分享图 `og.png` 和 dist/docs/ 下每页一份 HTML、docs.css、docs.js（首批共 19 个文件，不含 .source-hash；加分享图后多 1 个），再执行 `cf deploy`。

保持请求日志、预览地址和 workers.dev 关闭。上线后验证首页演示、文档、安装跳转，并按当前模式核对调查页和业务路由。`https://vibench.dev/og.png` 要能直接打开，可用 opengraph.xyz 看首页的分享卡片。
