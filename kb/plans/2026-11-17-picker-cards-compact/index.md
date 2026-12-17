---
created: 2026-11-17
tags:
  - web
  - agents
  - agent-picker
  - design
---

# 选 Agent 的卡片改成等宽字体的小卡，按名称分宽

## PRD

### 背景

选 Agent 的组件（标题行「全部 N」「细选」，下面一行 preset 卡片，最后一格「更多」）在新建 Issue 的「模型配置」、后续会话各行、提示词页、新建会话、执行 plan、合并和变基对话框里共用。现在的卡片：

- 模型名 15px 粗体，比旁边的说明文字和「初始会话」卡片的标题还显眼；
- 每张至少 104px 宽、56px 高，一行等分，名称稍长就折成两三行，卡片变成 76px 高（合并对话框里的 Sonnet 5.5、GPT-6-Astra）；
- 选中的只加墨色描边、底色不变。新建 Issue 时它就在「初始会话」三张卡片下面，那三张选中的有底色，两组卡片一个有底色一个没有。

Issue #87 出了三版设计（A 等宽双行、B 按名称分宽、C 单行），选了 B。设计稿：[`mockups/picker-b.html`](mockups/picker-b.html)，可以拖动行宽、点卡片换选中，虚线下面是现在的样子。设计稿里 effort 和标签是 10.5px，按 Web 的字号下限改成 11px，以本文为准。

### 目标

卡片变小变矮，名称不折行，同样宽的一行通常能露出更多 preset；选中的样子和「初始会话」的卡片一致。

### 功能与交互

**字体和字号**

- 卡片上的模型名、effort 用等宽字体（Overpass Mono）。模型名是机器给的名字，等宽字体也让卡片宽度只取决于字符数。
- 模型名 12px、半粗；组件宽度不到 480px（手机、窄的对话框）时 11px。
- effort 和卡片上的标签（「自定义」「设备没有」）11px。档位条同比例缩小（最高一格 10px）。
- 「跟随」卡的两个字和下面「跟谁」的那行用同样的字号。

**卡片的高度和内容**

- 仍是两行：第一行 logo 加模型名，第二行档位条加 effort（和标签）。
- 卡高 42px（现在 56px，折行时 76px）。名称不折行，同一行的卡片一样高。

**宽度和一行放几张**

- 每张卡的宽度由它自己的内容决定：名称那一行和 effort 那一行取较宽的，加上内边距。
- 从左往右放，放到放不下为止；最后一格仍是「更多」，下面写还有几个没露出来。一行剩下的空间平分给露出的几张，整行仍然左右对齐。
- 平分时每张最多放宽到自己宽度的 1.5 倍：preset 少、一行放得下全部时，不把两三张卡拉得很宽，剩下的空间留在「更多」前面。
- 卡片间距 6px；「更多」宽 52px，窄的组件里 44px，高度和卡片一样。
- 张数随名称长短变化。以截图里的 6 个 preset 为例：约 640px 宽的合并对话框露出 5 张（和现在一样，但卡片矮了一半）；390 宽的手机上，名称在 9 个字符以内（Opus 5.5、Fable 5.2、Haiku 5.5）时一行放得下 3 张。
- 选中的总看得见、顺序冻结、点外层卡片外层不变这些规则都不变：选中的那张不在露出的几张里时，照旧顶替最后一张；它比被顶替的宽、放不下时，再让出前面一张的位置。
- 名称很长（超过约 20 个字符，例如显示的是模型 id）时，卡宽按 20 个字符封顶，名称在卡里折行，卡片变高，同一行跟着一样高。不截断：手机上没有悬停提示，截断了就看不到全名。

**选中和各种状态**

- 选中：底色换成「初始会话」选中卡片的底色，墨色描边加 1px 内描边，和「初始会话」的卡片一模一样。悬停在选中的卡上不变色。
- 没选中：卡片底色、普通描边；悬停时底色变浅，和现在一样。
- 键盘焦点：外圈的焦点环，和现在一样。
- 没亮的档位格在选中的底色上也要看得出来（现在的颜色和新底色几乎一样）。
- 「自定义」「设备没有」「跟随」卡、整行关掉（变灰）的样子照旧，只是跟着变小；设备没有的仍是虚线框、名称变淡。
- 「更多」展开时的样子不变（仍是按下去的样子，比选中的卡片深一级）。

### 不做的事

- 展开后的全部清单、细选对话框、标题行（「全部 N」「细选」）、组件下面的各种提示行不改。
- 卡片的顺序、选中的总看得见、移除与撤销、存为 preset 等行为不改。
- 「初始会话」的三张卡片不改。
- 「更多」展开时的样子不改。

### 验收标准

- [ ] 所有用到这个组件的地方，卡片上的模型名和 effort 是等宽字体，模型名 12px（窄的组件里 11px），effort 11px。
- [ ] 名称在 20 个字符以内的卡片不折行，卡高 42px；同一行的卡片一样高。
- [ ] 卡片宽度跟着名称走：同一行里 Opus 5.5 的卡比 GPT-6-Astra 的窄，一行剩下的空间平分，整行左右对齐。
- [ ] 只有两三个 preset 时，卡片不超过自己宽度的 1.5 倍，空处在「更多」前面。
- [ ] 截图里的合并对话框（6 个 preset，约 640px 宽）露出 5 张，「更多」写 +1。
- [ ] 390 宽的手机上，新 Issue 的「模型配置」在 preset 名称都不超过 9 个字符时露出 3 张。
- [ ] 选中的卡片和「初始会话」选中的卡片底色、描边一样；选中卡上没亮的档位格看得出来。
- [ ] 选中的 preset 不在前几张时顶替最后一张，宽了放不下时前面让出一张，选中的始终看得见。
- [ ] 名称超过约 20 个字符的卡片不超过 20 个字符宽，名称折行、不截断。
- [ ] 「自定义」「设备没有」「跟随」卡、整行关掉、键盘焦点、「更多」展开的样子都在，展开清单和细选没有变化。
- [ ] 浅色和深色主题下都看得清。

## Tech Design

### 现状

- 组件 `apps/web/src/features/agents/AgentPicker.tsx`：`useWidth(root)` 量整个组件的宽度，`pickerColumns(width, more)` 算出几列，`rowCards({ presets, value, follow, cols, entries, pin })` 决定画哪几张，卡片行是 `grid`，`gridTemplateColumns: repeat(max(cols, n), minmax(0, 1fr))` 等分。卡片 `Card` 是 sans：名称 `text-[0.9375rem]`（窄 `text-sm`）粗体，`min-h-14 py-2 px-2.5`（窄 `px-2`）`gap-1`，选中 `border-foreground inset-ring inset-ring-foreground`，底色一直是 `bg-card`；第二行 `text-xs`，标签 `text-[0.6875rem] leading-[15px]`。「更多」`min-h-14`、宽 `moreWidth(width)`，展开时 `pressed-in`。
- 尺寸常数在 `apps/web/src/lib/agent-picker.ts`：`NARROW_ROW = 480`、`GAP = 8`、`moreWidth` 72 / 56、`pickerColumns` 的最小卡宽 104 / 80。`rowCards` 先取顺序里前 `slots = max(cols, follow ? 2 : 1)` 张（有「跟随」时它在最前），`pin` 不在其中就顶替最后一张。
- 卡片上写什么散在 `Card` 里：`modelLabel`、`shownEffort`、`followNote`，标签「自定义」（`known` 时）、「设备没有」（`missingModel`）。
- `EffortGauge.tsx`：柱高 `[3,5,7,9,11]`、宽 3px、间距 2px，没亮的 `bg-rule`；全部清单 `PresetList.tsx` 也用它。
- `ProviderLogo.tsx`：浮在名称前，宽 `1em`（Anthropic）/ `0.8615em`（OpenAI），`mr-[0.3em]`；`mt` 按 Overpass 的大写字母中心在行中线上方 0.167em 对齐。全部清单的每一行也用它。
- 「初始会话」的选中样式在 `features/issue/InitialSession.tsx` 的 `KindCards`：`border-foreground bg-accent shadow-[inset_0_0_0_1px_var(--foreground)]`，选中的不加悬停色。
- 规则文档：`apps/web/DESIGN.md`「The Chosen Is Pressed Rule」写着 preset 卡选中时 keeps its face、只加墨色描边，「Components」表的 `AgentPicker` 一行也这样写；`kb/docs/web/agent-config.md`「一行卡片」写着 104 / 80 的列宽公式和各处的张数，「选择组件的卡片」「Provider 的 logo」写着大字、折行。
- 测试：`apps/web/test/agent-picker.test.ts` 有 `pickerColumns` 一组、`rowCards` 两组（都传 `cols`）；`apps/web/test/preset-picker.test.tsx`（Chromium）的 `openedFurtherDown` 在 1280 宽下断言外层正好 4 张、第 4 张是顶替进来的 Sonnet 5.5 medium。

### 方案

卡片换成等宽字体以后，一张卡的宽度只取决于它的字符数，可以在 `lib/agent-picker.ts` 里用纯函数算出来，不量 DOM：Overpass Mono 每个拉丁字符的宽度是 0.616em（字体的 advance 1232 / unitsPerEm 2000），中文字符回退到系统中文字体，按 1em 算。`rowCards` 从「几列」改成「多宽」：给它这一行能放卡片的宽度和一个算卡宽的函数，从左往右放到放不下为止，`pin` 顶替最后一张，放不下就再让出前面一张。卡片行从 `grid` 改成 `flex`，每张以算出的宽度为基础，平分剩余空间，最多 1.5 倍。

关键决策：

- **卡宽按字符数算，不量 DOM**。理由：`rowCards` 保持纯函数，单测照样写；首帧就能定下张数，不用先画一遍再量（会闪）。否决：canvas `measureText` 或隐藏节点量宽，要等字体加载、在 Node 测试里跑不了。代价是字号、内边距、logo 宽度这些数在 CSS 和 `cardWidth` 里各写一份，靠单测和故事截图对齐（见风险）。
- **`rowCards` 收 `room` 和 `widthOf`，不收具体尺寸**。理由：它只管放几张、谁顶替谁；卡上写什么由组件交给 `cardWidth`。测试可以给每张卡定宽，原来按 `cols` 写的用例换成「每张 100px」照搬。
- **选中的顶替最后一张，宽了再让出前面一张；窄了不多放一张**。和 PRD 一致，也和现在「前面的不动」最接近：选中的进来时露出的张数不会变多。
- **最多放宽 1.5 倍用 `max-width`**：`flex: 1 1 <宽>px; max-width: <1.5 × 宽>px`。满的一行剩下的空间小于一张卡，平分后远不到 1.5 倍；只有两三张时到顶，空处留在「更多」前面。否决：全部放得下就不拉伸，那样差一点放满的行会在「更多」前留一道缝。
- **档位条和 logo 加变体，不改全部清单**。`EffortGauge` 加 `compact`（小柱、没亮的用 `bg-input/45`），`ProviderLogo` 的上移量改成 CSS 变量，卡片里设成等宽字体的值；清单不传，照旧。
- **effort、标签 11px**，不用设计稿的 10.5px：`DESIGN.md` 的字号范围是 11–17px。

### 数据变动

无。不改接口、不改 `API_VERSION`、不改协议。

### 逻辑变动

**`apps/web/src/lib/agent-picker.ts`**

- 常数：`ROW_GAP = 6`（替换 `GAP`），`NARROW_ROW = 480` 不变，`moreWidth` 改成 52 / 44；删掉 `pickerColumns`。
- 新增卡片尺寸常数（和 `Card` 的 class 一一对应，写在一处并注明）：名称 12px（窄 11px）、第二行和标签 11px，左右内边距 8px（窄 6px）、边框各 1px，logo 后间距 0.3em，档位条 21px（5 × 3px + 4 × 1.5px）、它和 effort 之间 6px，标签内边距 4px × 2、边框 2px、标签前间距 6px，`MONO_ADVANCE = 0.616`，名称封顶 20 个字符。logo 宽度 `markWidth(agent)`：claude 1、codex 0.8615（em），未知 Agent 0；`ProviderLogo` 从这里取，不再在 class 里另写一份。
- 新增 `cardFace(card, { entries, followLabel, known })`：卡片上画什么，`{ agent?, name, second, gauge, notes }`，把 `Card` 里现在的推导（`modelLabel`、`shownEffort ?? '默认'`、`followNote`、`自定义`、`设备没有`、`missingModel`）挪过来。`Card` 和 `cardWidth` 都用它，两边不会对不上。
- 新增 `textWidth(text, px)`：逐个字符，东亚宽字符（CJK、全角）按 `px`，其余按 `px × MONO_ADVANCE`。
- 新增 `cardWidth(face, narrow)`：`max(min(名称行, 封顶), 第二行) + 内边距 + 边框`，向上取整。名称行 = logo + 间距 + `textWidth(name, 名称字号)`；第二行 = 档位条（`gauge` 时）+ 间距 + `textWidth(second, 11)` + 每个标签。
- `rowCards`：入参 `cols` 换成 `room`（这一行给卡片的宽度：有 preset 时是组件宽度减「更多」再减一个间距，没有时是整个宽度）和 `widthOf(card: RowCard) => number`。
  - `natural`：顺序（有「跟随」时在最前）里从左往右累加 `widthOf` 和 `ROW_GAP`，取放得下的最长前缀，至少 `follow ? 2 : 1` 张（`least`，和现在的 `slots` 下限一样）。
  - `draw(held)`：`pin` 的卡不在 `natural` 里时 `[...natural.slice(0, max(natural.length, least) - 1), card]`，然后放不下且张数多于 `least` 时，删掉 `pin` 前面那一张，直到放得下。「跟随」在最前、`least` 保证它不被删。
  - `hidden`、`pin` 的返回和 `settledPin`、`pinnedCard` 不变。
- 更新文件顶部和这些函数的注释（「一行放几张」的说法）。

**`apps/web/src/features/agents/ProviderLogo.tsx`**

- 宽度用 `markWidth(agent)`（`style` 给 `width`），高度和 `viewBox` 不变。
- `mt` 里的 `0.167em` 换成 `var(--logo-lift,0.167em)`：Overpass Mono 的大写字母中心在行中线上方 0.1em（ascent 0.883、descent 0.383、大写高 0.7），卡片设 `[--logo-lift:0.1em]`。全部清单不设，照旧。

**`apps/web/src/features/agents/EffortGauge.tsx`**

- 加 `compact?: boolean`：柱高 `[2,4,6,8,10]`、容器 `h-[10px]`、间距 1.5px，没亮的 `bg-input/45`（`rule` 色和 `accent` 底只差 0.01，选中后看不出来）。不传时和现在一样（全部清单）。

**`apps/web/src/features/agents/AgentPicker.tsx`**

- 算宽：`const narrow = width < 480`；`widthOf = (card) => cardWidth(cardFace(card, …), narrow)`；`room = more ? width - moreWidth(width) - ROW_GAP : width`；交给 `rowCards`。`useWidth` 首帧前是 0，`rowCards` 在 0 宽时也至少给 `least` 张，和现在一样。
- 卡片行：`role="radiogroup"` 的容器从 `grid` 改成 `flex min-w-0 flex-1 gap-1.5`，外层也是 `gap-1.5`。每张卡 `style={{ flex: '1 1 <w>px', maxWidth: <1.5w>px }}`，`<w>` 用同一个 `widthOf`。
- `Card`：
  - 外框：`font-mono min-h-[42px] py-1 gap-0.5 rounded-lg border [--logo-lift:0.1em]`，`px-2`（窄 `px-1.5`），`h-full min-w-0`，不再 `w-full`。
  - 选中：`border-foreground bg-accent shadow-[inset_0_0_0_1px_var(--foreground)]`，和 `KindCards` 一字不差；没选中：`border-input bg-card enabled:hover:bg-secondary`。设备没有仍加 `border-dashed`、名称 `text-muted-foreground`。
  - 名称：`text-xs`（窄 `text-[0.6875rem]`）`font-semibold leading-4 wrap-anywhere`；只在超过 20 个字符时会折行。
  - 第二行：`text-[0.6875rem] leading-[14px] gap-x-1.5`；`<EffortGauge compact … />`；标签 `rounded-sm border border-input px-1 leading-3 whitespace-nowrap`（字号随第二行）。
  - 内容改从 `cardFace` 取；`aria-label`、`title` 照旧。
  - 更新 docstring：选中的说法改成和「初始会话」一样的 accent 底。
- 「更多」：`min-h-14` → `min-h-[42px]`，`gap-1` → `gap-px`；「更多」`text-xs leading-4`，`+N` `text-[0.6875rem] leading-[14px]`；宽度仍是 `moreWidth(width)`，`rounded-lg`、虚线和展开时的 `pressed-in` 不变。

**文档**

- `apps/web/DESIGN.md`：「The Chosen Is Pressed Rule」里把 preset 卡从 keeps its face 的例子里拿出来，写成「一排可选的卡片（初始会话的种类、选 Agent 的 preset 卡）选中时是 `accent` 底加墨色描边和 1px 内描边」；「Components」表的 `AgentPicker` 一行改成等宽字体、按名称分宽、accent 底。
- `kb/docs/web/agent-config.md`：「一行卡片」的公式和张数换成按宽度放、最多 1.5 倍、间距 6px、「更多」52 / 44；「选择组件的卡片」写等宽字体和字号；「Provider 的 logo」里折行的说法改成只在名称超过 20 个字符时；张数按故事里量到的写。
- 不改 2026-11-12 的旧 plan。

### 实施步骤

- [x] `test/agent-picker.test.ts`：先写 `textWidth`、`cardWidth`、`cardFace` 的用例和按宽度的 `rowCards` 用例（见下节），原 `pickerColumns` 一组删掉，`rowCards` 原用例的 `cols: n` 换成「每张 100px、`room = n × 106 − 6`」的 helper；跑这个文件，确认新用例失败。
- [x] 改 `lib/agent-picker.ts`（常数、`markWidth`、`cardFace`、`textWidth`、`cardWidth`、`rowCards`），跑通 `pnpm test test/agent-picker.test.ts`。
- [x] 改 `ProviderLogo.tsx`、`EffortGauge.tsx`，确认全部清单的样子没变。
- [x] 改 `AgentPicker.tsx` 的卡片行、`Card`、「更多」。
- [x] 在 Storybook 截图看（`kb/docs/storybook.md`）：新 Issue「模型配置」390 宽和桌面宽、后续会话行（含「跟随」）、合并对话框，浅色深色各一张；核对卡高 42px、名称不折行、logo 和大写字母居中、选中的底色和「初始会话」一样、没亮的档位格看得见。按截图修正尺寸常数（CSS 和 `cardWidth` 一起改）。
- [x] 更新 `test/preset-picker.test.tsx` 的 `openedFurtherDown`：1280 宽下 Sonnet 5.5 medium 可能已经自然排进外层，换一个让它排在外面的宽度或期望，保住「顶替最后一张」的覆盖；跑 `pnpm exec vitest run --project stories test/preset-picker.test.tsx`。
- [x] 跑 `STORIES=IssueFormPage pnpm test:stories`。
- [x] 改 `DESIGN.md`、`kb/docs/web/agent-config.md`。
- [x] 根目录 `pnpm test --changed`、`pnpm typecheck`，提交。

### 测试与验证

| PRD 验收标准 | 怎么验 |
|---|---|
| 等宽字体、名称 12 / 11px、effort 11px | 故事截图；`cardWidth` 用例里字号常数 |
| 20 个字符以内不折行、卡高 42px、同一行一样高 | 故事截图量卡高；浏览器测试里断言外层每张卡 `scrollHeight` 等于 42（可选，放进 `preset-picker.test.tsx`） |
| 卡宽跟着名称走、剩余空间平分 | `cardWidth`：Opus 5.5 比 GPT-6-Astra 窄；截图 |
| 只有两三个 preset 时最多 1.5 倍 | 截图（「还没有 preset」之外，故事里删到剩两个） |
| 合并对话框 640px、6 个 preset 露出 5 张、+1 | `rowCards` 用例：截图里那 6 个 preset 的真实名称和 effort，`room = 640 − 52 − 6`，露出 5 张、`hidden` 1 |
| 390 宽手机、9 个字符以内的名称露出 3 张 | `rowCards` 用例：Opus 5.5、Fable 5.2、Haiku 5.5 窄行，`room` 取故事里量到的「模型配置」行宽减 50；故事截图核对 |
| 选中和「初始会话」一样、没亮的格看得见 | 截图对照两组卡片，浅色深色各一张 |
| 选中的顶替最后一张，宽了前面让出一张 | `rowCards` 用例：前四张窄、`pin` 很宽 → 让出第四张，`pin` 仍在最后；「跟随」行窄到只剩 `least` 时「跟随」不被删 |
| 超过 20 个字符封顶、折行不截断 | `cardWidth` 用例：30 个字符的模型 id 和 20 个字符的一样宽；截图 |
| 各种卡和状态都在，清单和细选不变 | 故事截图；`preset-picker.test.tsx` 原有用例全过 |
| 浅色深色都看得清 | 截图 |

`rowCards` 的新用例另加：中文的「跟随」卡（`followNote` 是「与执行相同」时第二行比名称宽，宽度取第二行）；`room` 为 0 时至少 `least` 张；`hidden` 只数 preset。

### 风险与待定

- **CSS 和 `cardWidth` 两份尺寸**：改了一边忘了另一边，算出来比实际窄，名称会在最后一个字符折行。用 `cardFace` 共用内容，尺寸常数集中在一处并在 class 旁注明；截图核对一次。真比算的宽时，平分的剩余空间会先吃掉误差，只有一行正好放满时才会露馅。
- **手机上 3 张的余量很小**：按公式，Opus 5.5、Fable 5.2、Haiku 5.5 窄行一共要 275px，加「更多」和间距需要行宽至少 325px；新 Issue 的「模型配置」在 390 宽下估计约 332px（页面左右各 16px、配置卡左右各 13px），只余 7px。实现时先在故事里量这一行的实际宽度；不够时可调的只有窄行的内边距（6px → 5px），不要改「更多」的宽度。
- **logo 上移 0.1em 是按字体的 hhea 数据算的**，浏览器若用 OS/2 的数据会差一点，以截图为准微调。
- **中文按 1em 算宽**依赖系统中文字体是全角宽度（PingFang SC、Noto Sans SC 都是）；只影响「跟随」卡和标签，误差会被剩余空间吃掉。

## 合并时的调整（2026-11-18）

这份 plan 和 Issue 80（手机上卡片两列两行、「更多」成下面一整条）同时做，合并进 master 时两边都保留：视口不窄于 640px 时照本文按名称分宽排成一行；手机上（视口窄于 640px）照 Issue 80 排成两列两行、格宽一样，卡片换成本文的等宽小卡（字号、42px 高、`accent` 底的选中、小一号的档位条），字号和内边距用宽的那档，名称放不下用省略号。所以 PRD 里「390 宽的手机上露出 3 张」「手机上不截断」两条只在桌面那种一行的排法里成立，手机上不适用。规则以 `kb/docs/web/agent-config.md`「一份配置从哪来」「怎么写」为准。
