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
