---
created: 2026-12-16
tags:
  - web
  - deck
  - coordinator
---

# 开工选项面板：看得见配置文件的内容，换用新的模型选择器

设计稿：[mockups/start-options.html](mockups/start-options.html)，可以点。

## PRD

### 背景

在 Deck 输入框里点「选项」开工时，各项都写着「按配置文件」，用户不知道是哪份文件、里面写了什么。选模型用的还是旧的三个下拉框，和 Issue 会话设置里带信号强度的选择器不一样。面板里的「Router」「Router Provider」也让人困惑：用户认识的是 Coordinator。

### 目标

打开「选项」就知道这次开工会用什么配置、它从哪来、自己改了哪几项。

### 功能与交互

**来源**

- 第一行写「以下来自全局配置文件 `~/.agents/coordinator.yaml`」，或者项目配置文件、内置配置。右边是「重新读取」。
- 路径旁有 info 图标，点开说明：有全局和项目两份文件，项目里有就整份用项目的；当前项目是哪种情况；这里的改动不写回文件。
- 文件写错、读不到或有不认识的内容时，直接用一行字写出来，不藏在图标里。

**两组**

- **Coordinator**：模型、读项目、Worker 中途通知、Guidelines。前三项能改。Guidelines 只能看，info 图标说明它是什么、为什么不能在这里改、想改怎么办。
- **Worker**：模型、Roles，都只能看。Roles 展开后列出每个分工的模型、说明和备选。
- 每组名字旁有一句说明，info 图标展开详细说明。
- 面板里不出现「Router」「Provider」。

**改动**

- 改过的项变蓝，旁边写「原来是 …」和「恢复」。改回和配置文件一样就算没改。
- 有改动时才出现蓝底提示：改了几项、哪几项、只对这次开工生效，右边「全部恢复」。没改时没有提示条。
- 收起面板后，按钮写「选项 · 改了 N 项」。

**选模型**

- 和 Issue 会话设置里的是同一个选择器：preset 卡片、「更多」、「细选」。第一张卡是跟随配置文件。
- 只列 Claude 订阅的 preset，卡片上不写「订阅」，「细选」里没有 Provider。

**其他情况**

| 情况 | 显示 |
|---|---|
| 正在读 | 「正在读配置文件…」，仍可以直接开工 |
| 读不到（设备离线等） | 原因和「再读一次」。三项仍可以单独指定，没指定的开工时按配置文件 |
| 配置文件里的模型用不了 | 写出原文和原因，提示选一个能用的 |
| 还没选 Project | 「先选 Project，才知道用哪份配置文件」 |

**手机首页的「新建 Coordinator」**（`/v1` 迁移后，它是手机上唯一的开工入口；桌面只有 `/?new=1` 会打开它）：换新选择器，隐藏 Provider，Router 改称 Coordinator。那里最后一步才选项目，所以不列配置内容；为某个项目单独选模型时，写出那个项目现在用的模型。

### 不做的事

- 不在面板里改 Worker 的模型、Roles 和 Guidelines，不写回配置文件。
- 不删 Provider 的支持。怎么让用户用 Claude API Key 另想，见 `kb/todo.md`。
- 不改工作页等别处的「Router」字样。

### 验收标准

1. 打开选项能看到来源文件、各项的值、Roles 和 Guidelines，和真正开工后用的一致。
2. 没改时没有提示条；改一项后变蓝并出现蓝底提示；恢复后都消失。
3. 点配置文件旁的 info 图标，能看到两份文件的关系和当前项目的情况。
4. 选模型用新选择器；弹层里打开「细选」，对话框在弹层上面，选完或取消后弹层还在。
5. 面板和手机的新建菜单里没有「Router」「Provider」。
6. 390 像素的手机新建菜单、768 像素的 Deck 都没有横向溢出。

## Tech Design

### 方案

开工前 Web 拿不到配置内容，所以新增一个只读接口，读文件和选模型走开工的同一套代码，再由面板显示。

- **预览不因为 Agent 检查失败而报错**：开工要求 Claude 检查有答复；预览在没有答复时用 Server 已知的模型目录，未知的模型标 `catalog_unknown`。预览用 60 秒内的目录缓存，开工照旧强制检查。
- **草稿仍只存改过的项**，开工请求不变。「改了几项」由草稿和读到的配置比出来，和文件一样的不算。
- **隐藏 Provider 用一个常量** `COORDINATOR_PROVIDER_CHOICE = false`，选择框的代码留着。刷新前交接的旧草稿里如果是 Claude API，恢复时改回订阅。
- **选择器加 `providerLocked`**，不另写一个。Issue 等处不传，行为不变。
- 备选：在 `GET /api/deck/projects` 里一起返回配置。否决，那个接口只读库，不该等设备。

### 数据变动

无。

### 接口变动

- `GET /api/deck/preference?projectId=<id>` → `DeckPreferenceResponse { preference: CoordinatorPreference }`，不写库、不改文件。`overrides` 总是空。错误：404 `not_found`，503 `dispatcher_offline`，422 `coordinator_device_not_local`、`coordinator_device_home_unknown`。
- `API_VERSION` 119 → 120。
- Coordinator 包加 `previewPreference(target, catalog): Promise<Preference>`。
- `AgentPicker` 加 `providerLocked?: boolean`。

### 风险与待定

- 「细选」是另一个对话框，弹层原来的 `z-[60]` 会盖住它，要一起放到同一层，靠先后顺序叠。
- 别的分支也可能用 120，合并时谁后合谁再加一。
- 发布到 live 要更新 Server，会结束会话，先问用户。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- `apps/server/src/domain/coordinators.ts` 的 `prepare` 调 `preparePreference`，后者（`packages/coordinator/src/preference/runtime.ts`）读两份文件、检查模型目录、合成配置，模型全都用不了就报错。
- `apps/web/src/features/deck/StartOptions.tsx` 是面板，`lib/deck-composer.ts` 管草稿和请求。`features/coordinator/Models.tsx` 是两个入口共用的旧选择器。

### 逻辑变动

- **Coordinator 包**：`inspectPreference` 可以接收现成的目录；`previewPreference` 合成配置，不要求有能用的模型。
- **Coordinator 的模型不受 Codex 影响**（实际页面验证时发现，改在 `packages/coordinator/src/preference/resolve.ts`）：设备没装 Codex 时，配置里写错的 Coordinator 模型原来报「未取得模型列表」，现在报「这台设备上没有」。开工的报错和重新读取也跟着变准。
- **Server**：读模型目录的代码提成一个方法，开工和预览共用，区别只在是否强制检查、Claude 没答复时是否报错。加路由和查询校验。
- **Web**：
  - `lib/start-preference.ts`：来源怎么写、当前是哪种情况、有什么问题、改了哪几项，都是纯函数。
  - `StartOptions.tsx` 按两组重写；`Models.tsx` 换成弹层里的 `AgentPicker`。
  - `AgentPicker`、`AgentPickerDialog`、`PresetList`、`lib/agent-picker.ts` 支持 `providerLocked`。
  - `CoordinatorHomePage.tsx` 和 `RouterModeChoice.tsx` 改称呼、隐藏 Provider。
  - 读配置失败不自动重试：设备离线时立刻说明原因，面板上有「再读一次」。
  - 假 Server 加 `getDeckPreference`，和开工共用同一份合成。
- **文档**：`kb/docs/server-api.md`、`kb/docs/web/home-and-projects.md`、`kb/docs/web/agent-config.md`、`kb/docs/storybook.md`、`kb/todo.md`。

### 实施步骤

- [x] HTTP 类型
- [x] Coordinator 包和 Server 的预览接口，`API_VERSION`
- [x] 选择器的 `providerLocked`
- [x] 面板、草稿规则、假 Server
- [x] 手机的新建菜单
- [x] 故事、文档
- [x] 收尾检查和实际页面验证

### 测试与验证

- **接口**（Server，`bun test`）：两份都没有、只有全局、项目替换全局、项目写错、模型用不了、Claude 检查失败各一条；预览的配置和随后真正开工的一致；预览不写库；设备离线 503。
- **规则**（Web，Vitest）：来源和当前情况的每种组合；改动的计数；旧草稿的 Claude API 改回订阅；`providerLocked` 时不出现「订阅」。
- **对照**：假 Server 的预览和 `effectivePreference` 一致。
- **故事**（Chromium）：改一项再恢复；弹层里打开「细选」、取消、选定，弹层还在，对话框没有被盖住（查重叠处的点时要先让弹层接收指针：Radix 会让下层不接收，`elementFromPoint` 就看不见它）。
- **实际页面**：在 `pnpm stack` 的真实 Server 和 Dispatcher 上看预览和开工是否一致；390、768 像素和桌面宽度截图。
