# SelComment · 元素评论（Chrome 插件 + 内嵌 JS 组件）

在任意网页上**点选元素 / 划选文字**就能就地写评论，评论按页面保存在本机。
两种形态共用同一份核心（`src/core.js`），能力完全一致：

| 形态 | 产物 | 怎么用 | 适合 |
|---|---|---|---|
| **Chrome 插件**（MV3） | `extension/` | `加载已解压的扩展程序` → 点工具栏图标 | 任意页面（含别人的线上页）、跨站聚合、不被页面改造影响 |
| **内嵌 JS 组件**（单文件） | `embed/sel-comment.js` | 页面加一行 `<script src="sel-comment.js">` | 自己的原型 / 站点，**看的人不用装任何东西**、手机上也能用 |

> 起因：做 HTML 原型评审时，往页面里塞了一个「元素评论」小部件（`<script src="sel-comment.js">`）。
> 后来觉得每次都要改源码引入太麻烦，又做了插件版；现在两边合到一份核心，改一处两边同时生效。

---

## 特性

- 🎯 **选择模式**：类 Chrome DevTools 元素拾取，hover 显示标签 + `cssPath`，点一下就在元素旁弹出评论卡
- ⌥ **按住 Alt 临时拾取**：不用点任何按钮，按住 `Alt`（macOS 的 Option）就是选择模式，松手退出 —— 专治「一点页面，弹层就关了」
- 🪟 **不弄丢页面弹层**：我们自己的 UI 不外漏鼠标 / 键盘 / 焦点事件（window 捕获阶段拦截），也不抢页面焦点 —— 在开着下拉菜单、弹窗的页面上标注时，它们不会被「点到外面」或 `blur` 关掉，弹窗的**聚焦陷阱**也抢不走评论框的焦点
- 🧱 **评论状态下屏蔽页面交互**：选择模式 / 评论卡开着时，一层全屏屏蔽层盖住整页 —— 页面收不到 hover、点击、键盘（`Esc` 只归我们，不再顺手把页面弹层/Modal 关掉）；写评论时滚轮也不滚页面
- 💬 **划词评论**：拖选任意文字 → 浮出「复制 / 评论」工具条
- 📍 **锚点分级**：`data-anchor`（页面可显式标注的业务锚点）→ `data-selc-m` 标记 → `cssPath` → 失效明说（不会乱指位置）
- 🗂 **按页面归档**：评论存 `chrome.storage.local`，按完整 URL 分组，跨站跨页、清缓存不丢
- 📦 **评审轮次归档（历史）**：`复制全部` / `复制全部并归档` / `归档` 三个动作；**归档 = 把这一批评论按「复制全部」的文本口径存成一条文本文档，同时把它们从评论列表里移走**（页面上图标消失、当前页/全部里都不再出现，只留在历史里）—— 一轮评论 → 复制给 AI/领导 → 归档掉 → 直接开下一轮，每轮都留档可查
- 📋 **带上下文复制**：复制出来的文本自带页面 / 链接 / 元素 / path / 摘录 / 评论
- 🛡 **零准入**：只申请 `activeTab` + `scripting` + `storage`，**不申请 `<all_urls>`**，装上不会自动跑在任何页面
- 🧩 **样式隔离**：UI 全在 Shadow DOM 里，页面 CSS 进不来，我们也不污染页面（两类页面级 `!important` 都兜住了）
- ⌨️ 快捷键 `Alt+Shift+C` 开 / 关（可在 `chrome://extensions/shortcuts` 改）；按住 `Alt` 临时进入选择模式

## 一、Chrome 插件

### 安装

#### 方式 A：从 Release 下载（不想 clone 仓库就用这个）

1. 打开 [Releases](https://github.com/yxc023/sel-comment-extension/releases/latest)，下载 `sel-comment-extension.zip`
   （稳定直链：<https://github.com/yxc023/sel-comment-extension/releases/latest/download/sel-comment-extension.zip>）
2. 解压到一个固定目录（比如 `~/sel-comment-extension/`，**别解压完又删掉**，Chrome 是直接从该目录加载的；`manifest.json` 就在解压出来的根目录）
3. 打开 `chrome://extensions` → 打开右上角「**开发者模式**」
4. 点「**加载已解压的扩展程序**」→ 选上一步解压出来的目录（里面有 `manifest.json` 的那层）
5. 工具栏出现 🟠 气泡图标（在拼图菜单里把它「固定」出来更方便）

> 为什么不是 `.crx`：Chrome 稳定版会拦掉非商店来源的 `.crx` 安装，所以直接发解压目录的 zip，走「加载已解压的扩展程序」。

#### 方式 B：从源码加载（改代码 / 开发时用）

1. 打开 `chrome://extensions` → 打开右上角「**开发者模式**」
2. 点「**加载已解压的扩展程序**」→ 选本仓库的 `extension/` 目录
3. 工具栏出现 🟠 气泡图标（在拼图菜单里把它「固定」出来更方便）

> 想用在 `file://` 打开的本地原型页：扩展「详情」→ 打开「**允许访问文件网址**」。

### 用法

| 操作 | 效果 |
|---|---|
| 点工具栏图标（或 `Alt+Shift+C`） | 在当前页**开启 / 关闭**；角标 `ON` 表示已开启；同一 tab 内跳转或刷新会自动保持开启 |
| 右下角 🎯 选择模式 | 鼠标变十字，hover 出元素标签 + path，点一下即弹出评论卡 |
| 按住 `Alt` / `Option` | 临时进入选择模式（不点任何按钮，所以页面弹层不会被关掉）；松开退出；按住期间按了别的键（如 Option+字母）会自动放弃 |
| 拖选文字 | 选区上方浮出「⧉ 复制 / 💬 评论」 |
| 提交评论 | 元素旁出现 💬 图标（多条带计数），点开就是就地评论卡：定位 / 复制 / 删除 |
| 👁 图标 | 显示 / 隐藏评论图标 |
| ⇕ 展开全部 | 一次展开 / 收起所有评论卡 |
| 💬 评论栏 | 右侧抽屉：**当前页 / 全部 / 历史** 三个 tab、定位 / 复制 / 删除；底部按钮跟着 tab 走 —— 评论 tab 是「复制全部 / 复制全部并归档 / 归档 / 清空（本页或全部）」，历史 tab 是「清空历史」 |
| `Esc` | 退出选择模式 / 关评论卡 / 关面板 / 收起选区工具条 —— **只在我们真的消费时才拦**，不泄露给页面 |
| ✕ | 关闭插件（当前 tab）；评论仍保存在存储里 |

「复制」的输出长这样，贴给别人自带上下文：

```
【页面】元素评论 · 测试页
【链接】http://127.0.0.1:9411/fixture.html
【元素】button · 发出意向
【path】#submit-btn
【摘录】发出意向
【评论】这个按钮文案不清楚，建议改成「发送意向单」
```

## 二、内嵌 JS 组件

把 `embed/sel-comment.js` 拷到你的站点，页面里加一行就行（自带样式、零依赖、自动挂载）：

```html
<!-- 可选：配置 -->
<script>
  window.SEL_COMMENT_CONFIG = {
    storageKey: 'my-page-comments-v1',            // localStorage key（默认 sel-comment-v1）
    exclude: '.no-comment',                       // 这个容器里不参与拾取（默认）
    route: () => location.hash.slice(1) || 'index.html',  // 页面标识（默认 location.href）
    title: () => document.title,                  // 页面标题（默认 document.title）
    auto: true,                                   // 加载即挂载；false 则等 SelComment.init()
  };
</script>
<script src="sel-comment.js"></script>
```

老配置名仍然认：`pageFile()` → `route`，`pageLabel()` → `title`，`legacyKeys` 会按顺序兜底读旧 key。

| 配置 | 默认 | 说明 |
|---|---|---|
| `storageKey` | `'sel-comment-v1'` | localStorage key，存的是评论**数组** |
| `legacyKeys` | `[]` | 迁移用：当前 key 为空时依次尝试这些旧 key |
| `exclude` | `'.no-comment'` | 加了该 class 的容器内不参与拾取（连祖先也不会被选中） |
| `route()` | `location.href` | 页面标识（写进 `【链接】`，也是「当前页」的划分依据） |
| `title()` | `document.title` | 页面标题（写进 `【页面】`） |
| `auto` | `true` | 加载即挂载；`false` 时手动 `SelComment.init()` |

API（`window.SelComment`）：

```js
SelComment.init() / destroy()              // 挂载 / 撤掉（重复 init 幂等）
SelComment.refresh()                       // 重算图标 / 评论栏
SelComment.setPicker(true|false) / togglePicker()
SelComment.openPanel() / closePanel() / togglePanel()
SelComment.setIconsVisible(true|false)     // 显示 / 隐藏图标
SelComment.setExpandAll(true|false)        // 展开 / 收起全部评论卡
SelComment.getComments() / getCurrentComments()
SelComment.getArchives()                   // 历史归档（[{ id, createdAt, page, scope, count, text }]）
SelComment.archiveCurrent()                // 归档当前列表（按复制口径生成文本 + 把评论移出页面，返回记录）
SelComment.clearCurrent()                  // 清空当前页评论（不动归档）
SelComment.commentToText(comment)          // 评论 → 带上下文的文本
SelComment.config                          // 当前生效的配置
```

> 内嵌版 = 同一份核心代码，只是把存储换成 `localStorage`、页面标识换成可配置的 `route()` / `title()`。

## 评审轮次：复制 / 归档 / 历史

典型评审工作流：一个页面留一批评论 → 复制给 AI / 领导改 → **归档掉这一轮** → 直接下一轮。
评论栏底部三个动作：

| 按钮 | 做了什么 |
|---|---|
| **复制全部** | 把当前列表（当前页 / 全部，跟 tab 走）按「复制全部」的文本口径复制到剪贴板；**不归档、不动评论** |
| **复制全部并归档** | 复制 + 归档，一个动作做完 |
| **归档** | 只归档、不复制 |

**归档 = 两件事一起做**：

1. 把这一批评论按「复制全部」的同一口径（每条带 `【页面】【链接】【元素】【path】【摘录】【评论】`，多条用 `──────────` 分隔）生成一份**文本文档**，存成一条归档记录；
2. **把这批评论从评论列表里移走** —— 页面上的 💬 图标消失，「当前页 / 全部」里都不再出现，只在「历史」里可查（= 从当前页和全部页里删掉这条评论）。

归档进「**历史**」tab（评论栏第三个小标签，带条数徽标）：

- 每条归档显示：时间、条数、范围（本页 / 全部）、页面标题，以及**归档当时的文本全文**（等宽 `pre`，可滚动）
- 可对单条归档 **复制 / 删除**；历史 tab 底部有 **清空历史**
- 历史里删除归档 = 删掉这份记录，**不会把评论放回页面**；
- 「清空本页 / 清空全部」只是清评论（不归档、不留档）；**清空评论不影响历史归档**

存储位置：

- 插件版：`chrome.storage.local` 的 `selc:v1` → `{ comments: [...], archives: [...], updatedAt }`
- 内嵌版：`localStorage[storageKey]` 存评论数组；归档存 `localStorage[storageKey + ':archives']`（如 `sel-comment-v1:archives`）
- 一条归档：`{ id, createdAt, route, page, scope: 'page' | 'all', count, text }`

## 评论状态下如何屏蔽页面交互（借鉴的业界做法）

调研了两类主流实现：

| 流派 | 代表 | 做法 | 取舍 |
|---|---|---|---|
| **截图标注** | Marker.io / BugHerd / Usersnap / Pastel | 先截图，再在截图上画框写字 —— 页面根本不参与交互 | 天然屏蔽一切，但拿到的是静态图，看不到页面后续状态 |
| **实时 DOM 标注** | 开源扩展 [astralfragment/margin](https://github.com/astralfragment/margin)、Chrome DevTools 元素拾取 | 盖一层自己的覆盖层 + 在 window 捕获阶段拦事件 + 用 `elementsFromPoint` 反查页面元素 | 保留真实 DOM 锚点与实时状态，需要把「屏蔽」做细 |

本项目是实时 DOM 流派，采用了 margin 里这几条经过实战的做法：

1. **全屏屏蔽层**（Shadow DOM 里的 `.sc-blocker`，`pointer-events:auto`，z-index 低于我们自己的控制条 / 评论卡）—— 鼠标事件根本到不了页面元素，页面 CSS `:hover` 也不会触发。
2. **`elementsFromPoint` 命中测试** —— 覆盖层盖在最上面时，`elementsFromPoint(x,y)` 仍会返回下层页面元素，过滤掉 host 就是真正被指的元素；不用把覆盖层藏起来再 `elementFromPoint`（那会闪烁且丢掉 hover 状态）。
3. **window 捕获阶段 shield** —— `pointerdown/mousedown/mouseup/click/keydown/...` 在 window 捕获阶段 `stopImmediatePropagation()`（+ 必要的 `preventDefault()`），比页面挂在 `document` / 容器上的监听都早；我们自己 UI 里的事件在宿主冒泡阶段截住，不外漏。
4. **Esc 语义**：只有「我们这层确实有东西要关」才消费 `Esc`（并 `preventDefault + stopPropagation`）—— 选择模式 → 评论卡 → 评论栏 → 选区工具条 → 选中锚点；页面自己的弹层该关就关，我们绝不顺手替它关。到最后一档（只是清锚点）时，如果页面有 `dialog:modal` / `:popover-open` / 全屏，或焦点在页面输入框里，`Esc` 让给页面。
5. **原生 `<dialog>.showModal()` 适配**：modal dialog 打开时 dialog 外面的一切都是 `inert`，所以我们的 host 会**跟着搬进 dialog 里** —— 标注过程中页面才弹出的 dialog 也跟（`toggle` / `close` / `fullscreenchange` 事件 + 每次重算都 `adoptHost()`）；dialog 关了、host 被页面删了，也自动搬回 `body`。
6. **window 捕获阶段 shield + shadow 内 replay**：`pointerdown/up`、`mousedown/up`、`click`、`dblclick`、`auxclick`、`contextmenu`、`touchstart/end` 在 window 捕获阶段就 `stopImmediatePropagation()`（页面挂在 document 捕获阶段的监听也看不到），然后往 deep target **重放一份非 `composed` 的事件副本**，让我们 shadow 里的按钮 handler 照常跑；`defaultPrevented` 也回传给原事件。
7. **不抢页面输入框的键**：焦点在页面输入框里时，按住 `Alt` 只进入拾取而不 `preventDefault`，按住期间按下别的键会自动放弃拾取（不破坏 Option+字母 打字符）。
8. 没用的：`inert` 属性 —— 给页面加 `inert` 会把正在聚焦的输入框 `blur` 掉，反而触发「blur 关弹层」，所以不用。

## 两种形态的差异（只剩存储与页面标识）

交互、屏蔽、锚点、样式隔离全是同一份 `src/core.js`，两边**完全一致**；只有适配器不同：

| | 内嵌版 | 插件版 |
|---|---|---|
| 适配器 | `src/embed-adapter.js` | `src/extension-adapter.js` |
| 引入方式 | 页面加一行 `<script>`（零安装） | 点图标按需注入（不改页面） |
| 存储 | 页面 `localStorage[storageKey]` | `chrome.storage.local`（不跟站点抢存储，清缓存不丢，能跨页聚合） |
| 页面标识 | 可配置的 `route()`，默认 `location.href` | `location.href` + 路由轮询 |
| 工作范围 | 只有你自己引入它的页面 | 任意页面（含别人的线上页） |
| 宿主 id | `#selc-host` | `#selc-ext-host` |
| 关掉方式 | `SelComment.destroy()` | 点控制条 ✕ / 工具栏图标 / 快捷键 |
| 原生隔离 | 同世界（页面能 tamper 原生 API / 你的对象） | 隔离世界（原生 API 干净，页面看不见你） |

细节备注：

- `cssPath` 只在 **id 唯一** 时用 `#id`，class 会过滤掉哈希类 / 状态类（`usableClass()`），必要时加 `:nth-of-type()`；
- 被评论的元素会打一个不可见的 `data-selc-m` 属性，定位时优先用它 —— 刷新页面也能找回来；
- 页面可以给稳定区块加 `data-anchor="业务ID"`（唯一才生效，比如 `<button data-anchor="intent:submit">`），React 重渲染也能定位回去；
- content script 的隔离世界里没有 `CSS.escape`，所以只接受「安全字符」的 id / class，不做转义；
- 宿主元素用内联 `!important` 锁死 `position/width/height/display/visibility/z-index` —— 页面的 `#selc-host{display:none!important}` 这类规则也盖不住（内联 important > 作者 important）；
- 样式表走构造样式表（`CSSStyleSheet.replaceSync` + `adoptedStyleSheets`），页面 `style-src` CSP 限制不到。

## 权限与隐私

```json
"permissions": ["activeTab", "scripting", "storage"]
```

| 权限 | 用途 |
|---|---|
| `activeTab` | 点图标 / 快捷键时才临时拿到当前 tab 的注入权 —— 不申请任何宿主权限 |
| `scripting` | 注入 `content.js` |
| `storage` | 评论 + 历史归档（`local`，key `selc:v1`）+ 每个 tab 的开关态（`session`） |

- 评论**只在本机**，没有网络请求、不上传、不收集账号（也不猜「是谁写的」）；
- 页面侧留下的痕迹：宿主 `#selc-ext-host`（内嵌版是 `#selc-host`，0×0，z-index 最大）、`html[data-selc-picker]` / `html[data-selc-block]` 属性、被选元素上的 `data-selc-m` 属性；**关闭时 host / 页面样式 / 拾取属性全部撤掉**。

## 目录结构

```
sel-comment-extension/
├── src/                      # ★ 只改这里
│   ├── core.js               #   共享核心（UI / 锚点 / 拾取 / 屏蔽层 / 面板）
│   ├── extension-adapter.js  #   插件适配器（chrome.storage + window.__SELC_EXT__）
│   └── embed-adapter.js      #   内嵌适配器（localStorage + SEL_COMMENT_CONFIG + window.SelComment）
├── scripts/build.mjs         # 拼产物：适配器 + core → 两个单文件（零依赖，纯字符串拼接）
├── extension/                # ★ 插件（加载这个目录）
│   ├── manifest.json         #   MV3：activeTab + scripting + storage，快捷键 Alt+Shift+C
│   ├── background.js         #   开关状态机、注入、角标、tab 跳转后续开
│   ├── content.js            #   【生成】extension-adapter + core
│   └── icons/icon16|48|128.png
├── embed/
│   └── sel-comment.js        # ★ 内嵌版单文件【生成】embed-adapter + core
├── test/
│   ├── package.json          #   只依赖 playwright-core
│   ├── helper.mjs            #   找 Chrome for Testing + 启动带插件 / 不带插件的上下文
│   ├── e2e.mjs               #   插件 E2E（50 项断言）
│   ├── embed.e2e.mjs         #   内嵌版 E2E（29 项断言）
│   ├── smoke-real.mjs        #   任意 URL 的烟雾脚本
│   ├── fixture.html          #   插件测试页
│   ├── embed-fixture.html    #   内嵌版测试页（带「恶意 CSS」验证隔离）
│   └── screenshot*.png
└── package.json              # npm run build / npm test
```

### 开发

```bash
npm run build      # src/ → extension/content.js + embed/sel-comment.js（改完 src 必跑）
cd test && npm i   # 第一次
npm test           # 插件 E2E(50) + 内嵌版 E2E(29)
```

## 验证

### 自动化 E2E（真实 Chrome）

```bash
cd test && npm i
node e2e.mjs         # 插件版 50/50
node embed.e2e.mjs   # 内嵌版 29/29
```

#### 插件版（50 项）

用 `playwright-core` 起真实 Chrome（`launchPersistentContext` + `--load-extension`，headless），
真实鼠标事件点选元素、真实敲字提交。覆盖：

| 阶段 | 断言 |
|---|---|
| 开启 | service worker 起、控制条挂在 Shadow DOM 里、工具栏角标 `ON` |
| 选择模式 | 页面进入拾取态；hover 出元素标签 + path；点选弹出就地评论卡 |
| 提交 | 💬 图标出现、评论卡自动关、控制条计数 = 1 |
| 存储 | 写入 `chrome.storage.local`；带 `mark + cssPath + 摘录` 锚点 |
| 评论栏 | 当前页列出 1 条评论 |
| 划词 | 选区上方浮出「复制 / 评论」工具条 |
| 弹层保护 | 开着下拉（document mousedown/click 外部关闭 + 输入框 blur 关闭 + 聚焦陷阱 focusin 拉回焦点）：点控制条「选择模式」不关；按住 `Alt` 点选弹层里的元素，弹出评论卡、弹层仍在、**评论框能直接打字** |
| 交互屏蔽 | 选择模式点页面按钮：页面 click 不触发、直接弹评论卡；写评论时点页面按钮无效、键盘不漏给页面；`Esc` 只关我们这层不关页面弹层（拾取态 / 评论卡两种都测） |
| 原生 dialog | `showModal()` 后 host 自动搬进 dialog；能拾取 dialog 里的元素且 dialog 不被关；`Esc` 只关评论卡不关 dialog；dialog 关闭后 host 搬回 body |
| 事件重放 | 点控制条时页面 `document` 捕获阶段的 click 监听一条也收不到，但控制条自己照常切换 |
| 清空范围 | 「当前页」tab 按钮文案是清空本页；切到「全部」变成清空全部，点了连其它页面的评论一起清掉；清空不影响历史归档 |
| 归档 / 历史 | 底部三动作（复制全部 / 复制全部并归档 / 归档）文案；「复制全部」进剪贴板且不归档、评论仍在；「复制全部并归档」复制 + 归档一条 + **评论从 comments 清空、图标/列表都消失**；「归档」只归档不复制同效；历史 tab 列出条目 + 文本全文（头部「历史归档 N」）、隐藏锚点/输入框、底部换「清空历史」；历史里复制/删除（删除不回补评论）；清空评论不影响归档；「清空历史」清零 |
| 关闭 | host / 注入样式 / 拾取属性全撤干净；角标清空 |
| 重开 + 刷新 | 评论从存储恢复、图标重新出现（锚点能找回） |

截图：`test/screenshot.png`。

#### 内嵌版（29 项）

| 阶段 | 断言 |
|---|---|
| 挂载 | 加载脚本即出现在 Shadow DOM 里；`window.SelComment` API 齐备；配置生效 |
| CSS 隔离 | 页面写 `.sc-ctl button{color:red!important;font-size:40px!important}` 打不进 Shadow DOM；页面 `#selc-host{display:none!important}` 也被内联 `!important` 兜住 |
| 点选 / 提交 | 选择模式 → hover 标签 → 点选弹评论卡 → 提交出现 💬 图标、计数 = 1 |
| 存储 | 写进 `localStorage[storageKey]`（裸数组）；字段齐（`route/page/label/path/mark/anchor/quote/text`）；`data-anchor` 被记进锚点 |
| 面板 / 划词 | 评论栏列出 1 条；划选浮出 toolbar |
| 归档 / 历史 | 三动作文案；「复制全部」只复制不归档、评论仍在；「复制全部并归档」复制 + 写 `localStorage[storageKey:archives]` + **评论从 localStorage 清空、图标/列表消失**；「归档」同效；历史 tab 列出 2 条 + 文本全文 + 隐藏输入区 + 「清空历史」；历史里复制 / 删除（不回补评论） |
| exclude | `.no-comment` 里的按钮点不出评论卡 |
| 刷新 / 生命周期 | 刷新后恢复；`destroy()` 撤干净、`init()` 能重挂 |
| 路由 | hash 变化视为另一页（该页 0 条） |

截图：`test/screenshot-embed.png`。

> 为什么用 Playwright：Chrome 137+ 正式版禁用了 `--load-extension`，得用 Chrome for Testing；
> 而且要带上 Playwright 默认那组启动参数，`chrome.scripting.executeScript` 在裸 CDP + headless 下才会生效。
> 测试副本会把 manifest 加上 `host_permissions:<all_urls>` + `tabs`（headless 下没法点工具栏图标触发 activeTab 授权），其余与正式插件一致。
> 找不到 Chrome for Testing 时可用 `CHROME_PATH=... node e2e.mjs` 指定。

### 真站点烟雾

```bash
node test/smoke-real.mjs https://example.com/     # 任意 URL
```

## 已知边界

1. **注入不了的页面**：`chrome://*`、扩展商店、PDF 内置阅读器、浏览器错误页 —— 点图标没反应（角标不亮）。
2. **只注入主 frame**：`<iframe>` 里的元素选不到（v1 不做 `all_frames`）。
3. **评论按完整 URL 归档**：`#hash` 变了就算另一页（对 hash 路由的 SPA 友好；改起来只需改 `currentRoute()` 一行）。
4. **锚点失效就明说**：元素被销毁重建且 id / class 都变了时提示「锚点已失效」，不乱指位置。
5. **无账号与协作**：单机评审标注工具，评论不分作者、不共享。
6. `data-selc-m` 属性会留在页面 DOM 上（不可见），关闭插件时不主动清 —— 清了评论就定位不到元素了。

## Roadmap

- [x] 内嵌版与插件版共用核心、同仓库交付（`src/` + `npm run build`）
- [ ] 导出 JSON / Markdown（目前只有「复制全部」文本）
- [ ] 锚点再加一级：path 失效时按【摘录】做文本签名找回
- [ ] 多 frame：`all_frames: true` + 主 frame 汇总
- [ ] 选项页：按站点开关、清空全部、导出 / 导入
- [ ] 作者 / 协作（`chrome.identity` 或接后端）

## License

MIT
