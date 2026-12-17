---
created: 2026-11-07
tags:
  - web
  - ios
  - safari
  - testing
---

# iOS Safari：被代码聚焦的下拉框点了不弹出，以及怎样在模拟器里真实地点

Issue #45：手机上点「执行 Plan」，弹层里的 Agent 下拉框点了没反应，先点一下「细选」再关掉，才能点开。规则本身写在 `apps/web/AGENTS.md`「界面」。

## 原因

- Radix Dialog 打开时（`FocusScope` 的 mount 自动聚焦）把焦点放到弹层里第一个能 Tab 到的控件上。执行 Plan 的弹层在 Issue、presets 和设备目录都读到之后打开，第一个控件就是 Agent 下拉框，它在 effect 里被代码聚焦。
- iOS 的 WebKit 对不是用户点出来的聚焦不弹选项；之后用户再点这个已经聚焦的 `<select>`，也不弹。
- 「细选」能绕过去：细选弹层打开时焦点移进它，关上后焦点回到打开前的元素。iPhone 上点按钮不聚焦按钮，所以回去的是 body 一类，下拉框已经失焦，再点就是一次真正的用户聚焦。
- Storybook 第一次打开故事时数据还在读，弹层挂载时没有下拉框，焦点落在弹层本身，所以故事的第一屏复现不出；关上再打开（都已读到）才和真实页面一样。细选弹层自己的 Agent、Model、Effort 下拉框也有同样的问题（打开时目录已读到）。
- Chromium 和 Playwright 的 WebKit 都没有 iOS 原生的选项弹窗，复现不出「点不开」；能自动查的只有「焦点落在了哪里」（`ExecutePlanDialog.stories.tsx` 的 `ReopenFocus`、`AgentPicker.stories.tsx` 的 `RefineFocus`）。

## 改法

`components/ui/sheet.tsx` 的 `SheetContent` 打开时默认把焦点放在弹层本身（`onOpenAutoFocus` 里 `preventDefault` 再聚焦 `currentTarget`）。调用方自己传的 `onOpenAutoFocus` 先跑，它 `preventDefault` 了就不再管；文本框上的 `autoFocus` 在 Radix 之前就聚焦了，Radix 看到焦点已在里面就不动。账号菜单原来自己写的同样逻辑删掉了。

## 在模拟器的 Safari 里真实地点（不动 Mac 的鼠标）

试过三条路：

| 办法 | 结果 |
|---|---|
| `agent-desktop --headed mouse-click` 点模拟器窗口 | 要用真实鼠标、要把窗口调到最前；本机桌面常有别的程序占着前台（例如密码库解锁窗口和系统授权弹窗），调不上来，也不该去动用户的桌面。 |
| `safaridriver` 的 iOS 模拟器会话（`safari:useSimulator`） | 能开页面、能跑 JS；但合成的触摸 y 方向偏约 40pt，按下后不松开，成了长按（放大镜、选中文字），点不准。 |
| **XCUITest** 驱动模拟器里的 Safari | 可靠：触摸由 XCTest 在模拟器里合成，和手指一样；不碰 Mac 的鼠标和窗口。 |

XCUITest 的做法（Xcode 27，`xcodegen` 在 `/opt/homebrew/bin`）：

1. 一个空的宿主 App 加一个 UI 测试 target。`project.yml`：

   ```yaml
   name: SafariProbe
   options: { bundleIdPrefix: dev.vibench.probe, deploymentTarget: { iOS: "26.0" } }
   settings: { base: { CODE_SIGN_IDENTITY: "-", CODE_SIGN_STYLE: Manual, GENERATE_INFOPLIST_FILE: YES } }
   targets:
     Host: { type: application, platform: iOS, sources: [Host], settings: { base: { INFOPLIST_KEY_UILaunchScreen_Generation: YES } } }
     ProbeUITests:
       type: bundle.ui-testing
       platform: iOS
       sources: [ProbeUITests]
       dependencies: [{ target: Host }]
       settings: { base: { TEST_TARGET_NAME: Host } }
   schemes:
     Probe: { build: { targets: { Host: all, ProbeUITests: [test] } }, test: { targets: [ProbeUITests] } }
   ```

   `Host/HostApp.swift` 是一个只有 `Text` 的 SwiftUI App。`xcodegen generate` 生成工程。

2. 测试里用 `XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")`，`safari.open(url)` 打开故事的 `iframe.html?id=…&viewMode=story`（Storybook 用 `localhost`，模拟器能直接连本机端口）。
   - 网页里的 `<select>` 在无障碍树里是 `Other`，`label` 是它的 `<label>`，`value` 是选中的那一项：`safari.webViews.firstMatch.otherElements.matching(NSPredicate(format: "label == %@ AND value != nil AND value != ''", "Agent 配置")).firstMatch`。
   - 选项收起时不在树里；点开后弹出的菜单里每一项按 `label` 能找到，`exists` 就是「弹出来了」。
   - `XCTAttachment(screenshot:)` 截图，`xcrun xcresulttool export attachments --path <xcresult> --output-path <dir>` 导出。

3. 运行：环境变量带 `TEST_RUNNER_` 前缀传进测试进程。

   ```bash
   xcrun simctl boot <udid>           # 没开就先开，不需要模拟器窗口
   xcrun simctl terminate booted com.apple.mobilesafari   # 用过 safaridriver 后先结束，否则报 has not loaded accessibility
   TEST_RUNNER_PROBE_URL="http://localhost:<storybook 端口>/iframe.html?id=execute-preset--issue-default&viewMode=story" \
     xcodebuild test -project SafariProbe.xcodeproj -scheme Probe -destination "id=<udid>" \
     -derivedDataPath build -resultBundlePath result.xcresult
   ```

   第一次编译约 1 分钟，之后每个测试 10–25 秒。用完 `xcrun simctl shutdown <udid>`。

## 这次的结果

同一套探测（关上再打开后点 Agent 下拉框；打开细选后点它的 Agent 下拉框；选过一项、进出细选后再点）：修复前三条都没弹出，修复后三条都弹出。截图在 Issue #45 的验收证据里。
