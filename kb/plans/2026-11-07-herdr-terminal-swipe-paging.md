---
created: 2026-11-07
tags:
  - herdr
  - web
  - terminal
  - mobile
  - theme
  - ios
---

# herdr 终端：手机滑动翻半页、滚动请求合并，终端固定深色，修正 iPhone 上的圆点和文字晃动

## PRD

### 背景

用手机跟进电脑上 herdr 里的 Claude、Codex 时，有四个问题。

**往回看历史很难用。** 要看它刚才做了什么，只能在终端画面上滑动，而现在的滑动很难用：

- 手指在动，画面不动。Claude 和 Codex 在 herdr 里是全屏界面，历史只在它们自己手里，每滚一点都要发到电脑上，等它重画后再把画面传回手机。经托管 Web 时还要多走一层中转。
- 一次普通的滑动会变成几十次滚动请求同时发出，画面一阵乱跳，停在哪里没法预期。
- 桌面上用滚轮也是每滚一格发一次请求。

这种“等远端重画”的结构短期内改变不了（同类项目 ovis 的终端视图也是这样做的），能改的是交互方式：放弃连续滚动的效果，换成每次翻到一个确定位置的翻页，并且不再一次发出一大堆请求。

**浅色主题下看不到 Claude 的提问。** 电脑上的 Claude 和 herdr 都按深色终端配色，Claude 的提问标题、正文是纯白，代码块是近白。应用用浅色主题时，终端也是近白的底，这些字和底色几乎一样，看不见。应用切到深色时终端会跟着变深，但用户不能为了看终端就把整个应用换成深色。

**Claude 工具行前的圆点在 iPhone 上是个 emoji。** Claude 执行工具时，工具行前面有一个闪烁的圆点。iPhone 没有这个符号的文字字形，就画成了一个灰色的 emoji 方块，比一格宽，压到了后面的字上。

**Claude 工作时文字左右细微晃动。** 圆点一亮一灭，同一行后面的字就跟着左右挪动零点几个像素，看着像在抖。iPhone 和桌面 Safari 都有，Chrome 没有。

### 目标

手机上滑一下就翻半页，连续滑会累加，每次都翻到一个确定的位置，并且立刻能看到这次滑动已经被接收。桌面滚轮的手感不变，但不再一次发出一大堆请求。

终端不论应用是什么主题都能看清 Claude、Codex 的全部文字，颜色和电脑上看到的一致；iPhone 上的符号显示成文字，Agent 工作时画面不抖。

### 功能与交互

**1. 手机滑动翻半页**

- 在终端画面上竖直滑过一小段距离，立刻翻半页，不等手指抬起。
- 一次触摸只翻一次，拖得再长也只翻半页。想多翻就多滑几次。
- 方向和手机上的自然滚动一致：手指上滑往下翻，看更新的内容；手指下滑往上翻，看更早的内容。
- 半页按终端当前的行数算，翻完和上一屏有少量重叠，方便接上文。
- 点按仍然是点击终端里的那个位置。双指放大后，单指仍然是平移画面，不翻页；恢复缩放后滑动又变回翻页。
- 横向为主的滑动不翻页。

**2. 连续翻页合并**

- 上一次翻页还没送到电脑上时继续滑，后面几次先累计起来，等上一次送达后合成一次发出。例如连滑 5 下，第一下发出后，其余 4 下合成“往下翻 4 页”一次发出。
- 累计按方向相抵：下翻 3 次、上翻 1 次，合计下翻 2 页；正好抵消时不发。
- 一次最多发 10 页，超出的部分丢掉，避免一阵猛滑翻过头太多。

**3. 即时提示**

- 一滑就在终端画面的一角显示这次翻页的方向和页数，例如 `↓ 1`。还在累计时数字跟着变，例如 `↓ 4`、`↑ 2`。
- 电脑上传回新画面后提示消失。翻到顶或底时，应用可能不再变化、也没有新画面传回来；这时提示在发送完成后不久自动消失，不会一直挂着。
- 发送失败时提示消失，累计的页数丢掉，不重发。错误和现在输入失败时的显示方式一样。

**4. 桌面滚轮**

- 仍然按滚动的量换算成行数，滚动距离和现在差不多。
- 改成同一时刻只有一个滚动请求在路上：期间的滚动量先累计（方向相抵），上一个送达后再一次发出。
- 桌面不显示翻页提示。

**5. 不能操作的时候不翻页**

- 正在连接、断线重连中、Agent 已经退出、终端被别处接管或已释放时，滑动和滚轮都不起作用，也不显示提示。
- 翻页过程中断线、切到别的 Agent、或重新接管时，还没发出的累计直接丢掉，提示消失。

**6. 终端固定深色**

- 终端画面始终是深色底，用应用深色主题的底色和文字色，不是纯黑。应用是浅色、深色还是自动，终端都一样。
- 终端上方的状态栏、下方的按键栏和输入框仍然跟随应用主题。
- 遮在终端上的提示（连接状态、画面过期、翻页提示、恢复原大小按钮）在深色终端上要看得清。
- 万一某段文字和终端底色太接近（例如以后把 Claude 改成浅色主题后的黑字），终端自动把它调亮到看得清。颜色本来就够清楚的不受影响。

**7. 符号显示成文字**

- Claude 工具行前的圆点，以及其他“既能显示成文字、也能显示成 emoji”的符号，在终端里一律显示成文字，和电脑上一样。本来就只有 emoji 样子的字符（例如 🎉）不变。

**8. 画面不晃**

- Agent 工作时，圆点闪烁、spinner 转动都不会让同一行别的字左右挪动。
- 为此终端的字号会取到让每一列正好是整数像素宽的那一档，可能比现在略小一点（宽屏手机最多小约一成），多出来的宽度变成多几列，列数照常告诉电脑。

### 不做的事

- 不在手机上保存终端历史，不做原生的连续滚动。
- 不做把对话转成聊天界面的视图。
- 除了第 8 条的字号取整，不调整终端的字号和列数规则。
- 不加终端配色的设置项，不做浅色终端。
- 不改电脑上 Claude、Codex、herdr 自己的主题设置。
- 不顺带修改终端绘制方面的其他性能问题，不换终端的绘制方式。
- 不在工具栏加翻页按钮，不加“回到底部”按钮。
- 不改变点按、双指放大、平移和底部输入框的现有行为。

### 验收标准

- 在 Claude 和 Codex 的终端上，手指上滑一次，画面往下翻约半屏；下滑一次，往上翻约半屏；翻完与上一屏有少量重叠。
- 一次触摸拖得很长，也只翻半页。
- 横向滑动、点按不翻页；点按仍然点中终端里的位置。
- 双指放大后，单指拖动是平移，不翻页；恢复缩放后滑动翻页。
- 慢速网络下连滑 5 次：电脑上收到的是先 1 页、再 4 页两次，最终位置等于连续翻 5 页。
- 先下翻 3 次、再上翻 1 次（都在第一次送达前）：合计只多下翻 2 页。
- 一阵猛滑超过 10 页时，一次最多翻 10 页。
- 滑动后立刻出现方向和页数提示，累计时数字更新，新画面到达后消失；翻到顶以后继续滑，提示也会在稍后自行消失。
- 发送失败时提示消失，不重发，界面显示输入失败的错误。
- 正在连接、断线、Agent 已退出、被别处接管时，滑动不翻页、不出提示；断线或切换 Agent 时，未发出的累计被丢掉。
- 桌面上快速连续滚动滚轮时，同一时刻最多只有一个滚动请求在路上，滚动距离和改之前相当。
- 应用在浅色主题下，终端是深色底；Claude 提问时，问题标题、选项说明和代码块都看得清。切到深色、自动，终端外观不变。
- 浅色主题下，终端上的连接状态、画面过期、翻页提示和恢复原大小按钮都看得清。
- iPhone 上，Claude 执行工具时工具行前的圆点是和这一行状态同色的文字圆点，不是灰色 emoji 方块。
- iPhone 和桌面 Safari 上，Claude 工作时圆点闪烁、spinner 转动，同一行后面的字不动。
- 在 iPhone 主屏幕 App 上经托管 Web 实际走一遍上面的手机部分，滑动翻页的手感明显好于改之前，提问和圆点显示正常，画面不晃。

## Tech Design

只改 Web（`apps/web`）和探针脚本，不改 HTTP 接口、协议和 Server，不加 `API_VERSION`。

### 现状

- **手势**都在 `apps/web/src/features/herdr/terminal/TerminalView.tsx` 的 `pointerDown`/`pointerMove`/`pointerUp` 里：
  - 单指移动超过 8px 记为 `moved`（之后抬起不算点击）。
  - 未放大时，每次 `pointerMove` 按 `fontSize*1.2` 换算行数，满一行就调 `props.onInput(wheelText(lines, cell))`。所以一次滑动会发出几十个请求。
  - 放大后单指改为平移，双指是捏合。
- **桌面滚轮**在 `onWheelCapture` 里：每个 wheel 事件按 `ceil(|deltaY|/30)` 限在 1–8 格，直接 `onInput`，同样一个事件一个请求。
- **`wheelText(n, cell)`**（`keys.ts`）：正数是更新的内容（SGR 65），负数是更早的内容（64），每格一个序列，坐标从 1 开始。不变。
- **`onInput`** 在 `TerminalPanel.tsx` 里是 `key()`：
  - 它会套用粘住的 Ctrl、清掉 Ctrl 高亮和错误，然后不等结果地调 `send()` → `api.herdrTerminalInput`。
  - 所以现在滚动会顺手消耗掉粘住的 Ctrl。
- **请求何时返回**：`api.herdrTerminalInput` 在 Server 收到 Dispatcher 写入 herdr 的回执后才返回（`apps/server/src/domain/herdr-terminals.ts` 的 `input` → `write` → `gateway.sendCommand`），所以“请求返回”就是“已经送到电脑上”。
- **画面写完**：`TerminalView` 交给 `onReady` 的 writer 串行写帧，一批写完时走 `!frame` 分支（`measure()`、`scrollToBottom()`）。
- **终端行数**：`term.rows` 是远端 PTY 的当前行数，帧到达时随 `frame.height` 更新。
- **Agent 种类**：`AgentDetail.tsx` 用 `key={device/pane}` 渲染 `TerminalPanel`，切换 Agent 时整个终端会重新挂载。种类在 `row.agent.kind`，现在没有传给终端。
- **测试与故事**：
  - 逻辑测试 `apps/web/test/herdr-terminal-keys.test.ts`、`herdr-terminal-pointer.test.ts`。
  - 故事 `herdr-terminal.stories.tsx` 的 `MouseAndWheel` 断言单指拖动发 SGR 65、桌面滚轮一个事件一次请求。
  - FakeServer 的 `world.answers` 支持 `holdResponse`、`fail`、`delayMs`，故事里用 `server.releaseResponse(call)` 放行。
- **探针**：`apps/dispatcher/scripts/herdr-probe.ts` 的 P4 只证明了 Claude、Codex 都认 SGR 滚轮，没有测一格滚几行。

**配色、符号与晃动**（2026-11-08 调研，复现页面、脚本、测量结果和模拟器截图在 `tmp/2026-11-08-herdr-terminal-theme-emoji/`）

- **终端配色**：`TerminalView` 的 `applyTheme` 只设 `background`/`foreground`/`cursor`/`selectionBackground`，取自 `--card`、`--foreground`、`--accent`，`MutationObserver` 跟着 `<html data-theme>` 重设。外层 `div` 是 `bg-card`。ANSI 调色板用 xterm 默认（为深色底设计），`minimumContrastRatio` 是默认的 1（不调整）。
- **Agent 输出的颜色**：本机 Claude Code 是 `"theme": "dark"`（`~/.claude/settings.json`），herdr 是 catppuccin，帧里是原样转发的真彩色。读本机一个 Claude pane（`herdr pane read <pane> --source visible --format ansi`）统计到：正文和提问标题 `38;2;255;255;255`，代码高亮前景 `248;248;242`、黄 `230;219;116`，选项 `177;185;249`。浅色主题的 `--card` 是 `oklch(0.99 0.004 168)`，前两种和底色的对比度约 1:1。
- **`minimumContrastRatio` 对真彩色有效**：Playwright WebKit 实测，设 4.5 后浅底上的 `255,255,255` 变成 `rgb(108,108,108)`，`177,185,249` 变成 `rgb(103,108,145)`；带 dim 的只要求一半的对比度。
- **帧的写入**：writer 把 `frame.bytes` 用 `atob` 转成 `Uint8Array` 直接 `term.write`，没有解码成字符串这一步。
- **iPhone 上的 emoji**：Claude 工具行前闪烁的是 `⏺`（U+23FA，Emoji=Yes、Emoji_Presentation=No）。iOS 26.5 模拟器的 Safari 里，`"Overpass Mono Variable", monospace` 没有这个字形，回退到 Apple Color Emoji，画成灰色方块、约两格宽，压住后面的空格。spinner 的 `·✢✳✶✻✽` 都显示成文字。
  - CSS `font-variant-emoji: text` 在 iOS 26.5 上无效。
  - 在字符后加 VS15（U+FE0E）有效，显示成文字圆点。Unicode 11 下 U+FE0E 宽度为 0，xterm 把它并进前一格，列宽和位置不变。
- **晃动**：和 emoji 无关，是 WebKit 排等宽字体时的取整。
  - xterm 6 默认的 DOM 渲染器把同样式的连续格子合成一个 `span`，靠 `letter-spacing` 修正字宽。WebKit 在格宽不是整数像素时，合并的 `span` 和单独的 `span` 里每个字的实际宽度不一致。
  - 所以 `⏺` 一亮一灭（亮时是单独上色的 `span`，灭时并进后面的空格）会让同一行后面的字整体挪动。换成 VS15 的文字圆点照样挪。
  - 测量（后面的字 `R` 在 `⏺` 帧和空白帧的横坐标差）：

    | 格宽（px） | iOS 26.5 模拟器 | Playwright WebKit | Chromium |
    |---|---|---|---|
    | 8.227 | 0.23 | 0.22 | 0 |
    | 7.773 | 0.22 | — | — |
    | 7.341 | 0.34 | — | — |
    | 7.5 | 0.5 | 0.5 | 0 |
    | 9.023 | 0.03 | — | — |
    | 7、8（整数） | 0 | 0 | 0 |

- **字号**：`measure()` 用 `terminalSize()`（`size.ts`）按容器宽度和至少 62 列算出字号，`Math.floor(size.fontSize * 100) / 100` 后设给 xterm，所以格宽几乎总是小数（例如 13.37px 对应 8.227px）。比值 `ratio` = `.xterm-screen` 的 `offsetWidth / cols / fontSize`，Overpass Mono 约 0.615。
- **故事数据**：FakeServer 的终端帧来自 `src/storybook/data/herdr-claude-frames.json`（`src/storybook/fake-server/herdr-terminal.ts` 读取），是录下来的真实 Claude 帧，45×30，没有 `⏺` 和白字。故事测试只跑 Chromium（`vitest.config.ts` 的 `stories` 项目）。

### 方案

新增一个纯逻辑模块 `paging.ts`，放三样东西：
- 手势判定；
- 半页到滚轮格数的换算；
- 合并队列 `ScrollQueue`：同一时刻一个请求在途，期间按净值累计并封顶，失败或清空后丢弃。

`TerminalView` 用两个队列实例，手机翻页按“页”计、桌面滚轮按“格”计。两个队列都经新的 `onScroll`（返回 Promise）发送，不再走 `key()`。翻页提示由 `TerminalView` 按队列状态和“画面写完”事件显示和隐藏。

关键决策：

1. **翻页仍用 SGR 滚轮字节，一页换算成若干格。**（实施时修订：Claude 改发 PageUp/PageDown，见「风险与待定」第 1 条）
   - 格数 = `max(1, round(floor(rows/2) / 每格行数))`，`rows` 取 `term.rows`。每格行数按 Agent 种类查表，值来自新增的探针 P7（见「风险与待定」）。
   - 否决：发 PageUp/PageDown。全屏 TUI 不一定把它们当翻页，有落进输入框的风险；P4 已经证明滚轮在两种 Agent 上都有效。
2. **合并后一次请求只写一次输入**：N 页的滚轮序列拼成一个 `text`，走一次 `/input`。前提是 P7 证明“一次写入 k 格的距离等于 k 倍单格”。如果有加速、不是线性的，见「风险与待定」。
3. **“送达”以请求返回为准，不等新画面**：翻到顶或底时应用可能不重画，等帧会卡住队列。新画面只用来决定提示什么时候消失。
4. **手势**：
   - 单指竖直位移达到 24px，且竖直分量大于水平分量时，立刻翻一页，这次触摸记为 `paged`，之后的移动全部忽略。
   - 水平为主、超过 8px 的移动只记为 `moved`，不翻页，抬起也不算点击。
   - 放大后的平移、双指捏合保持不变。
   - 不区分 pointer 类型，和现在一致：现在鼠标拖动也会滚动。
   - 方向：手指上滑（`dy<0`）是 `+1`，看更新的内容，对应 SGR 65。
   - 否决：按距离连续翻多页。用户已确定“一次触摸只翻一次”。
5. **封顶**：
   - 手机待发净值限在 ±10 页。
   - 桌面待发净值限在 ±40 格，相当于 5 次最大单次滚轮量（实施时修订：Claude 为 ±8 格，见「风险与待定」第 1 条）。桌面只在一个请求在途期间累计，正常不会碰到上限，这个值只防异常堆积。
6. **滚动不消耗粘住的 Ctrl**：新的 `onScroll` 不做 Ctrl 变换，也不调 `setCtrl(false)`。滚轮字节以 ESC 开头，现在套 Ctrl 本来就不会变，只是会误清高亮。
7. **提示**：
   - 一次“连续翻页”从队列空闲时的第一次 `add` 开始，到队列再次空闲结束。显示值 = 这次连续翻页里已发出的 + 待发的（待发部分已封顶），也就是最终真正会翻的净页数。
   - 净值为 0 时只显示 `0`，不带箭头。
   - 队列空闲后，下一次“画面写完”时隐藏，最晚 800ms 后隐藏。
   - 失败或清空时立即隐藏。
   - 桌面滚轮不显示提示。

配色、符号与晃动另外三处，都只在 `TerminalView` 和两个纯函数模块里：
- 终端用一组不随主题变的深色 token，并打开 `minimumContrastRatio`；
- 帧解码成字符串，写入前给文字默认、可显示成 emoji 的字符补 VS15；
- 字号往下取到格宽为整数像素的那一档。

8. **终端固定深色，取应用深色主题的颜色。**
   - 新增 `--terminal-background`、`--terminal-foreground`、`--terminal-selection` 三个 token，只在 `:root` 里定义一次，值等于深色主题的 `--card`、`--card-foreground`、`--accent`，深色块里不覆盖。不用纯黑：`DESIGN.md` 不要“黑底霓虹绿”的终端。
   - ANSI 调色板沿用 xterm 默认，它本来就是给深色底的。
   - `minimumContrastRatio: 4.5`（WCAG AA）作兜底：深色配置下 Claude 的颜色本来就够，基本不变；电脑上换成浅色主题后的黑字会被调亮。
   - 否决：跟随应用主题加自动对比度。浅色下颜色和电脑上不一样，diff 的深色底块很突兀，也解决不了“想在浅色应用里看深色终端”（用户选定固定深色）。否决：单独的终端配色设置，多一个设置项和存储，用户没有要浅色终端的场景。
9. **补 VS15 在 Web 写入前做，不改帧数据。**
   - 规则：Emoji=Yes 且 Emoji_Presentation=No 的非 ASCII 字符，后面紧跟的不是 U+FE0E、U+FE0F、U+200D、肤色修饰符（U+1F3FB–1F3FF）时，补一个 U+FE0E。用 Unicode 属性正则，不维护码点表。ASCII 的数字、`#`、`*` 不动。
   - 帧要先解码成字符串：每个终端一个 `TextDecoder`，`{ stream: true }`，跨帧被截断的 UTF-8 由它拼回；`reset` 帧换一个新的解码器。`term.write` 接受字符串。
   - 否决：`font-variant-emoji: text`，iOS 26.5 实测无效。否决：打包一个带这些符号的字体放进 `font-family`，能不能压过 iOS 对 emoji 字体的优先还没验证，还要多下载一个文件。否决：在 Dispatcher 或 Server 改帧，它们不该关心显示（Dispatcher 不含业务逻辑，Server 只转发）。
10. **字号取到格宽为整数像素。**
    - `snapFontSize(fontSize, ratio) = max(1, floor(fontSize * ratio)) / ratio`。`ratio` 用 `measure()` 已有的实测值，误差约 0.01px，测量里 0.03px 的偏差已看不出。
    - 只往小取，所以“至少 62 列”仍然成立；省下的宽度变成多几列报给远端（实施时修订：原以为 `fit.proposeDimensions()` 会自动用满，实际列数、行数上限仍按取整前的字号算；改为 `terminalSize` 先取整字号再算行列，`c97fa763`）。所有浏览器都取整，不只 WebKit：规则一致，测试简单，Chromium 上也没有坏处。
    - 否决：按整数格宽排版、再用 CSS `scale` 缩到正好占满。字号不变小，但要和现有的捏合缩放（同一个元素上的 `transform`）、`offsetWidth` 测量和点按坐标一起改，留作字号偏小不能接受时的备选。否决：换 WebGL 渲染器。按格子绘制、不会晃，但放大会糊、iOS 后台会丢上下文，改动远超这次范围。

### 数据变动

无。HTTP、协议、数据库和本地存储都不变。

### 逻辑变动

**新增 `apps/web/src/features/herdr/terminal/paging.ts`**

- `SWIPE_PX = 24`、`MAX_PAGES = 10`、`MAX_WHEEL_NOTCHES = 40`、`HINT_TIMEOUT_MS = 800`。
- `swipeStep(dx, dy): -1 | 0 | 1`：`|dy| >= SWIPE_PX` 且 `|dy| > |dx|` 时返回方向（`dy<0` 为 `+1`），否则返回 0。
- `wheelLines(kind?: string): number`：每格滚动行数表 `{ claude: ?, codex: ? }`，值由 P7 填入；未知种类用默认值。P7 之前默认 3。实测取 `{ claude: 1, codex: 1 }`、默认 1；Claude 的手机翻页不用它，改发 PageUp/PageDown。
- `notchesPerPage(rows, linesPerNotch)`：`max(1, round(max(1, floor(rows/2)) / linesPerNotch))`。
- `class ScrollQueue`：
  - 构造参数：`{ cap, send: (amount) => Promise<void>, onChange: (state: { active: boolean; net: number }) => void }`。
  - `add(amount)`：
    - 空闲时立即发出 `clamp(amount)`，这次连续翻页的 `net` 从这里重新计起。
    - 在途时 `pending = clamp(pending + amount)`。
    - 每次都通知 `onChange`。
  - 请求返回后：`pending` 非 0 就发出并清零；为 0 就进入空闲，通知 `active:false`。
  - 请求失败：丢掉 `pending`，进入空闲，不重发。
  - `clear()`：丢掉 `pending`，进入空闲。用代数计数器让在途请求晚到的结果被忽略，不再发出后续。
  - 不捕获错误以外的东西，错误展示由调用方负责。

**`TerminalView.tsx`**

- Props：新增 `kind?: string`、`onScroll: (text: string) => Promise<void>`。`onInput` 只留给桌面 xterm 的 `onData`。
- `gesture` 增加 `paged`。`pointerMove` 的单指未放大分支改为：
  - 已 `paged` 就返回；
  - 否则算 `swipeStep(x - g.x, y - g.y)`，非 0 时 `pager.add(step)`、`g.paged = true`。
  - 起点格子记下来，供发送时用。
  - 删掉按行累计的 `lastY` 逻辑。
- 两个队列放在 ref 里，组件卸载时 `clear()`：
  - **pager**：`send = pages => onScroll(wheelText(pages * notchesPerPage(term.rows, wheelLines(kind)), cell))`。
  - **wheel**：`send = notches => onScroll(wheelText(notches, cell))`，`cell` 取最近一次 wheel 事件的位置。
  - `onWheelCapture` 改为 `wheel.add(现有公式算出的格数)`。
- `props.disabled` 变成 true 时，两个队列都 `clear()`，提示隐藏。`pointerMove`、`onWheelCapture` 在禁用时仍然直接返回。
- 提示：
  - 状态 `hint: number | undefined`，由 pager 的 `onChange` 设置；`active:false` 时启动隐藏计时（800ms）。
  - writer 一批写完的 `!frame` 分支里，如果在等隐藏，就立即隐藏。这里只在等隐藏时 `setState`，不让每帧都触发重渲染。
  - 渲染：在终端区域右上角加 `role="status" aria-label="翻页"` 的小标签，`pointer-events: none`，内容为 `↓ n`、`↑ n` 或 `0`。放大时不会翻页，所以不会和右上角的“还原”按钮同时出现。样式按 `apps/web/DESIGN.md`，配色用终端 token，浅色主题下在深色终端上也要看得清。
- 配色：
  - 外层 `div` 的 `bg-card` 改成终端底色（在 `index.css` 的 `@theme inline` 里加 `--color-terminal: var(--terminal-background)`，用 `bg-terminal`）。
  - `applyTheme` 改读三个终端 token，`cursor` 用 `--terminal-foreground`；去掉跟随 `data-theme` 的 `MutationObserver`，token 不随主题变。
  - `new Terminal` 加 `minimumContrastRatio: 4.5`。
  - 「恢复原大小」按钮要在深色终端上看得清，必要时换变体或加终端配色的 class。
- 写帧：
  - effect 里建 `let decoder = new TextDecoder()`；`reset` 时换新的。
  - `term.write(textPresentation(decoder.decode(bytes, { stream: true })), …)`，`bytes` 仍由 `atob` 得到。
- 字号：`measure()` 里 `term.options.fontSize` 改为 `snapFontSize(size.fontSize, ratio)`，替换现在的 `Math.floor(size.fontSize * 100) / 100`；之后的 `proposeDimensions()` 不变。

**新增 `apps/web/src/features/herdr/terminal/presentation.ts`**

- `textPresentation(text: string): string`，规则见「方案」第 9 条。注释写明为什么：iOS 把这些字符画成 emoji，`font-variant-emoji` 在 iOS 上无效。

**`apps/web/src/features/herdr/terminal/size.ts`**

- 新增 `snapFontSize(fontSize: number, ratio: number): number`，规则见「方案」第 10 条。注释写明 WebKit 在非整数格宽下会让同一行的字随分段挪动。

**`apps/web/src/index.css`**

- `:root` 里加三个终端 token（值见「方案」第 8 条），`@theme inline` 里加 `--color-terminal`。深色块不覆盖它们。

**`TerminalPanel.tsx`**

- 新增 prop `kind?: string`，传给 `TerminalView`。
- 新增 `scroll(text)`：`setError(undefined)` 后 `await send(text)`；失败时 `setError(message)` 并重新抛出，让队列丢弃累计。不碰 `ctrl`。
- 盖在终端上的遮罩（`bg-card/90`，显示连接状态、画面过期）保持跟随应用主题，不改；核对它在深色终端上方显示正常即可。

**`AgentDetail.tsx`**：渲染 `TerminalPanel` 时传 `kind={row.agent.kind}`。

**`apps/dispatcher/scripts/herdr-probe.ts`：新增 P7（每格行数与合并线性）**

- 复用 P4 在 Claude、Codex 上造出的 100 行编号历史，在 62×24 的 control 尺寸下测量：
  - 回到底部后发 1 格上滚（64），读屏，用最小可见编号的变化得到单格行数 `L1`；
  - 回到底部，一次 `control.input` 写入 3 格，得到 `L3`；
  - 再写入 3 次、每次 1 格、间隔 150ms，得到 `L1x3`。
- 结果存 `P7-<kind>-*.txt` 和 `result.json`。
- 判定：`|L3 - 3*L1| <= 1` 为线性。
- 默认 `--through` 改为 P7，头注释补一行 P7 的说明。

### 实施步骤

- [x] 1. 跑 P7：
  - 在 `herdr-probe.ts` 加 P7，`mise exec -- bun apps/dispatcher/scripts/herdr-probe.ts --out tmp/herdr/work/paging-probe` 对真实 Claude、Codex 测量。
  - 把 `L1`、`L3`、`L1x3` 和结论写回本 plan「风险与待定」第 1 条。
  - **非线性就停下来问用户**，见「风险与待定」。
- [x] 2. 先写逻辑测试 `apps/web/test/herdr-terminal-paging.test.ts`（用例见「测试与验证」），再实现 `paging.ts`，填入 P7 的每格行数。只跑这一个文件。
- [x] 3. 改 `TerminalView.tsx`、`TerminalPanel.tsx`、`AgentDetail.tsx`，接上两个队列和提示。
- [x] 4. 改故事：
  - `MouseAndWheel` 里的单指部分改成翻页断言；
  - 新增合并、相抵、封顶、失败、禁用、桌面滚轮合并的故事。
  - 跑 `STORIES=herdr-terminal pnpm test:stories`，截图看提示的位置和样式。
- [x] 5. 终端固定深色：
  - 加终端 token 和 `--color-terminal`，改 `TerminalView` 的配色、`minimumContrastRatio` 和「恢复原大小」按钮。
  - 故事数据：在 `src/storybook/data/` 加一组 Claude 提问帧（标题 `1;38;2;255;255;255`、选项 `38;2;177;185;249`、代码块 `38;2;248;248;242`，字节照抄 Claude 的真实颜色），`TerminalScene` 加一个可选的帧集字段让故事选用。
  - 加故事（见「测试与验证」），在浅色、深色两种主题下截图，确认终端和遮在上面的提示、按钮都看得清。
- [x] 6. 符号显示成文字：先写 `apps/web/test/herdr-terminal-presentation.test.ts`，再实现 `presentation.ts`，接进 writer。只跑这一个文件和终端的故事。
- [x] 7. 字号取整：先在 `apps/web/test/herdr-terminal-size.test.ts` 加 `snapFontSize` 的用例，再实现并接进 `measure()`。跑这个文件和终端的故事，`AsciiCellWidths` 仍要通过。
- [x] 8. WebKit 与 iOS 核对晃动和圆点：
  - 在 `apps/web` 起一个私有 Storybook（`pnpm storybook -p <空闲端口>`），按 `tmp/2026-11-08-herdr-terminal-theme-emoji/` 的做法写一个 Playwright WebKit 脚本：打开圆点闪烁的故事，逐帧测 `⏺` 后面文字的横坐标。改之前各帧相差 0.2px 以上，改之后相同（差 < 0.05px）。
  - iOS 模拟器（`xcrun simctl`，iPhone 17 Pro）的 Safari 打开同一个故事截图：圆点是文字，不是 emoji 方块。
  - 用完关模拟器、停 Storybook（`mac-dev-cleanup --only sim`）。脚本和截图存到 `tmp/2026-11-08-herdr-terminal-theme-emoji/`。
- [x] 9. 实机（2026-11-09，V2 总结（私有归档 2026-11-08-hsp-verify-live.md）；命名 session 的入口要绕行，见 KI-105）：`pnpm stack up --herdr-session vb-accept-paging`，在命名 session 里跑 Claude 和 Codex，按「测试与验证」的实机部分核对，按 `kb/docs/acceptance.md`「herdr 接管终端」的隔离与清理方法收尾。
- [x] 10. 文档：
  - `kb/docs/web/herdr.md`「输入、工具栏与手势」改成翻页、合并、提示和桌面滚轮合并的描述；「终端与接管」补上终端固定深色及原因、符号显示成文字、字号取到整数格宽及原因；
  - `kb/docs/acceptance.md`「herdr 接管终端」第 4 步改成核对翻页，并加一步在浅色主题下核对 Claude 提问看得清；
  - `kb/next-up.md` 里 herdr 手机验收的二期标准 5 改为按本 plan 验收标准走（含提问、圆点、不晃）；“herdr 升级之后”那条的“六项”改为“七项”。
- [x] 11. 收尾（2026-11-09，V1b 总结（私有归档 2026-11-08-hsp-verify-auto.md））：`apps/web` 跑一次 `pnpm test`，根目录 `pnpm typecheck`，提交。探针脚本属于 `apps/dispatcher`，单独提交。
- [ ] 12. 用户在 iPhone 主屏幕 App 上经托管 Web 验收（部署后，记在 `kb/next-up.md`）。

### 测试与验证

**逻辑测试**（`apps/web/test/herdr-terminal-paging.test.ts`，对应 PRD 验收标准）

| 用例 | 对应 |
|---|---|
| `swipeStep`：`(5,-30)` 为 `+1`，`(0,30)` 为 `-1`，`(0,-20)` 为 0，`(40,-30)` 为 0 | 翻页方向、横向不翻页 |
| `notchesPerPage(24,3)=4`、`(20,3)=3`、`(1,3)=1`、`(30,1)=15` | 约半屏 |
| 空闲时 `add(1)` 立即 `send(1)`，状态 `active, net 1` | 即时提示 |
| 在途时连加 4 次 `+1`，返回后只再发一次 `send(4)`，共两次，`net` 为 5 | 连滑 5 次分两次发 |
| 在途 `+1`，再加 `+1,+1,-1`，第二次 `send(1)`，`net` 为 2 | 方向相抵 |
| 在途时加 15 次 `+1`，第二次 `send(10)` | 一次最多 10 页 |
| 待发净值为 0 时不发第二次，返回后空闲 | 相抵为 0 不发 |
| `send` 失败：不再发，空闲；之后 `add` 正常 | 失败不重发 |
| 在途时 `clear()`，晚到的成功不触发发送，状态空闲 | 断线、切换时丢弃 |

**故事**（`herdr-terminal.stories.tsx`，断言 `server.terminals.received` 里的 `herdrTerminalInput`）

| 故事 | 断言 |
|---|---|
| 单指翻页 | 上滑 60px 只发一次，内容是 `notchesPerPage(term 行数, wheelLines('claude'))` 个 `\x1b[<65;` 序列；同一次触摸拖到 300px 不再发；下滑发 64；横向 60px 不发；点按仍发两次 `herdrTerminalMouse` |
| 连滑合并 | `herdrTerminalInput` 设为 `holdResponse`，连滑 5 次：只有 1 个请求，提示 `↓ 5`；放行后第 2 个请求是 4 页；再放行，提示在新画面或 800ms 后消失 |
| 相抵 | 保持在途，上滑 3 次、下滑 1 次：第 2 个请求是 1 页，提示 `↓ 2` |
| 封顶 | 保持在途，连滑 15 次：第 2 个请求是 10 页 |
| 失败 | `fail(409…)`：出现 `role=alert` 错误，提示消失，请求只有 1 个 |
| 禁用 | `busy`、`opening` 场景下滑动：没有请求，没有提示 |
| 桌面滚轮合并 | 保持在途，连发 3 个 `deltaY: 30` 的 wheel：只有 1 个请求（1 格）；放行后第 2 个请求是 2 格 |
| 放大平移、还原 | 保持现有 `ZoomAndPan`、`ZoomReset` 断言：放大后拖动不发请求 |
| Ctrl 不被滚动消耗 | 点亮 Ctrl 后滑动一次，Ctrl 仍为 `aria-pressed=true` |

**逻辑测试：配色以外的两项**（对应 PRD 第 7、8 条）

| 文件 | 用例 |
|---|---|
| `herdr-terminal-presentation.test.ts` | `'⏺ Reading'` → `'⏺︎ Reading'`；`'✳'`、`'↔'`、`'©'` 各补一个；已带 `︎`、`️` 的不再补；`'❤‍🔥'` 不动；`'🎉'`（默认 emoji）不动；ASCII 数字、`#`、`*` 和 `'\x1b[38;2;78;186;101m'` 不动；中文、`↓`（非 emoji）不动 |
| `herdr-terminal-size.test.ts` | `snapFontSize(13.37, 0.6154)` 的 `结果*0.6154` 是整数且不大于 `13.37*0.6154`；`snapFontSize(13, 0.6154)` 约等于 13（已是整数格宽）；极小值 `snapFontSize(0.5, 0.6)` 至少是 `1/0.6`；`terminalSize` 原有用例不变 |

**故事：配色、符号与晃动**（`herdr-terminal.stories.tsx`）

| 故事 | 断言 |
|---|---|
| 浅色主题下的深色终端 | `globals: { theme: 'light' }`，用提问帧：终端区域的背景色等于 `--terminal-background` 的计算值，不等于 `--card`；问题标题所在格子的计算颜色与终端底色的对比度不低于 4.5 |
| 深色主题 | `globals: { theme: 'dark' }`：终端背景色和浅色主题下相同 |
| 圆点闪烁 | 用含 `⏺` 和空白交替的帧：写入后行里的文字是 `⏺︎`；各帧 `⏺` 后面文字的横坐标相同（Chromium 本来就不晃，这条只防退化，WebKit 由实施步骤 8 核对） |
| 整数格宽 | `.xterm-screen` 宽度除以列数是整数（误差 < 0.05px），原有 `AsciiCellWidths` 仍通过 |

**实机**（`pnpm stack up --herdr-session vb-accept-paging`，agent-browser 390×844 触屏视口）

- 在命名 session 里让 Claude、Codex 各输出 100 行编号历史。终端页上滑、下滑各一次，用 `herdr --session vb-accept-paging pane read <pane> --source visible` 前后对比最小编号，移动量约为半屏行数（误差在 1 格滚动行数以内）。
- 连续快速滑 5 次后，读屏对比，最终位置等于翻 5 页，同时从 Server 日志或浏览器网络记录核对请求次数少于 5。
- 桌面视口快速滚动滚轮，网络记录里同一时刻最多一个 `/input` 在途。
- 浅色主题下让 Claude 用 AskUserQuestion 问一个带说明的问题：终端是深色底，问题标题、选项说明都看得清；让它执行一次工具，截到圆点亮着的一帧。
- 截图和读屏存到 `tmp/2026-11-07-herdr-swipe-paging/`。

**真机**（用户）：iPhone 主屏幕 App 经托管 Web，走 PRD 验收标准的手机部分。

### 风险与待定

1. **每格行数与合并的线性（P7 待测）**：Claude、Codex 对一格滚轮滚几行未知，连续滚轮可能有加速。
   - 线性（`|L3-3*L1|<=1`）：按本方案执行。
   - 不线性但 `L1x3` 线性：合并请求仍是一个，但 Web 端把 N 页拆成 N 个请求串行发出（每个返回后再发下一个），提示和封顶不变。改动只在 `ScrollQueue` 的 `send` 适配里。**先问用户再改。**
   - 两者都不线性：停下来，把读屏结果交给用户决定（例如改用按键翻页）。
   - 结果（2026-11-09，`86e1ccf6`、`50a750ec`、`040d9363`，详见 `私有归档·2026-11-08-hsp-probe.md`）：
     - Codex 线性：每格 1 行，一页一次写入在 24/40 行时正好 12/20 行。PageUp 接近整屏（16/32 行），不用。
     - Claude 不线性：逐格（间隔 ≥50ms）每格 1 行；一次收到 6 格以上会加速（1–4 格线性，6→8、8→13、12→26 行），间隔 ≤33ms 的逐格写入同样加速；从底部发的第一格没有效果。最初按最小编号量少算 1 行，是离开底部后顶部出现的置顶提示词所致。
     - Claude 的 PageUp/PageDown 每次翻对话历史区的一半（24/40 行时 8/16 行），N 次线性，不落进输入框草稿。
     - 用户决定：Claude 的手机翻页改发 N 个 PageUp/PageDown（一次写入），Codex 和未知种类保持滚轮半屏；桌面滚轮都用滚轮合并，Claude 一次最多 8 格（约 13 行，和改之前单个滚轮事件的上限相同）。
2. **每格行数可能和终端高度有关**：P7 只在 24 行下测。如果实机上在别的行数下翻页明显偏离半屏，回到 P7 增加一个行数再测，必要时把查表改成按比例。补测：40 行下单格与 24 行相同（Claude、Codex 都是每格 1 行）。
3. **24px 阈值**：在 iPhone 上可能偏敏感或偏迟钝，真机验收时按手感调整，只改常量。
4. **Claude 在工作时持续推帧**：提示可能在翻页画面到达之前就因为别的帧而隐藏。可以接受：提示只表达“已收到、已发出”，不承诺画面已经到位。
5. **字号取整后在大屏手机上偏小**：格宽从例如 6.68px 取到 6px，字小约一成。真机验收觉得太小，就改用「方案」第 10 条里被否决的“整数格宽排版再缩放”，先问用户。
6. **取整只在 iOS 26.5 模拟器和 Playwright WebKit 上验证过**：真机 Safari 的字体回退和取整如果不同，晃动可能没消干净。真机验收时专门看 Claude 工作时的 spinner 行和工具行。
7. **VS15 不是所有字符都有文字字形**：iOS 对个别字符可能仍画成 emoji 或画成方框。这次只保证 `⏺` 和 Claude、Codex 常用的符号；真机或实机里发现别的字符有问题，记到 `kb/known-issues.md`，不在这次扩展做法。
8. **自动对比度会改动原本就低对比的配色**：例如 Agent 故意用的暗灰提示文字会被调亮一点。只在不够 4.5:1（dim 文字 2.25:1）时才调，深色配置下 Claude 的颜色基本不受影响；实机发现有明显失真再调低比值。
