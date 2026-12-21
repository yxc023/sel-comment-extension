# SelComment · 元素评论 Chrome 插件

在任意网页上**点选元素 / 划选文字**就能就地写评论，评论按页面保存在本机。
零构建、零依赖的 Manifest V3 插件，`加载已解压的扩展程序` 即可用。

> 起因：做 HTML 原型评审时，往页面里塞了一个「元素评论」小部件（`<script src="sel-comment.js">`）。
> 后来觉得每次都要改源码引入太麻烦，干脆做成插件：**任何页面**（原型、线上页、别人的页）都能直接标注。

---

## 特性

- 🎯 **选择模式**：类 Chrome DevTools 元素拾取，hover 显示标签 + `cssPath`，点一下就在元素旁弹出评论卡
- ⌥ **按住 Alt 临时拾取**：不用点任何按钮，按住 `Alt`（macOS 的 Option）就是选择模式，松手退出 —— 专治「一点页面，弹层就关了」
- 🪟 **不弄丢页面弹层**：我们自己的 UI 不外漏鼠标 / 键盘 / 焦点事件（window 捕获阶段拦截），也不抢页面焦点 —— 在开着下拉菜单、弹窗的页面上标注时，它们不会被「点到外面」或 `blur` 关掉，弹窗的**聚焦陷阱**也抢不走评论框的焦点
- 🧱 **评论状态下屏蔽页面交互**：选择模式 / 评论卡开着时，一层全屏屏蔽层盖住整页 —— 页面收不到 hover、点击、键盘（`Esc` 只归我们，不再顺手把页面弹层/Modal 关掉）；写评论时滚轮也不滚页面
- 💬 **划词评论**：拖选任意文字 → 浮出「复制 / 评论」工具条
- 📍 **三级锚点**：`data-selc-m` 标记 → `cssPath` → 失效明说（不会乱指位置）
- 🗂 **按页面归档**：评论存 `chrome.storage.local`，按完整 URL 分组，跨站跨页、清缓存不丢
- 📋 **带上下文复制**：复制出来的文本自带页面 / 链接 / 元素 / path / 摘录 / 评论
- 🛡 **零准入**：只申请 `activeTab` + `scripting` + `storage`，**不申请 `<all_urls>`**，装上不会自动跑在任何页面
- 🧩 **样式隔离**：UI 全在 Shadow DOM 里，页面 CSS 进不来，我们也不污染页面
- ⌨️ 快捷键 `Alt+Shift+C` 开 / 关（可在 `chrome://extensions/shortcuts` 改）；按住 `Alt` 临时进入选择模式

## 安装

1. 打开 `chrome://extensions` → 打开右上角「**开发者模式**」
2. 点「**加载已解压的扩展程序**」→ 选本仓库的 `extension/` 目录
3. 工具栏出现 🟠 气泡图标（在拼图菜单里把它「固定」出来更方便）

> 想用在 `file://` 打开的本地原型页：扩展「详情」→ 打开「**允许访问文件网址**」。

## 用法

| 操作 | 效果 |
|---|---|
| 点工具栏图标（或 `Alt+Shift+C`） | 在当前页**开启 / 关闭**；角标 `ON` 表示已开启；同一 tab 内跳转或刷新会自动保持开启 |
| 右下角 🎯 选择模式 | 鼠标变十字，hover 出元素标签 + path，点一下即弹出评论卡 |
| 按住 `Alt` / `Option` | 临时进入选择模式（不点任何按钮，所以页面弹层不会被关掉）；松开退出；按住期间按了别的键（如 Option+字母）会自动放弃 |
| 拖选文字 | 选区上方浮出「⧉ 复制 / 💬 评论」 |
| 提交评论 | 元素旁出现 💬 图标（多条带计数），点开就是就地评论卡：定位 / 复制 / 删除 |
| 👁 图标 | 显示 / 隐藏评论图标 |
| ⇕ 展开全部 | 一次展开 / 收起所有评论卡 |
| 💬 评论栏 | 右侧抽屉：当前页 / 全部、定位 / 复制 / 删除、复制全部；底部清空按钮跟着 tab 走 —— 「当前页」= 清空本页，「全部」= 清空全部 |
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

## 和「网页内嵌版」的差异

| | 脚本内嵌版 | 插件版 |
|---|---|---|
| 引入方式 | 页面加 `<script>` | 点图标按需注入 |
| 样式 | 注入 `<style>`，类名前缀 | **Shadow DOM**（双向隔离，页面 reset / `!important` 打不进来） |
| 存储 | 页面 `localStorage` | `chrome.storage.local`（不跟站点抢存储，清缓存不丢，能跨页聚合） |
| 页面标识 | `location.hash` | `location.href` + 路由轮询（任意站点都适用） |
| 界面按钮的副作用 | 页面全局监听会收得到 | 事件不外漏、按钮不移焦 —— 页面弹层不会被标注操作关掉 |
| 屏蔽页面交互 | 无 | 全屏屏蔽层 + window 捕获阶段拦截；`Esc` / 点击 / hover / 键盘都不漏给页面 |
| 锚点 | 纯 `cssPath` | **三级**：`data-selc-m` 标记 → `cssPath` → 失效明说 |
| hover 高亮 | 给元素加 class | 自家覆盖框（不碰页面元素的 class） |

细节备注：

- `cssPath` 只在 **id 唯一** 时用 `#id`，class 会过滤掉哈希类 / 状态类（`usableClass()`），必要时加 `:nth-of-type()`；
- 被评论的元素会打一个不可见的 `data-selc-m` 属性，定位时优先用它 —— 刷新页面也能找回来；
- content script 的隔离世界里没有 `CSS.escape`，所以只接受「安全字符」的 id / class，不做转义。

## 权限与隐私

```json
"permissions": ["activeTab", "scripting", "storage"]
```

| 权限 | 用途 |
|---|---|
| `activeTab` | 点图标 / 快捷键时才临时拿到当前 tab 的注入权 —— 不申请任何宿主权限 |
| `scripting` | 注入 `content.js` |
| `storage` | 评论（`local`，key `selc:v1`）+ 每个 tab 的开关态（`session`） |

- 评论**只在本机**，没有网络请求、不上传、不收集账号（也不猜「是谁写的」）；
- 页面侧留下的痕迹：`#selc-ext-host`（0×0 host，z-index 最大）、`html[data-selc-picker]` 属性、被选元素上的 `data-selc-m` 属性；**关闭插件时 host / 注入样式 / 拾取属性全部撤掉**。

## 目录结构

```
sel-comment-extension/
├── README.md
├── LICENSE
├── extension/                # ★ 加载这个目录
│   ├── manifest.json         # MV3：activeTab + scripting + storage，快捷键 Alt+Shift+C
│   ├── background.js         # 开关状态机、注入、角标、tab 跳转后续开
│   ├── content.js            # 评论层本体（Shadow DOM + 三级锚点 + 面板）
│   └── icons/icon16|48|128.png
└── test/
    ├── package.json          # 只依赖 playwright-core
    ├── helper.mjs            # 找 Chrome for Testing + 启动带插件的上下文
    ├── e2e.mjs               # 真实 Chrome E2E（39 项断言）
    ├── smoke-real.mjs        # 任意 URL 的烟雾脚本
    ├── fixture.html          # 测试页
    └── screenshot*.png
```

## 验证

### 自动化 E2E（真实 Chrome，39/39）

```bash
cd test && npm i
node e2e.mjs
```

用 `playwright-core` 起真实 Chrome（`launchPersistentContext` + `--load-extension`，headless），
真实鼠标事件点选元素、真实敲字提交。覆盖：

| 阶段 | 断言 |
|---|---|
| 开启 | service worker 起、控制条挂在 Shadow DOM 里、工具栏角标 `ON` |
| 选择模式 | 页面进入拾取态；hover 出元素标签 + path；点选弹出就地评论卡 |
| 提交 | 💬 图标出现、评论卡自动关、控制条计数 = 1 |
| 存储 | 写入 `chrome.storage.local`；带 `mark + cssPath + 摘录` 三级锚点 |
| 评论栏 | 当前页列出 1 条评论 |
| 划词 | 选区上方浮出「复制 / 评论」工具条 |
| 弹层保护 | 开着下拉（document mousedown/click 外部关闭 + 输入框 blur 关闭 + 聚焦陷阱 focusin 拉回焦点）：点控制条「选择模式」不关；按住 `Alt` 点选弹层里的元素，弹出评论卡、弹层仍在、**评论框能直接打字** |
| 交互屏蔽 | 选择模式点页面按钮：页面 click 不触发、直接弹评论卡；写评论时点页面按钮无效、键盘不漏给页面；`Esc` 只关我们这层不关页面弹层（拾取态 / 评论卡两种都测） |
| 原生 dialog | `showModal()` 后 host 自动搬进 dialog；能拾取 dialog 里的元素且 dialog 不被关；`Esc` 只关评论卡不关 dialog；dialog 关闭后 host 搬回 body |
| 事件重放 | 点控制条时页面 `document` 捕获阶段的 click 监听一条也收不到，但控制条自己照常切换 |
| 清空范围 | 「当前页」tab 按钮文案是清空本页；切到「全部」变成清空全部，点了连其它页面的评论一起清掉 |
| 关闭 | host / 注入样式 / 拾取属性全撤干净；角标清空 |
| 重开 + 刷新 | 评论从存储恢复、图标重新出现（锚点能找回） |

截图：`test/screenshot.png`。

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

- [ ] 导出 JSON / Markdown（目前只有「复制全部」文本）
- [ ] 锚点再加一级：path 失效时按【摘录】做文本签名找回
- [ ] 多 frame：`all_frames: true` + 主 frame 汇总
- [ ] 选项页：按站点开关、清空全部、导出 / 导入
- [ ] 作者 / 协作（`chrome.identity` 或接后端）

## License

MIT
