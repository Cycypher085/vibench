# vibench.dev 整站

用仓库已有的依赖和 Node 24，在本目录执行。调查页文案、题目、选项和意图都在 `../survey/form.json`。改题或改邮箱旁的同意说明要递增 version，保留旧选项编号的含义。旧版答卷按原始编号显示，按 Git 历史查当时的文字。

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

local-d1 通过 Wrangler 的本地 D1 绑定跑真实 SQL、签名请求和假发送器，验证漏写回滚、并发、时间戳和一次投递，然后模拟兑换并切本地 public。公开暂停时 v3 三次业务请求均为 503，多两份答卷，任务数不变。每轮用新目录。

## 1.1.1 官方中转申请

2026-12-20 已开放申请和重发，临时取时入口已撤除。仓库默认配置为 restricted，关闭发信并拒绝普通申请和重发。正式发布前核对 Worker 配置、投递限额和 D1 状态。D1 进入 public 后不回退，停收时使用受限配置和暂停页。

## 人工发码（历史流程）

并行人工签发已冻结。以下工具只保留作存量核对，不得与自动发码并行使用。

```sh
node answers.ts list
node answers.ts done 12
```

默认只看本地。正式使用时分别执行 `node answers.ts list --remote` 和 `node answers.ts done 12 --remote`，把 12 换成实际答卷编号。答卷只在终端查看，不转存。作者看过再按中转管理说明使用 `invite create --note '调查 #12'`，备注不放邮箱。发邮件时才生成，一码一台 Mac，七天有效，发完再标记。暂不接 listmonk。以后要同步前先征得用户同意，更新隐私说明，再确定如何用 invited_at 筛选和同步邮箱。

迁移 0002 保留旧答卷，不回填成员或发信任务。list 和 done 仅处理 v1，已进入成员流程的地址不再列入。对旧人工签发的邀请逐笔核对，已标记的地址提交新版时列为 legacy_conflict，不猜测主机归属。官方自动流程启用前须停止并发手工签发，核清已发未标记的记录。保留旧人工工具用于存量核对。

## 公开模式的新版申请和投递

以下行为仅在 Worker 与 D1 同为 public 时生效。

- 同源 JSON POST /survey/submit 保留原字段，version 与 `../survey/form.json` 一致。v1 永远不自动投递，v2 起必须额外传 `consent: true`。旧页面收到 400 且 fields 含 form 时提示刷新。POST /survey/resend 只收 `{email}`。两个入口共享按 IP 的每分钟五次限制，超限返回 429。地址去首尾空格、忽略 ASCII 大小写，保留点和加号。
- 204 表示已收请求。重复、停用、已兑换、可疑、超过邮箱或全局配额等统一回应。诱捕字段非空或用时不足三秒只进待核。暂停时新版答卷仍入库，两个入口均返回 503，不积压补发。恢复后须重新申请或对现有资格显式重发。
- 邮件配置读取表单顶层 `mail: {version: 2, subject: string, text: string}`，每次改文案递增邮件版本。换版前核对旧模板的在途任务，版本不匹配时投递会转入人工核查（manual/configuration）。正文只允许 `{{code}}` 和 `{{expiresAt}}` 各一次，码独占一行，到期时间为 UTC ISO 字符串，地址写成固定文字。模板只接收这两个值。测试用 `createWorker({version, template, now, send})` 注入假时钟、模板及发送器，见 test/access.test.ts。
- 发信默认关闭。`wrangler.jsonc` 中的 `MAIL_FROM` 为 `Vibench <vibench@intake.llc>`。`intake.llc` 是维护者的公司，其基础设施可供旗下各产品共用。先核对中转、备份和调查说明已就绪，在 Resend 确认发件域 `intake.llc` 已验证，配置获批的正整数 MAIL_DAILY_LIMIT。通过 Worker secrets 分别提供仅发送的 RESEND_API_KEY、中转专用 ACCESS_SYNC_SECRET 和独立随机 32 字节的小写 hex ACCESS_KEY。ACCESS_KEY_VERSION 与临时副本匹配，轮换前处理存量七天有效码。环境文件操作只用 envops。经授权完成指定收件人测试后再开启正式 MAIL_ENABLED（字符串 true）。保持请求日志关闭，禁止记录请求体、签名、邮箱、码和服务错误原文。
- 每个邮箱五分钟一次，滚动 24 小时最多三次。登记和显式重发使用同一有效码，重发另建投递任务。每次发送前中转重新确认。每分钟定时处理最多五封。超时、限流和临时故障以 1、2、4、8 分钟退避，最多五次，首试后 24 小时前一分钟截止。任务 ID 是 [Resend 幂等键](https://resend.com/docs/dashboard/emails/idempotency-keys)。重试核对完整请求摘要。关闭发信后保留定时清理，待发任务转 manual，不自动追发。中转状态回传仍开启。停用与投递同时发生时可能收到一封已经无法使用的邮件。

### 核对和删除

在私密终端运行。以下命令默认本地，可追加 `--persist-to <本地状态目录>` 与 Wrangler 对齐。正式操作单独授权后用 `--remote`，不与本地目录混用。lookup 和 erase 从标准输入读一个邮箱，另起一行按 Ctrl-D 结束输入。不要把邮箱放在命令参数或 shell 历史里。

| 命令 | 用途 |
|---|---|
| `node answers.ts review` | 列出新版待核编号和原因。suspect、paused、legacy_conflict、budget 分别是可疑、暂停、历史冲突、配额限制。核实后请本人重新提交，不能把旧答卷改成自动申请。 |
| `node answers.ts lookup` | 按邮箱看迁移后答卷编号、成员、资格及投递状态。迁移前答卷仍用人工路径。用 member_id 在中转私有管理工具查主机。waiting、claimed、ready、sending 依次为待核对、租约中、已确认、投递中。accepted 仅代表受理。failed 停止重试，manual 需人工核查服务记录，cancelled 已失效。时间戳单位为毫秒。 |
| `node answers.ts delete-answer 12` | 仅删除指定未标记答卷，不改变成员、邮件和主机。已人工发码的旧记录须先单独核对资格关联。 |
| `node answers.ts erase` | 核实本人确实要求退出后，按成员编号先在中转停用。等 lookup 确认 suspended 再执行。删除同地址答卷、收件地址、资格副本和投递记录，保留不可用于发信的地址 SHA-256 摘要以防绕过停用。摘要仍属敏感数据。另行处理邮件服务已有记录及备份保留期，不会关闭主机自己的直连。 |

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
- /access/ack 每次发一个对象。登记成功发 ack.body，revision 必须为 expectedRevision + 1。重发、重试或租约回收会再次领取相同 grantId、摘要、期限和原始 expectedRevision。先核对原请求内容和当前资格，仍然有效才按原 revision 回 registered。其余发 rejected（带当前 revision，允许 0），结束本次申请。若版本更高，Worker 记为 unknown，允许同版本的状态事件补全，只有新提交才能使用新版本登记。丢回执后不得重新创建资格。
- events 是独立的成员状态回传，不带租约和 grantId。兑换发 redeemed，停用发 suspended，恢复、撤旧换机或撤销后允许新申请发 open。若主动推进版本处理到期也发 open。状态变更必须在中转持久化后逐条重试至 204。revision 为成员单调递增安全整数，登记以外事件从 1 起。Worker 只应用更新的版本，清除旧码且不自动申请。成功、重复、已删除、迟到或租约失效均回 204。失效租约由下一次 claim 恢复。
