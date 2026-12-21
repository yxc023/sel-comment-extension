/* SelComment · 插件适配器（src/extension-adapter.js）
 *
 * 只做两件事：把存储换成 chrome.storage.local；把 api 挂到 window.__SELC_EXT__ 供
 * background.js 调用（activate / deactivate / toggle）。
 * 与 src/core.js 一起由 scripts/build.mjs 拼成 extension/content.js。
 */
(function () {
  'use strict';

  var KEY = 'selc:v1';

  /* 存储结构：{ comments: [...], archives: [...], updatedAt } */
  function pack(v) {
    return {
      comments: (v && Array.isArray(v.comments)) ? v.comments.slice() : [],
      archives: (v && Array.isArray(v.archives)) ? v.archives.slice() : []
    };
  }

  window.__SELC_ADAPTER__ = {
    guardKey: '__SELC_EXT__',            // 重复注入守卫：background 是幂等注入
    hostId: 'selc-ext-host',
    pageStyleId: 'selc-ext-page-style',
    config: {},

    loadStore: function (cb) {
      if (!chrome || !chrome.storage || !chrome.storage.local) { cb(pack(null)); return; }
      chrome.storage.local.get([KEY], function (res) {
        cb(pack(res && res[KEY]));
      });
    },

    saveStore: function (data) {
      if (!chrome || !chrome.storage || !chrome.storage.local) return;
      data = data || {};
      var o = {};
      o[KEY] = {
        comments: Array.isArray(data.comments) ? data.comments : [],
        archives: Array.isArray(data.archives) ? data.archives : [],
        updatedAt: Date.now()
      };
      chrome.storage.local.set(o);
    },

    onStoreChange: function (fn) {
      try {
        /* 注意：chrome 事件要用 addListener(cb)；早先用 addEventListener('onChanged', cb) 是不生效的 */
        if (chrome && chrome.storage && chrome.storage.onChanged &&
            typeof chrome.storage.onChanged.addListener === 'function') {
          chrome.storage.onChanged.addListener(function (changes, area) {
            if (area !== 'local' || !changes[KEY]) return;
            fn(pack(changes[KEY].newValue));
          });
        }
      } catch (e) { /* 拿不到事件就用不上跨 tab 同步，不影响本页 */ }
    },

    boot: function (api) {
      window.__SELC_EXT__ = api;
      api.activate();                     // content.js 一注入就挂载
    }
  };
})();
