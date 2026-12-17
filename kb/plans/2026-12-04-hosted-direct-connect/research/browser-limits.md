---
created: 2026-12-04
tags:
  - hosted
  - direct-connect
  - browser
  - research
---

# Hosted PWA -> direct WebSocket (loopback / Tailscale): browser behaviour as of 2026-12-04

Scope: a public HTTPS origin (e.g. `https://app.example.dev`, installed PWA) opening a WebSocket to
(1) `ws://127.0.0.1:<port>` / `ws://localhost:<port>`, (2) `ws://100.x.y.z:<port>`, (3) `wss://<machine>.<tailnet>.ts.net`.
Only "does the browser let the connection open" matters (payload is Noise-encrypted, key pinned).

Legend: ALLOWED = opens with no user step; PROMPT = opens only after the user grants a browser permission; BLOCKED = never opens.
Confidence tags: [confirmed] primary source read; [inferred] derived from source code / spec, not observed on a device; [unconfirmed] could not verify.

## 1. Summary matrix (public HTTPS page -> target)

| Target | Chrome / Edge desktop >= 147 | Chrome 142-146 | Firefox desktop >= 154 | Firefox 153 and older (>= 84) | Safari macOS 26/27 (incl. Add to Dock) | Safari iOS 26/27 (incl. home-screen app), and Chrome/Firefox on iOS (WebKit) |
|---|---|---|---|---|---|---|
| `ws://127.0.0.1:port` | PROMPT (`loopback-network`) | ALLOWED (WS not gated yet) | PROMPT (device apps and services) [WS gating: see caveat 3] | ALLOWED (>=55 for 127.0.0.1) | BLOCKED (mixed content) | BLOCKED (mixed content) |
| `ws://localhost:port` | PROMPT (`loopback-network`) | ALLOWED | PROMPT | ALLOWED (>=84) | BLOCKED | BLOCKED |
| `ws://100.x.y.z:port` | PROMPT (`local-network`) [inferred from Chromium source] | BLOCKED (mixed content; WS exemption only exists when WS LNA is on) [inferred] | BLOCKED as mixed content, [unconfirmed] whether Firefox's LNA relaxes it for CGNAT literals | BLOCKED | BLOCKED | BLOCKED |
| `wss://atlas.tailnet.ts.net` | PROMPT (`local-network`, because it resolves to 100.64/10) | ALLOWED | PROMPT (local network device) | ALLOWED | ALLOWED (Safari has no LNA) | ALLOWED, with the Private Relay / DNS caveat in section 6 |

Key takeaways:
- Safari/WebKit (macOS and every iOS browser) cannot open `ws://127.0.0.1` or `ws://localhost` from an HTTPS page, and cannot open `ws://100.x`. The only Safari-compatible direct path is `wss://` with a real certificate (the ts.net name).
- `wss://<machine>.<tailnet>.ts.net` is the only path that works in all four engines. Chrome and Firefox add a one-time permission prompt; Safari adds none.
- On the same Mac, the loopback path is a Chrome/Firefox-only bonus. For Safari on the same Mac, use the ts.net name too (Tailscale must be running on that Mac; a machine reaching its own MagicDNS name should resolve to its own 100.x address [inferred, test it]).
- No server-side header is needed for the Chrome/Firefox WebSocket prompt flow (no preflight). See 3.4.

## 2. Q1 - Mixed content for `ws://127.0.0.1` / `ws://localhost` from an https page

| Browser | Result | Since | Source |
|---|---|---|---|
| Chrome / Edge | Allowed (loopback is "potentially trustworthy", not mixed content) | Chrome 79 for both `127.0.0.1` and `localhost` per MDN BCD (127.0.0.1 treated as trustworthy earlier in practice) | MDN BCD, below |
| Firefox | Allowed | `127.0.0.1`: Firefox 55 (Bugzilla 1370861); `localhost` / `*.localhost`: Firefox 84 | MDN BCD; WebKit bug 173161 text |
| Safari macOS | BLOCKED. WebKit does not apply the "loopback is trustworthy" rule to mixed content | no version has shipped it | WebKit bug 171934 |
| Safari iOS (and home-screen web apps, Chrome/Firefox iOS) | BLOCKED, same WebKit | none | same |

Evidence for the key uncertainty (WebKit):
- MDN Mixed content compat table: "Allow mixed content from localhost addresses": Chrome 79, Firefox 84, Safari "No support", Safari on iOS "No support". "Allow mixed content from loopback address (127.0.0.1)": Chrome 79, Firefox 55, Safari "No support", Safari iOS "No support". https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Mixed_content [confirmed]
- WebKit bug 171934 "Don't treat loopback addresses (127.0.0.0/8, ::1/128, localhost, .localhost) as mixed content" is still status NEW. Last comment is #119 dated 2026-08-19. Comments in 2026 (Mar 15, Mar 25) say Safari still blocks it, and WebKit's John Wilander (Jun 2025) states Apple opposed allowing it and prefers latch-mode / picker designs, "prompting users is our last resort". https://bugs.webkit.org/show_bug.cgi?id=171934 [confirmed]
- WebKit bug 173161 ("Webkit rejects requests to localhost from https:// pages", explicitly mentions `ws://127.0.0.1`) was closed as duplicate of 171934. https://bugs.webkit.org/show_bug.cgi?id=173161 [confirmed]
- Safari 27.0 release notes / WebKit blog only added `Secure` cookies on loopback hosts, nothing on mixed content. Safari 27.1, 27.2, 27.3 beta notes: no loopback / mixed-content / LNA entry (grepped). https://webkit.org/blog/18325/webkit-features-for-safari-27-0/ , https://developer.apple.com/documentation/safari-release-notes/safari-27-release-notes (also 27_1, 27_2, 27_3) [confirmed for the notes read; a later beta could differ]
- Third-party corroboration for WebSockets specifically: Oasis Security's OpenClaw paper says "Safari does not implement the loopback mixed-content exception that Chrome and Firefox do. A public HTTPS page attempting ws://127.0.0.1 will be blocked." https://pages.oasis.security/rs/106-PZV-596/images/openclaw-vulnerability.pdf [secondary]
- Home-screen web apps on iOS and "Add to Dock" apps on macOS run the same WebKit networking stack, so no exemption there [inferred; no doc says otherwise].
- WebKit standards position #163 (Local Network Access / PNA) is "support" (2023), but #520 (the permission-based LNA) has no position yet. https://webkit.org/standards-positions/ [confirmed]
- WebKit is building LNA behind a flag that is off by default: PR 70639 (Jul 31 2026, not merged) says enforcement is "Gated on the LocalNetworkAccessEnabled feature flag, which is off by default" and PR 70064 says "no native prompt exists yet ... Prompt is treated as Denied for now". PR 71581 (merged 2026-08-27) classifies `100.64.0.0/10` as local. PR 55516 (merged Dec 2025): "this feature (IPAddressSpace) shouldn't be enabled anywhere" (that is the Safari 26.4 `targetAddressSpace` regression note). So expect a future Safari LNA, but nothing shipped. https://github.com/WebKit/WebKit/pull/70639 , /70064 , /71581 , /55516 [confirmed as of Aug 2026; no later data found]

## 3. Q2 - `ws://100.x.y.z:port` (plain ws, non-loopback) from https

- Safari / all iOS browsers: BLOCKED as mixed content. WebKit blocks `ws://` from secure pages and has no LNA exemption (see above). [confirmed by absence of any shipped exception; WebKit mixed-content rule is long-standing]
- Chrome < 142: BLOCKED as mixed content (no exemption for private addresses).
- Chrome 142-146: still BLOCKED for WebSockets [inferred]. The exemption for local IP literals was added with LNA, but for WebSockets it only applies when both `kLocalNetworkAccessChecks` and `kLocalNetworkAccessChecksWebSockets` are enabled, and the latter was enabled by default in M147.
- Chrome >= 147: EXEMPT from mixed content, then gated by the LNA permission (`local-network`). Evidence from Chromium source (`third_party/blink/renderer/core/loader/mixed_content_checker.cc`, `IsWebSocketLNAAllowed()`: allowed if the URL's address space, computed by `network::GetAddressSpaceFromUrl`, is kLocal or kLoopback) and `services/network/public/cpp/ip_address_space_util.cc` (table entry `Carrier Grade NAT (RFC 6598): 100.64.0.0/10 -> kLocal`; IP literals and `.local` are classified from the URL alone, before DNS). Read from the `main` branch on 2026-12-04, not the exact M147 tag. [inferred, not tested on a real tailnet]
  - Spec side: LNA spec section 3.2 exempts requests whose "target IP address space is local" from mixed content, and section 3.3 notes WebSockets have no `targetAddressSpace` option so only the IP-literal/`.local` route exists. https://wicg.github.io/local-network-access/#integration-with-websockets
  - Chrome's own guidance lists the exempt forms: ".local domains and private IP literals" and warns a public hostname that resolves to a local IP is NOT exempt. https://docs.google.com/document/d/1QQkqehw8umtAgz5z0um7THx-aoU251p705FbIQjDuGs (LNA adoption guide, last updated 2026-05-18)
  - Chrome 154 added an options bag to the WebSocket constructor and `targetAddressSpace: "local"` (ChromeStatus 5080055102439424 and 4779920606756864, both desktop 154), which lets `ws://machine.example` (public name resolving to 100.x) skip mixed content. Chrome's own "Modern Web Guidance" page still says the constructor does not accept an options object, which conflicts; it is probably older than 154. [unconfirmed which is right on a given 154+ build]
- Firefox: `ws://100.x` is mixed content and blocked. MDN says the LNA permissions "additionally relax mixed content blocking" for private IP literals and `.local`, but MDN/openPWA record no `targetAddressSpace` support in Firefox and I found no statement that Firefox's WebSocket gating (154) also relaxes mixed content for CGNAT literals. [unconfirmed]
- Exception summary: only Chrome >= 147 (and Edge equivalents) with the user granting `local-network`. Everything else: use `wss://`.

## 4. Q3 - Chrome Local Network Access (LNA), shipped status late 2026

Timeline (all desktop unless noted):
- Chrome 138: opt-in flag `chrome://flags/#local-network-access-check`. WebSocket/WebTransport/WebRTC not gated yet (crbug 421156866 for WS).
- Chrome 142 (2025-10-28): permission prompt on by default for fetch, subresources, subframe navigations. https://developer.chrome.com/blog/local-network-access , https://chromestatus.com/feature/5152728072060928
- Chrome 145: single `local-network-access` permission split into `local-network` and `loopback-network` (old name kept as alias).
- Chrome 146: new enterprise policies (`LocalNetworkAccessIpAddressSpaceOverrides`, `...PermissionsPolicyDefaultEnabled`, per-space allow/block lists).
- Chrome 147: LNA extended to WebSocket and WebTransport. ChromeStatus: "Chrome 147 expands Local Network Access restrictions to include WebSocket and WebTransport connections" (feature 5197681148428288, desktop 147, android 147); commit "[M147] [LNA] Enable LNA checks for webtransport and websockets by default" in crbug 421156866; adoption guide "Starting in Chrome 147, LNA restrictions will apply to: WebSockets, WebTransport". [confirmed]
- Chrome 154: `targetAddressSpace` for WebSocket constructor.
- Temporary opt-out policy `LocalNetworkAccessRestrictionsTemporaryOptOut` is removed in Chrome 156 per ChromeStatus (the adoption guide says "after M152"; sources disagree). Not available to end users anyway.
- Chrome on this machine tested for CSP below was HeadlessChrome 158, i.e. current stable family. Chrome WebView on Android is not covered; Android Chrome follows desktop 147.

### 4.1 Does a public https origin -> loopback prompt?
Yes. Public -> loopback needs `loopback-network`; public -> local needs `local-network`. Prompt text (English): "<origin> wants to access other apps and services on this device" (loopback) and "... access other devices on your local network" (local). https://openpwa.net/reference/capabilities/local-network-access/ (quotes Chromium `permissions_strings.grdp`), https://github.com/WICG/local-network-access/issues/17. The two are separate grants: connecting to `127.0.0.1` and to the ts.net name on the same Mac prompts twice (once each) [inferred from the spec's per-space permissions].
When the prompt fires: after the TCP connection is established, before the handshake completes. Chrome's guide: "The LNA permission prompt will not trigger if a connection is not established to the remote endpoint." For WebSockets the check is in `WebSocketEventHandler::OnURLRequestConnected` (crbug 421156866). So a closed port gives a plain connection failure with no prompt.

### 4.2 Does 100.64.0.0/10 count as "local network"?
Yes, it is in the `local` bucket, not public. Spec table: `100.64.0.0/10 Carrier-Grade NAT RFC 6598 -> local` (https://wicg.github.io/local-network-access/#non-public-ip-address-blocks); Chromium `ip_address_space_util.cc` has the same entry. Real-world proof: ZScaler/Twingate/Jamf Trust route private apps via 100.64/10 and broke under LNA; Google even ships `LocalNetworkAccessIpAddressSpaceOverrides` and says it "can be used to change the 100.64.0.0/10 block to be in the public IP address space". https://steeleobrienconsulting.com/blog/chrome-local-network-access/ , Chromium issue 457793933 "Unwanted CORS block on 100.64.X.X address". Tailscale's IPv6 range `fd7a:115c:a1e0::/48` falls in `fc00::/7`, also local [inferred from spec table].
So: `wss://atlas.tailnet.ts.net` (resolves to 100.x via MagicDNS) is a local-network request even though the URL is not an IP literal; it needs `local-network`. No mixed-content issue because it is wss.

### 4.3 Remembering the permission, PWAs
- It is a normal Chrome site permission, listed in Site settings as "Local network" / "Loopback network" with Ask / Allow / Block, readable with `navigator.permissions.query({name: 'loopback-network'})` and `'local-network'` (Chrome 145+; the permission change event works). Do not query the legacy `local-network-access` name: Chrome's guide says it crashes the renderer in older versions. https://developer.chrome.com/docs/modern-web-guidance/guides/security/local-network-access
- Persistence: vendor admin docs describe "approval required only once per device" (Beyond Identity, https://support.beyondidentity.com/hc/en-us/articles/34457691192215-Managing-the-Chrome-v142Local-Network-Access-Prompt); the spec says "A user agent may persist this decision". The exact scope (per origin, persisted across restarts, any one-time "allow this time" option) I could not find in an official Chrome doc. [unconfirmed beyond "per top-level origin, persisted when Allow is chosen"]. The permission is tied to the top-level document's origin (iframes need `allow="local-network; loopback-network"` or a `Permissions-Policy`).
- Installed desktop PWA: same profile, same origin, so it should share the grant and show the prompt in the app window [inferred; no official statement found]. Note the Permissions-Policy default allowlist is `self`, so a `Permissions-Policy` header on the app must not disable `local-network` / `loopback-network`.
- Workers: a dedicated worker prompts in the owning window; Service Worker / SharedWorker cannot prompt and only work if the origin already has the grant. Keep the WebSocket in the page (or a dedicated worker), not in a service worker. (Chrome adoption guide.)
- Recommended UX (Chrome guide): query the permission first; if `prompt`, explain and connect from a click, not on page load; if `denied`, show remediation. A denied or unreachable WebSocket gives the same opaque `error` + close 1006, so use the permissions query to tell them apart.

### 4.4 Server-side requirements (preflight?)
None for the permission model. LNA replaced Private Network Access; there is no `Access-Control-Request-Private-Network` / `Access-Control-Allow-Private-Network` preflight to answer. Chrome's guide: "DO NOT rely on deprecated Private Network Access (PNA) preflight headers... Existing servers... that already return Access-Control-Allow-Private-Network: true can keep doing so harmlessly". WebSockets have no CORS anyway; the server should validate the `Origin` header itself. [confirmed: Chrome Modern Web Guidance page; Chromium crbug 421156866 shows the check is a permission check at connect time, no preflight]
Warning: the page "chrome-platform-showcase.com/v147/local-network-access-restrictions-for-websockets/" claims a WebSocket preflight with `Access-Control-Allow-Private-Network: true`, and the v142 pages claim "preflight ... OPTIONS" and a "Chrome 133/141 warning-only" timeline. That site (a third-party showcase, apparently auto-generated) contradicts ChromeStatus, the Chrome guide and the Chromium bug, and its two pages contradict each other. Ignore it.
Related: if the user dismisses/denies, no retry prompt until they reset it in site settings.

## 5. Q4 - Safari / WebKit equivalents; iOS Local Network privacy

- Safari/WebKit: no PNA, no LNA permission, no prompt as of Safari 27.2 / 27.3 beta (see section 2; WebKit PRs show LNA in development behind a default-off flag, "Prompt is treated as Denied for now"). Practical effect: Safari neither prompts nor blocks based on address space, only mixed content blocks `ws://`. https://openpwa.net/reference/capabilities/local-network-access/ marks LNA "Not supported in Safari (macOS), Safari (iOS)".
- iOS "Local Network" privacy permission (Settings > Privacy > Local Network): Apple TN3179 says "Traffic originating from WKWebView, SFSafariViewController, and Safari doesn't require local network access." and that a "local network" is a broadcast-capable interface "such as Wi-Fi and Ethernet, but not cellular (WWAN) or VPN". So neither Safari nor a home-screen web app (a WebKit web view; [inferred], TN3179 does not name home-screen apps) triggers it, and Tailscale's utun interface is a VPN interface, so 100.x traffic is not "local network" in Apple's sense either. https://developer.apple.com/documentation/technotes/tn3179-understanding-local-network-privacy [confirmed for Safari/WKWebView; [inferred] for home-screen apps]
- On macOS, Chrome and Firefox are ordinary apps, so macOS Local Network privacy can apply to them for real LAN addresses (not for loopback or the VPN interface per TN3179). Not relevant to loopback or Tailscale paths.
- Chrome/Firefox/Edge on iOS are WebKit under the hood, so they behave like Safari for all rows above [inferred from Apple's engine requirement; Apple is allowing alternative engines only in some regions, I did not verify any shipped Gecko/Blink iOS browser].

## 6. Firefox status (not asked in detail, but it is a target)

- Firefox 144: LNA permissions added behind ETP strict / preferences (policy-templates issue 1259); Firefox 153 (2026-07-21): "Local Network Access restrictions are now enabled by default for all users" (desktop). https://www.firefox.com/en-US/firefox/153.0/releasenotes/ , https://support.mozilla.org/en-US/kb/control-personal-device-local-network-permissions-firefox [confirmed]
- Firefox 154 (Aug 2026): "now extend to WebSocket connections. Websites that try to open a WebSocket to a device on the local network will now ask for permission first." https://www.firefox.com/en-US/firefox/154.0/releasenotes/ [confirmed]. The release note says "local network"; Mozilla's support page distinguishes "device apps and services" (loopback) from "local network devices", so loopback WebSockets are presumably also gated, though I could not confirm that for WebSockets specifically. [unconfirmed]
- Prompt options: allow / block for that visit, or tick "Don't ask again for this site" to remember (Mozilla support page). Prefs: `network.lna.enabled`, `network.lna.blocking`, `network.lna.block_trackers`, `network.lna.skip-domains`.
- Firefox for Android/iOS: Mozilla says protections apply to "Firefox Desktop users"; Android status [unconfirmed]; iOS = WebKit.

## 7. Q5 - CSP

Spec (CSP3, https://www.w3.org/TR/CSP3/#match-url-to-source-expression and section 6.7.2.x):
- Scheme matching is asymmetric and upgrade-friendly: `ws:` matches ws, wss, http, https URLs; `wss:` matches wss and https; `http:` matches http and https; `https:` matches only https (NOT wss/ws). So `connect-src https://app.example.dev` does NOT allow `wss://app.example.dev`. Use `wss://...` explicitly (or `ws://` which covers both).
- `'self'`: matches same-origin, plus same host with `wss` (or `https`) on the default port or the same port as the document, and (for http origins) `ws`. So with an https page `'self'` covers `wss://app.example.dev` only, never loopback, 100.x or ts.net.
- Wildcards: `*.ts.net` matches any host that ends with `.ts.net` (any depth), so `wss://*.ts.net` matches `wss://atlas.tail1234.ts.net` (note: a bare `ts.net` does not match; it only matches subdomains). Port `*` is valid (`port-part = 1*DIGIT / "*"`). A source with an explicit scheme and no port matches only the default port for that scheme (443 for wss), so non-default ports need `:port` or `:*`.
- IP literals: the CSP3 text says IP literals are matched textually and "a future version of this specification may allow literal IPv6 and IPv4 addresses" (the algorithm text I read still begins with "if host is not a domain, return Does Not Match", which reads as if IP literals never match). Browsers do match them in practice (tested below).

Empirical check (Chrome 158 headless, page served from `http://localhost:8765` with a CSP header; only CSP matching was observed, via `securitypolicyviolation`; run 2026-12-04):
- `connect-src ws://127.0.0.1:* ws://localhost:* wss://*.ts.net ws://100.64.1.2:*` -> NO CSP violation for `ws://127.0.0.1:9`, `ws://localhost:9`, `ws://100.64.1.2:9`, `wss://atlas.tail1234.ts.net/x`, and also `wss://127.0.0.1:1/` (scheme `ws` source covers wss).
- `connect-src 'self'` -> CSP violation for all five.
Not tested: Safari/WebKit and Firefox CSP matching of IP-literal sources with `:*` [unconfirmed; low risk but test before shipping]. Also CSP does not accept bracketed IPv6 literals as host-source per the grammar I read; use `127.0.0.1`, not `[::1]` [unconfirmed in practice].
Reminder: CSP `connect-src` is only a gate; it never relaxes mixed-content or LNA.

Suggested additions for the two wanted paths: `connect-src 'self' ws://127.0.0.1:* wss://*.ts.net`. Note `ws://127.0.0.1:*` already covers `wss://127.0.0.1` too, and `wss://*.ts.net` has no port, so it only matches port 443; add `wss://*.ts.net:*` if `tailscale serve` runs on another HTTPS port (for example 8443). A CIDR such as `100.64.0.0/10` cannot be written in CSP and there is no IP-octet wildcard, so allowing arbitrary `100.x.y.z` literals means either listing exact IPs or loosening to the whole `ws:` scheme (weakens the policy). That is another reason to drop plain `ws://100.x` (it only works in Chrome >= 147 anyway).

## 8. Q6 - other blockers and degraders

1. `localhost` vs `127.0.0.1`: Chrome and Firefox treat both as trustworthy for mixed content (Chrome 79 / Firefox 84 for `localhost`); Chromium classifies `localhost` and `*.localhost` as loopback by name without DNS (`GetAddressSpaceFromUrl` maps `DomainIs("localhost")` to 127.0.0.1's space). Prefer the literal `127.0.0.1`: no resolver step, matches CSP literal, and avoids `localhost` resolving to `::1` first when the server only listens on IPv4 (browsers fall back, but it adds latency/ambiguity) [inferred]. In Safari both are blocked anyway.
2. iCloud Private Relay / "Limit IP Address Tracking" (iOS Safari and WebKit apps): Private Relay sends Safari traffic and DNS through Apple's relay, bypassing Tailscale MagicDNS, so `*.ts.net` names can fail to resolve or reach the node. Reports: tailscale/tailscale issue 21677 (open, Oct 2026: private MagicDNS HTTPS intermittently unreachable in Safari with Private Relay or Limit IP Address Tracking on; works when disabled) and hermes-agent issue 147887 (Nov 2026: Safari fails when the node also runs Funnel because public DNS wins). Both are anecdotal reports of Safari top-level page loads; whether WebSockets from a home-screen app behave identically is [unconfirmed]. A raw 100.x IP avoids DNS but is blocked as mixed content in Safari, so for iOS the fallback is "turn Private Relay off for that network" or keep the relay path.
3. iOS suspends the app: a WebSocket in a Safari tab or home-screen app is frozen/closed when the app is backgrounded or the screen locks (graphql-ws discussion 290; real-time-websocket.com note). Treat every WebSocket as droppable: reconnect on `visibilitychange` / `pageshow`, resume with the Noise session cursor. Related: WebKit standards position #648 (unblock bfcache for pages with active WebSockets by disconnecting on entry) shows WebKit may close sockets when entering bfcache. [secondary sources, behaviour known but not version-pinned]
4. Chrome WebSocket denial is silent: `onerror` then `onclose` code 1006, no reason. DevTools shows `ERR_LOCAL_NETWORK_PERMISSION_MISSING` (-36). Do not auto-retry in a tight loop; each page load before the user decides may re-trigger the prompt.
5. Don't trigger the prompt on page load. Chrome's own guide says gate on a user gesture, and WebKit/Chrome privacy teams dislike port probing. The guide notes a `fetch("http://localhost")` (Chrome 144+) can pre-trigger the loopback prompt without an actual app listening, and `fetch("https://10.0.0.1")` for local. Caveat: the prompt only fires once a connection is actually made, so use a real listening endpoint where possible.
6. Tailscale side: `tailscale serve --https=443 http://127.0.0.1:<port>` proxies WebSockets (HTTP reverse proxy; used widely) and issues a publicly trusted cert for `<machine>.<tailnet>.ts.net`. https://tailscale.com/docs/features/tailscale-serve . Known issue: tailscale/tailscale#18827 (open, Feb 2026) reports WebSocket drops with code 1001 every 10-40 s on WSL2 with 1.94.x; one machine only, not reproduced elsewhere [anecdotal]. Use app-level ping/keepalive anyway. The ts.net name only resolves when the client uses Tailscale DNS (MagicDNS on); `tailscale cert` needs HTTPS enabled for the tailnet.
7. `ws://100.x` additionally needs the server to listen on the tailscale interface, and the Tailscale 100.64/10 range collides with other CGNAT users (ZTNA clients, carrier NAT); LNA treats all of it as local, so a user whose corporate ZTNA also uses 100.64/10 gets the same prompt for unrelated sites.
8. Chrome enterprise policies (`LocalNetworkAccessBlockedForUrls`, `LoopbackNetworkBlockedForUrls`) can pre-deny the permission on managed machines; surface "blocked by policy" in UI if `permissions.query` returns `denied` without the user ever being asked.
9. Mixed content and the page's top-level context: LNA prompt is only available in secure contexts, so the PWA must stay on https (it is). In Permissions-Policy, do not set `local-network=()` or `loopback-network=()`.
10. Spec drift risk: LNA is a WICG draft; Chromium's "local origin -> loopback" prompting (non-public sources) is a stated future extension and doesn't affect a public https origin today.

## 9. Recommended design implications (speculative, flagged)

- Make `wss://<machine>.<tailnet>.ts.net` the primary direct path (works in Chrome, Firefox, Safari macOS and iOS; one prompt in Chrome/Firefox; no mixed-content problem; no Safari restriction). [recommendation]
- Treat `ws://127.0.0.1` as a Chrome/Firefox-only optimisation for same-machine use; detect Safari/WebKit (no loopback) and skip it; fall back to the ts.net name on the same Mac or to the relay. [recommendation]
- Drop `ws://100.x` (plain, Chrome >= 147 only, CSP cannot allowlist a CIDR, doubles prompts) unless you can show a need. [recommendation]
- Use `navigator.permissions.query({name:'loopback-network'|'local-network'})` to render a "Allow local access in your browser" button flow; fall back silently to the relay on `denied`, timeout, or error. [recommendation]
- Race/fallback: always keep the relay path as default and attempt direct in the background; success = Noise handshake against the pinned key (as you already plan), since a failed/denied WebSocket gives no diagnostic.
- Re-test on a real iPhone with Tailscale and Private Relay both on and off before promising the iOS ts.net path; that is the least-verified claim here.

## 10. Sources

Chrome / Chromium
- https://developer.chrome.com/blog/local-network-access (2025-06-09; update 2025-09-29: prompt launches in Chrome 142; mixed-content exemption for private IP literals / `.local`)
- https://chromestatus.com/feature/5152728072060928 (LNA restrictions; 142 launch, 145 permission split, 146 policies, 147 WebSocket/WebTransport, 156 opt-out removal)
- https://chromestatus.com/feature/5197681148428288 (LNA for WebSockets; desktop/android 147; bug crbug 421156866)
- https://chromestatus.com/feature/5080055102439424 and https://chromestatus.com/feature/4779920606756864 (WebSocket options bag; `targetAddressSpace` for WebSocket; Chrome 154)
- https://docs.google.com/document/d/1QQkqehw8umtAgz5z0um7THx-aoU251p705FbIQjDuGs (Chrome LNA adoption guide, updated 2026-05-18; read via scrape)
- https://developer.chrome.com/docs/modern-web-guidance/guides/security/local-network-access (WebSocket section, "DO NOT rely on PNA preflight")
- https://issues.chromium.org/issues/421156866 (apply LNA to WebSockets; M147 enable-by-default commit)
- https://issues.chromium.org/issues/457793933 (100.64.x.x blocked by LNA)
- Chromium source (main, read 2026-12-04): third_party/blink/renderer/core/loader/mixed_content_checker.cc (IsWebSocketLNAAllowed / IsUrlLNARequest) and services/network/public/cpp/ip_address_space_util.cc (100.64/10 = kLocal; GetAddressSpaceFromUrl) at chromium.googlesource.com
- https://wicg.github.io/local-network-access/ (spec: address-space table, mixed content 2.5/3.2, WebSockets 3.3, permissions 2.6)
- https://steeleobrienconsulting.com/blog/chrome-local-network-access/ (CGNAT/ZTNA breakage, secondary)
- https://openpwa.net/reference/capabilities/local-network-access/ (prompt strings, Safari/Firefox support table, secondary)
- https://chrome-platform-showcase.com/v147/local-network-access-restrictions-for-websockets/ (NOT reliable; claims preflight)

WebKit / Apple
- https://bugs.webkit.org/show_bug.cgi?id=171934 (open, last comment 2026-08-19) and https://bugs.webkit.org/show_bug.cgi?id=173161 (dup)
- https://github.com/WebKit/WebKit/pull/70639 , /70064 , /71581 , /55516 (LNA in development, flag off by default)
- https://webkit.org/standards-positions/ (#163 support, #520 no position, #648 bfcache+WebSockets)
- https://webkit.org/blog/18325/webkit-features-for-safari-27-0/ , https://developer.apple.com/documentation/safari-release-notes/safari-27-release-notes , safari-27_1 / 27_2 / 27_3 release notes, https://webkit.org/blog/17862/webkit-features-for-safari-26-4/ (no loopback mixed-content change)
- https://developer.apple.com/documentation/technotes/tn3179-understanding-local-network-privacy (Safari/WKWebView exempt; VPN interfaces not "local network")

Firefox / MDN
- https://www.firefox.com/en-US/firefox/153.0/releasenotes/ and /154.0/releasenotes/
- https://support.mozilla.org/en-US/kb/control-personal-device-local-network-permissions-firefox
- https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Local_network_access
- https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Mixed_content (loopback/localhost compat rows)

CSP
- https://www.w3.org/TR/CSP3/ (6.7.2.8 url-matches-source-expression, 'self', scheme-part, host-part, port-part) + my local Chrome 158 test (described in section 7)

Tailscale / iOS
- https://github.com/tailscale/tailscale/issues/21677 , https://github.com/NousResearch/hermes-agent/issues/147887 (Private Relay vs MagicDNS)
- https://github.com/tailscale/tailscale/issues/18827 (serve WebSocket drops, anecdotal)
- https://tailscale.com/docs/features/tailscale-serve

## 11. Things I could not confirm
- Exact Chrome permission scope/lifetime (per-origin persistence, any "this time" option) and installed-PWA behaviour: no official statement found.
- Chrome 147-153 behaviour of `ws://100.x` is derived from source reading, not a device test; a 10-minute test on Chrome 158 against a real tailnet IP would settle it.
- Firefox: mixed-content relaxation for `ws://100.x`, and loopback WebSocket prompting at 154.
- Safari 27.3+ / 28 betas: LNA flag may ship; re-check WebKit bug 319908 / 319907 and release notes.
- iOS home-screen web apps under Private Relay with WebSockets; iOS WebSocket suspension specifics per version.
- IPv6 bracket literals in CSP, and Safari/Firefox CSP behaviour for `ws://127.0.0.1:*`.
