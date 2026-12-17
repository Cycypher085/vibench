---
created: 2026-11-27
updated: 2026-12-05
status: cancelled
tags:
  - claude
  - api-key
  - admin-api
  - billing
  - quota
  - devices-page
---

# 二期：Admin API 组织花费与剩余美元额度

本 spec 属于 [Claude 的两个 Provider：订阅与 API Key](index.md)。**二期已取消**，以下 PRD 与技术设计保留作调研记录。[一期 Provider 选择与 API Key](providers-and-api-key.md) 已完成开发。

## PRD

### 关闭决定

2026-12-05，用户根据调研决定取消二期。面向个人使用的 Claude Console 账号和个人组织（individual organization）无法用 Admin API 读取本方案依赖的账单报表。Anthropic 文档也注明个人 Console 账号无法创建专用 Admin API Key。[Admin API 可用范围](https://platform.claude.com/docs/en/manage-claude/admin-api#availability)

实测账号能在 Console 查看费用，作用域为 `Organization` 的个人 Key 也能读取组织信息。同一把 Key 请求旧版报表返回 `403`，请求新版报表返回 `404`。因此 Vibench 的交付范围收敛到一期的 Provider 选择、API Key 配置和余额不足提示。用户在 Anthropic Console 查看美元费用与余额。[Console 费用](https://platform.claude.com/spending/cost) · [Console 余额](https://platform.claude.com/settings/billing)

### 背景

一期完成后，用户已经可以在任何选择处选「Claude API」运行 Claude 会话，但无法在 Vibench 中直观看到 API Key 已经花了多少钱、还剩多少美元额度，仍需频繁切去 Anthropic Console 的 Billing 页面核对。

由于 Anthropic 官方目前没有直接返回账户剩余预付余额的公开 API，但提供了面向组织管理员的 Admin API（可查询组织级历史费用报表），因此二期通过「Admin API 组织花费 + 用户录入的基准余额/充值记录」在 Vibench 内呈现组织总花费与估算剩余美元额度。

### 目标

- 用户打开设备页（以及 Agents 页、首页设备卡）时，能同时看到：
  1. Claude 订阅 plan 的 5 小时、7 天额度；
  2. Claude API Key 的组织花费与剩余美元额度（美元）。

### 功能与交互

#### 1. Agents 页：补充 Admin API 凭证与余额基准

在 Agents 页已有的「Claude API 凭证」区块下，扩展「额度与账单查询（Anthropic Admin API）」子区：

- **账单查询凭证（可选）**：密码框输入，脱敏回显、支持更换与清除，支持「测试并刷新花费」。Claude Console 组织可以使用专用 Admin API Key，也可以使用具备相应权限、作用域为 Organization 的个人或服务账号 Key。以花费接口的结果验证权限。未配置时说明「可选：配置账单查询凭证后可同步 Anthropic 组织花费」。[Admin API 认证](https://platform.claude.com/docs/en/manage-claude/admin-api#authentication)、[账单接口文档](https://platform.claude.com/docs/en/manage-claude/usage-cost-api)
- **基准余额 / 充值记录（用于计算剩余美元额度）**：
  - 用户可录入一条「基准余额」：包含 **美元金额**（例如 `$100.00`）与 **基准日期/时间**（默认为录入当天的 UTC 起点或当前日期，可调整），表示「截至该基准时间点，Anthropic Console 里的可用预付余额（或此后希望跟踪的预算额度）」。
  - 每次在 Console 新充值后，用户可点「更新余额基准」（直接填入 Console 当前最新余额并重置基准时间，或选择「追加充值 +$XX」在原基准上累加）。
  - 明确提示计算口径：**估算剩余美元 = 基准余额（含之后追加充值） − 基准时间起 Admin API 返回的组织累计花费**；若组织在基准时间后有未录入的手动充值或退款，需手动同步一次基准。

#### 2. 组织花费拉取与估算剩余额度

- **拉取内容**：向 Anthropic Admin API 定时及按需拉取组织花费报表（按日/按时间区间汇总的 USD 金额），同时统计：
  - **自基准时间以来的组织累计花费**（用于算剩余余额）；
  - **本月 / 近 7 天组织花费**（便于日常观察消耗速度）。
- **同步时机与缓存**：
  - 后台按合理频率刷新（例如每 15–30 分钟一次，仅在配置了 Admin Key 时执行），同时在 Agents 页与设备页提供「刷新」按钮（带防抖/最小间隔提示，避免触发限流）。
  - 每次展示都标注 **「同步于 HH:MM」**；若拉取失败（如 Admin Key 失效、权限不足、网络/代理异常、限流），保留上一次成功的数据并显示失败提示与原因，不把数字清零。
- **未填基准余额时的降级展示**：
  - 若只配了 Admin API Key 但还没填基准余额，照常展示「本月 / 近 7 天组织花费」，剩余额度位置提示「设置基准余额后可估算剩余美元」。
- **余额告警视觉提示**：
  - 当估算剩余美元低于阈值（如剩余 ≤ $5 或 ≤ 基准的 10%）或 ≤ $0 时，以现有额度告警的统一视觉语言标出（快到上限提示 / 已耗尽状态牌）。

#### 3. 设备页与首页并列展示

- **设备页 → Agent 卡片（Claude Code）**：
  - 上半部分保持本机订阅的 **5 小时 / 7 天** 进度条与重置时间；
  - 下半部分「API Key」区块将一期的占位说明替换为正式的美元额度视图：
    - 显示 **估算剩余 `$XX.XX`**（有基准余额时，带进度条）、**自基准已用 `$XX.XX`**、**本月花费 `$XX.XX`** 与 **同步时间**；
    - 未配置 Admin Key 时显示轻量引导「在 Agents 页配置 Admin API Key 以显示美元花费与剩余额度」。
- **Agents 页 → Claude API 凭证**：
  - 在 API Key 配置处直接显示同样的组织花费与估算剩余美元摘要，以及「更新基准余额」「立即刷新」入口。
- **首页 → 设备与额度卡片**：
  - 当已配置 Admin Key 且有同步数据时，在 Claude 订阅 5 小时 / 7 天条下方增加一行紧凑的 **「API 余额 `$XX.XX`」**（未设基准时显示「本月 `$XX.XX`」），让用户在首页一眼同时看到订阅和 API 两边的余量。

### 不做的事

- 不通过抓取 Anthropic Console 网页 Cookie 或非公开接口获取真实余额。
- 不按单台设备拆分 Admin API 组织花费（Anthropic Admin Key 对应的是整个组织，设备页展示的是账号级共用 API Key 背后的组织账单）。
- 不做自动充值或基于 Admin API 花费的自动停机熔断（余额真正耗尽时由一期的余额不足标记提示，用户自己改选 Provider）。
- 不做按每个 Issue 归因精确账单对账报表。

### 验收标准

1. 在 Agents 页配置有账单权限的 Anthropic Key 并点测试或刷新，能成功拉取组织花费并显示同步时间。分别提示凭证无效、报表权限不足和接口不可用。
2. 录入基准余额（或追加充值）后，Agents 页正确计算出并显示「估算剩余美元 = 基准总额 − 基准起累计花费」，刷新页面持久化保留。
3. 打开设备页时，Claude 区块同时清晰显示：① 订阅 plan 的 5 小时 / 7 天额度；② API Key 的剩余美元额度与同步时间。
4. 首页「设备与额度」卡片在有数据时同步显示 API 美元余量（或本月花费）。
5. 仅配置 Admin Key 未设基准余额时，显示组织花费并引导设置基准；Admin API 拉取失败时保留上次已知数据并展示错误原因，不归零。
6. Admin API Key 明文不回显给前端、不写入普通日志；清除 Claude API 凭证时提供清理 Admin Key 的确认提示。

## Tech Design

### 现状

一期（[providers-and-api-key.md](providers-and-api-key.md)）完成后，系统已有：
- `claude_api_credentials` 表（按 `userId` 存加密后的 `apiKeyEncrypted`、`keyPreview`、`balanceLowAt`）与 `ClaudeApiCredentialsService`；
- `/api/claude-api-credentials`（GET/PUT/DELETE、POST test）与推送 `claude_api.updated`；
- Agents 页 `ClaudeApiCredentialsCard`、设备页 `AgentList` 里的「Claude API」子块、首页设备卡的「API」标签；
- `domain/anthropic-http.ts`：经 `VIBENCH_ANTHROPIC_PROXY`（缺省取 `VIBENCH_PUSH_PROXY`）访问 `api.anthropic.com` 的客户端。

### 方案

一句话：在 `claude_api_credentials` 表上扩展加密存储的 Admin API Key、基准余额/追加充值记录和缓存的账单快照；Server 侧新增 `AnthropicBillingClient` 定时并按需调用 Anthropic Admin API 的 `GET /v1/organizations/cost_report` 汇总美元花费并算出估算剩余余额，经已有的 `GET /api/claude-api-credentials` 和 `claude_api.updated` 推送同步给 Agents 页、设备页和首页。

关键决策：

1. **Admin API 由 Server 直接调用，不经 Dispatcher 中转**：
   - 做法：复用一期的 `domain/anthropic-http.ts`（带代理的 `fetch`）调用 `https://api.anthropic.com/v1/organizations/cost_report`。
   - 理由：`cost_report` 是纯 HTTPS 账单查询，不碰用户机器、不调用 `claude` CLI；即使所有 Mac 设备离线，用户在手机/网页上依然能看到并刷新组织花费与估算剩余额度。
2. **金额全程使用整数微美分或高精度十进制解析，严格除以 100 换算**：
   - 事实核验：Anthropic Admin API 的 `GET /v1/organizations/cost_report` 返回的 `amount` 是**以美分（lowest currency units / US cents）为单位的十进制字符串**（例如 `"41280.000000"` = `$412.80`）。
   - 做法：服务端解析十进制字符串时用纯字符串/BigInt 按小数点移位转成 `microCents`（1 USD = `100_000_000` microCents，即 1 cent = `1_000_000` microCents）累加，最后四舍五入输出 `cents`（整数美分）或精确到分的美元数值，彻底规避 IEEE 754 浮点误差和 100 倍单位错误。
   - 实现前用真实账单查询凭证核对花费接口的返回值与 Console 账单数字。端点选择以步骤 1 的实测为准。
3. **基准余额 + 追加充值模型，不覆盖历史且口径透明**：
   - 做法：存储 `baselineCents`（整数美分）、`baselineAt`（UTC ISO 8601，按 UTC 当日 00:00:00Z 对齐以匹配 `bucket_width=1d`）和 `topUps: Array<{ id, amountCents, at, note? }>`。
   - 重置基准（「更新当前余额」）：写入新的 `baselineCents` 与 `baselineAt`，清空旧 `topUps`。
   - 追加充值（「+ 追加充值」）：往 `topUps` 追加一条记录，`totalFundedCents = baselineCents + sum(topUps.amountCents)`。
   - 计算：`remainingCents = totalFundedCents - spendSinceBaselineCents`（允许为负以反映透支或漏记充值，界面明确标出）。
4. **单次拉取覆盖三个统计窗口，定时 + 节流手动刷新**：
   - 拉取区间：`start = min(baselineAt ?? now, 本月 UTC 1 日 00:00Z, now - 7 天 00:00Z)`，`end = 明日 UTC 00:00Z`，按 `bucket_width=1d` 分页（`limit=31`，跟随 `has_more` + `next_page`，设最大页数上限如 24 页防异常死循环）。若基准时间早于 12 个月前，提示跨度过大或分批缓存已闭合的历史月度汇总（对已过去的历史日桶不需重复重算，但初期总天数通常在百天以内，直接分页 3–4 次即可）。
   - 定时同步：Server `runtime.ts` 启动后台定时器（默认 20 分钟一次，可通过 options 注入/在测试中关闭），仅当存在 `adminKeyEncrypted` 时执行。
   - 手动刷新：`POST /api/claude-api-credentials/billing/refresh` 设 60 秒最小间隔（内存级 per-user 节流，未满 60 秒直接返回当前缓存或 429 `billing_refresh_too_soon` + `Retry-After`），避免频繁点击触发 Anthropic 限流。
   - 失败降级：请求失败（401/403/429/网络超时）只更新 `lastError`、`lastErrorAt`，保留 `syncedAt` 与上次成功的金额数据，不归零。

### 数据变动

#### 1. HTTP 契约（`packages/http` 与 `packages/connection`）

- `packages/connection/src/version.ts`：`API_VERSION` 递增（在一期基础上 +1），同步更新 `apps/server/src/http/api-contract.ts` 并运行 `pnpm api:contract --record --base HEAD`。
- `packages/http/src/claude-runtime.ts`：扩展 `ClaudeApiCredentialsView`（所有新增字段必填，与 Server 同步）：
  ```ts
  export interface ClaudeApiTopUp {
    id: string;
    amountCents: number;
    at: string;
    note: string | null;
  }

  export interface ClaudeApiBillingView {
    adminKeyConfigured: boolean;
    adminKeyPreview: string | null;
    /** 基准余额（整数美分），未录入时为 null */
    baselineCents: number | null;
    /** 基准起点（UTC ISO 8601，日粒度起点） */
    baselineAt: string | null;
    topUps: ClaudeApiTopUp[];
    /** baselineCents + sum(topUps)；未设基准时为 null */
    totalFundedCents: number | null;
    /** 最近一次成功同步的组织花费（整数美分） */
    snapshot: {
      syncedAt: string;
      spendSinceBaselineCents: number | null;
      spendMonthCents: number;
      spend7dCents: number;
      /** totalFundedCents - spendSinceBaselineCents；未设基准时为 null */
      remainingCents: number | null;
    } | null;
    lastError: { code: string; message: string; at: string } | null;
  }
  ```
- 新增请求类型：
  - `SaveClaudeAdminKeyInput`：`{ adminKey: string }`（`DELETE /api/claude-api-credentials/admin-key` 清除）
  - `SaveClaudeBillingBaselineInput`：两种模式之一——`{ mode: 'reset'; amountCents: number; at: string }` 或 `{ mode: 'top_up'; amountCents: number; at: string; note?: string | null }`，以及 `{ mode: 'clear' }` 清除基准。

#### 2. 数据库与迁移（`apps/server/src/db/schema.ts`）

在 `claude_api_credentials` 表新增可空列（不删行、兼容一期已有数据）：
- `adminKeyEncrypted: text()`（用同一 HKDF 派生密钥 + 不同 info `'vibench-claude-admin-key-v1'` 的 AES-256-GCM 密文）
- `adminKeyPreview: text()`
- `billingBaseline: text({ mode: 'json' }).$type<ClaudeBillingBaseline | null>()`（`{ baselineCents, baselineAt, topUps }`）
- `billingSnapshot: text({ mode: 'json' }).$type<ClaudeBillingSnapshot | null>()`（`{ syncedAt, spendSinceBaselineCents, spendMonthCents, spend7dCents }`）
- `billingError: text({ mode: 'json' }).$type<{ code: string; message: string; at: string } | null>()`

注意：用户即使尚未配置调用用的 API Key，也可以在 `claude_api_credentials` 表先存或后存 Admin Key 吗？按 PRD，Admin API Key 属于「Claude API 凭证」下的子区，要求先配置了 API Key 才开放配置 Admin Key，且清除 API Key 凭证时确认弹窗明确提示是否一并清除 Admin Key 与余额基准（默认整行删除，最简洁一致）。

### 逻辑变动

#### `apps/server`
- **新增 `src/domain/anthropic-billing.ts`**（HTTP 部分用一期的 `anthropic-http.ts`）：
  - `parseCentsDecimalToMicroCents(value: string): bigint`：纯函数，不丢精度，配 property test。
  - `fetchCostReport({ adminKey, startingAt, endingAt, proxy, fetchImpl, signal })`：若使用旧版，调用 `GET https://api.anthropic.com/v1/organizations/cost_report`，带 `x-api-key` 与 `anthropic-version: 2026-10-21`，省略 `anthropic-workspace-id`，自动翻页汇总每个 UTC 日桶的 `microCents`。分别处理 401（`admin_key_invalid`）、403（`admin_key_forbidden`）、404（接口不可用）、429（`rate_limited`）、超时（15 秒）与网络错误。
  - `aggregateBilling(buckets, { baselineAt, now })`：纯函数，计算 `spendSinceBaselineCents`、`spendMonthCents`、`spend7dCents`。
- **`src/domain/claude-api-credentials.ts`**：
  - 扩展 `saveAdminKey(userId, adminKey)`（检查输入非空。保存前请求花费端点验证，成功后加密落库）、`removeAdminKey(userId)`、`updateBillingBaseline(userId, input)`（若无需拉取更早日期就本地立即重算 `remainingCents`。若新 `baselineAt` 早于上次拉取范围则触发重拉）、`refreshBilling(userId, { force?: boolean })`（带 60 秒手动节流与并发合并）。
  - 同步结果写库后推送 `claude_api.updated`。
- `src/runtime.ts`：挂载 `startBillingTicks()`（默认 20 分钟间隔，`unref()`，`close()` 时清理）。
- `src/http/app.ts`、`src/http/schemas.ts`、`src/http/api-contract.ts`：
  - 新增路由：
    - `PUT /api/claude-api-credentials/admin-key`（托管入口需新近通行密钥验证）
    - `DELETE /api/claude-api-credentials/admin-key`（托管入口需新近通行密钥验证）
    - `PUT /api/claude-api-credentials/billing-baseline`
    - `POST /api/claude-api-credentials/billing/refresh`

#### `apps/web`
- `src/lib/api/client.ts` & `src/app/queries.ts`：补充 4 个新接口的 client 方法与 mutation hooks。
- `src/lib/billing.ts`（新增纯函数模块）：
  - `formatUsd(cents: number)`（例如 `$12.34`、`-$1.50`）
  - `billingQuotaView(billing: ClaudeApiBillingView)`：计算进度条占比（`usedPercent = clamp((totalFunded - remaining) / totalFunded * 100, 0, 100)`）、是否快到上限（剩余 `<= 500` 美分或 `<= 10%`）、是否已耗尽（`remaining <= 0`）。
- `src/features/agents/ClaudeApiCredentialsCard.tsx`：
  - 扩展「额度与账单查询（Anthropic Admin API）」子区：Admin Key 密码输入与清除、基准余额/追加充值编辑表单、当前组织花费（本月 / 近 7 天 / 自基准）与估算剩余美元展示、「立即刷新」按钮与失败保留旧值提示。
- `src/features/devices/AgentList.tsx`：
  - 设备页 Claude 卡片的「API Key」子块将一期占位替换为正式美元额度条：
    - 有基准余额与快照时：展示估算剩余 `$XX.XX`、进度条、自基准已用、本月花费、同步时间及「刷新」按钮，低余额/耗尽复用现有 `TriangleAlert` + `Plate` 视觉样式；
    - 仅有 Admin Key 无基准时：展示本月与近 7 天组织花费 + 设置基准链接；
    - 未配 Admin Key 时：轻量引导去 Agents 页配置。
- `src/features/home/DeviceQuota.tsx` & `src/features/devices/QuotaBars.tsx`：
  - 首页「设备与额度」卡片的 Claude 行下方，在有账单快照时补一行紧凑的 API 余额行（例如 `API 余额  $42.50` 或 `API 本月  $18.20`），复用同一栅格对齐。
- `src/storybook/fake-server/`：扩展 `claude-api-credentials` 假实现支持 Admin Key、基准余额与模拟刷新。

### 实施记录

- **组织信息探针已完成**。2026-12-05 使用作用域为 Organization 的个人 Key 调用 `GET /v1/organizations/me`，`x-api-key` 和 `Authorization: Bearer` 均返回 200。两种请求都省略了 `anthropic-workspace-id`。[Workspace 请求头规则](https://platform.claude.com/docs/en/manage-claude/api-keys#select-a-workspace)
- **报表探针未取得数据**。同一凭证查询旧版 `/v1/organizations/cost_report` 和 `/v1/organizations/usage_report/messages` 均返回 403。按文档携带 beta 请求头查询新版 `/v1/organizations/analytics/cost` 和 `/v1/organizations/analytics/usage` 均返回 404。该 Key 读取自身元数据也返回 403。组织信息和两版花费请求的 `request-id` 保存在本地脱敏探针记录中。
- **实现与对账已取消**。HTTP 契约版本变更、数据库迁移、Server 定时同步、Web 账单界面以及账单字段、分页和金额换算的对账均随二期关闭。

### 原方案的测试设计

| PRD 验收标准 | 测试覆盖 |
|---|---|
| 1. 账单查询凭证校验、拉取与报错 | Server 单测（空值、组织级个人或服务账号 Key 以花费响应验证、模拟 401/403/404/429 与分页汇总）。步骤 1 用真实探针核验美分单位 |
| 2. 基准余额与追加充值计算及持久化 | 纯函数单元测试 + property test（`parseCentsDecimalToMicroCents`、`aggregateBilling`、追加充值与重置基准） |
| 3. 设备页同时显示订阅 5h/7d 与 API 美元额度 | Web 组件/页面测试（`DevicePage` / `AgentList` 各种状态：完整余额、仅花费、未配 Admin Key、低余额告警、耗尽） |
| 4. 首页设备卡同步显示 API 余额 | Web 组件测试（`HomePage` / `DeviceQuota`） |
| 5. 拉取失败保留旧数据不归零 | Server 行为测试（先成功同步再模拟 500/超时，验证 `snapshot` 保留且 `lastError` 写入） |
| 6. Admin Key 脱敏与清除联动 | Server 单测（响应与日志不含明文 Admin Key；清除 API 凭证同步清理） |

### 风险与待定

1. **报表权限**。组织范围决定 Key 可访问哪个组织。个人或服务账号 Key 继承绑定账号的权限，专用 Console Admin API Key 由组织管理员创建。以花费端点验证报表权限。[Admin API 认证](https://platform.claude.com/docs/en/manage-claude/admin-api#authentication)
2. **`cost_report` 日桶延迟与边界误差**：Anthropic `cost_report` 以 UTC 日桶（`1d`）聚合，存在分钟至数小时的数据延迟，且基准日期当天在基准时刻之前的花费会被算进同一天桶里；界面说明里明确标注「按 UTC 日汇总估算，与 Console 实时余额可能存在小幅偏差」。
3. **报表端点选择**。Claude Console 的旧版端点是 `GET /v1/organizations/cost_report`。Anthropic 推荐新集成使用 `GET /v1/organizations/analytics/cost`，需发送 `anthropic-beta: analytics-usage-cost-2026-08-24`。带 `/analytics/cost_report` 的路径属于 Claude Enterprise 的旧版报表。[旧版 Cost API](https://platform.claude.com/docs/en/manage-claude/usage-cost-api#cost-api)、[新版 Analytics Cost API](https://platform.claude.com/docs/en/manage-claude/usage-cost-analytics-api#cost-endpoint)

