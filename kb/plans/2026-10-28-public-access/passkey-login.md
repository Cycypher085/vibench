---
created: 2026-10-28
tags:
  - public-access
  - auth
  - passkey
  - webauthn
---

# 通行密钥登录与公网门禁

属于 [自部署公网访问](index.md)，共用的概念见总 plan。

## PRD

### 背景

公网入口不再有 Cloudflare Access 挡在前面，登录页直接面对公网。登录之后可以让 claude 以最大权限在 Mac 上运行，拿到登录就等于拿到这台 Mac。现在只有一个密码：

- 能被反复猜；
- 连续输错 5 次锁 10 分钟，而且不分来源，任何人都能借此让用户登不进去。

### 目标

- 公网入口只能用通行密钥登录，没有密码可猜，也没有能被别人触发的锁定。
- 第一把通行密钥，只能由已经在这台 Mac 上登录的人发出注册链接。
- 本机入口照旧用密码，不受影响。

### 功能与交互

**1. 登录页**

- 本机入口：和现在一样，输入用户名和密码。
- 公网入口：
  - 只有一个「用通行密钥登录」按钮，没有密码框。点了弹出系统的通行密钥面板，iPhone 上是 Face ID。
  - 成功后进入登录前要去的页面（通知链接的落点也是这样），没有的话进入首页。
  - 按钮下面一行小字："还没有通行密钥？在 Mac 上打开 Vibench 的账号页，生成注册链接。"
  - 用户在系统面板里取消：回到按钮，不显示错误。
  - 这台设备上没有可用的通行密钥，或者通行密钥已经被删了："这台设备上没有能用的通行密钥。在 Mac 上生成注册链接，重新添加。"
  - 其他错误：显示错误原文，可以再试。
- 在公网入口用密码登录（例如绕过页面直接发请求），一律拒绝。
- 公网网址还没配置（VPS 中转没装）时，没有公网入口，登录页只有本机入口的样子。

**2. 账号页**

新页面。顶栏菜单里的用户名一项现在不能点，改成可以点，点了进入账号页。手机和桌面都能打开。这一期它有一段「通行密钥」：

- **列表**：每把通行密钥显示名字、添加时间、最近一次用它登录的时间。
- **改名**：在原地改，回车或失焦保存。
- **删除**：先确认。删除之后，用这把通行密钥登录的设备立刻退出登录，下一次请求就回到登录页。删的是最后一把时，确认框里多一句："删除后公网上就无法登录，要回到 Mac 上重新生成注册链接。"
- **空状态**："还没有通行密钥。公网上只能用通行密钥登录。"下面是生成注册链接的按钮。
- **生成注册链接**：按钮「为新设备生成注册链接」。点了显示一个二维码和完整的链接，写明"15 分钟内有效，只能用一次"，旁边有复制按钮。
  - 已经生成过、还没用的旧链接，在生成新链接时作废。
  - 公网网址没配置时，按钮不能点，写明"先装好 VPS 中转"。
- 不管从本机入口还是公网入口打开账号页，看到的都是同一份列表，也都能生成注册链接。

**3. 在 Mac 的终端里生成注册链接**

一条命令打印出同样的链接和终端里的二维码。用户只能 SSH 进这台 Mac、打不开浏览器时，用这条命令。

**4. 打开注册链接**

- 页面标题"为这台设备添加通行密钥"。下面一个名字输入框，默认按设备猜，例如"iPhone"，可以改。然后是「添加」按钮。
- 点了弹出系统面板。成功后直接登录，进入首页。
- 链接过期、已经用过、被新生成的链接作废：页面说明是哪种情况，提示回到 Mac 上重新生成。
- 用户在系统面板里取消：留在这个页面，可以再点。链接仍然有效，直到过期。
- 注册链接只能在公网入口上用。在本机入口打开时，提示用公网网址打开。

**5. 登录状态**

- 和现在一样长期有效，用着就自动续期。
- 本机入口的密码仍然用现有的命令行修改。

### 不做的事

- 公网入口上的密码登录，包括作为备用。
- 两步验证码（TOTP）、客户端证书。
- 本机入口上的通行密钥。
- 在网页上改密码、多用户。
- 按来源 IP 限流。公网上没有密码可猜，本机入口原有的锁定照旧。
- 退出所有其他设备的登录。需要时删掉对应的通行密钥即可。

### 验收标准

1. 公网入口的登录页只有「用通行密钥登录」，没有密码框；本机入口的登录页和现在一样。
2. 绕过页面，直接向公网入口发密码登录请求，被拒绝；同样的请求发到本机入口，能登录。
3. 在本机入口的账号页生成注册链接，手机扫码打开，添加通行密钥后直接登录。
4. 用过的、过期的、被新链接作废的注册链接，打开后分别说明原因，不能注册。
5. 在终端里用命令生成的注册链接同样能用。
6. 公网入口上退出登录后，用通行密钥能再次登录；登录后回到登录前要去的页面。
7. 账号页列出通行密钥的名字、添加时间、最近使用时间；改名后刷新页面，名字还在。
8. 删除一把通行密钥后，用它登录的那台设备下一次操作就回到登录页，再用它登录失败，提示没有能用的通行密钥。
9. 删除最后一把时，确认框里有额外的提醒。
10. 公网网址没配置时，账号页的生成按钮不能点，并写明原因。

## Tech Design

### 现状

- **登录**：`apps/server/src/auth/service.ts` 的 `AuthService` 只有密码一种。`login` 先看 `LoginThrottle`（`auth/throttle.ts`，全局一个计数），再 `verifyPassword`，成功后 `createLogin`（private）写 `logins` 一行，cookie 值只存 SHA-256。`authenticate` 查 `logins`，到期删行，超过一小时顺延（`RENEW_AFTER_MS`）。`setUser` 改密码时删掉这个用户的全部 `logins`。
- **表**：`apps/server/src/db/schema.ts` 的 `users`（`id`、`username`、`passwordHash`……）和 `logins`（`tokenHash` 主键、`userId` → `users.id` 级联删除、`createdAt`、`lastSeenAt`、`expiresAt`）。运行时外键开着（`db/client.ts` 的 `PRAGMA foreign_keys = ON`）。
- **接口**：`apps/server/src/http/app.ts`。`/api/*` 的中间件只放过 `LOGIN_PATH`（`/api/auth/login`），其余没有 cookie 就 401。`POST /api/auth/login`、`POST /api/auth/logout`、`GET /api/auth/me`。cookie 由 `setLoginCookie` 写（`COOKIE_NAME = 'vibench_session'`，`isHttps` 看 `x-forwarded-proto`）。服务在 `src/runtime.ts` 里组装（`new AuthService(db, config, now)`）。
- **一次性码的先例**：`domain/pairing.ts` 的配对码，15 分钟、只存哈希、用过记 `usedAt`。注册链接照这个写法。
- **配置**：`src/config.ts` 的 `envSchema`。`VIBENCH_PUBLIC_URL` 是子设备的地址，和本期无关。
- **命令行**：`src/cli/set-user.ts`（`pnpm user:set`），live 上是 `pnpm live user`，见 `deploy/live.ts` 的 `serverCli`：把 `configKeys()` 白名单里的 `live.env` 键作为环境变量，再 `mise exec -- node src/cli/…`。白名单是 `configKeys()` 里的正则。
- **Web**：
  - `src/pages/LoginPage.tsx`：用户名、密码、锁定倒计时，成功后 `nextPathFrom(location.search)`（`lib/auth-redirect.ts`）。
  - 路由（`app/routes.tsx`）：登录页在 `AppLayout` 外面，其余在里面。`AppLayout` 用 `useMe` 守门。`runtime.ts` 的 `loginAgain` 收到 401 就去登录页。
  - 菜单：`components/app-header.tsx` 的 `AccountMenu`，桌面是 `DropMenu`，手机是 `PhoneMenu`，两处都用 `UserRow` 画用户名，不能点。
  - 接口封装：`lib/api/client.ts` 的 `login`、`logout`、`me`。类型：`packages/http/src/common.ts` 的 `User`。
  - 确认用 Sheet，例子是 `features/devices/RemoveDevice.tsx`。分段标题用 `features/devices/device-parts.tsx` 的 `Section`。
- **Storybook**：`.storybook/fake-runtime.ts` 把 `src/app/runtime.ts` 换成 `src/storybook/runtime.ts`。假 Server 的账号部分在 `src/storybook/fake-server/projects.ts`（`login`、`logout`、`me`）。

### 方案

- 用 `@simplewebauthn/server`（14.x）和 `@simplewebauthn/browser`（14.x）做 WebAuthn 的选项和校验，只支持可发现凭据（passkey，`residentKey: 'required'`、`userVerification: 'required'`）。登录不带 `allowCredentials`，由系统列出这台设备上的通行密钥，所以登录页不需要用户名。
- Server 只看 `X-Vibench-Ingress: public` 分公网和本机（总 plan「跨期约定」）：
  - 公网入口拒绝密码登录，而且在节流之前拒绝，这样公网上的请求碰不到锁定计数。
  - 通行密钥的登录、注册只在公网入口上接受。
  - RP ID 和 origin 来自 `VIBENCH_WEB_ORIGIN`。没配置时，公网相关的功能明确报 `web_origin_missing`。
- 注册链接存在数据库里，因为终端命令和 Server 是两个进程，同一张表才能互相作废。token 放在 URL 的 fragment 里（`#` 后面），不进 Caddy 的访问日志。
- WebAuthn challenge 是无状态签名票据：32 字节随机数、用途、5 分钟到期时间、注册时的 linkId，由进程随机密钥做 HMAC-SHA256，并绑定短期 HttpOnly 预认证 cookie。匿名获取选项不占 Server 存储；只在完整验证成功后记录一次已消费，防止重放。Server 重启换密钥，旧挑战失效，用户重新获取选项。
- 登录记一个 `passkeyId`。删除通行密钥时，外键级联把它的登录一起删掉，下一次请求就是 401。

被否决的备选：
- **mTLS、TOTP**：用户和总 plan 已定。
- **自己写 WebAuthn 校验**：CBOR、COSE、证明格式的细节多，不划算。
- **注册链接放在内存里**：终端命令改不了 Server 进程的内存。
- **token 放在 query 里**：会写进 Caddy 的访问日志。
- **按 IP 限流**：PRD 不做。公网上没有可猜的东西，链接 token 有 32 字节随机数。
- **全局保存未完成 challenge 并按容量淘汰**：SEC-01 证明匿名攻击者可以挤掉合法挑战，已改为无状态签名票据加 HttpOnly cookie 绑定。cookie 随 options 响应设置，不增加 HTTP 往返。

### 数据变动

新迁移（目录名按现有格式，例如 `drizzle/20261028xxxxxx_passkeys`），按 `apps/server/AGENTS.md`「迁移」先对拷贝生成、演练：

- **`passkeys`**：
  - `id` text 主键（`newId('pk')`，`ids.ts` 的 `IdPrefix` 加 `'pk'`）；
  - `userId` → `users.id` 级联删除；
  - `credentialId` text not null unique（base64url）；
  - `publicKey` blob（`blob({ mode: 'buffer' })`，schema 里已有这种写法）；
  - `counter` integer not null；
  - `transports` text json `string[]`；
  - `deviceType` text（`singleDevice` | `multiDevice`）；
  - `backedUp` integer boolean；
  - `rpId` text not null；
  - `name` text not null；
  - `createdAt` text not null；
  - `lastUsedAt` text 可空。

  记 `rpId` 是为了以后换域名（SaaS）时，旧通行密钥不会被拿去对新 RP 校验：登录只查 `rpId` 等于当前 RP ID 的行，列表照样显示全部。
- **`passkey_links`**：`id` text 主键（`newId('pkl')`）、`tokenHash` text unique、`createdAt`、`expiresAt`、`usedAt` 可空、`revokedAt` 可空、`passkeyId` 可空（用这条链接注册出的通行密钥，便于排查）。不回填。
- **`logins`** 加 `passkeyId` text 可空，→ `passkeys.id` 级联删除。密码登录的行是 null。
  - drizzle-kit 给已有表加外键列可能生成整表重建，要读生成的 SQL，`INSERT INTO __new_logins SELECT` 列全旧列。
  - `test/migration.test.ts` 加一条：迁移前的登录都还在，`passkeyId` 为 null。
- **配置**：`envSchema` 加 `VIBENCH_WEB_ORIGIN`，可选。
  - 校验：必须是 `https:`，或者主机名是 `localhost` 的 `http:`（WebAuthn 只对这两种放行，dev 用后者）；不带用户名密码、路径（除了 `/`）、query、fragment。
  - 存成 `new URL(v).origin`。`Config` 加 `webOrigin?: string`。
  - live 的白名单和写入归 VPS 中转 spec。

### 逻辑变动

**`packages/http`**（先改，单独提交，提交说明写明原因）新增 `src/auth.ts`，`index.ts` 里 `export type *`：

- `AuthMethods { ingress: 'public' | 'local'; password: boolean; passkey: boolean; webOrigin: string | null }`
- `Passkey { id; name; createdAt; lastUsedAt: string | null }`
- `PasskeyLink { url; expiresAt }`
- `PasskeyLinkState { expiresAt }`
- `WebAuthnJSON = { [key: string]: unknown }`：注释写明是 WebAuthn 的 JSON（选项和浏览器的回应），原样转发。这个包不依赖第三方库，Web 在 `lib/passkey.ts` 一处转成浏览器库的类型。

**Server**

- `src/auth/ingress.ts`：
  - `isPublicIngress(header: string | undefined): boolean`，等于 `'public'` 才是 true。
  - `rpOf(config)`：返回 `{ rpId, origin } | undefined`，`rpId` 是 `new URL(webOrigin).hostname`。
- `src/auth/challenges.ts`：
  - `ChallengeStore`：`issue({ purpose: 'login' | 'register'; linkId? }, binding) → challenge` 无状态签发；`check(challenge, purpose, binding)` 校验签名、cookie 绑定、有效期与重放，返回 linkId/到期时间；`consume(challenge, purpose, binding)` 仅在完整 WebAuthn 验证与业务复查后同步调用，记录已使用并保证并发只成功一次。
  - 构造时传 `now`；签名密钥为每进程随机 32 字节，TTL 5 分钟。签名票据使用规范 base64url 编码，解码后核对规范编码，避免同一签名的不同编码绕过重放检查。
  - 只保存成功挑战的 SHA-256 和到期时间，最多 4096 条；校验时清理到期记录。满额不删除未到期的重放证据，已通过验证的新兑换返回 503 `passkey_busy`，等待到期释放。只有持有效凭据或有效注册链接完成真实验证才能占位，匿名申请或无效回应不能占位，不再存在 SEC-01 的匿名抢占。
  - options 设置/复用 `vibench_preauth_login` / `vibench_preauth_register`（两个用途隔离），HttpOnly、SameSite=Strict、Path=/api/auth/passkey、Max-Age=300，Secure 沿用登录 cookie 配置。challenge 包含签名元数据，cookie 只含随机浏览器绑定值，HMAC 覆盖绑定值。options 响应 no-store，拒绝不匹配的 Origin 或跨站 Sec-Fetch-Site（403 `passkey_origin_mismatch`），防止跨站请求覆盖浏览器绑定。现有同源客户端自动携带 cookie，JSON 契约不变。
- `src/auth/service.ts`：
  - `createLogin(userId, passkeyId?)` 改成公开的 `startLogin(userId, passkeyId: string | null): string`，`login` 继续用它。
  - `setUser` 照旧删除全部登录，包括通行密钥的登录（见「风险与待定」）。
- `src/auth/passkeys.ts`：`PasskeyService(db, config, now, auth, challenges)`。

  | 方法 | 做什么 |
  |---|---|
  | `loginOptions(binding)` | 没有 RP 时 `web_origin_missing`；`generateAuthenticationOptions({ rpID, userVerification: 'required' })`；生成签名 challenge |
  | `login(response, binding)` | 按 `response.id` 找 `credentialId` 且 `rpId` 等于当前值的行，找不到 401 `passkey_unknown`；`verifyAuthenticationResponse`，`expectedChallenge` 用函数 check 签名票据，完整验证成功且复查凭据仍存在、计数未变后同步 consume，`expectedOrigin`、`expectedRPID` 来自 RP；失败 401 `passkey_failed`；成功后更新 `counter`、`lastUsedAt`，`auth.startLogin(userId, id)`，返回 `{ user, token }` |
  | `createLink()` | 没有 RP 时 `web_origin_missing`；一个事务里把还没用、没过期、没作废的链接都标 `revokedAt`，插入新的一行（token 是 `randomBytes(32)` 的 base64url，只存 SHA-256，15 分钟）；返回 `{ url: \`${origin}/passkeys/new#${token}\`, expiresAt }` |
  | `linkState(token)` | 返回 `{ expiresAt }`。不存在 404 `passkey_link_invalid`；用过 410 `passkey_link_used`；作废 410 `passkey_link_revoked`；过期 410 `passkey_link_expired`。判断顺序：用过 > 作废 > 过期 |
  | `registerOptions(token, binding)` | 先过 `linkState`。`generateRegistrationOptions`：`rpName: 'Vibench'`、`rpID`、`userName` 和 `userDisplayName` 都是用户名、`userID: new TextEncoder().encode(user.id)`（30 字节）、`excludeCredentials` 是同一 `rpId` 下已有的通行密钥、`authenticatorSelection: { residentKey: 'required', userVerification: 'required' }`；生成绑定 cookie 与 `linkId` 的签名 challenge |
  | `register(token, name, response, binding)` | `name` 用 `domain/text.ts` 的 `isBlank` 判断，空的 400，最长 60 字符，原样存；`verifyRegistrationResponse`（`requireUserVerification: true`），challenge 必须是这条链接的；然后一个事务：再查一次链接，把它标为用过；`credentialId` 重复则 409 `passkey_exists`；同步 consume 成功后插入 `passkeys`，记下链接的 `passkeyId`；`startLogin`。用户在系统面板里取消时，浏览器不会调用这个接口，链接保持有效 |
  | `list()`、`rename(id, name)`、`remove(id)` | 列表按 `createdAt` 从旧到新，不带公钥。改名的校验同 `register`。删除不存在的 404；删除后外键级联删掉它的 `logins` |
- `src/http/app.ts`：
  - 中间件放过的路径从一个 `LOGIN_PATH` 改成一组：`/api/auth/login`、`/api/auth/methods`、`/api/auth/passkey/login/options`、`/api/auth/passkey/login`、`/api/auth/passkey/link`、`/api/auth/passkey/register/options`、`/api/auth/passkey/register`。
  - 新增一个 helper：不是公网入口时抛 403 `not_public_ingress`。

  | 接口 | 登录 | 只在公网 | 请求 → 响应 |
  |---|---|---|---|
  | `POST /api/auth/login` | 否 | — | 公网入口先 403 `password_not_allowed`，在 `auth.login` 之前，不计入节流；其余照旧 |
  | `GET /api/auth/methods` | 否 | 否 | → `AuthMethods`。`password` 等于 `!public`；`passkey` 等于 `public && webOrigin 已配置` |
  | `POST /api/auth/passkey/login/options` | 否 | 是 | → `WebAuthnJSON` |
  | `POST /api/auth/passkey/login` | 否 | 是 | `WebAuthnJSON` → `{ user }`，并设置 cookie |
  | `POST /api/auth/passkey/link` | 否 | 是 | `{ token }` → `PasskeyLinkState`。用 POST，token 不进日志 |
  | `POST /api/auth/passkey/register/options` | 否 | 是 | `{ token }` → `WebAuthnJSON` |
  | `POST /api/auth/passkey/register` | 否 | 是 | `{ token, name, response }` → `{ user }`，并设置 cookie |
  | `GET /api/passkeys` | 是 | 否 | → `{ passkeys: Passkey[] }` |
  | `PATCH /api/passkeys/:id` | 是 | 否 | `{ name }` → `{ passkey }` |
  | `DELETE /api/passkeys/:id` | 是 | 否 | → 204 |
  | `POST /api/passkey-links` | 是 | 否 | → `PasskeyLink`；没有 RP 时 503 `web_origin_missing` |

  请求体的 zod 定义放在 `http/schemas.ts`。WebAuthn 的回应只校验成对象（`z.record(z.string(), z.unknown())`），由库去校验内容。
- 错误的文字：

  | code | 文字 |
  |---|---|
  | `password_not_allowed` | 公网入口只能用通行密钥登录 |
  | `not_public_ingress` | 通行密钥只能在公网网址上使用 |
  | `web_origin_missing` | 还没有设置公网网址，先装好 VPS 中转 |
  | `passkey_unknown` | 这台设备上没有能用的通行密钥。在 Mac 上生成注册链接，重新添加。 |
  | `passkey_failed` | 通行密钥验证没有通过，请再试一次 |
  | `passkey_link_invalid` | 注册链接不对，回到 Mac 上重新生成 |
  | `passkey_link_used` | 这条注册链接已经用过了 |
  | `passkey_link_revoked` | 这条注册链接已经被新生成的链接取代 |
  | `passkey_link_expired` | 这条注册链接已经过期 |
  | `passkey_exists` | 这台设备已经添加过通行密钥 |

  后四种由 Web 补上"回到 Mac 上重新生成"。
- `src/runtime.ts`：组装 `ChallengeStore` 和 `PasskeyService`，放进 `HttpDeps`（新字段 `passkeys`）。
- `src/cli/passkey-link.ts`：新命令，`package.json` 的脚本 `passkey:link`。
  - 照 `set-user.ts` 的写法：`loadConfig`、`openDatabase`、`new PasskeyService(...).createLink()`。
  - 打印链接、到期时间（本地时间），以及 `uqr` 的 `renderUnicodeCompact(url)` 画出的终端二维码；最后一句写明之前没用过的链接已作废。
  - 没有 `VIBENCH_WEB_ORIGIN` 时报错退出，退出码 1。输出用英文，和 `set-user.ts` 一致。
- `deploy/live.ts`：
  - `main` 加 `passkey-link`，`serverCli` 把它映射到 `src/cli/passkey-link.ts`，帮助文字加上。
  - `deploy/test/live.test.ts` 加一条：命令被转发、环境变量带上白名单的键。
  - 是否把 `VIBENCH_WEB_ORIGIN` 放进白名单，归 VPS 中转 spec。这一期先合入时，live 上这条命令会报"没有公网网址"。

**Web**

- 依赖：`pnpm --filter @vibench/web add @simplewebauthn/browser uqr`；`pnpm --filter @vibench/server add @simplewebauthn/server uqr`。
- `lib/api/client.ts` 新增：`authMethods`、`passkeyLoginOptions`、`passkeyLogin`、`passkeyLinkState`、`passkeyRegisterOptions`、`passkeyRegister`、`listPasskeys`、`renamePasskey`、`deletePasskey`、`createPasskeyLink`。`lib/api/types.ts` 转出新类型。
- `lib/passkey.ts`（纯函数，Node 测试）：
  - `passkeyFailure(error)`：把浏览器的错误归成 `cancelled` | `already_registered` | `unsupported` | `other`。`NotAllowedError` 和 `ERROR_CEREMONY_ABORTED` 是 `cancelled`；`ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED` 是 `already_registered`；`'WebAuthn is not supported in this browser'` 是 `unsupported`。
  - `guessDeviceName(userAgent)`：iPhone、iPad、Mac、Android、Windows，其余是「这台设备」。
  - `linkTokenFrom(hash)`：从 fragment 取 token。
  - `linkProblem(error)`：把四种链接错误码换成页面上的说法。
  - 把 `WebAuthnJSON` 转成浏览器库类型的那一处也放在这里。
- `app/runtime.ts` 新增导出 `webauthn = { supported: browserSupportsWebAuthn, authenticate: (optionsJSON) => startAuthentication({ optionsJSON }), register: (optionsJSON) => startRegistration({ optionsJSON }) }`。`storybook/runtime.ts` 导出同名的假实现，结果由 world 的 `webauthn` 字段决定：`ok`、`cancel`、`already_registered`、`unsupported`、`pending`（挂起，用来看"验证中…"）。页面只通过 runtime 用它，故事里不碰真的 WebAuthn。
- `app/queries.ts`：
  - `useAuthMethods`：键 `queryKeys.authMethods`，`staleTime` 无限，进程内不变。
  - `usePasskeys`：键 `queryKeys.passkeys`。写操作后由 mutation 的结果更新缓存（AGENTS 里"缓存只经过 `sync.ts` 写入"讲的是 Issue 和会话的推送数据；passkeys 没有推送，照设备页的做法用 `queryClient.setQueryData` 或 `invalidateQueries`，实现时以 `apps/web/AGENTS.md` 现有的同类写法为准）。
- `pages/LoginPage.tsx`：先读 `useAuthMethods`。
  - 读取中：不画表单，放一个 `RowsSkeleton`。
  - 读取失败：`ApiFault`，加「再试一次」。
  - `password`：现在的表单，不变。
  - `passkey`：大按钮「用通行密钥登录」，下面是 PRD 那行小字。点了：`passkeyLoginOptions` → `webauthn.authenticate` → `passkeyLogin`，进行中按钮写"验证中…"。`cancelled` 不显示；`passkey_unknown` 显示原文；`unsupported` 写"这个浏览器不支持通行密钥"；其余用 `ApiFault`。成功后和现在一样：`setQueryData(me)`，然后 `nextPathFrom`。
  - 两种都是 false（公网入口但 Server 没配公网网址）：`FaultBox` 写"公网入口还没配置好：Server 没有设置公网网址"。
  - 可选：`passkey_unknown` 之后调用浏览器库的 unknown credential 信号，让系统从钥匙串里隐藏这把已删除的通行密钥。实现时用 context7 确认 14.x 的 API 名，不支持就跳过。
- `pages/PasskeyRegisterPage.tsx`：路由 `paths.newPasskey()` = `/passkeys/new`，和登录页一样放在 `AppLayout` 外面。
  - 先读 `useAuthMethods`。本机入口：说明"注册链接要用公网网址打开"，加一个按钮打开 `${webOrigin}/passkeys/new${location.hash}`；`webOrigin` 为 null 时只有说明。
  - 公网入口：`passkeyLinkState(token)`。
    - 出错（含 hash 里没有 token）：`linkProblem` 的说法，加一句"回到 Mac 上重新生成"。
    - 有效：标题、名字输入框（默认 `guessDeviceName(navigator.userAgent)`，空白时「添加」不能点）、「添加」。点了：`passkeyRegisterOptions` → `webauthn.register` → `passkeyRegister`。`cancelled` 留在页面；`already_registered` 说"这台设备已经有通行密钥了"，加一个去登录页的链接；成功后 `setQueryData(me)`，`navigate(paths.home(), { replace: true })`。
  - 这个页面用到的接口都不需要登录，不会触发 `loginAgain`。
- `pages/AccountPage.tsx`：路由 `paths.account()` = `/account`，在 `AppLayout` 里面。
  - `TopBar crumbs={[{ label: '账号' }]}`，和设备页一样是顶层页面。
  - 正文是一列 `Section`。这一期只有 `features/account/PasskeySection.tsx`；推送 spec 在它下面加「通知」一段，页面只负责排列各段。
- `features/account/PasskeySection.tsx`：
  - 列表：名字、添加时间、最近使用（`lib/format.ts` 的 `formatWhen`，从没用过写"还没用过"）。
  - 改名：点名字变成 `Input`，回车或失焦保存，Esc 放弃，空白时还原、不发请求；失败时恢复原名，并在行内显示 `ApiFault`。
  - 删除：照 `RemoveDevice.tsx` 用 Sheet 确认。只剩这一把时多一句 PRD 里的提醒。删除失败显示在 Sheet 里。
  - 空状态：PRD 里的那句话，加上生成按钮。
  - 生成：`createPasskeyLink`，显示二维码、链接（等宽，可选中）、复制按钮、"15 分钟内有效，只能用一次（HH:MM 前）"。过了 `expiresAt` 改成"已过期"，加「重新生成」。`useAuthMethods().data.webOrigin` 为 null 时按钮禁用，下面写"先装好 VPS 中转"。
- `components/qr-code.tsx`：用 `uqr` 的 `encode` 得到矩阵，自己画成一个 SVG（`currentColor` 的方块，四周留白，白底），不用 `dangerouslySetInnerHTML`。深色主题下仍然是白底黑块，手机才扫得出来。
- `components/app-header.tsx`：
  - `UserRow` 改成 `Link to={paths.account()}`：桌面包在 `DropdownMenuItem asChild` 里，手机是 `PhoneMenu` 的行样式，点了关闭面板（`onPick`）。
  - 右边加一个 `ChevronRight`，第二行"已登录"不变。
- `app/paths.ts` 加 `account`、`newPasskey`；`app/routes.tsx` 加两条路由。
- **Storybook**：
  - 新增 `storybook/fake-server/account.ts`：`authMethods`、`passkeyLoginOptions`、`passkeyLogin`、`passkeyLinkState`、`passkeyRegisterOptions`、`passkeyRegister`、`listPasskeys`、`renamePasskey`、`deletePasskey`、`createPasskeyLink`。
    - world 加三项：`authMethods`（默认本机入口，`webOrigin: 'https://i.vibench.dev'`）、`passkeys`、`passkeyLink`（链接的状态：`valid` | `used` | `revoked` | `expired` | `invalid`）。另有 `webauthn`。
    - 规则照 Server：删除通行密钥后 world 记下"本机的登录没了"，下一次 `me` 和其他接口 401。
  - `fake-server.ts` 合入，注释里加一行。
- **dev 里能用真实的通行密钥**：
  - `apps/web/vite.config.ts` 的 `/api` 代理加 `configure`：先删掉请求里的 `x-vibench-ingress`；环境变量 `VIBENCH_DEV_PUBLIC_HOST` 有值、且请求的 Host（去掉端口）等于它时，设成 `public`。
  - 根目录 `process-compose.yaml`：`web` 加 `VIBENCH_DEV_PUBLIC_HOST=localhost`，`server` 加 `VIBENCH_WEB_ORIGIN=http://localhost:4621`（单独提交，写明原因）。
  - 这样 `http://127.0.0.1:4621` 和 `https://vibench.localhost:1355` 仍是本机入口（密码），`http://localhost:4621` 演公网入口（通行密钥，RP ID `localhost`）。
  - 选 `localhost` 的原因：WebAuthn 只对 `localhost` 放行 http，`vibench.localhost` 能不能当 RP ID 没有把握。

### 实施步骤

- [x] 1. `packages/http/src/auth.ts` 和 `index.ts`，单独提交。
- [x] 2. Server 测试先行：新增 `test/passkeys.test.ts`、`test/ingress.test.ts`，以及 `test/support/soft-authenticator.ts`（软件认证器，见「测试与验证」）。这时测试是红的。
- [x] 3. 配置 `VIBENCH_WEB_ORIGIN`、`auth/ingress.ts`、公网拒绝密码、`GET /api/auth/methods`。
- [x] 4. 表、迁移（对拷贝生成，演练 dev 库的拷贝）、`IdPrefix`、迁移测试。
- [x] 5. `ChallengeStore`、`PasskeyService`、接口、`runtime.ts` 组装，直到步骤 2 的测试变绿。
- [x] 6. `cli/passkey-link.ts`、`passkey:link` 脚本、`deploy/live.ts` 的 `passkey-link` 和它的测试。
- [x] 7. Web：依赖、接口封装、`lib/passkey.ts` 及其测试、runtime 的 `webauthn` 和故事里的假实现、假 Server 的 `account.ts`。
- [x] 8. 登录页的几种状态和故事。
- [x] 9. 注册页和故事。
- [x] 10. 账号页、`PasskeySection`、`QrCode`、菜单里的用户名改成链接，以及故事（含 `AccountMenu` 现有故事的断言）。
- [x] 11. Vite 代理的头、`process-compose.yaml` 的两个变量（单独提交）。
- [x] 12. 文档：
  - `kb/docs/server-api.md`「登录」重写，错误码表加新的码；
  - `kb/docs/storybook.md` 的假 Server 一节；
  - `apps/server/AGENTS.md` 里 `src/auth/`、`src/cli/` 两行；
  - `apps/web/AGENTS.md`：账号页、注册页、runtime 的 `webauthn`、菜单的用户名一行；
  - `kb/docs/deployment.md`：`pnpm live passkey-link`，公网入口只认通行密钥。
- [x] 13. dev 实机验收（Chrome 虚拟认证器），截图归档到 `tmp/2026-10-28-passkey-login/`。iPhone 真机的验收在总 plan 的整体验收里做。

### 测试与验证

**Server 行为测试**，`test/passkeys.test.ts`，用 `startTestServer({ webOrigin: 'https://i.vibench.dev' })`：

- harness 的客户端加一个选项，每个请求带 `X-Vibench-Ingress: public`。
- 软件认证器 `test/support/soft-authenticator.ts`：用 `node:crypto` 生成 P-256 密钥；用 `@simplewebauthn/server/helpers` 的 `isoCBOR`、`isoBase64URL`、`cose` 拼出 `fmt: 'none'` 的 attestationObject、authenticatorData（flags 是 UP、UV、BE、BS，计数为 0）和 clientDataJSON；断言签名用 DER（`node:crypto` 的默认）。可以伪造 origin、challenge，用来测失败的情况。

| PRD 验收 | 测试 |
|---|---|
| 1 | `methods`：带头时是 `{ingress:'public', password:false, passkey:true}`；不带头时是 `{ingress:'local', password:true, passkey:false}`；带头但没配 webOrigin 时 `passkey:false` |
| 2 | 带头的密码登录（密码正确）得到 403 `password_not_allowed`，没有 cookie；连发 10 次之后，不带头的密码登录仍然成功（没碰到节流）；不带头的照常 |
| 3 | 登录后 `POST /api/passkey-links` 得到 url 和 expiresAt；带头走 link → register/options → register，得到 cookie 和 `me` |
| 4 | 用过的、过期的（推进 `now` 16 分钟）、被新链接作废的、不存在的 token，四个接口（link、options、register）分别得到 410 或 404 和对应的码；拿错 challenge 时 register 失败，链接仍然有效；两次 register 并发时只有一次成功 |
| 5 | CLI：在临时库上运行 `passkey-link.ts`（`spawnSync node`，带 env），输出里有 `https://i.vibench.dev/passkeys/new#`，库里有一条链接，之前的被作废；没有 webOrigin 时退出码 1 |
| 6 | 退出后，login/options → login 得到 cookie；`counter`、`lastUsedAt` 更新；不带头的 login/options 是 403 `not_public_ingress` |
| 7 | list 不含公钥，按时间排序；rename 后再 list 名字变了；空白名字 400 |
| 8 | 用 A 登录，再用另一个登录删掉 A，A 登录的 cookie 访问 `/api/auth/me` 得到 401；再用 A 登录得到 401 `passkey_unknown` |
| 10 | 没配 webOrigin 时 `POST /api/passkey-links` 是 503 `web_origin_missing` |

另有几条：
- origin 不对、RP ID 不对、UV 位没置，校验失败（401 `passkey_failed`）；
- challenge 过了 5 分钟失效；
- SEC-01 回归：128 次匿名登录 options 请求后，受害者已有的注册和登录挑战照常成功；无效签名不消费挑战，零计数签名并发兑换只成功一次；
- cookie 缺失/替换、票据篡改、非规范编码和重放均拒绝；匿名签发超过防重放缓存上限不占位，只有成功消费受上限约束，到期后可回收；
- `VIBENCH_WEB_ORIGIN` 的配置校验：http 非 localhost、带路径的值都拒绝。

**Web**：

- `lib/passkey.ts` 在 `test/` 下的 Node 测试：错误分类、设备名、fragment。
- 故事，`parameters.url` 用 `paths`：

| 故事 | 断言（对应 PRD） |
|---|---|
| 登录页 · 本机入口 | 有用户名和密码（1） |
| 登录页 · 公网入口 | 只有按钮和小字，没有密码框（1） |
| 登录页 · 通行密钥成功 | 跳到 `?next=` 的页面（6） |
| 登录页 · 取消 | 回到按钮，没有错误 |
| 登录页 · 已删除的通行密钥 | 显示 `passkey_unknown` 的原文（8） |
| 登录页 · 读不到方式 | `ApiFault` 和再试 |
| 登录页 · 公网但没配网址 | 说明 |
| 注册页 · 有效 | 默认名字；清空后不能点；成功后到首页（3） |
| 注册页 · 用过 / 作废 / 过期 / 不对 | 各自的说法（4） |
| 注册页 · 本机入口 | 提示用公网网址，带按钮 |
| 注册页 · 取消 | 留在页面，可以再点 |
| 注册页 · 已经有了 | 说法和去登录的链接 |
| 账号页 · 列表 | 名字、时间、还没用过（7） |
| 账号页 · 改名 | 回车保存、Esc 放弃、空白还原（7） |
| 账号页 · 删除 | Sheet 确认后行消失；最后一把有额外的提醒（9） |
| 账号页 · 空 | 空状态的话和按钮 |
| 账号页 · 生成链接 | 二维码（`role="img"`、有 aria-label）、链接、15 分钟；到期后显示已过期（用假时钟） |
| 账号页 · 没有公网网址 | 按钮禁用和原因（10） |
| 账号页 · 手机 | 布局；菜单的用户名进入账号页 |

**dev 实机**（步骤 13）：
- 在 `tmp/2026-10-28-passkey-login/` 写一个 Playwright 脚本，用 CDP 的 `WebAuthn.enable` 和 `WebAuthn.addVirtualAuthenticator`（ctap2，internal，可发现凭据，UV）。
- 流程：在 `http://127.0.0.1:4621` 用密码登录 → 账号页生成链接 → 在 `http://localhost:4621/passkeys/new#…` 注册 → 退出 → 用通行密钥登录 → 删除通行密钥 → 那个页面回到登录页。
- 每一步截图。
- 对公网用 curl 带上头，发密码登录，确认是 403。

### 风险与待定

- **SEC-01（已修复）**：原 64 项全局 Map 能被匿名 options 请求挤占，导致合法注册/登录失败；改为绑定预认证 cookie 的签名挑战，未完成挑战不占存储，已完成挑战的防重放记录有界且不会提前淘汰。

- **主屏幕 App 里的通行密钥**：iOS 上从主屏幕打开的网页能不能用通行密钥，我们认为能（iOS 16 起），没有实测。推送 spec 的真机验收时一并看。
- **`@simplewebauthn/server/helpers`**：已确认：安装的 14.0.3 导出 `isoCBOR`、`isoBase64URL` 和 `cose`；软件认证器使用它们的 CBOR / COSE 能力生成数据，经真实注册与登录校验通过，无需额外 CBOR 依赖。
- **`uqr` 的 API**：已确认，安装的 0.1.3 合用，不换 `qrcode`。`renderUnicodeCompact(url)` 由 T1 的 CLI 实际输出确认；`encode(text, options)` 返回 `{ version, size, maskPattern, data: boolean[][], types }`，`data` 是 `size × size` 的矩阵，`true` 为黑块，`size` 已含 `border`（默认 1 格）。Web 用 `encode(url, { ecc: 'M', border: 0 })`，自己在四周留 4 格白边画成一个 SVG path（`components/qr-code.tsx`）；78 个字符的注册链接（`https://i.vibench.dev/passkeys/new#` 加 43 个字符的 token）是 version 5、37×37。
- **换域名**：RP ID 固定为 `i.vibench.dev` 的主机名，以后换域名，旧的通行密钥都要重新注册。`rpId` 列为此保留，登录只认当前的 RP ID。
- **改密码会退出全部登录**：`setUser` 现在的行为是删掉全部登录，这样改密码也会让手机退出。这是有意保留的"重置一切"，用户已确认（协调 brief 决定 2）；测试覆盖密码和通行密钥登录同时失效。
- **头的信任边界**：Server 只监听 127.0.0.1，能带这个头的只有本机上的进程和 Caddy。Caddy 必须在 10443 上删掉这个头、在公网监听上覆盖它，由 VPS 中转 spec 负责，它的验收标准 4 守着这一点。这一期先合入时没有公网路径，不受影响。
- **iCloud 的计数**：钥匙串的通行密钥计数一直是 0，库会接受，测试里的软件认证器也用 0。
- **dev 的入口改动**：dev 组里 `http://localhost:4621` 从此是演公网入口的地址，只能用通行密钥登录。agent 的走查照 AGENTS 用 `127.0.0.1:4621`，不受影响。
