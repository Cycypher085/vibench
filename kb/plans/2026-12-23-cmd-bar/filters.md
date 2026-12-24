---
created: 2026-12-23
tags:
  - deck
  - coordinator
  - shortcuts
  - design
  - web
---

# cmd bar：筛选条件进输入框，并且记住

> 用户已批准（2026-12-23，A1-3、A5-1，E:164），已实施（T9），2026-12-23 发布到 live（1.2.12-local.202612231516，T10）。现在的行为见 `kb/docs/web/home-and-projects.md`「快捷键和 cmd bar」。
>
> 接着[快捷键和 cmd bar](index.md)做，只写和已经上线的不同的地方。[可以操作的原型](mockups/cmd-bar.html)已改成这份方案的样子。

## PRD

### 背景

cmd bar 上线后用户提了两点（2026-12-23）：

- ⌘L 里按 Tab 会换到某个 Project，但输入框里看不出来，也没有一个键能直接回到全部，只能继续按 Tab 转一圈。
- 每次打开都回到「全部」。一直在看同一个 Project 时，每次都要重新选。

⌘K 按类型筛选，问题一样。

### 功能与交互

#### 条件写在输入框里

- 换到某个 Project（⌘L）或某一类（⌘K）后，它的名字作为一个标签出现在输入框最前面，后面接着打字。「全部」没有标签。
- tabs 那一行保留，和标签始终一致：按 Tab、Shift+Tab 或点 tab，标签跟着换。tabs 仍然不移位。
- 有标签时不显示输入框的提示文字。否则每按一次 Tab，提示文字都要跟着标签的宽度左右挪。
- 名字太长时截断，最多占输入框的 45%。

#### 去掉条件

- 光标在输入框最前面时按一次退格，去掉标签，回到「全部」。所以没打字时按一次就行；打了字先删字，再按一次去掉标签。
- 按住退格连删，删完字就停，不会顺带去掉标签。松开再按才去掉。
- 点标签上的 × 也行，光标留在输入框里。
- 有标签、没打字时，最下面的按键说明末尾多一句「退格 回到「全部」」。

#### 记住上次的条件

- ⌘L 记住选的 Project，⌘K 记住选的类型，各记各的。一换就记，不管之后是 Esc、点外面，还是选中一个离开。
- 去掉条件也算一次选择：下次打开是「全部」。
- 记在这个浏览器里，刷新和重开都在，和 ⌘K 的排序、分组一样。
- 打的字不记，每次打开输入框里只有标签。
- 记住的条件优先于现在所在的 Project：在 B 的页面上按 ⌘L，仍然只列 A。当前 Project 的 tab 仍排在「全部」后面，所以退格再按 Tab，就是只看当前 Project。
- 默认选中的还是第一个不是「当前」的，但只在筛出来的里面找。所以 ⌘L 加回车去的是记住的 Project 里的那一个，没有条件时才和原来一样。

#### 条件里没有东西时

- ⌘K：记住的那一类已经没有了，写「没有等你处理的 Flags」。别的类还有时，下面加一个按钮「看「全部」里的 7 个」，按 Enter 就是点它。这样不会因为上次只看 Flags，漏掉现在等着的 Questions。
- ⌘L：记住的 Project 没有进行中的、最近 7 天也没有结束的 Coordinator 时，它本来就没有 tab，这次显示「全部」。记住的不清掉，它又有了 Coordinator 时照旧筛选，除非用户在这之间换过。

### 不做的事

- ⌘P 没有条件可选，不变。
- ⌘K 不加按 Project 筛选。直接打 Project 的名字已经能筛。
- 不能同时选两个条件。
- 条件不跟着账号走，换一个浏览器要重新选。

### 验收标准

1. ⌘L 按 Tab 换到一个 Project，输入框最前面出现它的名字；再按 Tab，名字跟着换，tabs 没有移位。
2. 按一次退格，标签没了，列表回到「全部」。
3. 打几个字再按住退格，字删完后标签还在；松开再按一次才去掉。
4. 筛到 Project A，按 Esc，换一页再按 ⌘L，仍然只列 A。选中一个离开、刷新页面以后也一样。
5. 去掉条件后关掉，再打开是「全部」。
6. ⌘K 换到 Flags，上面五条同样成立，并且不影响 ⌘L 记住的 Project。
7. ⌘K 记住 Flags，处理完所有 Flags 再打开，写着「全部」里还有几个，按 Enter 看到它们。
8. 用输入法拼字时按退格，只删拼音，不去掉标签。

## Tech Design

### 方案

只改 Web 的 `Bar` 和 `lib/cmd-bar.ts`。标签就是现在的 `tab`，不另存一份状态：`tab` 不是「全部」时画标签。记住的值并进已有的 `vibench.cmd-bar.v1`。

### 数据变动

没有表的变动。`localStorage` 的 `vibench.cmd-bar.v1` 多两个字段，旧的值照样读得懂：

```ts
interface BarView {
  sort: 'newest' | 'oldest';
  grouped: boolean;
  /** ⌘L 上次的 Project id，ALL 是「全部」。 */
  project: string;
  /** ⌘K 上次的类型，ALL 是「全部」。 */
  kind: '' | 'question' | 'flag' | 'review';
}
```

`kind` 不认识、`project` 不是字符串时按「全部」。

### 接口变动

HTTP 接口不变，`API_VERSION` 不加。`lib/cmd-bar.ts`：

```ts
/** 先读出现在存着的再改，两个窗口各改一项时不互相盖掉。 */
export function keepBarView(page: Page, changed: Partial<BarView>): void;
/** 这次按键去掉条件：不是按住连发的退格，光标在最前面，没有选中文字。 */
export function clearsFilter(event: { key: string; repeat: boolean }, field: { selectionStart: number | null; selectionEnd: number | null }): boolean;
```

> 以上是给用户确认的决定，实现时要偏离先问用户。以下是实现细节，可以按实际调整。

### 逻辑变动

- 从合入了 `cmd-bar-followups`（T7）的 master 开始做。它给 `Bar` 加了 `stay`（选中「当前」那一行时用），⌘L 的 `link` 多带 `writeTo`，选中后目标页的输入框接光标。输入框、tab 和筛选的代码它没动。按 Enter 选中记住的 Project 里的行，也要走这条路。
- `Bar` 加两个可选的 props：打开时的 tab，和换 tab 时的回调。`Coordinators` 传 `project`，`Attention` 传 `kind`，`Projects` 不传。`setTab` 的四个入口（Tab、点 tab、「看「全部」里的 N 个」、去掉标签）都走同一个函数，在那里记住。
- **还没读到列表时，⌘L 只有「全部」一个 tab**。这时按 Tab 不能把「全部」记下来，否则记住的 Project 就丢了。`query.data` 是 `undefined` 时不换也不记。
- 记住的 Project 没有 tab 时，`tabbed` 已经会退回「全部」。只是退回，不写 `localStorage`。
- `press` 里拼字的判断在最前面，退格放在它后面。带 ⌘ 或 Option 的退格同样处理。
- `nothingFound`：没打字、tab 不是「全部」时也给出 `all`。Enter 点那个按钮的代码已经有。
- 标签画在 `.cb-box` 里、`input` 前面，名字取自选中的 tab。× 是 `tabIndex={-1}` 的按钮，`aria-label` 是「去掉 vibench，看全部」。`input` 的 `aria-label` 在有标签时是「在 vibench 里找 Coordinator：名字或 #编号」。样式取原型的 `.cb-chip`。
- 文档：`kb/docs/web/home-and-projects.md`「快捷键和 cmd bar」里「每次都从「全部」和空输入框开始」和「⌘K 的排序和分组记在这个浏览器」两处。

### 实施步骤

- [x] `lib/cmd-bar.ts`：记住和读回、`clearsFilter`、`nothingFound`，测试先行
- [x] `CmdBar.tsx`、`cmd-bar.css`：标签、退格、×、按键说明
- [x] 两个故事和文档

### 测试与验证

- `test/cmd-bar.test.ts`：旧的值、不认识的值、只改一项时别的不变；退格的几种情况（按住连发、光标不在最前、选中了文字）；某一类空了时给出「全部」的个数。
- `DeckPage.stories.tsx` 的 ⌘K 故事：换到 Flags 后关掉再打开还在，退格回到「全部」。`CoordinatorList.stories.tsx` 的 ⌘L 故事：记住 Project 以后，加回车去的是它里面的。跑 `STORIES=DeckPage,CoordinatorList pnpm test:stories`。
- 截一两张图和原型比，其余由用户在浏览器里确认。
