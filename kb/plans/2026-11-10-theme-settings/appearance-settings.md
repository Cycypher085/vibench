---
created: 2026-11-10
tags:
  - web
  - server
  - design
  - theme
  - settings
---

# 二期：外观设置页

属于 [信号配色总 plan](index.md)，依赖 [一期：信号色和待你处理的分类筛选](signal-colors.md)。信号色、色板和分配、可配置项、四个分类都在总 plan 的「各期共用的概念」里，这里不再重复。

## PRD

### 背景

一期以后，颜色有了固定含义，但用的都是默认配色。下面几种情况都只能改代码：

- 用户有红绿色弱，分不清验收通过（绿）和没通过（红）。
- 在强光下看手机，浅色的框看不清。
- 觉得某个原因放错了分类，比如认为「验收会话没有给出结论」应该算「出了问题」。

### 目标

用户在外观设置页里，从固定色板给每个可配置项换颜色、选预设方案、把原因改归到别的分类。改了马上生效，存在账号上，手机和电脑一起变，下次打开时第一帧就是改过的颜色。

### 功能与交互

#### 入口

- 账号菜单的「外观」一节，在「自动 / 浅色 / 深色」下面加一行「颜色和分类」，点了进入外观设置页。桌面的下拉菜单和手机的底部菜单都加。
- 页面的面包屑是「外观」。

#### 页面布局（手机优先）

从上到下：

1. **明暗**：自动 / 浅色 / 深色，旁边写「只影响这台设备」。和菜单里的是同一个设置，改哪边都一样。
2. **方案**：三张卡片，选中的那张是黑色粗边。卡片下面写「选一个方案再微调。颜色存在账号上，手机和电脑一起变，改了马上生效」。
   - **信号楼**（默认）：总 plan 里的默认配色。
   - **色弱友好**（不靠红绿区分）：完成类改成蓝，包括回合完成、设备在线、可以收尾、To Merge、Done、验收通过；进行中改成青，包括工作中和 In Progress；出错仍是红。红和蓝在红绿色弱下也分得开，工作中的灯还会呼吸，能和别的灯区分。
   - **高对比**（户外、强光）：颜色和信号楼一样，但框线换成灯的颜色、文字更深、底色更饱和。深色模式下也更醒目。
   - 在当前方案的基础上改过颜色时，当前方案的卡片上写「已微调」。
   - 改过颜色以后再换方案，改过的颜色会被丢掉，所以先在卡片下面问一句：「换成「色弱友好」会丢掉你改过的 3 处颜色，分类归属不变。」按钮是「换方案」和「先不」。没改过颜色时直接换。
3. **Agent 的灯**：四行，工作中、等你、完成、出错。
   - 每行有一个圆灯样张、名字、一句说明（比如工作中写「也用于启动中、整理回报、发送中、时间线电流」），右边是当前颜色的按钮，比如「蓝」。
   - 下面一行小字：「空闲（白灯）和已停止（熄灭）不能改」。
4. **待你处理的分类**：四张卡片，出了问题、要你决定、停下来了、可以收尾。
   - 每张卡片有方形色标、分类名、原因个数和当前颜色按钮，下面用一行字列出归在这一类的原因。
   - 点卡片上的「改归属」，展开这一类的原因列表。每个原因右边是一个下拉框，可以选四个分类之一。选了马上生效，这个原因就移到另一张卡片里。
   - 改过归属的原因后面写「默认：停下来了」这样的小字。
   - 分类不能增删、不能改名。
5. **工作流状态**：七行，Backlog、To Do、In Progress、In Review、To Merge、Done、Cancelled。每行有方形色标的样张和当前颜色按钮。说明写「牌子前的方形色标和看板列头的色带」。
6. **验收结论**：三行，通过、不通过、待你确认。样张是结论标签。
7. **全部恢复默认**：
   - 按钮下面写「只恢复颜色和分类归属，明暗不变」。
   - 按下后先在原地问一句：「恢复成信号楼的默认配色？你改过的 5 处颜色和 1 个原因的归属都会还原。」按钮是「恢复默认」和「先不」。
   - 什么都没改过、用的也是信号楼时，这个按钮不能点。

和当前方案不一样的项，颜色名后面写「已改」。

#### 选色弹层

- 点任何一项的颜色按钮，从底部弹出选色弹层。标题是「「要你决定」的颜色」，下面一行写「每格上半是浅色、下半是深色时的样子。选了马上生效。」
- 色板一共 12 格，一行 3 格。
  - 每格的上半画浅色、下半画深色时的样子：灯是一个圆灯加这一项的名字，其余各项是方形色标加一个用这种颜色画的小标签，标签上写这一项的名字。
  - 每格下面写颜色名，右边写「当前」，或者同组里正在用这个颜色的项，比如「停下来了」。
  - 当前颜色那一格是黑色粗边。
- Agent 的灯不能选灰，因为灰灯和熄灭分不开，所以只有 11 格。
- 点一格，马上生效，页面上的样张和弹层里的「当前」都跟着变，弹层不关。
- 底部按钮是「恢复默认（琥珀）」和「完成」：恢复默认改回当前方案里这一项的颜色，完成关闭弹层。
- 允许两项用同一种颜色，弹层里会写出和谁同色，但不拦着。

#### 桌面

- 宽度 1024 像素起分成两栏，左边是设置，右边是固定不动的样张。样张用的是真实组件：几行会话（工作中、等你回答、空闲）、四种分类的待你处理框、首页待你处理的几行、七种工作流牌子、三种验收结论。
- 样张只显示当前明暗。想看另一种，就在同一页最上面切换明暗；选色弹层里每种颜色本来也同时画出了浅色和深色。

#### 生效、保存与同步

- 每一次改动都马上在这台设备上生效，并立刻保存到账号上。不需要点保存。
- 保存失败时，颜色改回上一次保存的样子，在页面最上面说明原因，比如「没有保存上：连不上主机。颜色已经改回去了。」
- 托管页面连接中断、不确定有没有保存上时，说「不确定有没有保存上」，然后重新读取一次，以读到的为准。
- 在一台设备上改了，另一台设备上开着的 Vibench 页面不用刷新就会跟着变。那台设备当时如果离线，重新连上后会补上。
- 下次打开时，第一帧就是改过的颜色，不会先闪一下默认配色。在登录页和托管页面的配对页、连接页，用的也是这台设备上一次看到的颜色。
- 明暗仍然按设备保存，不进账号。

#### 改了以后哪里会变

- 一期里所有按含义上色的地方都跟着变：灯、电流、待你处理的框和标签、筛选条、读数、工作流牌子和看板列头、验收结论、herdr。
- 原因改归属以后，筛选条的计数、每一行的颜色、Issue 栏的框都按新的分类显示。
- 光标、选中文字、焦点框、plan 批注、提醒框、故障框、设备的琥珀牌子不受影响。

### 不做的事

- 不能自由取色，也不能调明度或饱和度。
- 不能增删分类、改分类名，原因也不能单独选颜色。
- 方案不能自己新建或命名，只有三个内置方案。
- 「色弱友好」和「高对比」不能叠加。
- 不做配色的导出和导入，也不按项目、按设备分别设置颜色。
- 桌面的样张不同时显示浅色和深色。

### 验收标准

- [x] 从账号菜单的「外观」能进入外观设置页，手机和桌面都可以。
- [x] 把「工作中」改成青：不点保存，会话列表的工作中灯和时间线电流马上变成青色。
- [x] 同一个账号在另一台设备上开着首页，不刷新，读数「Agent 在工作」的灯也变成青色。
- [x] 关掉页面再打开，第一帧就是青色，没有先闪成蓝色。
- [x] 选色弹层里每种颜色都同时画出浅色和深色的样子；Agent 的灯没有灰色可选。
- [x] 把「验收会话没有给出结论」改到「出了问题」：首页这一行变成红色标签，计入「出了问题」的筛选数，Issue 栏的框是红框。
- [x] 选「色弱友好」：验收通过的标签、To Merge 和 Done 的色标变成蓝，In Progress 变成青。
- [x] 选「高对比」：待你处理的框线变成灯的颜色，框里文字比信号楼深。
- [x] 改过颜色以后换方案，会先在原地问一句；按「先不」，什么都不变。
- [x] 全部恢复默认以后回到信号楼的默认配色和默认归属，明暗不变。
- [x] 保存失败时颜色改回去，页面最上面有原因。
- [x] 光标、选中文字、焦点框、plan 批注的颜色不受任何设置影响。

## Tech Design

### 现状

- **一期留下的东西**（`apps/web/src/`）：
  - `index.css`：色板层 `--hue-<色>-<用法>`，6 种颜色，每个值有 `-light` 和 `-dark` 两个原始值；分配层 `--sig-<项>-<用法>`，写在 `:root`；项类 `.sig-<项>`；`--s-*` 四个 Tailwind 颜色。
  - `lib/signal-scheme.ts`：`Hue`、`SignalSlot`、`DEFAULT_SCHEME`、`slotClass`。
  - `lib/attention.ts`：`attentionCategory(reason, overrides?)`。
  - `app/signal-scheme.ts`：`useCategoryOf()`，只按默认归属判断。
- **明暗**：
  - `lib/theme.ts`：`THEME_KEY`、`readThemeChoice`、`saveThemeChoice`，存在 localStorage，包在 try/catch 里。
  - `app/theme.tsx`：`ThemeProvider` 和 `useTheme`。
  - 首帧脚本在 `apps/web/index.html:15-28`，和 `lib/theme.ts` 手工保持一致。
  - `test/web-build.test.ts:168` 和 `test/build/hosted-build.test.ts:248` 断言脚本里有这个键。
  - 托管构建把这段脚本抽成 `assets/theme-<hash>.js` 异步加载（`build/web-build.ts:122-132`），CSP 是 `style-src 'self' 'unsafe-inline'`（`:87`），所以运行时插入 `<style>` 是允许的。
- **菜单**：`components/app-header.tsx`。桌面下拉的明暗切换在 `:424-439`（Radix RadioGroup），手机底部菜单在 `:538-556`（ToggleGroup）。
- **路由**：`app/routes.tsx`、`app/paths.ts`。登录后的页面都在 `AppLayout`（`app/AppLayout.tsx`）下面。
- **账号级设置的先例**：Claude 运行方式。
  - 表：`apps/server/src/db/schema.ts:1000` 的 `claudeRuntimeSettings`，字段 `userId` 主键、`settings` JSON、`updatedAt`。
  - 服务：`src/domain/claude-runtime.ts` 的 `ClaudeRuntimeSettingsService`。`get` 没有行时返回内置默认加 `customized: false`；`save(null)` 删除这一行。
  - 路由：`src/http/app.ts:545-549` 的 `GET/PUT /api/claude-runtime-settings`。
  - 请求体校验：`src/http/schemas.ts:128` 的 `saveClaudeRuntimeSettingsBody`。
  - 类型：`packages/http/src/claude-runtime.ts`。
  - Web 端：`lib/query-keys.ts:42`、`app/queries.ts:118`、`lib/api/client.ts`，Storybook 的假 Server 是 `storybook/fake-server/claude-runtime.ts`。
- **推送**：
  - `packages/http/src/stream.ts` 的 `PushEvent`。Server 端由 `src/bus.ts` 的 `WebEventBus.publish` 发给所有推送通道；一台 Server 只有一个主人（`src/domain/queries.ts` 的 `ownerUserId`）。
  - Web 端在 `lib/sync.ts` 按 `type` 写缓存。重新连上（ready）时，除推送维护的查询以外全部重新读取（`:629`）。

### 方案

总体做法：

- Server 加一张账号级的外观表，只存三样东西：方案、在方案基础上改过的颜色、改过的原因归属。Server 提供读和存两个接口，存完推一个 `appearance.updated`。
- Web 把方案、改过的颜色合成实际配色，生成一段覆盖分配层的 CSS，放进 `<style id="vibench-signals">`。同时把这段 CSS 存进 localStorage，首帧脚本照着插进去。
- 归属经 `useCategoryOf()` 交给一期已经写好的组件。
- 设置页只负责改设置。

关键决策：

1. **只存差异**：
   - 存 `{ preset, colors, reasons }`，`colors` 只记和方案不同的项，`reasons` 只记和默认不同的原因。
   - 理由：以后新加可配置项或原因时，老用户自然得到默认值；「已改」「已微调」「恢复默认」也都靠差异判断。
   - 否决的做法：像 Claude 运行方式那样存完整的设置。新加一项时还得迁移。
2. **配色在 Web 合成，Server 只校验取值**：
   - Server 不知道方案的内容，也不知道默认值。默认值和方案都只写在 Web 的 `lib/signal-scheme.ts`。
   - 理由：配色只影响显示。Server 只要保证存进去的都是认识的项、颜色、原因和分类。
3. **覆盖分配层，不改组件**：
   - 生成的 CSS 形如 `:root:root{--sig-work-lamp:var(--hue-teal-lamp);…}`，只写实际配色和默认不同的项。
   - 用 `:root:root` 提高具体度：首帧插入的 `<style>` 在样式表之前，同样是 `:root` 会被 `index.css` 盖掉。
   - 高对比时，每一项都写，edge、ink、ground 改用公式：
     - edge 取 `var(--hue-<色>-lamp)`；
     - ink 取 `color-mix(in oklab, var(--hue-<色>-ink), var(--foreground) 45%)`（实现时由 oklch 改成 oklab：在 oklch 里混，色相会转向墨色的色相，浅色下红字变紫）；
     - ground 取 `color-mix(in oklch, var(--hue-<色>-ground), var(--hue-<色>-lamp) 18%)`。
   - `--foreground` 在浅色和深色下方向相反，所以同一个公式在两种明暗下都会加深对比。
   - 否决的做法：在 `<html>` 上逐个 `style.setProperty`。首帧脚本得把这些逻辑再抄一遍，而现在它只需要插一段字符串。
4. **生成的 CSS 只用认识的取值拼**：
   - 托管页面不信任主机给的内容，所以 Web 拿到设置后，先按自己认识的方案、项、颜色、原因、分类过滤一遍，不认识的键和值直接丢掉，再用这些枚举值拼 CSS，绝不把主机给的字符串原样放进去。
   - localStorage 里存的是 Web 自己拼好的 CSS。
5. **首帧缓存**：
   - 键是 `vibench.signals.v1`，值是上一次生成的 CSS 文本，没有改动时是空串。
   - 每次应用都会写入。读写都包在 try/catch 里，和 `lib/theme.ts` 一样。
   - 首帧脚本读到非空字符串，就插一个 `<style id="vibench-signals">`。
   - 只用一个键，不分主机：托管页面先看到的是上一台主机的颜色，读到这台主机的设置后马上换掉。
6. **保存的并发**：
   - 每次改动都用完整的新设置去 PUT。
   - mutation 用同一个 `scope: { id: 'appearance' }` 排队，保证按点击顺序到达，最后一次为准。
   - 先经 `lib/sync.ts` 乐观写入缓存，失败时回滚到发送前的值，再读一次。
   - 否决的做法：按项分别发 PATCH。接口多一倍，换方案、恢复默认又要另写。
7. **推送事件带完整设置**：
   - `{ type: 'appearance.updated', appearance }`。`lib/sync.ts` 直接写缓存，不推送维护，所以重新连上时会被重新读取，补上离线期间的改动。
   - 否决的做法：只靠窗口重新获得焦点时重新读取。两台设备同时开着时，另一台不会马上变，不满足 PRD。
8. **桌面样张只显示当前明暗**：
   - 要在亮色页面里画出暗色组件，面板的所有 token 和分配层都得在子元素上重算一遍，Tailwind 的 `dark:` 变体还会认 `<html>` 的属性，改动面太大。
   - 选色弹层的两半只用 `-light` 和 `-dark` 原始值画简单的样张，不用真实组件，所以做得到。

### 数据变动

**数据库**（`apps/server/src/db/schema.ts`）：新表 `appearance_settings`。

```ts
export const appearanceSettings = sqliteTable('appearance_settings', {
  userId: text().primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  settings: text({ mode: 'json' }).$type<AppearanceSettings>().notNull(),
  updatedAt: text().notNull(),
});
```

- 用 `pnpm db:generate` 生成迁移，先读 `apps/server/AGENTS.md` 的「迁移」。
- 只是新建表，没有旧数据要迁移。没有行就等于信号楼加零改动。

**HTTP 类型**（`packages/http/src/appearance.ts`，新文件，从 `index.ts` 导出）：

```ts
export type AppearanceHue = 'red' | 'orange' | 'amber' | 'yellow' | 'lime' | 'green' | 'teal' | 'blue' | 'indigo' | 'purple' | 'pink' | 'grey';
export type AppearanceSlot = 'work' | 'ask' | 'done' | 'fault'
  | 'cat-fault' | 'cat-decide' | 'cat-stopped' | 'cat-wrapup'
  | 'wf-backlog' | 'wf-todo' | 'wf-in-progress' | 'wf-in-review' | 'wf-to-merge' | 'wf-done' | 'wf-cancelled'
  | 'verdict-pass' | 'verdict-fail' | 'verdict-needs-user';
export type AppearanceCategory = 'fault' | 'decide' | 'stopped' | 'wrapup';
export type AppearancePreset = 'signal' | 'colorblind' | 'contrast';
export interface AppearanceSettings {
  preset: AppearancePreset;
  /** Only the slots changed from the preset. */
  colors: Partial<Record<AppearanceSlot, AppearanceHue>>;
  /** Only the reasons moved from their default category. */
  reasons: Partial<Record<AttentionReason, AppearanceCategory>>;
}
/** GET /api/appearance; PUT answers the same. No row: signal, nothing changed, customized false. */
export interface Appearance { settings: AppearanceSettings; customized: boolean; updatedAt: string | null }
/** PUT /api/appearance. null drops the row: back to the default. */
export interface SaveAppearanceInput { settings: AppearanceSettings | null }
```

- `stream.ts` 的 `PushEvent` 加 `| { type: 'appearance.updated'; appearance: Appearance }`。
- 一期 Web 自己的 `Hue`、`SignalSlot` 改成从这里转出的别名（AGENTS 规定 HTTP 结构只在 `packages/http` 声明）。

**接口版本**：

- `API_VERSION` 加 1。
- `apps/server/src/http/api-contract.ts` 加两条路由，再加一个 `API_APPEARANCE` 常量，写明接口、推送事件和 `null` 的含义。
- 在根目录运行 `pnpm api:contract --record --base HEAD`。
- `packages/http`、`packages/connection` 的改动按 AGENTS 单独提交，并在提交说明里写原因。

**色板补齐**（`apps/web/src/index.css`）：补上另外 6 种颜色的 `-light`、`-dark` 原始值和明暗指向。数值取自设计稿的选色弹层：

| 色 | 浅色 lamp / edge / ground / ink | 深色 lamp / edge / ground / ink |
|---|---|---|
| `orange`（45） | 0.68 0.18 / 0.78 0.12 / 0.96 0.04 / 0.47 0.14 | 0.74 0.17 / 0.58 0.13 / 0.28 0.05 / 0.86 0.09 |
| `lime`（125） | 0.78 0.17 / 0.82 0.13 / 0.97 0.045 / 0.45 0.1 | 0.82 0.17 / 0.62 0.12 / 0.27 0.045 / 0.86 0.1 |
| `teal`（195） | 0.65 0.11 / 0.8 0.07 / 0.965 0.02 / 0.43 0.08 | 0.72 0.11 / 0.55 0.08 / 0.27 0.035 / 0.85 0.07 |
| `indigo`（275） | 0.55 0.17 / 0.76 0.09 / 0.965 0.02 / 0.42 0.15 | 0.66 0.15 / 0.52 0.12 / 0.27 0.045 / 0.84 0.08 |
| `purple`（305） | 0.58 0.17 / 0.78 0.09 / 0.965 0.025 / 0.43 0.15 | 0.7 0.15 / 0.55 0.12 / 0.27 0.045 / 0.85 0.08 |
| `pink`（350） | 0.66 0.17 / 0.8 0.09 / 0.965 0.025 / 0.47 0.15 | 0.74 0.15 / 0.57 0.12 / 0.28 0.045 / 0.86 0.08 |

每格是 `L C`，色相是括号里的数，写成 `oklch(L C H)`。

**浏览器存储**：localStorage 的 `vibench.signals.v1` 存 CSS 文本。

### 逻辑变动

**Server**：

- `src/domain/appearance.ts`（新）：`AppearanceSettingsService(db, now, bus)`。
  - `get(userId): Appearance`：没有行时返回 `{ settings: { preset: 'signal', colors: {}, reasons: {} }, customized: false, updatedAt: null }`。
  - `save(userId, settings | null): Appearance`：写入，或者在 `null` 时删除；然后 `bus.publish([{ type: 'appearance.updated', appearance }])`，返回 `get` 的结果。
  - 写法照 `ClaudeRuntimeSettingsService`。
- `src/http/schemas.ts`：
  - 加 `saveAppearanceBody`：`z.object({ settings: appearanceSettings.nullable() }).strict()`。
  - `appearanceSettings` 是 strict object：`preset` 是 enum；`colors` 是 `z.partialRecord(slotEnum, hueEnum)`；`reasons` 是 `z.partialRecord(z.enum(ATTENTION_REASONS), categoryEnum)`。
  - 枚举的取值写成常量数组，并用 `satisfies readonly AppearanceHue[]` 之类的写法和 `@vibench/http` 的类型对齐。
- `src/http/app.ts`：
  - `AppDeps` 加 `appearanceSettings`。
  - 加 `GET /api/appearance` 和 `PUT /api/appearance`，PUT 经 `readBody(c, saveAppearanceBody)`。
- `src/runtime.ts`：创建服务，并传给 app。

**Web 的数据**：

- `lib/api/client.ts`：`getAppearance()`、`saveAppearance(input)`。
- `lib/query-keys.ts`：`appearance: ['appearance'] as const`。
- `app/queries.ts`：
  - `useAppearance()`，`staleTime: Infinity`。推送和重新连上会让它更新。
  - `useSaveAppearance()`，`scope: { id: 'appearance' }`。`onMutate` 记下旧值，再经 sync 写入新值；`onError` 经 sync 写回旧值，并 invalidate；`onSuccess` 经 sync 写入响应。
- `lib/sync.ts`：
  - 加 `case 'appearance.updated'`。
  - 加一个公开方法 `appearance(next: Appearance)` 给 mutation 用。
  - 不按 `updatedAt` 比较，后到的为准。理由：只有一个人在改，同一台设备的保存又是排队的；按时间比较的话，「恢复默认」的响应和推送没有 `updatedAt`，反而会被丢掉。

**Web 的配色**：

- `lib/signal-scheme.ts`：
  - `Hue`、`SignalSlot` 改成 `@vibench/http` 的别名。
  - 加 `HUES`（12 种，按色板顺序，每种有中文名）。
  - 加 `PRESETS: Record<AppearancePreset, { label; note; colors: Partial<Record<SignalSlot, Hue>>; contrast: 'normal' | 'high' }>`：
    - `colorblind` 的 colors 是 `{ done: 'blue', 'cat-wrapup': 'blue', 'wf-to-merge': 'blue', 'wf-done': 'blue', 'verdict-pass': 'blue', work: 'teal', 'wf-in-progress': 'teal' }`。
    - `contrast` 的 colors 是 `{}`，contrast 为 high。
  - 加 `LAMP_SLOTS`：不能选灰的四项。
  - 加 `sanitizeAppearance(unknown): AppearanceSettings`：只留下认识的键和值，不认识的方案当成 signal。
  - 加 `resolveScheme(settings): { scheme: Record<SignalSlot, Hue>; contrast }`。
  - 加 `schemeCss(resolved): string`：按决策 3 生成；全是默认、并且不是高对比时返回 `''`。
  - 加 `changedColors(settings)`、`changedReasons(settings)`：给「已改」「已微调」和恢复默认的提示计数用。
  - 都是纯函数。
- `lib/signal-cache.ts`（新）：
  - `SIGNALS_KEY = 'vibench.signals.v1'`、`readSignalCss`、`saveSignalCss`，写法照 `lib/theme.ts`。
  - `applySignalCss(css)`：找到或创建 `<style id="vibench-signals">`，放在 `<head>` 的最后，然后设 `textContent`。它只操作 DOM，单独放一个函数。
- `apps/web/index.html` 的首帧脚本：在主题之后加几行，读 `vibench.signals.v1`，非空就插 `<style id="vibench-signals">`。注释写明要和 `lib/signal-cache.ts` 一起改。
- `app/signal-scheme.ts`：
  - 加 `useAppliedSignals()`：读 `useAppearance()`；数据变了就 sanitize、resolve、生成 CSS，然后 `applySignalCss` 和 `saveSignalCss`。用 `useLayoutEffect`，避免多画一帧旧颜色。
  - `useCategoryOf()` 改成读 `useAppearance().data`，经过 sanitize 后把 `settings.reasons` 交给 `attentionCategory`。
- `app/AppLayout.tsx`：调用 `useAppliedSignals()`。登录页和托管页面不调用，只用首帧插进去的缓存。

**设置页**：

- `app/paths.ts` 加 `appearance: () => '/appearance'`，`app/routes.tsx` 加路由。
- `components/app-header.tsx`：
  - 在桌面 RadioGroup 下面加一个 `DropdownMenuItem asChild`，内容是 `Link` 到 `paths.appearance()`，图标用 `Palette`，文字「颜色和分类」。
  - 手机 ToggleGroup 下面也加一行同样的链接。
- `pages/AppearancePage.tsx`（新）：
  - 用 `TopBar` 加 `WIDE_PAGE`。
  - 1024 起两栏：左边是设置，右边是 `sticky top-4` 的样张。
- `features/appearance/`（新）：
  - `ThemeChoiceRow`：复用 `useTheme`。
  - `PresetCards`：换方案前的确认用 `CautionBox` 加按钮，遵守 DESIGN 的 The Ask In Place Rule。
  - `SlotRow`：样张、名字、说明、颜色按钮和「已改」。
  - `CategoryCards`：「改归属」展开后，每个原因一个原生 `<select>`，按 DESIGN 写成字段的样子。
  - `SwatchSheet`：用 `ui/sheet.tsx`，3 列网格。
    - 每格两半的背景用 `--card-light`、`--card-dark` 原始值，字的颜色用 `--foreground-light`、`--foreground-dark`。
    - 每一半的容器用内联 style 把 `--s-lamp/edge/ground/ink` 设成 `var(--hue-<色>-<用法>-light)` 或 `-dark`。
    - 里面画一期的 `Lamp` 或 `SignalMark`，再加一个 `CategoryTag` 样式的小标签。这几个组件加一个只给弹层用的 `swatch` 属性：带上它时不挂项类，颜色从容器的 `--s-*` 继承，也不加夜间的光晕。
  - `ResetAll`。
  - `Sample`：用真实组件的样张。
  - 所有改动都调用 `useSaveAppearance` 传入完整的新设置。失败的说明用 `NoticeLine`，放在页面最上面。

  `--card-light`、`--card-dark`、`--foreground-light`、`--foreground-dark` 在一期没有，这一期在 `index.css` 的 `:root` 补上，值就是现在 `--card`、`--foreground` 在两种明暗下的值。

**文档**：

- `kb/docs/server-api.md`：加「外观」一节，写两个接口和推送事件。
- `kb/docs/web/home-and-projects.md`：改「主题」一段，写颜色存在账号上、首帧缓存，以及设置页在哪里。
- `apps/web/DESIGN.md`：加 The Meaning Stays Rule：颜色可以换，含义不换；新代码一律按项取色。并加上设置页。
- `apps/web/AGENTS.md`：「主题只看 `<html data-theme>`」这一条补上首帧还会插配色缓存，改 `lib/signal-cache.ts` 时一起改 `index.html`。

### 实施步骤

- [x] 1. `packages/http/src/appearance.ts`、`PushEvent`，单独提交。
- [x] 2. Server：表、迁移、`AppearanceSettingsService`、schema、路由，连同 `test/appearance.test.ts`（先写测试）；`API_VERSION`、`api-contract.ts`、`pnpm api:contract --record --base HEAD`。
- [x] 3. Web 的纯函数：`lib/signal-scheme.ts` 的方案、sanitize、resolve、`schemeCss`，`lib/signal-cache.ts`，连同逻辑测试（先写测试）。
- [x] 4. `index.css` 补齐 12 种颜色和纸色、墨色的两个原始值；首帧脚本；构建测试的断言。
- [x] 5. 数据层：api、query、sync、`useAppliedSignals`、`useCategoryOf`；假 Server 的 `storybook/fake-server/appearance.ts` 和推送。
- [x] 6. 设置页和选色弹层，菜单入口，故事。
- [x] 7. 文档，截图存档。

### 测试与验证

**Server**（`pnpm exec vitest run test/appearance.test.ts`）：

- 没有行时，GET 返回 signal、空的改动、`customized: false`。
- PUT 后 GET 读到同样的内容，`updatedAt` 是 `now()`；PUT `null` 以后回到默认。
- 不认识的项、颜色、原因、分类、方案，以及多余的字段，都回 400。
- PUT 后 bus 收到一条 `appearance.updated`，内容和响应一样。

**Web 逻辑**（`pnpm test:logic`）：

- `test/signal-scheme.test.ts`：
  - `resolveScheme` 的叠加顺序：默认，然后方案，然后改动。
  - `colorblind` 下 done 是 blue、work 是 teal。
  - `schemeCss` 在默认时返回空串，改了一项时只写这一项的 4 行，高对比时每一项都按公式写。
  - `sanitizeAppearance` 丢掉不认识的键和值，生成的 CSS 里只会出现 `HUES` 里的名字（用一个夹带 `;}body{` 的值验证）。
  - `changedColors` 和 `changedReasons` 的计数。
- `test/signal-cache.test.ts`：读写会抛错的存储时不抛出，键名和首帧脚本里的一致（读 `index.html` 文本）。
- `test/attention.test.ts`：改过归属的原因计入新的分类。
- `test/web-build.test.ts`、`test/build/hosted-build.test.ts`：首帧脚本里有 `vibench.signals.v1`；托管构建的那段脚本插 `<style>` 不违反 CSP（`pnpm test:build`）。

**故事**：

| PRD 验收 | 故事和断言 |
|---|---|
| 入口 | `components/app-header.stories.tsx`：桌面下拉和手机底部菜单里都有「颜色和分类」，链接指向 `/appearance` |
| 马上生效 | `pages/AppearancePage.stories.tsx`：点「工作中」，在弹层里选青；样张里工作中灯的背景等于 `--hue-teal-lamp`；假 Server 收到的 PUT 是 `{ colors: { work: 'teal' } }` |
| 另一台设备 | 首页故事：假 Server 推一条 `appearance.updated`（work 改成 teal），读数「Agent 在工作」灯的颜色跟着变 |
| 首帧 | `test/build` 里加一项：预先在 localStorage 写好缓存，再打开构建产物，第一次绘制前 `#vibench-signals` 就在 |
| 选色弹层 | 弹层有 12 格；给灯选色时是 11 格，没有灰；每格两半的背景分别是浅色和深色的纸色 |
| 改归属 | 设置页故事：把 acceptance_missing 改到「出了问题」；首页故事读同一个假 Server，这一行的标签是红色，「出了问题」的计数加 1 |
| 方案 | 选色弱友好后，验收通过的标签是蓝色；选高对比后，待你处理框的边线颜色等于这个分类的 lamp |
| 换方案前确认 | 有改动时点另一个方案，出现 CautionBox；点「先不」后没有发出 PUT |
| 恢复默认 | 点「全部恢复默认」后确认，PUT 的是 `{ settings: null }`；明暗还是原来的 |
| 保存失败 | 假 Server 让 PUT 回 500，颜色回到原来的，最上面出现「没有保存上」 |
| 不变的颜色 | 一期的「全局 / 信号色」故事里，加上 teal 设置后，`caret-color` 仍然等于 `--hand` |

**实机**：

- 在 `dev` 组里，两个浏览器窗口登录同一个账号，在一个窗口里改颜色，另一个窗口不刷新就跟着变。
- 在手机的托管页面上改颜色，然后杀掉 App 再开，确认不闪。2026-11-11 部署到 live（`私有归档·2026-11-11-ts-deploy.md`）后用户实机验过，通过。
- 用 Chrome DevTools 的 Rendering → Emulate vision deficiencies（Deuteranopia、Protanopia），在 Storybook 里看信号楼和色弱友好下的首页、Workbench 截图。色弱友好下，完成类和出错类要分得开。

截图存到 `tmp/<日期>-appearance-settings/`。

### 风险与待定

- **方案的具体配色**：「色弱友好」的映射和「高对比」的三条公式都是初稿。实现时先在 Storybook 里按上面的方法看过；分不开或者对比不够，就调映射或公式里的百分比，同时改这份 spec 的数值，并告诉用户。
- **托管页面首帧**（2026-11-11 验收后改写）：托管构建的主题脚本是 async 的。WebKit 对首次绘制前就下载好的 async 脚本，要等入口运行完才运行；它下载慢时 React 也会先画。所以托管入口在 React 渲染前自己按缓存插配色（`applyKeptSignalCss`），首帧脚本见到已有就不插。加载提示那一帧可以是默认配色。`pnpm test:build`「首帧的配色」守着（含 WebKit），见 `私有归档·2026-11-11-ts-p2-fix.md`。
- **一个缓存键不分主机**：托管页面在两台主机之间切换时，第一帧是上一台主机的颜色，读到当前主机的设置后马上更正。可以接受，不另外处理。
