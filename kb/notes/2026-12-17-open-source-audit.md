---
created: 2026-12-17
tags:
  - security
  - open-source
  - release
status: unused
used_in: []
---

# Vibench 开源前安全审计

**结论：先处理隐私和公开范围，再把仓库设为公开。** 当前工作区和本机可达历史都没有发现可确认的有效密钥、主机私钥或生产数据库。真正会随公开直接暴露的是提交邮箱、设备与网络信息、会话细节，以及实测素材里的路径和上下文。另有两项应在提供下载前完成——校验首装包的来源，给每个分发入口附上相应源码和第三方声明。可以分开安排源码公开和安装包下载。

审计对象为 `master` 的 `b75354257bcc18b1e0f888b10e90b18382489665`。首轮为 `704d54c9`，期间合入的 54 个文件已补扫。按 D1、Q3 的本轮公开目标评估，沿用 [之前的公开方案](../plans/2026-11-13-release-install/open-source.md) 第 18 行与 T6 的保留历史、接受作者邮箱决定。该文早期的 Apache-2.0 设想已经过时。以下是只读审计和建议，未变更代码、发布配置、历史或可见性。

## 一、公开会带出什么

| 检查对象 | 方法与结果 | 风险判断 |
|---|---|---|
| 当前可提交文件 | 用 `git ls-files -co --exclude-standard` 取 4,768 个跟踪文件和当时 8 个未跟踪文件，两个环境模板单列。对其余 4,774 个文件的快照跑 Gitleaks 8.30.1 `dir --redact=100`，66.98 MB，33 条，全部为 `generic-api-key`。 | 逐条按路径和字段归类，31 条在测试或协议夹具，另 2 条为 `apps/web/src/lib/signal-cache.ts:9` 的存储键和计划文档中的相同示例。未见可用生产凭据。 |
| 本机 Git 历史 | 非浅克隆。Gitleaks `git --redact=100`，日志选项为 `--all --full-history --diff-merges=first-parent`，排除两个环境模板。扫描时可达 3,492 个提交，工具报告扫描 3,488 个有相应差异的提交、121.73 MB、48 条通用规则命中。 | 命中来自测试常量、合成会话和 CLI 凭据、WebSocket 示例握手头、缓存键与旧部署范例。未发现需立即轮换的真实凭据。两个计数口径不同，不能说工具扫描了全部提交的每个字节。 |
| 独立复核 | 另一轮用 `git rev-list --objects --all`、`git cat-file --batch` 去重，逐对象筛查 28,514 份文本或解压内容、17 份二进制及 3,490 条提交说明。另查作者与提交者字段、历史文件名及中转凭据前缀。 | 检查服务商密钥前缀、JWT、PEM、SSH、带认证信息的 URL、长令牌赋值、个人路径、机器名、邮箱、设备网络和会话标识。前缀也会命中 task、ask 等单词。不同轮次有并行分支变化，数字分别记录。 |
| 环境与忽略文件 | 两个跟踪模板位于 `apps/{server,web}/.env.example`，以 envops 核对配置项。历史按文件名未见真实环境文件、主机注册文件或 Noise 密钥文件。忽略区只盘点路径和类别。 | 未逐版还原历史环境模板，未读取 live 密钥、身份或库内容，也未把候选凭据发给任何服务试用。 |
| 图像与压缩数据 | 历史 PNG 做英文 OCR 关键词初筛，当前有 16 个 PNG 路径。历史 PDF `apps/web/src/storybook/data/coverage.pdf` 未提取到有效正文。解压 SQLite 测试夹具到内存，核对登录行数和迁移测试。 | OCR 无法排除中文、模糊文字、二维码或嵌入图片中的信息。需人工确认截图内容和转载权。 |

**隐私是确定存在的。** 在最终基线按文件计，152 个文件有维护者本机绝对路径，381 个含已知机器名或部署主机别名，51 个匹配设备网络地址范围或域名后缀。三组会重叠，后两组包含虚构设备名、测试地址和网段说明。这些数字用于排查，不等于真实设备数。

- 私有会话归档 有 571 份会话记录，其中 69 份匹配个人路径、155 份匹配机器名。核查 `2026-10-21-multi-device-v2.md`、`2026-12-09-rl-conn-direct.md` 等记录时，应连同主机别名、网络地址、用户名和上下文一起处理。`私有归档·2026-10-29-hosted-relay-host.md:78` 保留了测试撤销操作的完整主机 ID，紧接着的状态为已撤销。ID 属于标识信息，未见配套的中转凭据或邀请值。
- `AGENTS.md`、`kb/docs/{deployment,multi-device}.md`、`kb/next-up.md` 等把具体机器、备份位置和操作路径串在了一起。对外保留部署原理、参数和守卫，个人运维信息移入不跟踪的本地文档。清理时包括引用旧名字和替换表的计划文档。
- `apps/server/test/fixtures/{background-tasks-55,exit-plan-mode}.json`、`apps/web/src/storybook/data/exit-plan-mode.json`、`packages/coordinator/test/fixtures/mcp/codex.json`、`packages/prompts/test/fixtures/clear-context-first-message.json` 都含个人路径。相同素材有多份拷贝。连同 `apps/server/test/fixtures/codex/real-turns.json` 的会话标识、`apps/web/src/storybook/data/` 的终端录制一起过一遍。保留目录层数、转义、跨事件 ID 对应和协议顺序，避免脱敏改变测试覆盖。
- 作者和提交者共用一个个人邮箱。提交说明还有协作者署名、会话尾注和设备名。未发现该作者邮箱作为正文直接写进当前跟踪文件。保留第三方许可中的署名邮箱。**取消跟踪、追加忽略规则和修改最新提交都无法清除旧版本。** 既定的保留历史选择意味着旧内容仍可检索。若出现未获同意的第三方隐私，先隔离相关路径并单独决定历史处理范围。若发现真实密钥，先撤销和轮换，再按 [GitHub 的敏感数据处理指南](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/removing-sensitive-data-from-a-repository) 清理相关引用。

### 哪些留在本机

`tmp/` 当时约 40 GB。排除本任务目录、嵌套依赖和 Git 元数据后，按文件名统计到 9,407 个日志、2,754 个 JSONL、364 个数据库或附属文件、25 个证书或密钥类文件。旧 `.live/` 还有数据库及证书类文件，`apps/server/data/` 有开发库、迁移备份、导出和中转目录。它们没有进入当前 Git 树。历史里 `tmp/2026-10-20-usage-limit/c/` 曾提交两份测试和一份配置。**发布源码从指定提交导出，禁止直接压缩整个工作目录。** `deploy/release/build.ts:211` 已从提交导出，保留这一点。

当前和历史唯一识别出的 SQLite 夹具为 `apps/server/test/fixtures/legacy-sessions.sqlite.gz`，生成记录说明为合成数据，`logins` 为 0，迁移对照测试通过。历史 `054e9f7d^:deploy/test/fixtures/relay.crt` 为示例域名的自签公证书，未见对应私钥。未发现跟踪的 live 日志文件，但 Markdown、JSON 和图像也能保存日志片段。

`.gitignore` 已覆盖 `tmp/`、`.live/`、常见点环境文件、`*.sqlite`、SQLite 附属文件和迁移备份、`*.db`、`*.log`、指定导出目录。`apps/server/.gitignore` 另排除了 `data/relay/`。用 `git check-ignore -v --no-index` 验证，普通 `*.env`、私钥、压缩库、`*.db-wal`、散落的主机配置没有仓库级通用保护，`.pc_env` 只命中了本机全局规则。忽略规则无法阻止强制添加。

### 保留历史后仍会公开什么

移走会话目录和忽略后续文件只影响当前版本。只要旧提交仍可达，读者就能检索作者和提交者邮箱、协作者署名、提交说明和会话尾注，也能取回旧版的 571 份会话、主机名、SSH 别名、网络地址、用户目录、设备与会话标识、备份布局、操作记录，以及截图、终端录制和夹具里的项目内容。接受作者邮箱公开不代表其他参与者同意公开私人信息。

### 公开前由维护者在 GitHub 后台逐项核实

- [ ] 查远端所有分支，确认旧分支和未合并内容也可以公开。
- [ ] 查全部标签及其指向的历史，包括已删除分支上仍可达的提交。
- [ ] 查看 PR 正文、评论、图片和附件，确认没有私密日志或未授权材料。
- [ ] 检查 Actions 历史运行日志和可下载的构建产物。
- [ ] 逐项查看 Release 说明、截图和上传的素材，确认源码公开时不会一并开放未准备好的下载。
- [ ] 独立核对第三方隐私和转载许可。发现未获同意的信息就先暂停公开，隔离对应内容，单独决定历史处理范围。发现有效凭据先撤销和轮换。

## 二、代码、安装包和开发入口

| 位置 | 核查结果与影响 |
|---|---|
| `process-compose.yaml:19–45`、`apps/server/src/config.ts:70,121,150,279` | 开发环境公开固定登录口令和 Dispatcher 共享值，后者还可用于派生 Agent 凭据。默认监听回环地址。未见安装版自动使用这套开发凭据。若有人把 dev 转发到公网，固定值会失去保护作用。 |
| `apps/cli/src/{entries,admin/package,admin/signature}.ts`、`deploy/release/steps.ts` | 正常构建把故障注入常量设为空。坏包有专用标记，默认拒装。允许测试包和允许变更签名者有单独环境开关，损坏的签名仍要拒绝。此次入口检索与测试未见通用免登录后门。保留这些测试和默认拒绝断言。 |
| `deploy/release/install.sh:82–115`、`apps/server/src/http/dispatcher-install.ts` | 首装脚本接受 HTTP、HTTPS 和本地文件。默认可从同一位置取得包和摘要，校验一致性无法独立证明发布者身份。升级路径的签名校验不能代替首次信任。子设备安装也要区分受保护的局域网和公共下载。 |
| `deploy/hosted/cli.ts:17–18,239`、`deploy_all.sh:21`、`deploy/test/hosted.test.ts:26–45` | 部署目标写死且有主机一致性检查。部分测试依赖维护者外部部署仓库，缺少时明确跳过。配置外移仍要保留目标校验、拒绝错主机和替身测试，不能为了通用化而放开任意目标。 |
| `apps/server/src/{relay/state,runtime}.ts`、`apps/relay/src/server.ts` | 中转地址、托管 Web 来源有官方默认值。外部部署文档要说清本机模式、可选托管入口、如何替换域名和来源白名单，禁止把开发代理或私人 SSH 别名当成用户安装前提。 |
| `experiments/`、`kb/plans/coordinator/spikes/` | 存在旧探针、独立锁文件和可能运行真实 Agent 的实验。未见它们进入两个二进制入口。保留作历史参考时标出成本和适用版本，避免把它们接进贡献者默认测试。 |

### 许可与第三方内容

1. 根 `LICENSE:50–710` 与 [GNU AGPLv3 正文](https://www.gnu.org/licenses/agpl-3.0.txt) 忽略空白后比对一致，含使用指引。头部指明 AGPL-3.0-only，§7 额外许可限定于 Claude Agent SDK，保留其他对应源码和 §13 要求。根与 15 个工作区包的 `license` 字段一致。未找到实际标有 `@license Enterprise` 的代码文件，与 `LICENSE` 和 `.github/COMMERCIAL.md` 的零文件声明一致。上游文件各自的署名与许可仍有效。
2. 根锁及两个实验锁去重，共 **923 个包名与版本组合**。本机 `pnpm licenses list --json` 为 743 个，`--prod` 为 594 个。另 180 个非本平台等条目按锁定版本查 npm 元数据。生产依赖集合会包含没有实际进入包的项目。结果是 MIT 791、Apache-2.0 41、ISC 26、MPL-2.0 25、BSD 两类 18、BlueOak 6、0BSD 2、OFL 2、CC-BY 1、Python-2.0 1、Unlicense 1、指向自有许可文件 9。最后 9 个都是同一 SDK 及平台变体。未见其他明确相斥的声明。元数据能筛查，无法代替对嵌套代码、字体与最终产物的逐项确权。
3. 两个 Bun 入口在临时副本执行正式构建命令，另取构建依赖图。CLI 含 Server，共识别 55 个外部包名，含 MPL-2.0 的 `web-push`。Dispatcher 识别 4 个，含 `ws`、`drizzle-orm`、`zod`、Claude Agent SDK 0.3.283。SDK 代码进入 Dispatcher，未在 CLI 构建图发现。用户安装的 Claude、Codex 和 Antigravity 命令由设备侧调用。这里仅记录分发范围，按照已确认的使用方式处理。
4. **不同分发入口的声明覆盖不一致。** 托管版 `apps/web/vite.config.ts:131–138,173` 生成第三方清单并追加样式和工作区声明，已有产物能查到 Overpass 字体与 Paseo。安装包走本地 Web 构建，未启用同一清单。`apps/dispatcher/THIRD_PARTY_NOTICES.md` 和构建命令明确内嵌了 `LICENSE.ws`，`packages/noise/` 也有来源与修改记录。但 `deploy/release/build.ts:218–252` 未见统一携带根协议、完整二进制依赖声明或对应源码入口。需覆盖下载包、独立设备下载、本地 Web 和托管 Web。按 [MPL 2.0 §§3.2–3.3](https://www.mozilla.org/en-US/MPL/2.0/) 保留相关源码与告知，按 AGPL §§6、13 区分分发和修改版本的网络使用。同步检查 Bun 运行时、CodeMirror 补丁、字体和图标。法律效力以实际交付物和适用协议为准。
5. `.github/CLA.md` 已有版权与专利授权、AI 贡献声明、双许可及勾选同意机制。`.github/pull_request_template.md` 和 `.github/CONTRIBUTING.md` 已接入。CLA 的 Project 定义延伸到维护者的其他项目，Submit 包括 Issue 等交流，勾选还覆盖将来的贡献。建议缩窄或显著说明，并保留同意时的版本证据。仓库内未见自动校验，GitHub 后台规则未查。

### 外部贡献者能否验证

已具备按包测试和差异选测。根脚本经 mise 启动，`mise.toml` 指定 Node 24、Bun 1.4 和 Caddy，根 `package.json` 指定 pnpm 10.15.0。缺少从空白环境安装、选测、识别可选服务的完整指引。根 README、SECURITY、Issue 模板和仓库内 GitHub Actions 工作流均缺失。

特别注意 `scripts/test-run.ts:153,222,316`。无基准的 `pnpm test --changed` 比较工作区与 HEAD。PR 在干净检出后直接照贡献指南执行，可能只检查术语。CI 应拉取基准历史，在 PR 检出上显式传入合并基点，例如 `pnpm test --changed "$(git merge-base HEAD "$BASE_SHA")"`。本机开发仍可使用当前命令。普通 PR 无需个人部署目录、真实 Agent、付费密钥或 live 主机。

## 三、待办清单

工时为单人有效工作量，不含等待外部确认。标有「下载」的事项只限制相应产物上线，不妨碍单独公开已整理好的源码。

### 公开前必须做

| 顺序 | 文件或位置 | 原因与改法 | 估计 |
|---|---|---|---|
| 1 | 私有会话归档、`kb/docs/{deployment,multi-device}.md`、`AGENTS.md`、Git 历史与 GitHub 设置 | 当前记录和旧提交会同时公开。会话记录转本地归档，运维细节用角色与示例替换，修复失效链接。列出保留历史仍暴露的类别，延用既定邮箱决定。公开前由维护者核实远端分支、标签、PR 附件、Actions 日志和 Release 素材，单独处理第三方隐私。 | 1–2 天 |
| 2 | `apps/{server,web}/`、`packages/{prompts,coordinator}/` 下上述实测素材，`kb/docs/coordinator/assets/`、`kb/plans/**/screenshots/`、`landing-design/` | 录制数据和截图可能带入个人项目或未经许可的画面。替换为合成内容，检查成对夹具和快照，逐图查看，不明来源改为链接或换自制示例。 | 0.5–1 天 |
| 3 | `.gitignore`、`apps/server/.gitignore`、候选发布提交 | 补环境文件、主机配置、证书私钥、压缩数据库、数据库附属文件、导出和日志轮换规则，保留样例和指定测试夹具。用路径正反例验证，再对候选树和将公开的全部引用重扫。只按精确测试样例排除误报。 | 3–5 小时 |
| 4 | 根 `README.md`、`.github/SECURITY.md`、`process-compose.yaml` | 建立可核实的安装入口和私密报告渠道。明确开发凭据只限本机、Agent 可修改文件和执行命令、禁止公开暴露开发实例。确认接收渠道可用后再链接。 | 3–5 小时 |
| 5 · 下载 | `deploy/release/install.sh`、`deploy/release/{sign,build}.ts`、`apps/server/src/http/dispatcher-install.ts` | 公开首装只指向可信 HTTPS 来源，校验签名及预期发布者或独立签名清单，保留本地包和受控测试入口。用错误签名、错误来源和正确包验证，再在干净 Mac 验收。 | 1–2 天 |
| 6 · 下载 | `apps/web/vite.config.ts`、`apps/{cli,dispatcher}/package.json`、`deploy/release/build.ts`、设备下载端点 | 生成并随包提供完整声明、许可证与对应源码链接。链接固定到构建 SHA，保证匿名可取，独立下载也能找到。解包逐项对照依赖图和字体清单。 | 1–2 天 |

**README 只建议目录，本文没有代写。** 用一句话和虚构示例展示 Coordinator、Deck 和手机协作。依次给出支持的 Mac 与架构、可用版本与校验方式、所需 Agent 和账号、第一次运行、权限与费用、数据流和可选中转、升级卸载、从干净检出跑一个测试、贡献与安全报告、源码许可和商标。安装地址未就绪时不要给占位命令。文档入口按本轮决定指向 `vibench.dev/docs` 上实际存在的页面。

### 公开后尽快

| 文件或位置 | 原因与改法 | 估计 |
|---|---|---|
| `.github/workflows/`、`.github/CONTRIBUTING.md`、PR 模板 | 增加只读、无生产密钥的 macOS PR 检查，固定工具链与锁文件，按合并基点选测，查类型、密钥和新增依赖许可。用只改文档和改一个包的 PR 验证选测范围。合并首个外部贡献之前落实。 | 1–2 天 |
| `kb/docs/dev-env.md`、`deploy/hosted/cli.ts`、`deploy_all.sh`、`deploy/test/hosted.test.ts` | 分离贡献者最小开发流程和维护者运维流程。将部署别名与路径移入本地配置，缺配置时拒绝发布，报告外部测试跳过原因。 | 0.5–1 天 |
| `.github/{CLA,CONTRIBUTING}.md`、`.github/pull_request_template.md`、`.github/ISSUE_TEMPLATE/` | 确认授权范围，记录勾选版本，修正硬编码分支链接。提供故障与建议模板，提示不要附原始数据库、会话和认证材料。 | 3–5 小时 |
| `process-compose.yaml`、`kb/docs/dev-env.md` | 开发登录和共享值换为首次本机生成，明确可信访问边界。覆盖老开发库、新环境和测试脚本，避免破坏已有登录。 | 0.5–1 天 |

### 可以不做

| 文件或位置 | 原因与改法 | 估计 |
|---|---|---|
| `experiments/`、`kb/plans/coordinator/spikes/` | 与正常构建分开，清理敏感内容后可保留。按需给历史探针补版本、费用和可运行性说明。 | 1–2 小时 |
| `.github/COMMERCIAL.md`、`LICENSE`、未来的企业功能目录 | 目前没有 Enterprise 代码。等首个企业文件出现时，再自动核对标记、目录和分发边界。 | 2–4 小时 |
| 站点下载区、页脚、文档 | 小范围发布可先在下载区写「请使用自己的 Agent 账号，额度和费用以各服务商的规则为准。」首次运行说明执行权限，页脚链接隐私、许可和独立项目声明。可先共用文档页，按托管服务范围再决定是否拆出 Terms 页。 | 1–2 小时 |

## 四、验证与证据

收尾时另有并行开发。以 `079f8049` 为当时 HEAD，针对相对上述基线新增或修改的 94 个工作区文件（含未跟踪文件和报告草稿）补跑一次 Gitleaks，未命中，见 `late-files` 和 `late.log`。这批文件只补查凭据，未纳入代码与测试结论。

- **验证**　最终快照复用本机依赖，在包目录以 `pnpm test` 跑 CLI 的 `test/admin/{signature,package}.test.ts` 21 条、Server 的 `test/{switch-migration,web-entry}.test.ts` 28 条、Dispatcher 的 `test/claude-auth.test.ts` 8 条及 Sessions 的 `test/fixtures.test.ts` 79 条，合计 136 条通过。另以 `mise exec -- node --test scripts/test/test-run.test.ts` 检查选测器，首轮 42/43。将临时目录放在工作区内部导致空目录继承 pnpm 工作区，恢复系统临时目录后只重跑该失败用例通过。两版间选测器及其测试无差异。
- **核对**　仅新增本报告，未改任何测试、断言、跳过条件或超时。首轮副本中两份 Bun 二进制编译成功，依赖图用于定位第三方代码，未把编译成功当成发布验收。脱敏索引、测试和构建日志在本机 `tmp/2026-12-17-opensource-audit/`。重点看 `final{,-history}.{json,log}`、`verified.{tsv,log}`、`ignored.txt`、`relay.txt`、`ocr.txt`、`all-locks.json`、`{cli,dispatcher}-modules`、`strings.txt`、`final-*.log`、`runner.log` 和 `rerun.log`。原始扫描元数据可能含提交邮箱与说明，仅供本机复核。
- **没验证**　未访问远端私有设置、未拉取本机没有的 refs、未扫不可达 Git 对象或忽略目录的实际内容。未在空白 Mac 重新安装依赖、运行全量测试、全量类型检查、真实 Agent 或正式发布。扫描只说明这次快照的结果，后续并行改动仍需在公开候选提交上复查。
