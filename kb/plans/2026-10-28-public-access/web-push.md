---
created: 2026-10-28
tags:
  - public-access
  - web-push
  - pwa
  - notifications
---

# 主屏幕 App 与推送通知

属于 [自部署公网访问](index.md)，共用的概念见总 plan。账号页由 [通行密钥 spec](passkey-login.md) 建立，这一期在里面加「通知」一段。iPhone 上的真机验收要等 [VPS 中转](vps-relay.md) 可用。

## PRD

### 背景

- 主 PRD 的目标 1 是：需要用户介入时，手机收到通知，点开直达要处理的页面。
- 原计划用 ntfy，一直没做。现在只有电脑上开着 Workbench 时才弹系统通知。
- 用户决定改用 Web Push：不用另装 App，通知由 Vibench 自己发，点开就在 Vibench 里。
- iPhone 上，只有加到主屏幕的网页才能收到 Web Push。所以这一期还要让 Vibench 能像 App 一样加到主屏幕。

### 目标

用户把 Vibench 加到 iPhone 的主屏幕，在账号页开启通知。之后任何 Issue 开始等他处理，手机都会弹一条通知，点开就在主屏幕 App 里打开这个 Issue。

### 功能与交互

**1. 加到主屏幕**

- 有自己的名字（Vibench）和图标。
- 从主屏幕打开时全屏，没有浏览器的地址栏；状态栏的颜色跟随浅色或深色主题。
- 发布新版本后，从主屏幕打开的就是新版本，和网页一样。
- 主屏幕 App 的登录和 Safari 是分开的，这是 iOS 的限制。第一次从主屏幕打开时，要用通行密钥登录一次。
- 没有网络时，不提供离线页面。

**2. 开启通知：账号页的「通知」一段**

按当前设备的情况，显示下面四种状态之一：

- **当前环境收不到通知**（例如 iPhone 上 Safari 里的网页，还没加到主屏幕）：
  - 说明："在 iPhone 上，先点 Safari 的分享按钮，选「添加到主屏幕」，从主屏幕打开后再来这里开启。"
  - 浏览器完全不支持推送时，说明这个浏览器收不到通知。
- **还没开启**：
  - 按钮「在这台设备上接收通知」，点了由系统询问权限。
  - 用户允许后，显示"本机已开启"，并立即发一条"通知已开启"的测试通知。
- **用户拒绝过权限**：说明要到系统设置里允许 Vibench 的通知，然后回到这里。
- **已开启**：
  - 「发一条测试通知」按钮；
  - 「在本机关闭」按钮。

下面是**设备列表**，列出所有接收通知的设备：

- 每台设备显示：
  - 名字：按设备猜，可以改；
  - 开启时间；
  - 最近一次送达的时间；
  - 状态：正常，或者最近送达失败。
- 本机那一行标「本机」。
- 可以移除任意一台，例如丢了的手机。移除后，它不再收到通知。
- 推送服务告知某台设备已经失效（例如用户删掉了主屏幕 App）时，这台设备自动从列表里移除。
- 空状态："还没有设备接收通知。"

从本机入口也能开启通知，Mac 上的浏览器也能收。通知点开时，用开启通知的那个网址打开。

**3. 什么时候通知**

- 一个 Issue 开始等你处理时（也就是它出现在 Workbench「待你处理」里的时候），通知一次。等待的原因包括：
  - 提问、plan 待审阅、出错；
  - 额度用完在等；
  - 回合结束、需要恢复；
  - 验收通过、没通过、没交结论；
  - Code Review 没交报告。
- 由你自己的操作引起的等待，不通知：你打断了会话，或者你重新打开了 Issue。
- 同一次等待只通知一次。处理完之后，这个 Issue 再次开始等待，再通知一次。
- 同一个 Issue 的新通知替换旧的那条，通知中心里每个 Issue 最多只有一条。
- 所有开启了通知的设备都会收到。手机上的 App 正开着时，也照样弹通知。

**4. 通知的内容**

- 标题：Issue 的标题。
- 正文第一行：项目名和等待的原因，例如"提问"、"Plan 待审阅"、"出错了"。
- 正文其余部分：和 Workbench「待你处理」里这张卡片的说明一致。
- 内容加密后经推送服务送达，推送服务（Apple、Google 等）看不到内容。

**5. 点开通知**

- 打开主屏幕 App（没开着就启动它），进入这个 Issue 的页面。电脑浏览器上，打开 Vibench 的标签页，进入这个 Issue。
- 没有登录时，先到登录页，登录后回到这个 Issue。
- Issue 已经处理完了，照常打开它的页面，显示当前的状态。Issue 已经被删除，显示找不到页面。

**6. 不变的部分**

电脑上开着 Workbench 时，现有的系统通知和标签页标题里的计数照旧。

### 不做的事

- 离线使用、缓存页面。
- 免打扰时段，按项目或按原因筛选通知。
- App 在前台时不弹通知、在多台设备之间同步"已读"、处理完后自动撤回通知。
- 电脑上 Web Push 和 Workbench 页内通知的去重。
- 应用图标上的角标数字。
- ntfy 等其他渠道。

### 验收标准

1. 在 iPhone 的 Safari 里打开，添加到主屏幕：图标和名字正确；从主屏幕打开时全屏，没有地址栏。
2. 在 Safari 网页里打开账号页，显示要先加到主屏幕的说明。
3. 在主屏幕 App 里开启通知，系统询问权限，允许后收到测试通知；设备列表里出现这台设备，标着「本机」。
4. Mac 上 claude 提问后，手机一分钟内收到通知，标题和等待原因正确；点开后进入这个 Issue。
5. 用户自己打断会话，不通知。
6. 同一次等待只收到一条通知。处理完以后这个 Issue 再次等待，收到新的一条，通知中心里这个 Issue 仍然只有一条。
7. 退出登录后点通知，先到登录页，登录后到达这个 Issue。
8. 在设备列表里移除手机后，手机不再收到通知。
9. 在系统设置里关掉 Vibench 的通知权限后，账号页显示要到系统设置里允许的说明。
10. 发布新版本后，从主屏幕打开的是新版本。
11. 电脑上开着 Workbench 时，原有的页内通知和标题计数照旧。

## Tech Design

### 现状

**Web 的通知与 PWA**

- 现有的通知只有一处：`apps/web/src/features/workbench/use-attention-alerts.ts`。Workbench 页开着、页面不在前台时，它用 `new Notification` 弹通知，`tag` 是 `${issue.id}:${since}`。哪些等待是新的，由 `lib/attention.ts` 的 `newAttentions` 判断。
- 没有 service worker、manifest 和图标，也没有 `apps/web/public/` 目录。
- `index.html` 已经有 `viewport-fit=cover`，内联脚本会随主题切换 `theme-color`（`#dce8e3` / `#121a1e`）。顶栏（`components/panel.tsx` 的 `<header>`）已经带 `pt-[env(safe-area-inset-top)]`。
- 「待你处理」卡片上那句说明，来自 `features/workbench/IssueCard.tsx` 导出的 `waitingDetail(issue, glance, now)`，只有 IssueCard 用它。它读这些字段：
  - `issue.attention`、`issue.errorText`；
  - `issue.session` 的 `errorDetail`、`errorMessage`、`usageLimit`、`acceptance.round`；
  - `glance` 的 `question`、`plan`、`lastText`。
  - 额度那一支调用 `lib/usage-limit.ts` 的 `usageLimitDisplay(issue, now).next.text`，背后是没有导出的 `nextStep(wait, now)`。
- 卡片上的短说法是 `lib/attention.ts` 的 `attentionLabel`。
- 登录回跳：`lib/auth-redirect.ts` 的 `loginPathFor`、`nextPathFrom`。`app/runtime.ts` 的 `loginAgain` 收到 401 后，跳到登录页并带上 `?next=`。
- 全局对象都在 `app/runtime.ts`（另有 `routerRef`）。Storybook 里由 `.storybook/fake-runtime.ts` 换成 `src/storybook/runtime.ts`。
- 账号页 `pages/AccountPage.tsx`（`paths.account()`）、`features/account/`，以及 `lib/passkey.ts` 的 `guessDeviceName`，由[通行密钥 spec](passkey-login.md) 建立，这一期复用。
- `tsconfig.json` 的 lib 是 `es2024`、`dom`、`dom.iterable`，`include` 包含整个 `src`。
- Vite 是 8.x。

**Server 的等待**

- `issues.attentionReason`、`attentionSince` 只由 `apps/server/src/domain/attention.ts` 的 `raiseAttention` 设置，一共 9 处调用：
  - `sessions/activity-events.ts`、`sessions/launch.ts`、`sessions/service.ts`、`sessions/recovery.ts`、`sessions/lifecycle.ts`（`reopened`）；
  - `acceptance.ts` 4 处；
  - `follow-ups.ts`。
- 一次等待从 `attentionSince` 被设上开始（`first`）。原因升级时 `since` 不变（`PRIORITY`），由 `clearAttention` 清掉。
- 它返回 `{ type: 'issue.updated', issue }`，各个服务在事务提交后用 `WebEventBus.publish`（`src/bus.ts`）发给推送通道。
- 卡片的数据是 `domain/workbench.ts` 的 `listWorkbench(tx, now)`，它一次算出全部 Issue 的 `IssueGlance`。
- `test/stream.test.ts` 断言推送通道开着时 `bus.subscriberCount()` 是 1，关掉后是 0。
- Server 现在没有任何对外的出站请求。
- 配置在 `src/config.ts`。通行密钥 spec 在这里加 `webOrigin`（来自 `VIBENCH_WEB_ORIGIN`）。

**部署**

- `deploy/Caddyfile` 对 `/assets/` 以外的文件一律 `no-cache`，找不到的回落到 `index.html`。`.webmanifest` 的 MIME 类型 Caddy 未必认识。
- live.env 的白名单在 `deploy/live.ts`。其中 `[A-Z_]*PROXY` 已经能放行 `VIBENCH_PUSH_PROXY`。

### 方案

**整体**：一个 Issue 开始一次新的等待时，Server 在事务提交之后，从总线上的 `issue.updated` 认出它，给所有订阅各发一条加密的 Web Push。
- 推送的内容是结构化数据，不是拼好的文字。service worker 收到后，用 Web 自己的 `attentionLabel` 和 `waitingDetail` 拼出通知文字，所以和「待你处理」卡片上的说明一字不差。
- VAPID 密钥由 Server 在第一次需要时生成，和订阅一起存在数据库里。
- PWA 部分只加 manifest、图标，以及一个只处理 push 和 notificationclick 的 service worker，不缓存任何请求。

关键决策：

1. **触发点：订阅总线，不改 `raiseAttention`。**
   - `PushService` 订阅 `WebEventBus`，只看 `issue.updated` 里的 `issue.attention.since`。
   - 在 `issues` 新加一列 `attentionPushedSince`，记录已经通知过的是哪一次等待。检查和写入在同一个同步事务里完成，Node 单线程，加上 `node:sqlite` 是同步的，不会有两条事件同时通过检查。
   - 理由：
     - 总线事件本来就在事务提交后才发；
     - 9 处调用都不用动；
     - Dispatcher 重连、对账时重复推送同一个 Issue，也不会重复通知；
     - Server 重启后不会补发。
   - 被否决：
     - 在 `raiseAttention` 里写一张 outbox 表：要改所有调用方的事务和发布路径。它的好处是崩溃时不丢通知，但这是单用户，丢一条可以接受。
     - 只在内存里去重：Server 重启后，仍在等的 Issue 一有更新就会再通知一次。
2. **哪些等待不通知**：
   - `attention.reason` 是 `interrupted` 或 `reopened` 时不通知，也不写标记。
   - 同一次等待里原因后来变了（例如打断后又出错），按那时的原因通知一次。
   - Issue 的 `status` 是 `draft`、`done`、`cancelled` 时不通知。
   - 事件里的 `since` 和库里的 `attentionSince` 不一致时（事件过时了），跳过。
3. **通知文字由 service worker 用 Web 的函数拼。**
   - 推送内容 `PushNotice`（定义在 `packages/http`）只带 `waitingDetail` 要读的那些字段。
   - `waitingDetail` 从 `IssueCard.tsx` 搬到 `lib/attention.ts`，参数收窄成 `Pick` 类型，卡片和 service worker 共用。
   - 被否决：
     - Server 拼好文字：同样的中文说法会在 Server 和 Web 各有一份，迟早不一致。
     - service worker 收到后再请求 `/api` 拿卡片：要求登录、要求有网，多一种失败。iOS 要求每次推送都立即显示通知，多一次请求就多一个风险。
   - **大小**：Web Push 的明文上限约 4 KB。Server 把长字段截到 200 个字符：问题、错误的第一行、plan 标题。`lastText` 原本就截到 300 个字符。只带当前原因需要的那个字段，整条控制在 3000 字节以内，由测试守着。
4. **VAPID 密钥存在数据库里**：新表里只有一行，第一次调用 `GET /api/push` 或第一次发送时生成。
   - 理由：订阅绑定这把公钥，两者放在同一个库里，就不会出现"换了库，密钥还是旧的"或者反过来的情况。dev、live、`pnpm stack`、e2e 都不用另外配置。
   - 被否决：在 live.env 里配 `VIBENCH_VAPID_*`。dev、stack、e2e 各要一份；换库后，旧订阅全部失效，却看不出原因。
   - 代价：私钥和数据库在一起，风险级别和 KI-71 相同。
5. **发送库用 `web-push`**（3.x，`pnpm --filter @vibench/server add web-push`，`-D @types/web-push`）。
   - 它支持 aes128gcm、VAPID、`proxy` 选项和 `timeout`，非 2xx 时抛 `WebPushError`，带 `statusCode`（context7 `/web-push-libs/web-push`）。
   - Server 用一个可替换的 `PushSender` 包住它，测试里换成假的。
   - 被否决：自己用 `node:crypto` 实现 RFC 8291 和 8292。大约 200 行加密代码，没有必要。
6. **代理**：新增可选的 `VIBENCH_PUSH_PROXY`，配了的话所有推送都走它。
   - iPhone 的推送端点是 Apple 的，在大陆可以直连。
   - Chrome 的端点是 FCM（`fcm.googleapis.com`），在大陆直连不通，要配代理。live 可以用本机 Clash 的 `http://127.0.0.1:7897`，和 `kb/docs/claude-safety.md` 里 Claude 用的是同一个端口。
   - 默认不走代理：Server 不应该默认依赖本机的某个端口。送达失败时，设备列表里会显示"最近送达失败"和原因。
7. **订阅端点白名单**：只接受 `https:`，主机必须是已知的推送服务：
   - `web.push.apple.com` 和 `*.push.apple.com`；
   - `fcm.googleapis.com`；
   - `updates.push.services.mozilla.com`；
   - `*.notify.windows.com`。
   - 理由：Server 会向这个地址发请求，不能让它成为任意出站请求的入口。
8. **service worker 的构建**：源码是 `apps/web/sw/sw.ts`，单独打成一个经典脚本 `dist/sw.js`，不带哈希，作用域是 `/`。
   - 由 `vite.config.ts` 里的一个小插件 `serviceWorker()` 完成：
     - 构建时，在 `closeBundle` 里调用 Vite 的 `build()`，用 lib 模式、`formats: ['iife']`、`outDir: dist`、`emptyOutDir: false`、`copyPublicDir: false`；
     - 开发时，用 `configureServer` 的中间件处理 `GET /sw.js`，按请求打包返回（`write: false`）。
   - 被否决：
     - `vite-plugin-pwa`：它带 Workbox 预缓存，这正是我们不要的；和 Vite 8 的兼容性也没核实。
     - 作为 Rollup 的第二个入口：和页面共用的模块会被拆成单独的 chunk，service worker 就只能按 module 类型注册，而 iOS 上 module 类型 service worker 的支持情况没核实。
     - 在 `public/` 里手写纯 JS：没法共用 Web 的说法。
9. **service worker 只处理四个事件**：`install`（调用 `skipWaiting`）、`activate`（调用 `clients.claim`）、`push`、`notificationclick`。不注册 `fetch` 处理。
   - 不做离线。没有 `fetch` 处理，发版后打开就是新页面，因为 `index.html` 本来就是 `no-cache`。
   - service worker 自己没有缓存，新版本立即接管也没有一致性问题。
   - 每次 push 都必须显示通知：解析失败时，显示一条通用的"Vibench 有新的通知"。否则 Safari 会在几次静默推送之后撤销订阅。
10. **Server 上的订阅为准。**
    - 账号页打开时核对本机的订阅：
      - Server 的列表里没有它（用户在别的设备上移除了它，或者换过库），就在本机退订，显示"还没开启"；
      - 列表里有，就用当前的 keys 再提交一次，Server 按 endpoint 更新。
    - 不在每次启动时自动重新订阅，否则用户的"移除"会被悄悄撤销。
11. **点开通知**：
    - service worker 用 `clients.matchAll({ type: 'window', includeUncontrolled: true })` 找窗口。有窗口，就 `focus` 它并 `postMessage({ type: 'vibench:open', path })`，页面收到后用 `routerRef` 跳转；没有，就 `clients.openWindow(path)`。
    - 路径是 `paths.issue(issueId)`，手机和桌面相同。
    - 没登录时，由现有的 401 → `loginPathFor` 带上 `next`。
12. **替换和送达**：
    - 通知的 `tag` 是 Issue id，加 `renotify: true`。
    - 推送请求的 `topic` 也是 Issue id。`iss_` 加 26 位 ULID 共 30 个字符，符合"不超过 32 个字符、base64url 字符集"的要求。这样推送服务里还没送达的旧消息，会被新的替换。
    - `urgency: 'high'`，`TTL` 一天（86400 秒）。
    - 和 Workbench 页内通知的 `tag` 不同，两者互不影响。PRD 明确不去重。
13. **状态栏**：`apple-mobile-web-app-status-bar-style` 用 `default`，颜色靠现有的、随主题切换的 `theme-color`。真机上如果不跟主题变，改成 `black-translucent`，顶栏已经有 safe-area 的内边距（见风险）。

### 数据变动

**表**（`apps/server/src/db/schema.ts`，列名和现有的一样用 camelCase）

- `push_vapid_keys`：`id`（主键，固定为 `'default'`）、`publicKey`、`privateKey`（都是 base64url）、`createdAt`。
- `push_subscriptions`：
  - `id`（`newId('psub')`，在 `src/ids.ts` 的 `IdPrefix` 里加上 `psub`）
  - `userId`（引用 `users.id`，`onDelete: 'cascade'`）
  - `endpoint`（unique）
  - `p256dh`、`auth`
  - `name`
  - `createdAt`、`updatedAt`
  - `lastSuccessAt`、`lastFailureAt`
  - `lastFailure`：一句短说明，例如 `HTTP 403`、`连接失败`、`超时`
  - 订阅不跟登录（`logins`）绑定：退出登录后照样收通知，这是 PRD 的第 7 条验收标准。
- `issues.attentionPushedSince`：text，可空。迁移里回填 `UPDATE issues SET attentionPushedSince = attentionSince WHERE attentionSince IS NOT NULL`，已经在等的 Issue 部署后不补发。
- 迁移按 `apps/server/AGENTS.md`「迁移」的做法：在 `tmp/` 里生成，对 `data/dev.sqlite` 的拷贝演练一遍。回填在 `test/migration.test.ts` 里断言。

**配置**（`src/config.ts`）

- `VIBENCH_PUSH_PROXY`：可选，http(s) URL，变成 `Config.pushProxy`。
- `VIBENCH_PUSH_SUBJECT`：可选，`mailto:` 或 `https:`。缺省时依次用 `config.webOrigin`、`mailto:vibench@example.com`。Apple 会拒绝 `localhost`。
- live.env 的白名单（`deploy/live.ts`）加上 `VIBENCH_PUSH_SUBJECT`。`VIBENCH_PUSH_PROXY` 已经被 `[A-Z_]*PROXY` 放行，在注释里写明。`deploy/` 的这处改动单独提交。

**HTTP 契约**（`packages/http/src/push.ts`，从 `index.ts` 转出，单独提交）

```ts
export interface PushSubscriptionView {
  id: string; name: string; endpoint: string; createdAt: string;
  lastSuccessAt: string | null; lastFailureAt: string | null; lastFailure: string | null;
}
export interface PushSettings { publicKey: string; subscriptions: PushSubscriptionView[] }
export interface PushSubscribeInput { endpoint: string; keys: { p256dh: string; auth: string }; name: string }
/** The payload of a Web Push, encrypted end to end; the service worker turns it into words. */
export type PushNotice =
  | { kind: 'enabled' }
  | { kind: 'test' }
  | {
      kind: 'attention';
      projectName: string;
      issue: Pick<Issue, 'id' | 'title' | 'errorText'> & {
        attention: NonNullable<Issue['attention']>;
        session: { errorMessage: string | null; errorDetail: string | null; usageLimit: UsageLimitView | null; acceptance: Pick<SessionAcceptance, 'round'> | null } | null;
      };
      glance: Pick<IssueGlance, 'question' | 'plan' | 'lastText'>;
    };
```

**接口**（都在现有的登录中间件后面，写进 `kb/docs/server-api.md`）

| 接口 | 作用 |
|---|---|
| `GET /api/push` | 返回 `PushSettings`。没有密钥时先生成 |
| `POST /api/push/subscriptions` | 请求体 `PushSubscribeInput`。按 `endpoint` upsert：已有的更新 keys，保留 id 和名字。新建的还会发一条 `enabled`，等它有结果（最多 10 秒）后返回 `{ subscription }`，送达失败不影响新建。端点不在白名单里，返回 400 `push_endpoint_not_allowed`；名字只有空白（`isBlank`），返回 400 |
| `PATCH /api/push/subscriptions/:id` | 请求体 `{ name }`，返回 `{ subscription }`。找不到时返回 404 `push_subscription_not_found` |
| `DELETE /api/push/subscriptions/:id` | 返回 204。已经不存在也返回 204 |
| `POST /api/push/subscriptions/:id/test` | 发一条 `test`。成功返回 `{ subscription }`。推送服务说订阅已失效时删掉它，返回 410 `push_gone`。其他失败返回 502 `push_failed`，`message` 写原因 |

### 逻辑变动

**Server**

- `src/domain/push.ts`，新文件，`PushService`：
  - `settings(userId)`、`subscribe(userId, input)`、`rename(id, name)`、`remove(id)`、`test(id)`。
  - `attach(bus)`：订阅总线，对 `issue.updated` 调用 `consider(issue)`。监听函数是同步的，不能抛错，发送放进 `void this.deliver(...)`。
  - `consider`：
    1. 按"方案"第 2 条过滤。
    2. 在一个事务里读 `attentionSince` 和 `attentionPushedSince`；`since` 一致而且还没通知过时，写入标记，并用 `noticeFor(tx, issueId, now)` 生成 `PushNotice`。
    3. 事务结束后，发给全部订阅。
  - `noticeFor`：调用 `listWorkbench(tx, now, { issueIds: [issueId] })` 拿到这一个 Issue 的卡片和项目名，按"方案"第 3 条截短。
  - `deliver(subscription, notice)`：调用 `sender(sub, JSON.stringify(notice), { vapidDetails, TTL: 86400, urgency: 'high', topic: issueId（只有 attention 才带）, timeout: 10_000, proxy })`。
    - 成功：写 `lastSuccessAt`。
    - `WebPushError` 是 404 或 410：删掉这条订阅。
    - 网络错误、429、5xx：30 秒后重试一次，再失败就写 `lastFailureAt` 和 `lastFailure`。
    - 其他 4xx：直接写失败。
    - 日志只写端点的主机名，不写 token。
  - 标记写入之后、发出之前 Server 退出了，这一次等待就不再通知。这是有意的取舍。
- `src/domain/workbench.ts`：`listWorkbench(tx, now, only?: { issueIds: string[] })`。`only` 只缩小第一条 `issues` 查询，其余不变。
- `src/http/app.ts`、`src/http/schemas.ts`：上表的接口和请求体校验。`HttpDeps` 加 `push`。
- `src/config.ts`：两项新配置。
- `src/runtime.ts`：
  - `new PushService(db, config, now, logger, options.pushSender ?? webPushSender)`，然后 `push.attach(bus)`。
  - `RuntimeOptions` 加 `pushSender`，测试用它拿到发出的内容。
- `test/stream.test.ts`：改成先记下打开推送通道前的订阅者数，再断言加 1、减 1，因为 `PushService` 是常驻的订阅者。

**Web**（`packages/http` 的类型先合入）

- `src/lib/attention.ts`：
  - 接收从 `IssueCard.tsx` 搬来的 `waitingDetail` 和 `firstLine`。
  - 参数类型收窄成 `WaitingIssue = Pick<Issue, 'attention' | 'errorText'> & { session: … | null }` 和 `WaitingGlance = Pick<IssueGlance, 'question' | 'plan' | 'lastText'>`。完整的 `Issue` 照样能传进来。
  - `IssueCard.tsx` 改为从这里 import。
- `src/lib/usage-limit.ts`：把 `nextStep` 导出为 `usageLimitNext(wait, now)`。`usageLimitDisplay` 和 `waitingDetail` 都用它，`waitingDetail` 就不再需要整个 `Issue`。
- `src/lib/push-notice.ts`，新文件，纯函数：`noticeDisplay(notice, now)` 返回 `{ title, body, tag?, renotify?, path }`。
  - `attention`：`title` 是 Issue 标题；`body` 的第一行是 `${projectName} · ${attentionLabel(reason)}`，第二行是 `waitingDetail(...)`，为空时不加；`tag` 是 Issue id；`path` 是 `paths.issue(id)`。
  - `enabled`：标题"通知已开启"，正文"有 Issue 等你处理时，这台设备会收到通知。"，`path` 是 `paths.account()`。
  - `test`：标题"Vibench"，正文"这是一条测试通知。"。
  - 解析不了的内容，显示通用通知。
- `src/lib/push-support.ts`，新文件，纯函数：
  - `pushAvailability(env)`：`env` 是 `{ userAgent, maxTouchPoints, standalone, hasServiceWorker, hasPushManager, hasNotification, permission }`。返回：
    - `'ios_browser'`：iOS 或 iPadOS，还没加到主屏幕；
    - `'unsupported'`；
    - `'denied'`；
    - `'available'`。
  - `pushDeviceName(userAgent, standalone)`：`${guessDeviceName(ua)} · ${standalone ? '主屏幕 App' : 浏览器名}`。`guessDeviceName` 来自 `lib/passkey.ts`。
  - `applicationServerKey(base64url)`：转成 `Uint8Array`。
  - `subscriptionInput(json, name)`：把 `PushSubscription.toJSON()` 转成 `PushSubscribeInput`。
- `src/lib/push-client.ts`，新文件，包住浏览器的 API，接口是 `PushClient`：
  - `environment()`；
  - `register()`：`navigator.serviceWorker.register('/sw.js', { scope: '/' })`；
  - `current()`：`pushManager.getSubscription()`；
  - `subscribe(publicKey)`：`userVisibleOnly: true`，在用户的点按里调用，请求权限也在这里；
  - `unsubscribe()`；
  - `onOpen(listener)`：接收 service worker 的 `vibench:open` 消息。
- `src/app/runtime.ts`：
  - 导出 `push = createPushClient()`。
  - 模块加载时，有 service worker 就 `register()`，失败只 `console.warn`。
  - `push.onOpen(path => routerRef.current?.navigate(path))`。
- `src/storybook/runtime.ts`：导出同名的假 `push`。环境、权限、本机的订阅，以及 `subscribe` 的结果（成功、被拒、挂起、报错），由 world 的 `push` 字段决定。
- `src/lib/api/client.ts`：`pushSettings`、`subscribePush`、`renamePushSubscription`、`removePushSubscription`、`testPushSubscription`。`lib/api/types.ts` 转出新类型。`lib/query-keys.ts` 加 `push`。
- `src/app/queries.ts`：`usePushSettings` 和各个 mutation。写缓存照 `apps/web/AGENTS.md` 的规则，经过 `lib/sync.ts`，在那里加一个 `storePushSubscription`；删除时移除对应的行。
- `src/features/account/NotificationSection.tsx`，新文件，放在 `PasskeySection` 下面，由 `AccountPage` 排列：
  - 打开时，先读 `push.environment()` 和 `push.current()`，再核对 Server 的列表（"方案"第 10 条）。
  - 按 `pushAvailability` 和本机订阅是否在列表里，显示 PRD 的四种状态之一。
  - 设备列表：
    - 本机那一行标「本机」，用 `endpoint` 相等来判断；
    - 失败的标准是 `lastFailureAt` 晚于 `lastSuccessAt`；
    - 改名的交互和 `PasskeySection` 的行一样，有共用的行组件就用它；
    - 移除用 Sheet 确认；
    - 空状态用 PRD 的那句话。
  - 「在本机关闭」：先在本机退订，再 `DELETE`。
- `src/storybook/fake-server/push.ts`，新文件，加 world 字段：FakeServer 在内存里回答这五个接口，能演出 `push_gone`、`push_failed`、`push_endpoint_not_allowed`。
- `apps/web/sw/sw.ts`、`apps/web/sw/handlers.ts`，新文件：
  - `handlers.ts` 导出 `onPush(data, registration)` 和 `onNotificationClick(notification, clients)`，用 `noticeDisplay` 拼文字，测试直接调用它们。
  - `sw.ts` 只接上四个事件，`icon` 用 `/icons/icon-192.png`。
- `apps/web/tsconfig.sw.json`，新文件：lib 是 `es2024`、`webworker`，`include` 是 `sw/`。它 import 的 `src/lib` 文件不能用到 DOM。
  - `package.json` 的 `typecheck` 改成 `tsc -p tsconfig.json && tsc -p tsconfig.sw.json`。
  - `tsconfig.json` 的 `include` 不包含 `sw/`。
- `vite.config.ts`：加上"方案"第 8 条的 `serviceWorker()` 插件。
- `index.html` 加：
  - `<link rel="manifest" href="/manifest.webmanifest">`
  - `<link rel="icon" href="/icons/favicon.svg">`
  - `<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">`
  - `apple-mobile-web-app-title`（Vibench）
  - `apple-mobile-web-app-capable` 和 `mobile-web-app-capable`（yes）
  - `apple-mobile-web-app-status-bar-style`（default）
- `apps/web/public/manifest.webmanifest`，新文件：
  - `id` 和 `start_url` 是 `/`，`scope` 是 `/`，`display` 是 `standalone`；
  - `name` 和 `short_name` 是 Vibench，`lang` 是 `zh-CN`；
  - `theme_color` 和 `background_color` 是浅色的 `#dce8e3`。manifest 不支持深浅色两套，深色靠 `index.html` 里的 `theme-color`；
  - `icons`：192、512（`any`），512（`maskable`）。
- `apps/web/public/icons/`：
  - `icon-192.png`、`icon-512.png`、`icon-maskable-512.png`（主体在中间 80% 的安全区里）；
  - `apple-touch-icon.png`：180×180，不透明，iOS 会把透明的部分填成黑色；
  - `favicon.svg`。
  - 源文件是 `apps/web/icons/icon.svg`。PNG 用本机的 ImageMagick（`magick`）生成，命令写在源 SVG 开头的注释里。
- `deploy/Caddyfile`：`/manifest.webmanifest` 设置 `Content-Type: application/manifest+json`。`/sw.js` 走现有的 `no-cache` 分支，不用改。VPS 中转 spec 新开的公网监听，要用同一套 handle（在那份 spec 里落实）。

**文档**

- `kb/docs/server-api.md`：新的接口、`PushNotice`、什么时候通知。
- `apps/web/AGENTS.md`：service worker 的位置、构建和类型检查，`push-client`，账号页的通知一段。
- `kb/docs/storybook.md`：world 的 `push` 字段和故事。
- `kb/docs/deployment.md`：VAPID 密钥在库里，`VIBENCH_PUSH_PROXY` 和 `VIBENCH_PUSH_SUBJECT` 的用法，`.webmanifest` 的头。

### 实施步骤

- [x] 1. `packages/http/src/push.ts` 及转出（单独提交）。
- [x] 2. Server 先写行为测试 `test/push.test.ts`，以及 migration 回填、`stream.test.ts` 的计数。然后实现 schema、迁移、`PushService`、`listWorkbench` 的 `only`、接口、配置、runtime，再更新 `server-api.md`。`pnpm test`、`pnpm typecheck` 通过。
- [x] 3. Web 的 lib：搬 `waitingDetail`，导出 `usageLimitNext`。先写 `push-notice`、`push-support` 的测试，再实现。IssueCard 的故事照过。
- [x] 4. service worker：`sw/`、`tsconfig.sw.json`、Vite 插件；`handlers` 的测试。`pnpm build` 产出 `dist/sw.js`（单个经典脚本、没有 `import`）。
- [ ] 5. manifest、图标（等用户定）、`index.html`、Caddyfile。
- [x] 6. 账号页的通知一段、`push-client`、假 runtime、FakeServer，以及带断言的故事。
- [x] 7. live.env 白名单（`deploy/live.ts` 和 `deploy/test/live.test.ts`）和各份文档。
- [ ] 8. dev 实测：在 macOS Safari（Apple 端点，直连）和 Chrome（FCM，`tmp/dev-server.env` 用 envops 配 `VIBENCH_PUSH_PROXY`）里，各开启一次，各收到一次提问通知并点开。截图存 `tmp/2026-10-28-web-push/`。
- [ ] 9. iPhone 真机验收（要等公网入口可用），对照 PRD 验收标准 1–10。

### 测试与验证

| PRD 验收标准 | 自动测试 | 手动或实机 |
|---|---|---|
| 1 主屏幕：图标、名字、全屏 | Web 的 Node 测试读 `index.html` 和 manifest，核对 link、meta、字段和图标尺寸 | iPhone |
| 2 Safari 网页里提示先加到主屏幕 | `pushAvailability`：iPhone 和 iPadOS 的 UA、非 standalone 时返回 `ios_browser`；故事「iPhone 的 Safari」 | iPhone |
| 3 开启、测试通知、标「本机」 | Server：新建订阅会发出 `enabled`，同一 endpoint 再提交是 upsert；故事：开启中 → 已开启，列表里有「本机」 | dev 的 Safari、Chrome，iPhone |
| 4 提问一分钟内收到，点开进入 Issue | Server：假 Dispatcher 提问后，假 sender 收到 `attention`，字段齐全，`topic` 和 urgency 正确；长问题的载荷不超过 3000 字节。`noticeDisplay`：标题、两行正文、path；`onNotificationClick`：有窗口时 focus 加 postMessage，没有时 openWindow | dev 实测；iPhone 计时 |
| 5 自己打断不通知 | Server：`interrupted`、`reopened` 不发也不标记；打断后又出错，发一次 | — |
| 6 同一次等待只一条，再等待再发，只留一条 | Server：同一个 `since` 收到多次事件（包括重启和对账）只发一次；清掉后再次等待，再发一次；迁移回填后，已在等的不发。`onPush`：`tag` 是 Issue id，`renotify` | iPhone 的通知中心 |
| 7 退出后点通知，登录后回到 Issue | `noticeDisplay` 的 path，加上现有的 `auth-redirect` 测试 | iPhone |
| 8 移除后不再收到 | Server：移除后不发；FakeServer 和 `push-client` 的假 PushManager：本机订阅不在列表里，就在本机退订 | dev |
| 9 系统设置里关掉权限后的说明 | `pushAvailability` 返回 `denied`；故事「拒绝过」 | iPhone |
| 10 新版本 | `handlers` 测试和 `sw.ts` 不注册 `fetch`；`dist/sw.js` 不带哈希，Caddy 返回 `no-cache` | 部署后从主屏幕打开 |
| 11 Workbench 页内通知不变 | `AttentionAlerts` 的故事照过 | — |

另有 Server 测试覆盖：
- 白名单之外的端点返回 400；
- 推送服务返回 404、410 时删除订阅，`test` 返回 `push_gone`；
- 5xx 重试一次后记下失败；
- 配了 `pushProxy` 时，sender 收到 `proxy`；
- 重启后 VAPID 公钥不变。

### 风险与待定

- **需要用户决定：图标。** 用户可以提供图标，或者确认 agent 照 `apps/web/DESIGN.md` 画的草稿。没有图标时，第 5 步做不完。
- **iOS 主屏幕 App 的状态栏**：用 `default` 时，会不会跟着 `theme-color` 变色，没核实，真机上确认；不行就改 `black-translucent`。
- **iOS 的推送行为**，要真机验证：
  - `notificationclick` 里 `focus`、`postMessage`、`openWindow` 的表现；
  - `renotify` 在 Safari 上是否有效（不支持也不影响替换）；
  - 订阅过一段时间会不会失效。`pushsubscriptionchange` 在 Safari 上不可靠，所以靠账号页打开时核对，加上 410 自动移除。
- **代理**：FCM 在大陆直连不通。`web-push` 的 `proxy` 走 `https-proxy-agent`，需要代理支持 CONNECT。Clash 的 mixed-port 支持，Claude 已经在用。
- **VAPID subject**：已知 Apple 拒绝 `localhost`。缺省的 `mailto:vibench@example.com` 会不会被接受，没核实。live 配了 `VIBENCH_WEB_ORIGIN` 后用它，dev 在 Safari 里实测一次。
  - **FCM 已验证（2026-10-28，T6）**：dev 私有环境没配 `VIBENCH_WEB_ORIGIN` 和 `VIBENCH_PUSH_SUBJECT`，缺省的 `mailto:vibench@example.com` 被 FCM 接受，经 `VIBENCH_PUSH_PROXY` 送达，Issue 开始等待到 Chrome 显示通知 0.8～1.8 秒。Apple 是否接受还要在 Safari 实测，步骤见 `私有归档·2026-10-28-public-access-push-web.md`。
- **构建**：Vite 8（Rolldown）的 lib 模式能不能输出不含 `import` 的 iife，以及在 dev 中间件里调用 `build()` 要多久，实现第 4 步时先验证。不行的话，就在 `closeBundle` 里直接调用 Rolldown 打包这一个入口。
  - **已验证（2026-10-28，T6）**：可以。Vite 8.3 的 `build()` 用 lib 模式、`formats: ['iife']` 在 `closeBundle` 里打出 `dist/sw.js`，一个 6.6 KB 的 `(function(){…})()`，没有 `import`，`push-notice` 用到的 `paths`、`attention`、`usage-limit`、`format` 都内联进去；整个 `pnpm build` 不到 1 秒。dev 中间件里同样调用 `build()`（`write: false`），每次请求 7～15 毫秒，回 `text/javascript` 和 `no-cache`。`envFile` 在 Vite 8 已废弃，用 `envDir: false`。不需要退回直接调 Rolldown。
- **主屏幕 App 和 Safari 分开**：cookie 和订阅都不共享。PRD 已经写了要单独登录；Safari 网页本来就不能订阅。
- **丢通知**：标记写入后、发出前 Server 重启，这一次等待不会再通知。这是有意的取舍。
- **依赖**：账号页和 `guessDeviceName` 来自通行密钥 spec，iPhone 验收要等 VPS 中转 spec 的公网入口。如果先于通行密钥 spec 实现，账号页的路由和页面要由这一期先建一个只有通知一段的版本，之后合并。
