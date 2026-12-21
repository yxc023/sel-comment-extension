/* ⚠️ 本文件由 scripts/build.mjs 生成（src/embed-adapter.js + src/core.js）—— 别直接改，改 src/ 后跑 npm run build */
/* SelComment · 内嵌版适配器（src/embed-adapter.js）
 *
 * 让「一行 <script src="sel-comment.js">」就能用的内嵌组件：
 *   · 存储走页面自己的 localStorage（默认 key: sel-comment-v1，存的是评论数组）
 *   · 配置走 window.SEL_COMMENT_CONFIG（老配置名 pageFile / pageLabel 仍然认）
 *   · 公开旧版 API：window.SelComment.{init,refresh,setPicker,...,config}
 * 与 src/core.js 一起由 scripts/build.mjs 拼成 embed/sel-comment.js。
 */
(function () {
  'use strict';

  var DEFAULTS = {
    storageKey: 'sel-comment-v1',
    legacyKeys: [],          // 迁移用：storageKey 为空时依次尝试这些旧 key
    exclude: '.no-comment',  // 加了这个 class 的容器里不参与拾取
    auto: true,              // 加载即挂载（false 则等 SelComment.init()）
    route: null,             // () => string，默认 location.href（含 hash）
    title: null              // () => string，默认 document.title
  };

  var CFG = {};
  Object.keys(DEFAULTS).forEach(function (k) { CFG[k] = DEFAULTS[k]; });
  var user = (typeof window !== 'undefined' && window.SEL_COMMENT_CONFIG) || {};
  Object.keys(user).forEach(function (k) { if (user[k] !== undefined) CFG[k] = user[k]; });
  // 老配置名兼容：pageFile() → route，pageLabel() → title
  if (!CFG.route && typeof CFG.pageFile === 'function') CFG.route = CFG.pageFile;
  if (!CFG.title && typeof CFG.pageLabel === 'function') CFG.title = CFG.pageLabel;

  var KEY = CFG.storageKey;
  var ARCH_KEY = KEY + ':archives';   // 历史归档单独一个 key（评论保持裸数组，向后兼容）

  function normalize(v) {
    if (Array.isArray(v)) return v;
    if (v && Array.isArray(v.comments)) return v.comments;
    return null;
  }

  function readKey(k) {
    try { return normalize(JSON.parse(localStorage.getItem(k) || 'null')); } catch (e) { return null; }
  }

  function readAll() {
    var list = readKey(KEY);
    if (!list || !list.length) {
      for (var i = 0; i < (CFG.legacyKeys || []).length; i++) {
        var old = readKey(CFG.legacyKeys[i]);
        if (old && old.length) { list = old; break; }
      }
    }
    var arch = readKey(ARCH_KEY);
    return { comments: list || [], archives: Array.isArray(arch) ? arch : [] };
  }

  window.__SELC_ADAPTER__ = {
    guardKey: '__SELC_EMBED__',
    hostId: 'selc-host',
    pageStyleId: 'selc-page-style',
    exclude: CFG.exclude || null,
    config: CFG,
    route: typeof CFG.route === 'function' ? CFG.route : null,
    title: typeof CFG.title === 'function' ? CFG.title : null,

    loadStore: function (cb) {
      cb(readAll());
    },

    saveStore: function (data) {
      data = data || {};
      try {
        localStorage.setItem(KEY, JSON.stringify(data.comments || []));
        var a = data.archives || [];
        if (a.length) localStorage.setItem(ARCH_KEY, JSON.stringify(a));
        else localStorage.removeItem(ARCH_KEY);
      } catch (e) { /* 容量满忽略 */ }
    },

    onStoreChange: function (fn) {
      window.addEventListener('storage', function (e) {
        if (e.key !== KEY && e.key !== ARCH_KEY) return;
        fn(readAll());
      });
    },

    boot: function (api) {
      window.__SELC_EMBED__ = api;
      window.SelComment = {
        init: function () { return api.activate(); },
        destroy: function () { return api.deactivate(); },
        isActive: api.isActive,
        refresh: api.refresh,
        setPicker: api.setPicker,
        togglePicker: api.togglePicker,
        openPanel: api.openPanel,
        closePanel: api.closePanel,
        togglePanel: api.togglePanel,
        setIconsVisible: api.setIconsVisible,
        setExpandAll: api.setExpandAll,
        getComments: api.getComments,
        getCurrentComments: api.getCurrentComments,
        getArchives: api.getArchives,
        archiveCurrent: api.archiveCurrent,
        clearCurrent: api.clearCurrent,
        commentToText: api.commentToText,
        config: CFG
      };
      if (CFG.auto) {
        if (document.readyState === 'loading') {
          document.addEventListener('DOMContentLoaded', function () { api.activate(); });
        } else {
          api.activate();
        }
      }
    }
  };
})();

/* SelComment · 共享核心（src/core.js）
 *
 * 插件版（extension/content.js）与内嵌版（embed/sel-comment.js）都由 scripts/build.mjs
 * 把「适配器 + 本文件」拼成一个自包含的单文件产物 —— 只改这里，两边同时生效。
 *
 * 适配器（window.__SELC_ADAPTER__）要提供：
 *   guardKey        重复初始化守卫挂在哪（__SELC_EXT__ / __SELC_EMBED__）
 *   hostId          宿主元素 id
 *   pageStyleId     页面级 <style> 的 id
 *   exclude         额外排除的容器选择器（可空）
 *   route()         页面标识（可空，默认 location.href）
 *   title()         页面标题（可空，默认 document.title）
 *   loadStore(cb)   读评论：cb(comments[])
 *   saveStore(list) 存评论
 *   onStoreChange(fn) 其它页面 / tab 改了评论时回调 fn(comments[])
 *   boot(api)       把 api 交给适配器（暴露成 globalThis 上的 API、决定何时 mount）
 *
 * 能力：
 *   · 划选文字 → 浮出 toolbar（复制上下文 / 评论）
 *   · 🎯 选择模式：类 DevTools 元素拾取，hover 出框 + 标签，点选即评论；也可按住 Alt/Option 临时拾取
 *   · 被评论元素旁浮出 💬N 图标，点开为就地评论卡
 *   · 右下角控制条：选择模式 / 图标显隐 / 展开全部 / 评论栏 / 关闭
 *   · 右侧评论栏：当前页 / 全部，定位 / 复制 / 删除，复制全部 / 清空
 *   · 评论状态（拾取 / 写评论）屏蔽页面交互：全屏屏蔽层 + window 捕获阶段拦事件，页面弹层不会被关掉
 *   · 锚点三级：data-selc-m 标记 → cssPath → 失效明说
 *   · 样式全部在 Shadow DOM 里（:host + 构造样式表），页面 CSS 双向隔离
 */
(function () {
  'use strict';
  var A = window.__SELC_ADAPTER__;
  if (!A) return;
  if (window[A.guardKey]) return;   // 已初始化过（重复注入 / 重复引入）

  var HOST_ID = A.hostId;
  var PAGE_STYLE_ID = A.pageStyleId;
  var MARK_ATTR = 'data-selc-m';
  /* 按住这个键临时进入选择模式（松手退出）—— 不需要点击页面上的任何按钮，
     页面的弹层 / 下拉菜单就不会因为「点到外面」而被关掉 */
  var HOLD_KEY = 'Alt';       // macOS = Option；想换成 'Shift' / 'Control' 改这里即可
  var HOLD_LABEL = HOLD_KEY === 'Alt' ? 'Alt / Option' : HOLD_KEY;

  /* ============================== 样式 ============================== */
  var CSS = [
    ':host{all:initial}',
    '.sc-root{position:fixed;inset:0;pointer-events:none;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",Roboto,sans-serif;font-size:13px;line-height:1.5;color:#111827;text-align:left;--sc-soft:#fff6e6;--sc-bar:#e8a33d;--sc-ink:#8a6100;--sc-line:#f0d6a8}',
    '.sc-root *{box-sizing:border-box}',
    '.sc-root button{font-family:inherit}',
    '.sc-layer{position:absolute;inset:0;pointer-events:none;z-index:60}',
    '.sc-layer>*{pointer-events:auto}',
    /* 屏蔽层：选择模式 / 写评论时盖住整页，页面的 hover / 点击 / 弹层全都收不到（z-index 低于我们的 ctl/panel/toolbar/quick/toast） */
    '.sc-blocker{position:absolute;inset:0;display:none;pointer-events:auto;background:transparent;z-index:70}',
    '.sc-root.picking .sc-blocker{cursor:crosshair}',
    '.sc-hl{position:absolute;display:none;pointer-events:none!important;border:1px dashed var(--sc-bar);border-radius:3px;background:rgba(232,163,61,.07);z-index:1}',
    '.sc-marker{position:absolute;display:flex;align-items:center;gap:2px;height:18px;padding:0 4px 0 3px;border-radius:9px;background:var(--sc-soft);border:1px solid var(--sc-line);color:var(--sc-ink);font-size:11px;cursor:pointer;white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,.08)}',
    '.sc-marker:hover{background:#ffeec2;border-color:var(--sc-bar)}',
    '.sc-marker .sc-mi{font-size:10.5px;line-height:1}',
    '.sc-marker .sc-mn{font-style:normal;font-weight:700;font-size:10px}',
    '.sc-marker.solo .sc-mn{display:none}',
    '.sc-marker.on{background:var(--sc-bar);color:#fff;border-color:var(--sc-bar)}',
    '.sc-fcard{position:absolute;width:272px;max-height:262px;display:flex;flex-direction:column;background:#fff;border:1px solid var(--sc-line);border-radius:9px;box-shadow:0 10px 28px rgba(20,24,32,.16);overflow:hidden;z-index:5}',
    '.sc-fcard-h{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:7px 9px;background:var(--sc-soft);border-bottom:1px solid var(--sc-line)}',
    '.sc-fcard-t{font-size:11.5px;font-weight:650;color:var(--sc-ink);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.sc-fcard-x{border:0;background:transparent;cursor:pointer;color:var(--sc-ink);font-size:13px;line-height:1;padding:0 2px}',
    '.sc-fcard-meta{padding:5px 9px;font-size:10.5px;color:#9ca3af;border-bottom:1px dashed #eee;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;word-break:break-all;line-height:1.5}',
    '.sc-fcard-b{padding:8px 9px;overflow-y:auto}',
    '.sc-fcard-b::-webkit-scrollbar{width:5px}',
    '.sc-fcard-b::-webkit-scrollbar-thumb{background:#d8dbe0;border-radius:3px}',
    '.sc-fitem{padding:6px 0;border-bottom:1px dashed #eee}',
    '.sc-fitem:last-child{border-bottom:0}',
    '.sc-fitem-h{display:flex;justify-content:space-between;font-size:10.5px;color:#9ca3af}',
    '.sc-fitem-t{font-size:12px;color:#111827;margin-top:3px;line-height:1.65;white-space:pre-wrap;word-break:break-word}',
    '.sc-fitem-f{display:flex;gap:9px;margin-top:4px}',
    '.sc-fitem-f a{font-size:10.5px;color:#9ca3af;cursor:pointer}',
    '.sc-fitem-f a:hover{color:#2563eb;text-decoration:underline}',
    '.sc-fitem-f a[data-act=del]:hover{color:#dc2626}',
    '.sc-toolbar{position:absolute;z-index:90;display:none;gap:2px;background:#2b3038;border-radius:7px;padding:3px;box-shadow:0 8px 24px rgba(0,0,0,.28)}',
    '.sc-toolbar button{border:0;background:transparent;color:#e6e8eb;font-size:12px;padding:4px 9px;border-radius:5px;cursor:pointer;white-space:nowrap}',
    '.sc-toolbar button:hover{background:rgba(255,255,255,.14);color:#fff}',
    '.sc-tip{position:absolute;z-index:95;display:none;background:#2b3038;color:#e6e8eb;border-radius:6px;padding:5px 9px;font-size:11px;pointer-events:none;max-width:440px;box-shadow:0 6px 18px rgba(0,0,0,.28);line-height:1.6}',
    '.sc-tip b{color:#ffd591;font-weight:600}',
    '.sc-tip .p{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;color:#9fb3c8;display:block;margin-top:2px;word-break:break-all}',
    '.sc-ctl{position:absolute;right:16px;bottom:16px;z-index:75;pointer-events:auto;display:flex;align-items:center;gap:4px;background:#fff;border:1px solid #e5e7eb;border-radius:9px;padding:4px;box-shadow:0 6px 20px rgba(20,24,32,.13);transition:right .18s}',
    '.sc-root.panel-open .sc-ctl{right:360px}',
    '.sc-ctl button{border:0;background:transparent;border-radius:6px;padding:5px 8px;font-size:12px;color:#6b7280;cursor:pointer;display:flex;align-items:center;gap:4px;white-space:nowrap}',
    '.sc-ctl button:hover{background:#f0f2f5;color:#111827}',
    '.sc-ctl button.on{background:var(--sc-soft);color:var(--sc-ink);font-weight:600}',
    '.sc-ctl button.pick.on{background:#2b3038;color:#fff}',
    '.sc-ctl .sep{width:1px;height:18px;background:#eee}',
    '.sc-ctl .cnt{font-style:normal;background:var(--sc-bar);color:#fff;border-radius:8px;padding:0 5px;font-size:10px;font-weight:600}',
    '.sc-panel{position:absolute;top:0;right:0;bottom:0;width:344px;pointer-events:auto;background:#fff;border-left:1px solid #e5e7eb;display:flex;flex-direction:column;overflow:hidden;box-shadow:-6px 0 18px rgba(20,24,32,.05);z-index:80}',
    '.sc-hd{flex:0 0 auto;padding:10px 12px;border-bottom:1px solid #f0f0f0;display:flex;align-items:center;justify-content:space-between}',
    '.sc-hd-t{font-size:13px;font-weight:650;color:#111827}',
    '.sc-hd-t b{color:var(--sc-ink)}',
    '.sc-hd-a{display:flex;gap:4px}',
    '.sc-hd-a button{border:1px solid #e5e7eb;background:#fff;border-radius:5px;padding:2px 7px;font-size:12px;color:#6b7280;cursor:pointer}',
    '.sc-hd-a button:hover{border-color:var(--sc-bar);color:var(--sc-ink)}',
    '.sc-hd-a button.on{background:var(--sc-soft);border-color:var(--sc-bar);color:var(--sc-ink)}',
    '.sc-hd-a button i{font-style:normal;background:var(--sc-bar);color:#fff;border-radius:7px;padding:0 4px;font-size:9.5px;margin-left:2px}',
    '.sc-body{flex:1;overflow-y:auto;padding:10px 12px}',
    '.sc-body::-webkit-scrollbar{width:6px}',
    '.sc-body::-webkit-scrollbar-thumb{background:#d8dbe0;border-radius:3px}',
    '.sc-anchor-c{display:flex;align-items:center;justify-content:space-between;gap:8px}',
    '.sc-anchor-l{font-size:11.5px;color:var(--sc-ink);font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;flex:1 1 auto}',
    '.sc-anchor-c button{border:0;background:transparent;color:#9ca3af;font-size:11px;cursor:pointer;text-decoration:underline;flex:0 0 auto;white-space:nowrap;padding:0}',
    '.sc-anchor-c button:hover{color:#dc2626}',
    '.sc-anchor-meta{font-size:10.5px;color:#9ca3af;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;margin-top:3px;word-break:break-all;line-height:1.55}',
    '.sc-anchor-q{margin-top:5px;font-size:12px;color:#111827;background:var(--sc-soft);border-left:2px solid var(--sc-bar);border-radius:0 4px 4px 0;padding:6px 8px;max-height:76px;overflow:auto;line-height:1.6}',
    '.sc-anchor-empty{font-size:12px;color:#6b7280;background:#f7f8fa;border-radius:6px;padding:9px 10px;line-height:1.7}',
    '.sc-input{margin-top:9px;border:1px solid #e5e7eb;border-radius:7px;overflow:hidden;background:#fff}',
    '.sc-input textarea{width:100%;border:0;outline:none;resize:vertical;min-height:58px;padding:8px 9px;font-size:12.5px;font-family:inherit;line-height:1.6;color:#111827;background:#fff;display:block}',
    '.sc-input-f{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:5px 7px;border-top:1px solid #f0f0f0;background:#fafbfc}',
    '.sc-hint{font-size:11px;color:#9ca3af;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.sc-input-f button{border:0;background:#2563eb;color:#fff;border-radius:5px;padding:4px 11px;font-size:12px;cursor:pointer;flex:0 0 auto}',
    '.sc-tabs{display:flex;gap:4px;margin:11px 0 7px;border-bottom:1px solid #f0f0f0}',
    '.sc-tabs button{border:0;background:transparent;padding:5px 9px;font-size:12px;color:#9ca3af;cursor:pointer;border-bottom:2px solid transparent;margin-bottom:-1px}',
    '.sc-tabs button.on{color:#2563eb;border-bottom-color:#2563eb;font-weight:600}',
    '.sc-tabs button i{font-style:normal;background:#cbd5e1;color:#fff;border-radius:7px;padding:0 4px;font-size:9.5px;margin-left:3px}',
    '.sc-arch{border:1px solid #f0f0f0;border-radius:7px;padding:9px 10px;margin-bottom:8px;background:#fff}',
    '.sc-arch-h{display:flex;align-items:center;justify-content:space-between;font-size:11px;color:#9ca3af}',
    '.sc-arch-t{margin:6px 0 0;padding:7px 8px;background:#fafbfc;border:1px solid #f0f0f0;border-radius:5px;max-height:160px;overflow:auto;font-size:10.5px;line-height:1.65;color:#374151;white-space:pre-wrap;word-break:break-word;font-family:ui-monospace,SFMono-Regular,Menlo,monospace}',
    '.sc-item{border:1px solid #f0f0f0;border-radius:7px;padding:9px 10px;margin-bottom:8px;background:#fff}',
    '.sc-item-h{display:flex;align-items:center;justify-content:space-between;font-size:11px;color:#9ca3af}',
    '.sc-item-w{font-size:10.5px;color:#2563eb;margin-top:3px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.sc-item-path{font-size:10px;color:#9ca3af;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;margin-top:2px;word-break:break-all;line-height:1.5}',
    '.sc-item-t{font-size:12.5px;color:#111827;margin-top:6px;line-height:1.7;white-space:pre-wrap;word-break:break-word}',
    '.sc-item-f{display:flex;gap:11px;margin-top:7px}',
    '.sc-item-f a{font-size:11px;color:#9ca3af;cursor:pointer;text-decoration:none}',
    '.sc-item-f a:hover{color:#2563eb;text-decoration:underline}',
    '.sc-item-f a[data-act=del]:hover{color:#dc2626}',
    '.sc-empty{text-align:center;color:#9ca3af;font-size:12px;padding:22px 0;line-height:1.8}',
    '.sc-ft{flex:0 0 auto;border-top:1px solid #f0f0f0;padding:8px 12px;display:flex;gap:10px;flex-wrap:wrap;row-gap:6px}',
    '.sc-ft button{border:0;background:transparent;font-size:11.5px;color:#9ca3af;cursor:pointer;padding:0}',
    '.sc-ft button:hover{color:#2563eb;text-decoration:underline}',
    '.sc-toast{position:absolute;left:50%;bottom:74px;transform:translateX(-50%) translateY(10px);background:rgba(30,34,40,.92);color:#fff;font-size:12.5px;padding:7px 14px;border-radius:6px;opacity:0;pointer-events:none;transition:.18s;z-index:120;white-space:nowrap}',
    '.sc-toast.on{opacity:1;transform:translateX(-50%) translateY(0)}',
    '.sc-quick{position:absolute;width:276px;background:#fff;border:1px solid var(--sc-line);border-radius:9px;box-shadow:0 12px 30px rgba(20,24,32,.18);padding:9px;z-index:76;pointer-events:auto}',
    '.sc-quick-h{font-size:12px;font-weight:650;color:var(--sc-ink);margin-bottom:4px;line-height:1.5}',
    '.sc-quick-meta{font-size:10px;color:#9ca3af;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;margin-bottom:6px;word-break:break-all;line-height:1.5}',
    '.sc-quick textarea{width:100%;border:1px solid #e5e7eb;border-radius:6px;outline:none;resize:vertical;min-height:56px;padding:7px 8px;font-size:12.5px;font-family:inherit;line-height:1.6;color:#111827;display:block}',
    '.sc-quick textarea:focus{border-color:var(--sc-bar)}',
    '.sc-quick-f{display:flex;justify-content:flex-end;gap:6px;margin-top:6px}',
    '.sc-quick-f button{border:1px solid #e5e7eb;background:#fff;border-radius:5px;padding:4px 11px;font-size:12px;color:#6b7280;cursor:pointer}',
    '.sc-quick-f button.primary{background:#2563eb;border-color:#2563eb;color:#fff}',
    '.sc-quick-f button:hover{filter:brightness(1.05)}'
  ].join('\n');

  /* ============================== 状态 ============================== */
  var mounted = false;
  var comments = [];        // 全部评论（扁平数组）
  var archives = [];        // 历史归档（每次「归档 / 复制全部并归档」一条，text 是复制口径的全文）
  var loaded = false;
  var route = '';
  var pageTitle = '';
  var pickerOn = false;
  var holdPick = false;   // 由「按住快捷键」触发的临时选择模式
  var showIcons = true;
  var expandAll = false;
  var panelOpen = false;
  var curTab = 'cur';
  var activeAnchor = null;
  var expanded = {};
  var hoverEl = null;
  var selRange = null, selMouseX = null, rafId = 0, routeTimer = 0;
  var toastTimer = 0, flashTimer = 0, flashTarget = null, flashRaf = 0;
  var host = null, shadow = null, root = null, layer = null, ctl = null, panel = null;
  var tb = null, tip = null, toastEl = null, hlBox = null, quickCard = null, blockerEl = null;
  var listeners = [];

  /* ============================== 小工具 ============================== */
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function fmtTime(ts) {
    var d = new Date(ts);
    var p = function (n) { return n < 10 ? '0' + n : '' + n; };
    return (d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function txt(el) {
    if (!el) return '';
    return String(el.innerText || el.textContent || '').trim().replace(/\s+/g, ' ');
  }
  function shortUrl(u) { return String(u || '').replace(/^[a-z][a-z0-9+.-]*:\/\//i, ''); }
  function $(sel) { return shadow ? shadow.querySelector(sel) : null; }
  function $$(sel) { return shadow ? Array.prototype.slice.call(shadow.querySelectorAll(sel)) : []; }

  function on(target, type, fn, opts) {
    target.addEventListener(type, fn, opts);
    listeners.push([target, type, fn, opts]);
  }
  function offAll() {
    listeners.forEach(function (l) {
      try { l[0].removeEventListener(l[1], l[2], l[3]); } catch (e) { /* ignore */ }
    });
    listeners = [];
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).catch(function () { fallbackCopy(text); });
    } else fallbackCopy(text);
  }
  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.style.cssText = 'position:fixed;left:-9999px;top:0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch (e) { /* ignore */ }
    ta.remove();
  }
  function toast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('on'); }, 1900);
  }

  /* ============================== 存储（交给适配器） ============================== */
  /* 适配器存的是 { comments: [...], archives: [...] } 两份数据 */
  function loadStore(cb) {
    A.loadStore(function (data) {
      var d = data || {};
      comments = Array.isArray(d.comments) ? d.comments : [];
      archives = Array.isArray(d.archives) ? d.archives : [];
      loaded = true;
      cb();
    });
  }
  function saveStore() {
    A.saveStore({ comments: comments, archives: archives });
  }

  /* ============================== 页面信息（适配器可覆盖） ============================== */
  function currentRoute() {
    try { if (typeof A.route === 'function') return String(A.route()); } catch (e) { /* ignore */ }
    return location.href;
  }
  function currentTitle() {
    try { if (typeof A.title === 'function') return String(A.title()); } catch (e) { /* ignore */ }
    return document.title || shortUrl(currentRoute());
  }

  /* ============================== 锚点 / 元素描述 ============================== */
  function usableClass(c) {
    if (!c) return '';
    if (!/^[A-Za-z][\w-]*$/.test(c)) return '';
    if (c.length > 40) return '';
    if (/^(sc-|is-|has-|js-)/.test(c)) return '';
    if (/\d{3,}/.test(c)) return '';           // css-in-js / 哈希类名
    if (/^(on|active|selected|current|checked|open|expanded|collapsed|disabled|show|hide|hidden|first|last|odd|even|off|in|hover|focus|visible)$/.test(c)) return '';
    return c;
  }

  function cssPath(el) {
    if (!el || el.nodeType !== 1) return '';
    var body = document.body;
    if (el === body || el === document.documentElement) return '';
    var parts = [];
    var n = el;
    while (n && n.nodeType === 1 && n !== body && n !== document.documentElement) {
      var tag = n.tagName.toLowerCase();
      // 注意：content script 的隔离世界里没有 CSS.escape，这里只接受「安全字符」的 id / class
      if (n.id && /^[A-Za-z][\w-]*$/.test(n.id) && !/\d{3,}/.test(n.id) &&
          document.querySelectorAll('#' + n.id).length === 1) {
        parts.unshift('#' + n.id);
        break;
      }
      var seg = tag;
      if (typeof n.className === 'string' && n.className.trim()) {
        var cls = n.className.trim().split(/\s+/).map(usableClass).filter(Boolean)[0];
        if (cls) seg += '.' + cls;
      }
      var p = n.parentElement;
      if (p) {
        var same = Array.prototype.filter.call(p.children, function (x) { return x.tagName === n.tagName; });
        if (same.length > 1) seg += ':nth-of-type(' + (same.indexOf(n) + 1) + ')';
      }
      parts.unshift(seg);
      n = p;
    }
    return parts.join(' > ');
  }

  function resolvePath(path) {
    if (!path) return null;
    try { var el = document.querySelector(path); if (el) return el; } catch (e) { /* ignore */ }
    // 旧数据：path 相对 body（老内嵌版留下的评论）
    try { return document.body.querySelector(path); } catch (e2) { return null; }
  }

  function stamp(el) {
    var id = el.getAttribute(MARK_ATTR);
    if (!id) {
      id = 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
      try { el.setAttribute(MARK_ATTR, id); } catch (e) { /* ignore */ }
    }
    return id;
  }

  /* 页面可显式标注业务锚点：<section data-anchor="order:contract-panel">
     —— 比 DOM path 稳（React 重渲染不影响），且必须唯一才用 */
  function dataAnchorOf(el) {
    if (!el || !el.getAttribute) return '';
    var v = el.getAttribute('data-anchor');
    return (v && v.length <= 100) ? v : '';
  }
  function resolveDataAnchor(id) {
    if (!id) return null;
    try {
      var list = document.querySelectorAll('[data-anchor="' + String(id).replace(/"/g, '\\"') + '"]');
      return list.length === 1 ? list[0] : null;
    } catch (e) { return null; }
  }
  function resolveAnchor(a) {
    if (!a) return null;
    if (a.anchor) {
      var byAnchor = resolveDataAnchor(a.anchor);
      if (byAnchor) return byAnchor;
    }
    if (a.mark) {
      var el = document.querySelector('[' + MARK_ATTR + '="' + a.mark + '"]');
      if (el) return el;
    }
    return resolvePath(a.path);
  }

  var INLINE = ['SPAN', 'A', 'B', 'I', 'EM', 'STRONG', 'CODE', 'SMALL', 'LABEL', 'TIME', 'U', 'SUB', 'SUP', 'MARK', 'ABBR'];

  function normalizeEl(el) {
    var n = el;
    var body = document.body;
    while (n && n !== body && INLINE.indexOf(n.tagName) >= 0 && n.parentElement && n.parentElement !== body) {
      n = n.parentElement;
    }
    if (!n || n === body || n === document.documentElement) return null;
    return n;
  }

  function describe(el) {
    if (!el) return '页面内容';
    var tag = el.tagName.toLowerCase();
    if (el.matches && el.matches('td,th')) {
      var tbl = el.closest('table');
      var col = '';
      if (tbl) {
        var ths = tbl.querySelectorAll('thead th');
        var idx = Array.prototype.indexOf.call(el.parentElement.children, el);
        if (ths && ths[idx]) col = txt(ths[idx]);
      }
      return '表格单元格 · ' + (col || txt(el)).slice(0, 18);
    }
    if (el.matches && el.matches('tr')) {
      var cells = Array.prototype.map.call(el.querySelectorAll(':scope > td,:scope > th'), txt);
      return '表格行 · ' + cells.slice(0, 3).join(' / ').slice(0, 60);
    }
    if (tag === 'img') return 'img · ' + String(el.getAttribute('alt') || el.getAttribute('src') || '').slice(0, 24);
    if (tag === 'input' || tag === 'textarea' || tag === 'select') {
      var ph = el.getAttribute('placeholder') || el.getAttribute('name') || el.getAttribute('id') || '';
      return tag + ' · ' + String(ph || txt(el)).slice(0, 26);
    }
    var aria = el.getAttribute && (el.getAttribute('aria-label') || el.getAttribute('title') || '');
    if (aria) return tag + ' · ' + aria.slice(0, 26);
    var t = txt(el);
    if (t) return tag + ' · ' + t.slice(0, 26);
    var cls = (typeof el.className === 'string' && el.className.trim()) ? '.' + el.className.trim().split(/\s+/)[0] : '';
    return tag + cls;
  }

  function anchorFromEl(el) {
    return {
      path: cssPath(el),
      label: describe(el),
      quote: txt(el).slice(0, 200),
      tag: el.tagName.toLowerCase(),
      mark: stamp(el),
      anchor: dataAnchorOf(el),
      sel: false
    };
  }

  function anchorFromRange(range) {
    var node = range.commonAncestorContainer;
    if (node && node.nodeType === 3) node = node.parentElement;
    if (!node) return null;
    var quote = String(range.toString() || '').trim().replace(/\s+/g, ' ').slice(0, 200);
    var el = normalizeEl(node) || node;
    if (!el || el === document.body) return null;
    // 收紧：向上找到「文本内容与选区一致」的最外层容器，让锚点落在块上
    var t = txt(el);
    var cur = el;
    while (cur.parentElement && cur.parentElement !== document.body && cur.parentElement !== document.documentElement) {
      var p = cur.parentElement;
      if (t && txt(p) === t && txt(p).length <= 320) cur = p;
      else break;
    }
    el = cur;
    return {
      path: cssPath(el),
      label: describe(el),
      quote: quote,
      tag: el.tagName.toLowerCase(),
      mark: stamp(el),
      anchor: dataAnchorOf(el),
      sel: true
    };
  }

  function anchorKeyOf(a) { return a ? (a.mark || a.path || '') : ''; }

  function isExcluded(el) {
    if (!el) return true;
    if (el === host || (el.closest && el.closest('#' + HOST_ID))) return true;
    if (A.exclude && el.closest) {
      try { if (el.closest(A.exclude)) return true; } catch (e) { /* 选择器写错不影响主流程 */ }
    }
    return false;
  }

  /* ============================== 评论数据 ============================== */
  function commentToText(c) {
    var L = [];
    L.push('【页面】' + (c.page || ''));
    L.push('【链接】' + (c.route || ''));
    L.push('【元素】' + (c.label || ''));
    L.push('【path】' + (c.path || ''));
    if (c.quote) L.push('【摘录】' + c.quote);
    L.push('【评论】' + c.text);
    return L.join('\n');
  }

  function selectionToText(a, quote) {
    var L = [];
    L.push('【页面】' + currentTitle());
    L.push('【链接】' + currentRoute());
    L.push('【元素】' + (a ? a.label : '页面内容'));
    L.push('【path】' + (a ? a.path : ''));
    if (quote) L.push('【摘录】' + quote);
    var k = anchorKeyOf(a);
    comments.filter(function (c) { return c.route === currentRoute() && anchorKeyOf(c) === k; })
      .forEach(function (c) { L.push('【评论】' + c.text); });
    return L.join('\n');
  }

  function addComment(a, text) {
    comments.push({
      id: 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      route: currentRoute(),
      page: currentTitle(),
      label: a.label,
      path: a.path,
      mark: a.mark || '',
      anchor: a.anchor || '',
      tag: a.tag || '',
      quote: a.quote || '',
      text: text,
      createdAt: Date.now()
    });
    saveStore();
    refreshAll();
    toast('评论已提交');
  }

  function removeComment(c) {
    comments = comments.filter(function (x) { return x.id !== c.id; });
    saveStore();
    refreshAll();
    toast('评论已删除');
  }

  function refreshAll() {
    renderOverlay();
    renderPanel();
    syncCtl();
  }

  /* ============================== 高亮框 ============================== */
  function placeHl(el, show) {
    if (!hlBox) return;
    if (!show || !el) { hlBox.style.display = 'none'; return; }
    var r = el.getBoundingClientRect();
    if (!r.width && !r.height) { hlBox.style.display = 'none'; return; }
    hlBox.style.display = 'block';
    hlBox.style.left = Math.round(r.left - 2) + 'px';
    hlBox.style.top = Math.round(r.top - 2) + 'px';
    hlBox.style.width = Math.round(r.width + 4) + 'px';
    hlBox.style.height = Math.round(r.height + 4) + 'px';
  }

  function flash(el, ms) {
    cancelAnimationFrame(flashRaf);
    clearTimeout(flashTimer);
    flashTarget = el;
    var end = Date.now() + (ms || 1600);
    (function loop() {
      if (!flashTarget) return;
      placeHl(flashTarget, true);
      if (Date.now() < end) flashRaf = requestAnimationFrame(loop);
      else { flashTarget = null; placeHl(null, false); }
    })();
  }

  /* ============================== 悬浮层渲染 ============================== */
  function groupsOfRoute() {
    var g = {};
    comments.filter(function (c) { return c.route === currentRoute(); }).forEach(function (c) {
      var k = anchorKeyOf(c);
      if (!k) return;
      (g[k] = g[k] || []).push(c);
    });
    return g;
  }

  function renderOverlay() {
    if (!mounted || !layer) return;
    layer.innerHTML = '';
    if (!showIcons) return;
    var groups = groupsOfRoute();
    Object.keys(groups).forEach(function (k) {
      var items = groups[k];
      var el = resolveAnchor(items[0]);
      if (!el) return;
      var er = el.getBoundingClientRect();
      if (!er.width && !er.height) return;
      if (er.bottom < 0 || er.top > window.innerHeight || er.right < 0 || er.left > window.innerWidth) return;

      var isOpen = !!expanded[k] || (expandAll && items.length);
      var mk = document.createElement('div');
      mk.className = 'sc-marker' + (items.length === 1 ? ' solo' : '') + (isOpen ? ' on' : '');
      mk.innerHTML = '<span class="sc-mi">💬</span><span class="sc-mn">' + items.length + '</span>';
      mk.title = items.length + ' 条评论 · ' + (items[0].label || '');
      var left = Math.min(er.right + 4, window.innerWidth - 26);
      mk.style.left = Math.round(Math.max(2, left)) + 'px';
      mk.style.top = Math.round(Math.max(2, Math.min(er.top, window.innerHeight - 20))) + 'px';
      mk.onclick = function (e) { e.stopPropagation(); toggleExpand(k); };
      mk.onmouseenter = function () { placeHl(el, true); };
      mk.onmouseleave = function () { if (!flashTarget) placeHl(null, false); };
      layer.appendChild(mk);

      if (isOpen) layer.appendChild(buildFcard(k, items, el));
    });
  }

  function buildFcard(k, items, el) {
    var card = document.createElement('div');
    card.className = 'sc-fcard';
    var er = el.getBoundingClientRect();
    var cw = 272;
    var cx = er.right + 30;
    if (cx + cw > window.innerWidth) cx = Math.max(6, er.left - cw - 30);
    card.style.left = Math.round(cx) + 'px';
    card.style.top = Math.round(Math.max(8, Math.min(er.top, window.innerHeight - 280))) + 'px';
    card.innerHTML =
      '<div class="sc-fcard-h"><span class="sc-fcard-t">' + esc(items[0].label || '内容') + '</span>' +
      '<button class="sc-fcard-x" title="收起">×</button></div>' +
      '<div class="sc-fcard-meta">' + esc(shortUrl(currentRoute())) + '<br>' + esc(items[0].path || '') + '</div>' +
      '<div class="sc-fcard-b">' + items.map(fItemHtml).join('') + '</div>';
    card.querySelector('.sc-fcard-x').onclick = function (e) { e.stopPropagation(); toggleExpand(k); };
    Array.prototype.forEach.call(card.querySelectorAll('.sc-fitem'), function (f) {
      var c2 = items.filter(function (x) { return x.id === f.dataset.id; })[0];
      if (!c2) return;
      f.querySelector('[data-act=loc]').onclick = function () { locate(c2); };
      f.querySelector('[data-act=cp]').onclick = function () { copyText(commentToText(c2)); toast('已复制评论（含上下文）'); };
      f.querySelector('[data-act=del]').onclick = function () { removeComment(c2); };
    });
    return card;
  }

  function fItemHtml(c) {
    return '<div class="sc-fitem" data-id="' + esc(c.id) + '">' +
      '<div class="sc-fitem-h"><span>' + fmtTime(c.createdAt) + '</span></div>' +
      '<div class="sc-fitem-t">' + esc(c.text) + '</div>' +
      '<div class="sc-fitem-f"><a data-act="loc">定位</a><a data-act="cp">复制</a><a data-act="del">删除</a></div>' +
      '</div>';
  }

  function toggleExpand(k) {
    if (expanded[k]) delete expanded[k]; else expanded[k] = true;
    refreshAll();
  }

  /* ============================== 控制条 ============================== */
  function syncCtl() {
    if (!ctl) return;
    ctl.querySelector('[data-act=pick]').classList.toggle('on', pickerOn);
    ctl.querySelector('[data-act=icons]').classList.toggle('on', showIcons);
    var exp = ctl.querySelector('[data-act=expand]');
    exp.classList.toggle('on', expandAll);
    exp.querySelector('.lbl').textContent = expandAll ? '收起全部' : '展开全部';
    ctl.querySelector('[data-act=panel]').classList.toggle('on', panelOpen);
    var n = comments.filter(function (x) { return x.route === currentRoute(); }).length;
    var cnt = ctl.querySelector('.cnt');
    cnt.textContent = n || '';
    cnt.style.display = n ? 'inline' : 'none';
    if (root) root.classList.toggle('panel-open', panelOpen);
    if (document.documentElement) {
      if (pickerOn) document.documentElement.setAttribute('data-selc-picker', '');
      else document.documentElement.removeAttribute('data-selc-picker');
    }
    syncBlocker();
  }

  /* 页面用原生 <dialog>.showModal() 时，dialog 外面的一切都是 inert（点不到也进不去焦点）
     —— 我们的 host 得搬进 dialog 里；页面把 host 删了也一样搬回去。
     标注过程中页面才弹出 dialog 也要跟着搬，所以 toggle / close / fullscreenchange 和每次重算都会调它 */
  function adoptHost() {
    if (!host || !document.documentElement) return;
    var modal = null;
    try {
      var modals = document.querySelectorAll('dialog:modal');
      modal = modals.length ? modals[modals.length - 1] : null;
    } catch (e) { /* 旧浏览器不认 :modal */ }
    var parent = modal || document.body || document.documentElement;
    if (parent && host.parentNode !== parent) parent.appendChild(host);
  }

  /* 评论状态（选择模式 / 评论卡开着）= 屏蔽层盖住整页 */
  function isBlocking() { return pickerOn || !!quickCard; }
  function syncBlocker() {
    if (blockerEl) blockerEl.style.display = isBlocking() ? 'block' : 'none';
    if (root) root.classList.toggle('picking', pickerOn);
    if (document.documentElement) {
      if (isBlocking()) document.documentElement.setAttribute('data-selc-block', '');
      else document.documentElement.removeAttribute('data-selc-block');
    }
    if (isBlocking()) adoptHost();
  }

  function togglePicker() {
    pickerOn = !pickerOn;
    holdPick = false;
    if (pickerOn) { toast('选择模式已开启：点击页面元素即可评论（Esc 退出）'); hideTip(); }
    else { hideTip(); clearHover(); }
    syncCtl();
  }

  /* ---------- 按住快捷键临时选择模式 ---------- */
  function deepActiveEl() {
    var ae = document.activeElement;
    if (ae && ae === host && shadow && shadow.activeElement) return shadow.activeElement;
    return ae;
  }
  function isEditable(el) {
    if (!el || el.nodeType !== 1) return false;
    var t = el.tagName;
    return t === 'INPUT' || t === 'TEXTAREA' || t === 'SELECT' || el.isContentEditable === true;
  }
  function isHoldingKey(e) { return e.key === HOLD_KEY; }

  function onHoldDown(e) {
    if (!mounted) return;
    if (!isHoldingKey(e)) {
      // 按住快捷键的过程中又按了别的键（如 Option+字母 打特殊字符）→ 放弃拾取，不干扰输入
      // （Esc 交给 handleEscape 处理，不在这里释放）
      if (holdPick && e.key !== 'Escape') releaseHold();
      return;
    }
    if (e.repeat) return;
    if (quickCard) return;                        // 正在写评论，不切拾取
    if (pickerOn) { holdPick = false; return; }  // 已经手动开着选择模式，不接管
    var editing = isEditable(deepActiveEl());
    holdPick = true;
    pickerOn = true;
    if (!editing) e.preventDefault();            // 输入框内不拦（不破坏 Option+字母）
    hideTip();
    syncCtl();
    if (!editing) toast('按住 ' + HOLD_LABEL + '：点击页面元素即可评论（松开退出）');
  }
  function onHoldUp(e) {
    if (!mounted || !isHoldingKey(e)) return;
    if (!holdPick) return;
    var editing = isEditable(deepActiveEl());
    holdPick = false;
    if (!editing) e.preventDefault();
    pickerOn = false;
    hideTip();
    clearHover();
    syncCtl();
  }
  function releaseHold() {
    if (!holdPick) return;
    holdPick = false;
    pickerOn = false;
    hideTip();
    clearHover();
    syncCtl();
  }

  /* 选择模式下，拦下页面上的按下 / 抬起 / 点击事件，避免页面的
     「点外面关弹层」/ 链接跳转 / 表单提交把正在标注的弹层关掉 */
  function onPickMouse(e) {
    if (!pickerOn) return;
    if (isOwnEvent(e)) return;  // 我们自己的 UI 不拦
    if (e.type === 'mousedown' || e.type === 'mouseup') e.preventDefault();
    e.stopPropagation();
    if (e.stopImmediatePropagation) e.stopImmediatePropagation();
  }

  function setPicker(v) { if (!!v !== pickerOn) togglePicker(); }

  /* ============================== 选择模式 ============================== */
  function pickTarget(x, y) {
    // 用 elementsFromPoint 而不是 elementFromPoint：我们的屏蔽层盖在最上面，
    // elementsFromPoint 会把下层页面元素一起返回，把 host 过滤掉就能拿到真正被指的元素
    var list = document.elementsFromPoint
      ? document.elementsFromPoint(x, y)
      : [document.elementFromPoint(x, y)];
    for (var i = 0; i < list.length; i++) {
      var el = list[i];
      if (!el) continue;
      // 我们自己的 UI（宿主 / 屏蔽层）→ 往下一层找真正的页面元素
      if (el === host || (el.closest && el.closest('#' + HOST_ID))) continue;
      // 明确排除的容器（exclude 选择器）→ 整块都不能选，别再往祖先爬
      if (A.exclude && el.closest) {
        try { if (el.closest(A.exclude)) return null; } catch (e) { /* ignore */ }
      }
      if (el === document.body || el === document.documentElement) return null;
      return normalizeEl(el);
    }
    return null;
  }

  function clearHover() {
    if (hoverEl) hoverEl = null;
    if (!flashTarget) placeHl(null, false);
  }

  function onMove(e) {
    if (!pickerOn) return;
    var el = isOwnEvent(e) ? null : pickTarget(e.clientX, e.clientY);
    if (el !== hoverEl) {
      clearHover();
      hoverEl = el;
    }
    if (el) { placeHl(el, true); showTip(el, e.clientX, e.clientY); }
    else { hideTip(); placeHl(null, false); }
  }

  function showTip(el, x, y) {
    if (!tip) return;
    var cls = (typeof el.className === 'string' && el.className.trim()) ? '.' + el.className.trim().split(/\s+/)[0] : '';
    tip.innerHTML = '<b>' + esc(el.tagName.toLowerCase() + cls) + '</b><span class="p">' +
      esc(cssPath(el)) + '</span>';
    tip.style.display = 'block';
    tip.style.left = Math.max(8, Math.min(x + 12, window.innerWidth - 460)) + 'px';
    tip.style.top = Math.max(8, y + 18) + 'px';
  }
  function hideTip() {
    if (tip) { tip.style.display = 'none'; tip.innerHTML = ''; }
  }

  function onClickPick(e) {
    if (!pickerOn) return;
    if (isOwnEvent(e)) return;  // 点我们自己的控制条 / 评论卡不算选元素
    var el = pickTarget(e.clientX, e.clientY);
    if (!el) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.stopImmediatePropagation) e.stopImmediatePropagation();
    var a = anchorFromEl(el);
    activeAnchor = a;
    pickerOn = false;
    holdPick = false;
    clearHover();
    hideTip();
    syncCtl();
    openQuickCard(el, a);
  }

  /* ============================== 就地评论卡 ============================== */
  function openQuickCard(el, a) {
    closeQuickCard();
    if (!root) return;
    var er = el.getBoundingClientRect();
    var x = er.right + 8;
    if (x + 276 > window.innerWidth) x = Math.max(6, er.left - 284);

    quickCard = document.createElement('div');
    quickCard.className = 'sc-quick';
    quickCard.innerHTML =
      '<div class="sc-quick-h">💬 评论：' + esc(a.label) + '</div>' +
      '<div class="sc-quick-meta">' + esc(shortUrl(currentRoute())) +
      ' · ' + esc(a.path.length > 64 ? a.path.slice(0, 64) + '…' : a.path) + '</div>' +
      '<textarea placeholder="写点什么…（⌘/Ctrl + Enter 提交）"></textarea>' +
      '<div class="sc-quick-f"><button data-act="cancel">取消</button><button data-act="send" class="primary">提交</button></div>';
    quickCard.style.left = Math.round(Math.max(6, Math.min(x, window.innerWidth - 290))) + 'px';
    quickCard.style.top = Math.round(Math.max(8, Math.min(er.top, window.innerHeight - 200))) + 'px';
    root.appendChild(quickCard);
    syncBlocker();

    var ta = quickCard.querySelector('textarea');
    // 聚焦评论框；页面有「聚焦陷阱」/ 异步抢焦点时，短时间内再补几下
    var focusEnd = Date.now() + 320;
    (function grabFocus() {
      if (!quickCard) return;
      var cur = quickCard.querySelector('textarea');
      if (!cur) return;
      if (shadow.activeElement !== cur && Date.now() < focusEnd) cur.focus();
      if (Date.now() < focusEnd) setTimeout(grabFocus, 60);
    })();
    quickCard.querySelector('[data-act=cancel]').onclick = function () { closeQuickCard(); };
    quickCard.querySelector('[data-act=send]').onclick = function () { quickSubmit(a); };
    ta.addEventListener('keydown', function (ev) {
      if ((ev.metaKey || ev.ctrlKey) && ev.key === 'Enter') { ev.preventDefault(); quickSubmit(a); }
      if (ev.key === 'Escape') { ev.stopPropagation(); closeQuickCard(); }
    });
    ta.addEventListener('mouseup', function (ev) { ev.stopPropagation(); });
  }

  function closeQuickCard() {
    if (quickCard && quickCard.parentElement) quickCard.remove();
    quickCard = null;
    syncBlocker();
  }

  function quickSubmit(a) {
    if (!quickCard) return;
    var ta = quickCard.querySelector('textarea');
    var t = ta.value.trim();
    if (!t) { toast('评论内容不能为空'); return; }
    addComment(a, t);
    closeQuickCard();
  }

  /* ============================== 定位 ============================== */
  function locate(c) {
    var el = resolveAnchor(c);
    if (!el) { toast('锚点已失效（页面结构可能已变化）'); return; }
    try { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) { el.scrollIntoView(); }
    flash(el, 1600);
  }

  /* ============================== 选区 toolbar ============================== */
  function positionTb() {
    if (!tb || !selRange) return;
    var rect = selRange.getBoundingClientRect();
    if (!rect || (!rect.width && !rect.height)) { hideTb(); return; }
    var w = tb.offsetWidth || 150, h = tb.offsetHeight || 30;
    var x = selMouseX != null ? selMouseX - w / 2 : rect.left + rect.width / 2 - w / 2;
    x = Math.max(10, Math.min(x, window.innerWidth - w - 10));
    var y = rect.top - h - 8;
    if (y < 8) y = rect.bottom + 8;
    tb.style.left = Math.round(x) + 'px';
    tb.style.top = Math.round(y) + 'px';
    tb.style.display = 'flex';
  }
  function hideTb() {
    if (tb) tb.style.display = 'none';
    selRange = null;
    selMouseX = null;
  }
  function onMouseUp(e) {
    if (!mounted || pickerOn) return;
    var path = e.composedPath ? e.composedPath() : [];
    if (path.indexOf(host) >= 0) return;
    if (e.target && e.target.closest && e.target.closest('#' + HOST_ID)) return;
    var sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) { hideTb(); return; }
    var range = sel.getRangeAt(0);
    var node = range.commonAncestorContainer;
    if (node.nodeType === 3) node = node.parentElement;
    if (!node || isExcluded(node)) { hideTb(); return; }
    if (!document.body.contains(node)) { hideTb(); return; }
    var rect = range.getBoundingClientRect();
    if (!rect || (!rect.width && !rect.height)) { hideTb(); return; }
    selRange = range;
    selMouseX = e.clientX;
    activeAnchor = anchorFromRange(range);
    if (!activeAnchor) { hideTb(); return; }
    positionTb();
    renderPanel();
  }
  function doCopy() {
    var quote = selRange ? String(selRange.toString()).trim().replace(/\s+/g, ' ') : '';
    copyText(selectionToText(activeAnchor, quote));
    toast('已复制选区上下文');
    hideTb();
  }
  function doComment() {
    var a = activeAnchor;
    if (!a || !a.path) { toast('未能定位到元素，请改用「选择模式」精确点选'); hideTb(); return; }
    hideTb();
    var el = resolveAnchor(a);
    if (el) openQuickCard(el, a);
    else { openPanel(); var t = $('#scCmtText'); if (t) t.focus(); }
  }

  /* ============================== 右侧评论栏 ============================== */
  function openPanel() {
    if (panelOpen) return;
    panelOpen = true;
    buildPanel();
    renderPanel();
    syncCtl();
  }
  function closePanel() {
    panelOpen = false;
    if (panel && panel.parentElement) panel.remove();
    panel = null;
    syncCtl();
  }

  function buildPanel() {
    if (!root) return;
    if (panel && panel.parentElement) panel.remove();
    panel = document.createElement('aside');
    panel.className = 'sc-panel';
    panel.innerHTML =
      '<div class="sc-hd"><div class="sc-hd-t"><span id="scCmtTitle">评论</span> <b id="scCmtCount">0</b></div>' +
      '<div class="sc-hd-a"><button id="scCmtFold" title="折叠（Esc）">›</button></div></div>' +
      '<div class="sc-body">' +
      '<div id="scCmtAnchor"></div>' +
      '<div class="sc-input"><textarea id="scCmtText" placeholder="写点什么…（⌘ / Ctrl + Enter 提交）"></textarea>' +
      '<div class="sc-input-f"><span class="sc-hint" id="scCmtHint"></span><button id="scCmtSend">提交</button></div></div>' +
      '<div class="sc-tabs"><button data-tab="cur" class="on">当前页</button><button data-tab="all">全部</button>' +
      '<button data-tab="arch" title="历史归档（每次归档一条）">历史<i id="scArchCount"></i></button></div>' +
      '<div id="scCmtList"></div></div>' +
      '<div class="sc-ft">' +
        '<button id="scCmtCopyAll" title="只复制，不归档">复制全部</button>' +
        '<button id="scCmtCopyArchive" title="复制这一批评论并归档（归档后评论从页面上移走）">复制全部并归档</button>' +
        '<button id="scCmtArchive" title="只归档、不复制：按「复制全部」的口径存成文本文档，并把评论从页面上移走">归档</button>' +
        '<button id="scCmtClear" title="清空当前列表的评论">清空本页</button>' +
        '<button id="scCmtClearArch" title="清空所有历史归档">清空历史</button>' +
      '</div>';
    root.appendChild(panel);

    panel.querySelector('#scCmtFold').onclick = closePanel;
    panel.querySelector('#scCmtSend').onclick = submitPanel;
    panel.querySelector('#scCmtCopyAll').onclick = copyAllOnly;
    panel.querySelector('#scCmtCopyArchive').onclick = copyAllAndArchive;
    panel.querySelector('#scCmtArchive').onclick = archiveOnly;
    panel.querySelector('#scCmtClearArch').onclick = clearArchives;
    /* 清空的范围跟着当前 tab：当前页 = 只清本页；全部 = 清掉所有页面的评论 */
    panel.querySelector('#scCmtClear').onclick = function () {
      if (curTab === 'all') {
        if (!comments.length) { toast('还没有任何评论'); return; }
        var all = comments.length;
        comments = [];
        saveStore(); refreshAll();
        toast('已清空全部评论（' + all + ' 条）');
        return;
      }
      var n = comments.filter(function (c) { return c.route === currentRoute(); }).length;
      if (!n) { toast('本页没有评论'); return; }
      comments = comments.filter(function (c) { return c.route !== currentRoute(); });
      saveStore(); refreshAll();
      toast('已清空本页评论');
    };
    Array.prototype.forEach.call(panel.querySelectorAll('.sc-tabs button'), function (b) {
      b.onclick = function () {
        curTab = b.dataset.tab;
        Array.prototype.forEach.call(panel.querySelectorAll('.sc-tabs button'), function (x) {
          x.classList.toggle('on', x === b);
        });
        renderPanel();
      };
    });
    var ta = panel.querySelector('#scCmtText');
    ta.addEventListener('keydown', function (e) {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); submitPanel(); }
      if (e.key === 'Escape') { e.stopPropagation(); closePanel(); }
    });
    ta.addEventListener('mouseup', function (e) { e.stopPropagation(); });
  }

  /* ============================== 复制 / 归档 ============================== */
  function visibleList() {
    var arr = (curTab === 'all') ? comments.slice()
      : comments.filter(function (c) { return c.route === currentRoute(); });
    return arr.sort(function (a, b) { return b.createdAt - a.createdAt; });
  }

  /* 「复制全部」的文本口径：多条之间用 ────────── 分隔，每条都带上下文 */
  function batchText(items) {
    return items.map(commentToText).join('\n──────────\n');
  }

  /* 归档 = 两件事一起做：
     a) 把这一批评论按「复制全部」的口径生成文本文档，存一条归档（历史里可查）
     b) 把这批评论从评论列表里移除 —— 页面上图标消失、「当前页 / 全部」里都不再出现，只留在历史里 */
  function pushArchive(items) {
    var rec = {
      id: 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      createdAt: Date.now(),
      route: currentRoute(),
      page: currentTitle(),
      scope: curTab === 'all' ? 'all' : 'page',
      count: items.length,
      text: batchText(items)
    };
    archives.push(rec);
    var ids = {};
    items.forEach(function (c) { ids[c.id] = true; });
    comments = comments.filter(function (c) { return !ids[c.id]; });
    saveStore();
    refreshAll();
    return rec;
  }

  /* 复制全部：只复制，不动归档、不动评论 */
  function copyAllOnly() {
    var items = visibleList();
    if (!items.length) { toast('没有可复制的评论'); return; }
    copyText(batchText(items));
    toast('已复制 ' + items.length + ' 条评论（含上下文）');
  }

  /* 归档：只归档，不复制（评论会从页面上移走） */
  function archiveOnly() {
    var items = visibleList();
    if (!items.length) { toast('没有可归档的评论'); return; }
    pushArchive(items);
    toast('已归档 ' + items.length + ' 条评论（已移出页面，在「历史」里查看）');
  }

  /* 复制全部并归档：两个动作一起做 */
  function copyAllAndArchive() {
    var items = visibleList();
    if (!items.length) { toast('没有可复制 / 归档的评论'); return; }
    copyText(batchText(items));
    pushArchive(items);
    toast('已复制并归档 ' + items.length + ' 条评论（已移出页面）');
  }

  function clearArchives() {
    if (!archives.length) { toast('还没有归档'); return; }
    var n = archives.length;
    archives = [];
    saveStore(); refreshAll();
    toast('已清空历史归档（' + n + ' 条）');
  }

  function archiveList() {
    return archives.slice().sort(function (a, b) { return b.createdAt - a.createdAt; });
  }

  function renderArchiveList(lb) {
    var list = archiveList();
    if (!list.length) {
      lb.innerHTML = '<div class="sc-empty">还没有归档<br>在「当前页 / 全部」里点「归档」或「复制全部并归档」</div>';
      return;
    }
    lb.innerHTML = list.map(function (a) {
      return '<div class="sc-arch" data-id="' + esc(a.id) + '">' +
        '<div class="sc-arch-h"><span>' + fmtTime(a.createdAt) + '</span>' +
        '<span>' + a.count + ' 条' + (a.scope === 'all' ? ' · 全部' : ' · 本页') + '</span></div>' +
        '<div class="sc-item-w">' + esc(a.page || shortUrl(a.route)) + '</div>' +
        '<pre class="sc-arch-t">' + esc(a.text) + '</pre>' +
        '<div class="sc-item-f"><a data-act="acp">复制</a><a data-act="adel">删除</a></div></div>';
    }).join('');
    Array.prototype.forEach.call(lb.querySelectorAll('.sc-arch'), function (it) {
      var a = archives.filter(function (x) { return x.id === it.dataset.id; })[0];
      if (!a) return;
      it.querySelector('[data-act=acp]').onclick = function () {
        copyText(a.text);
        toast('已复制归档文本（' + a.count + ' 条）');
      };
      it.querySelector('[data-act=adel]').onclick = function () {
        archives = archives.filter(function (x) { return x.id !== a.id; });
        saveStore(); refreshAll();
        toast('已删除该条归档');
      };
    });
  }

  function renderPanel() {
    if (!panel || !panel.parentElement) return;
    var cur = comments.filter(function (c) { return c.route === currentRoute(); });
    var archMode = curTab === 'arch';
    var hdTitle = panel.querySelector('#scCmtTitle');
    if (hdTitle) hdTitle.textContent = archMode ? '历史归档' : '评论';
    panel.querySelector('#scCmtCount').textContent = archMode ? archives.length : cur.length;
    var setDisp = function (sel, show) {
      var el = panel.querySelector(sel);
      if (el) el.style.display = show ? '' : 'none';
    };
    /* 底部按钮跟着 tab 走：评论 tab 显示 仅复制 / 复制全部并归档 / 归档 / 清空；历史 tab 只显示 清空历史 */
    setDisp('#scCmtCopyAll', !archMode);
    setDisp('#scCmtCopyArchive', !archMode);
    setDisp('#scCmtArchive', !archMode);
    setDisp('#scCmtClear', !archMode);
    setDisp('#scCmtClearArch', archMode);
    setDisp('#scCmtAnchor', !archMode);
    setDisp('.sc-input', !archMode);

    var archBadge = panel.querySelector('#scArchCount');
    if (archBadge) {
      archBadge.textContent = archives.length || '';
      archBadge.style.display = archives.length ? 'inline' : 'none';
    }

    if (!archMode) {
      var clearBtn = panel.querySelector('#scCmtClear');
      if (clearBtn) {
        clearBtn.textContent = curTab === 'all' ? '清空全部' : '清空本页';
        clearBtn.title = curTab === 'all' ? '清空所有页面的评论' : '只清空当前页面的评论';
      }

      var box = panel.querySelector('#scCmtAnchor');
      var a = activeAnchor;
      box.innerHTML = a
        ? '<div class="sc-anchor-c"><span class="sc-anchor-l">' + esc(a.label) + '</span>' +
          '<button id="scCmtUnsel">取消选中</button></div>' +
          '<div class="sc-anchor-meta">' + esc(shortUrl(currentRoute())) +
          '<br>' + esc(a.path) + '</div>' +
          (a.sel && a.quote ? '<div class="sc-anchor-q">' + esc(a.quote) + '</div>' : '')
        : '<div class="sc-anchor-empty">💡 划选页面文字，或点右下角「🎯 选择模式」点选元素，即可对它发起评论</div>';
      var un = box.querySelector('#scCmtUnsel');
      if (un) un.onclick = function () { activeAnchor = null; renderPanel(); };
      panel.querySelector('#scCmtHint').textContent = a ? '评论将挂在：' + a.label : '先划选文字或用选择模式点选元素';
    }

    var lb = panel.querySelector('#scCmtList');
    if (archMode) { renderArchiveList(lb); return; }

    var items = visibleList();
    if (!items.length) {
      lb.innerHTML = '<div class="sc-empty">' + (curTab === 'all' ? '还没有任何评论' : '本页还没有评论') + '</div>';
      return;
    }
    lb.innerHTML = items.map(function (c) {
      return '<div class="sc-item" data-id="' + esc(c.id) + '">' +
        '<div class="sc-item-h"><span class="tm">' + fmtTime(c.createdAt) + '</span></div>' +
        (c.route === currentRoute() ? '' : '<div class="sc-item-w">' + esc(c.page || shortUrl(c.route)) + '</div>') +
        '<div class="sc-item-path">' + esc(shortUrl(c.route)) + '<br>' + esc(c.path || '') + '</div>' +
        '<div class="sc-item-t">' + esc(c.text) + '</div>' +
        '<div class="sc-item-f"><a data-act="loc">定位</a><a data-act="cp">复制</a><a data-act="del">删除</a></div></div>';
    }).join('');

    Array.prototype.forEach.call(lb.querySelectorAll('.sc-item'), function (it) {
      var c = comments.filter(function (x) { return x.id === it.dataset.id; })[0];
      if (!c) return;
      it.querySelector('[data-act=loc]').onclick = function () { locate(c); };
      it.querySelector('[data-act=cp]').onclick = function () { copyText(commentToText(c)); toast('已复制评论（含上下文）'); };
      it.querySelector('[data-act=del]').onclick = function () { removeComment(c); };
    });
  }

  function submitPanel() {
    var ta = $('#scCmtText');
    if (!ta) return;
    var t = ta.value.trim();
    if (!t) { toast('评论内容不能为空'); return; }
    if (!activeAnchor || !activeAnchor.path) {
      toast('请先划选内容，或用「🎯 选择模式」点选页面元素');
      ta.focus();
      return;
    }
    addComment(activeAnchor, t);
    ta.value = '';
    renderPanel();
  }

  /* ============================== 页面级样式（只放给页面元素的规则） ============================== */
  function injectPageStyle() {
    if (document.getElementById(PAGE_STYLE_ID)) return;
    var st = document.createElement('style');
    st.id = PAGE_STYLE_ID;
    st.textContent =
      'html[data-selc-picker]{cursor:crosshair!important}' +
      'html[data-selc-picker] *{cursor:crosshair!important}';
    (document.head || document.documentElement).appendChild(st);
  }
  function removePageStyle() {
    var st = document.getElementById(PAGE_STYLE_ID);
    if (st) st.remove();
  }

  /* ============================== 滚动 / 变化重算 ============================== */
  function scheduleOverlay() {
    if (rafId) return;
    rafId = requestAnimationFrame(function () {
      rafId = 0;
      if (!mounted) return;
      adoptHost();   // 页面弹层 / dialog 开了关了、host 被身体挪了，都跟着走
      renderOverlay();
      if (selRange) positionTb();
      if (flashTarget) placeHl(flashTarget, true);
    });
  }

  function checkRoute() {
    if (!mounted) return;
    var now = currentRoute();
    if (now !== route) {
      route = now;
      pageTitle = currentTitle();
      expanded = {};
      closeQuickCard();
      hideTb();
      hideTip();
      activeAnchor = null;
      refreshAll();
    }
  }

  /* ============================== 挂载 / 卸载 ============================== */
  function mount() {
    if (mounted) return;
    mounted = true;
    route = currentRoute();
    pageTitle = currentTitle();
    injectPageStyle();

    host = document.getElementById(HOST_ID);
    if (!host) {
      host = document.createElement('div');
      host.id = HOST_ID;
      host.style.cssText =
        'position:fixed!important;left:0!important;top:0!important;width:0!important;height:0!important;' +
        'display:block!important;visibility:visible!important;opacity:1!important;' +
        'overflow:visible!important;z-index:2147483647!important;';
      (document.body || document.documentElement).appendChild(host);
    }
    if (!host.shadowRoot) {
      shadow = host.attachShadow({ mode: 'open' });
      shadow.innerHTML =
        '<style>' + CSS + '</style>' +
        '<div class="sc-root">' +
          '<div class="sc-layer"></div>' +
          '<div class="sc-blocker"></div>' +
          '<div class="sc-hl"></div>' +
          '<div class="sc-ctl">' +
            '<button data-act="pick" class="pick" title="选择模式：点选页面元素（也可按住 ' + HOLD_LABEL + ' 临时开启）">🎯 选择模式</button>' +
            '<span class="sep"></span>' +
            '<button data-act="icons" title="显示 / 隐藏评论图标">👁 <span class="lbl">图标</span></button>' +
            '<button data-act="expand" title="展开 / 收起所有评论">⇕ <span class="lbl">展开全部</span></button>' +
            '<span class="sep"></span>' +
            '<button data-act="panel" title="打开 / 关闭右侧评论栏">💬 <span class="lbl">评论栏</span><i class="cnt"></i></button>' +
            '<span class="sep"></span>' +
            '<button data-act="off" title="关闭插件（本页）">✕</button>' +
          '</div>' +
          '<div class="sc-toolbar">' +
            '<button data-act="copy">⧉ 复制</button><button data-act="comment">💬 评论</button>' +
          '</div>' +
          '<div class="sc-tip"></div>' +
          '<div class="sc-toast"></div>' +
        '</div>';
    } else {
      shadow = host.shadowRoot;
      shadow.host.style.display = '';
    }

    root = shadow.querySelector('.sc-root');
    layer = shadow.querySelector('.sc-layer');
    hlBox = shadow.querySelector('.sc-hl');
    blockerEl = shadow.querySelector('.sc-blocker');
    ctl = shadow.querySelector('.sc-ctl');
    tb = shadow.querySelector('.sc-toolbar');
    tip = shadow.querySelector('.sc-tip');
    toastEl = shadow.querySelector('.sc-toast');

    /* 控制条 */
    ctl.querySelector('[data-act=pick]').onclick = togglePicker;
    ctl.querySelector('[data-act=icons]').onclick = function () {
      showIcons = !showIcons; renderOverlay(); syncCtl();
    };
    ctl.querySelector('[data-act=expand]').onclick = function () {
      expandAll = !expandAll; expanded = {};
      renderOverlay(); syncCtl();
      toast(expandAll ? '已展开所有评论' : '已收起所有评论');
    };
    ctl.querySelector('[data-act=panel]').onclick = function () { panelOpen ? closePanel() : openPanel(); };
    ctl.querySelector('[data-act=off]').onclick = function () { deactivate(); };

    /* toolbar */
    tb.addEventListener('mousedown', function (e) { e.preventDefault(); });
    tb.querySelector('[data-act=copy]').onclick = doCopy;
    tb.querySelector('[data-act=comment]').onclick = doComment;

    /* 我们自己的 UI 不把事件漏给页面：否则页面「点外面关弹层」/ blur 关下拉的
       全局监听会被触发，正在标注的弹层一碰就消失 */
    shieldHost();

    /* 全局事件 */
    on(window, 'keydown', onHoldDown, true);
    on(window, 'keyup', onHoldUp, true);
    on(window, 'keydown', onGuardKeyDown, true);
    on(window, 'keyup', onGuardKeyUp, true);
    on(window, 'blur', shieldLeave, true);
    on(window, 'focusout', shieldLeave, true);
    on(window, 'focusin', shieldLeave, true);
    on(window, 'focus', shieldLeave, true);
    on(window, 'mouseleave', shieldLeave, true);
    on(window, 'mouseout', shieldLeave, true);
    on(window, 'blur', releaseHold);
    /* 选择模式 / 拾取：必须在 shieldPointer 之前注册，不然自己的选择逻辑也被拦了 */
    on(window, 'pointerdown', onPickMouse, true);
    on(window, 'pointerup', onPickMouse, true);
    on(window, 'mousedown', onPickMouse, true);
    on(window, 'mouseup', onPickMouse, true);
    on(window, 'click', onClickPick, true);
    on(window, 'mousemove', onMove, true);
    on(document, 'mouseup', onMouseUp);
    /* window 捕获阶段就把我们 UI 的事件截住（页面挂在 document 捕获的监听也看不到），
       再往 shadow 里重放一份非 composed 的副本驱动我们自己的按钮 */
    shieldPointerAtWindow();
    /* 页面弹层（dialog / popover / 全屏）开关时重新安放 host */
    on(document, 'toggle', adoptHost, true);
    on(document, 'close', adoptHost, true);
    on(window, 'fullscreenchange', adoptHost);
    on(window, 'resize', scheduleOverlay);
    on(window, 'scroll', scheduleOverlay, true);
    on(window, 'hashchange', checkRoute);
    on(window, 'popstate', checkRoute);
    on(document, 'scroll', scheduleOverlay, true);

    if (window.MutationObserver) {
      var mo = new MutationObserver(scheduleOverlay);
      mo.observe(document.body || document.documentElement, { childList: true, subtree: true, characterData: true });
      listeners.push([{ removeEventListener: function () { mo.disconnect(); } }, '', null, null]);
    }

    routeTimer = setInterval(checkRoute, 400);

    /* 其它 tab / 其它页面改了评论 → 同步（适配器提供，可不提供） */
    try {
      if (typeof A.onStoreChange === 'function') {
        A.onStoreChange(function (data) {
          var d = data || {};
          comments = Array.isArray(d.comments) ? d.comments : [];
          archives = Array.isArray(d.archives) ? d.archives : [];
          refreshAll();
        });
      }
    } catch (e) { /* 取不到事件就用不上跨页同步，不影响本页 */ }

    loadStore(function () {
      refreshAll();
      if (panelOpen) renderPanel();
    });
  }

  /* ---------- window 捕获阶段：pointer/click 类事件裦住 + 往 shadow 重放 ----------
     页面挂在 document 捕获阶段的监听器也会看到我们 UI 的点击（事件 retarget 成 host）；
     在 window 捕获阶段先 stopImmediatePropagation 就真的一条不漏。
     但事件被提前停住后，shadow 里的按钮 handler 也收不到了 —— 所以像 margin 那样，
     往 deep target 上重放一份非 composed 的副本（只在 shadow 内冒泡，不会回到页面）。 */
  var SHIELD_POINTER = ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick',
    'auxclick', 'contextmenu', 'touchstart', 'touchend'];
  var REPLAY_PROPS = ['clientX', 'clientY', 'screenX', 'screenY', 'button', 'buttons', 'detail',
    'ctrlKey', 'shiftKey', 'altKey', 'metaKey', 'pointerId', 'pointerType', 'isPrimary'];

  function replayToShadow(e, inner) {
    try {
      var init = { bubbles: true, cancelable: true, composed: false };
      REPLAY_PROPS.forEach(function (k) { if (k in e) init[k] = e[k]; });
      var copy = new e.constructor(e.type, init);
      inner.dispatchEvent(copy);
      if (copy.defaultPrevented) e.preventDefault();
    } catch (err) { /* 重放失败就当没重放，不影响主流程 */ }
  }

  function onShieldPointer(e) {
    if (!mounted || !host) return;
    var path = e.composedPath ? e.composedPath() : [e.target];
    if (path.indexOf(host) < 0) return;   // 页面自己的事件（有屏蔽层时一般不会出现）
    e.stopImmediatePropagation();
    var deep = path[0] || e.target;
    if (deep === blockerEl) {
      // 屏蔽层就代表页面：按下别移焦（保住页面弹层），不重放
      if (e.type === 'mousedown' || e.type === 'pointerdown') e.preventDefault();
      return;
    }
    // 我们 UI 里的按钮：按下也不移焦
    if ((e.type === 'mousedown' || e.type === 'pointerdown') &&
        deep && deep.closest && deep.closest('button')) e.preventDefault();
    // PointerEvent / MouseEvent 都继承自 MouseEvent（TouchEvent 不重放）
    if (e instanceof MouseEvent && deep) replayToShadow(e, deep);
  }

  function shieldPointerAtWindow() {
    SHIELD_POINTER.forEach(function (type) { on(window, type, onShieldPointer, true); });
  }

  /* 我们 UI 内的事件：冒泡阶段截住，不让页面上的全局监听看到 */
  var SHIELD_EVENTS = ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'dblclick',
    'auxclick', 'contextmenu', 'touchstart', 'touchend', 'touchmove', 'dragstart', 'selectstart',
    'mousemove', 'mouseover', 'mouseout', 'pointermove', 'pointerover', 'pointerout',
    'wheel', 'keydown', 'keyup', 'keypress', 'input'];
  function shieldHost() {
    SHIELD_EVENTS.forEach(function (type) {
      on(host, type, function (e) {
        var deep = e.composedPath ? e.composedPath()[0] : e.target;
        // 点我们自己的按钮 / 屏蔽层时阻止默认的「移焦」：页面输入框不失焦，弹层才不会被 blur 关掉
        if (type === 'mousedown' || type === 'pointerdown') {
          if (deep === blockerEl || (deep && deep.closest && deep.closest('button'))) e.preventDefault();
        }
        // 写评论时不让滚轮滚动页面：滚动监听常常会把页面弹层关掉
        if (type === 'wheel' && quickCard) e.preventDefault();
        e.stopPropagation();
      });
    });
  }

  /* ---------- Esc 与键盘屏蔽 ---------- */
  function swallowEvent(e) {
    e.preventDefault();
    e.stopPropagation();
    if (e.stopImmediatePropagation) e.stopImmediatePropagation();
  }
  function isOwnEvent(e) {
    var path = e.composedPath ? e.composedPath() : [];
    if (!host || path.indexOf(host) < 0) return false;
    // 屏蔽层不算「我们自己的控件」：它代表页面，鼠标落在它上面就是在选页面元素
    var deep = path.length ? path[0] : e.target;
    return deep !== blockerEl;
  }
  /* 页面自己开着弹层（原生 modal dialog / popover / 全屏）？Esc 应该先归页面 */
  function pageLayerOpen() {
    if (document.fullscreenElement) return true;
    try {
      return Array.prototype.some.call(document.querySelectorAll('dialog:modal, :popover-open'), function (el) {
        return el !== host && el.id !== HOST_ID;
      });
    } catch (e) { return false; }
  }
  /* Esc：只在我们真的处理了的时候才拦（否则页面自己的弹层该关就关）。
     优先级：选择模式 → 评论卡 → 评论栏 → 选区工具条 → 选中锚点；
     到最后一项（只是清个锚点）时，如果页面有弹层 / 正在输入框里打字，Esc 让给页面 */
  function handleEscape(e) {
    if (e.key !== 'Escape') return false;
    if (pickerOn) { togglePicker(); return true; }
    if (quickCard) { closeQuickCard(); return true; }
    if (panelOpen) { closePanel(); return true; }
    if (tb && tb.style.display === 'flex') { hideTb(); return true; }
    if (activeAnchor) {
      if (pageLayerOpen() || isEditable(deepActiveEl())) return false;
      activeAnchor = null; renderPanel(); return true;
    }
    return false;
  }
  /* 评论状态下，键盘、鼠标、触控全部屏蔽（页面自己的 handler 一条也收不到）；
     我们 UI 里面（比如评论框）的按键照常放行。挂在 window 捕获阶段，比页面监听器都早。 */
  function onGuardKeyDown(e) {
    if (!mounted) return;
    if (handleEscape(e)) { swallowEvent(e); return; }
    if (!isBlocking() || isOwnEvent(e)) return;
    swallowEvent(e);
  }
  function onGuardKeyUp(e) {
    if (!mounted || !isBlocking() || isOwnEvent(e)) return;
    swallowEvent(e);
  }

  /* 焦点 / 鼠标从页面元素移进我们自己的 UI（比如聚焦到评论卡输入框）时，
     不让页面看见 blur / focusin / mouseleave —— 否则页面的弹层会当场关掉，
     或者它的「聚焦陷阱」把焦点又拉回弹层里，评论框根本敲不进字。
     挂在 window 捕获阶段：比页面挂在 document / 容器上的监听都早。 */
  function shieldLeave(e) {
    if (!mounted || !host) return;
    var path = e.composedPath ? e.composedPath() : [];
    if (e.target === host || e.relatedTarget === host || e.relatedTarget === shadow ||
        path.indexOf(host) >= 0) {
      e.stopPropagation();
      if (e.stopImmediatePropagation) e.stopImmediatePropagation();
    }
  }

  function unmount() {
    if (!mounted) return;
    mounted = false;
    holdPick = false;
    offAll();
    clearInterval(routeTimer);
    clearTimeout(toastTimer);
    clearTimeout(flashTimer);
    cancelAnimationFrame(flashRaf);
    cancelAnimationFrame(rafId);
    flashTarget = null;
    closeQuickCard();
    closePanel();
    panel = null;
    if (document.documentElement) {
      document.documentElement.removeAttribute('data-selc-picker');
      document.documentElement.removeAttribute('data-selc-block');
    }
    removePageStyle();
    if (host && host.parentElement) host.remove();
    host = null; shadow = null; root = null; layer = null; ctl = null; tb = null; tip = null;
    toastEl = null; hlBox = null; blockerEl = null;
    pickerOn = false; showIcons = true; expandAll = false; panelOpen = false;
    expanded = {}; activeAnchor = null; selRange = null; hoverEl = null;
  }

  /* ============================== 对外 API ============================== */
  var api = {
    activate: function () { mount(); return true; },
    deactivate: function () { unmount(); return false; },
    toggle: function () { if (mounted) { unmount(); return false; } mount(); return true; },
    isActive: function () { return mounted; },
    refresh: function () { refreshAll(); },
    getComments: function () { return comments.slice(); },
    getCurrentComments: function () { return comments.filter(function (c) { return c.route === currentRoute(); }); },
    getArchives: function () { return archives.slice(); },
    archiveCurrent: function () {
      var items = visibleList();
      return items.length ? pushArchive(items) : null;
    },
    commentToText: commentToText,
    clearCurrent: function () {
      comments = comments.filter(function (c) { return c.route !== currentRoute(); });
      saveStore();
      refreshAll();
    },
    picker: setPicker,
    setPicker: setPicker,
    togglePicker: togglePicker,
    openPanel: openPanel,
    closePanel: closePanel,
    togglePanel: function () { if (panelOpen) closePanel(); else openPanel(); },
    setIconsVisible: function (v) { showIcons = !!v; renderOverlay(); syncCtl(); },
    setExpandAll: function (v) { expandAll = !!v; expanded = {}; renderOverlay(); syncCtl(); },
    config: A.config || {}
  };

  A.boot(api);
})();
