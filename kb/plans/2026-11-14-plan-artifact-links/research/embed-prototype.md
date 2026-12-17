---
created: 2026-11-14
tags:
  - plan-review
  - artifacts
  - prototype
---

# 内嵌预览原型：量页面尺寸、改框高度、拖动缩放

为[第二期：内嵌预览](../inline-preview.md)做的原型。原型代码和全部截图在 `tmp/2026-11-14-plan-artifact-preview/proto/`（不进版本库，结果表在 `results/matrix-3.md`），这里只留结论和两张截图。

## 怎么测的

两个回环端口模拟 app 源和沙箱源，Playwright 跑 Chromium 和 WebKit，两条路径：

- **本机**：app 页里 `<iframe sandbox="allow-scripts" src=…>`，响应头仿 Server 的文件地址（`Content-Security-Policy: sandbox allow-scripts; frame-ancestors 'self'`）。
- **托管**：app 页 → 沙箱源的壳（`allow-scripts allow-same-origin`，照 `apps/web/sandbox/frame.ts`）→ `srcdoc` 的 `sandbox="allow-scripts"` 框，沙箱站点的 CSP 照抄 `sandboxCsp`。

测试页：普通长页面、`min-height:100vh`、`height:100vh` 的应用布局、`height:110vh`、加载后延迟长高、改了框高度之后又长高、完整文档、宽页面（1800）、自带 CSP meta 的页面，以及 #68 的真实设计稿 `d-cards-and-list.html`（页面片段，前面补 `PAGE_SKELETON`）。

## 结论

1. **尺寸能拿到**：在文档末尾追加一段脚本，ResizeObserver 和 load 时把 `{vibenchPageSize: {w, h, vw, vh}}` 发给父窗口。两个浏览器、两条路径都通。托管路径上壳只转发内层框窗口发来的这条消息，转成 `{v: 1, type: 'size', w, h, vw, vh}` 发给 app。
2. **不用升沙箱消息的版本**：现有的 `readShellMessage` 对 `size` 返回 undefined，旧 app 直接忽略。但 `SandboxView` 到 `rendered` 之后就不读消息了，新 app 要另开一条读 `size` 的路。
3. **改框高度的规则（converge）**：框从 1280×800 开始，只增不减，上限 2560×16000，最多改 12 次；改完 500ms 内又报上来的溢出量不小于上一次增量的一半，就当作 vh 造成的反馈，不再跟。结果：

   | 页面 | 最终尺寸 |
   |---|---|
   | 普通长页面 | 1280×3000 |
   | `min-height:100vh`、`height:100vh` | 1280×800 |
   | `height:110vh` | 1280×880（截掉 88px，不再循环） |
   | 加载后延迟长高 | 1280×2520 |
   | 改高度之后又长高 | 1280×3200（改了 2 次） |
   | 宽页面 | 1800×900 |
   | 自带 CSP meta | 1280×800（脚本被挡，没有报上来） |
   | #68 设计稿 | Chromium 1280×3891，WebKit 1280×3909（差别来自字体换上的时机） |

   被否决的两种规则：页面脚本自己标记「这次是改框引起的」，在 Chromium 的托管路径上会误判；「视口一变就不跟」会漏掉字体换上之后长出来的几 px。
4. **交互 16 项检查在四种组合里全部通过**：默认适应宽度；未进入时滚轮滚动外层页面；点一下进入；进入后滚轮以指针为中心缩放、不滚动外层；拖动平移、不选中外面的文字；+ 放大 1.25 倍、− 缩小；适应宽度复位；Esc、点外面退出；在未进入时按下拖动会同时进入并平移；双击打开；外面的文字仍能选中。外框高度固定，尺寸陆续报上来时正文不跳。

## 留给实现的问题

- **页面自带的 CSP meta 会挡住注入的脚本**：定为去掉页面自带的 CSP 和 refresh meta，和托管查看器现有的 `sandboxDocument` 一样。
- **`scrollHeight` 不会小于视口**：比 800 矮的页面下面会留白。改用文档的实际高度（`documentElement` 的 `getBoundingClientRect().height`）和 `scrollHeight` 里更合适的那个，实现时验证。
- **触控板左右滑**：原型里忽略了。定为在操作状态下用来水平平移，上下滑和双指捏合缩放。

## 截图

![默认：适应宽度](shots/default.png)

![进入操作状态、放大后](shots/zoomed.png)
