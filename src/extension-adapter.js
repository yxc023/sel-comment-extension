/* SelComment · 插件适配器（src/extension-adapter.js）
 *
 * 只做两件事：把存储换成 chrome.storage.local；把 api 挂到 window.__SELC_EXT__ 供
 * background.js 调用（activate / deactivate / toggle）。
 * 与 src/core.js 一起由 scripts/build.mjs 拼成 extension/content.js。
 */
(function () {
  'use strict';

  var KEY = 'selc:v1';

  window.__SELC_ADAPTER__ = {
    guardKey: '__SELC_EXT__',            // 重复注入守卫：background 是幂等注入
    hostId: 'selc-ext-host',
    pageStyleId: 'selc-ext-page-style',
    config: {},

    loadStore: function (cb) {
      if (!chrome || !chrome.storage || !chrome.storage.local) { cb([]); return; }
      chrome.storage.local.get([KEY], function (res) {
        var v = res && res[KEY];
        cb((v && Array.isArray(v.comments)) ? v.comments.slice() : []);
      });
    },

    saveStore: function (list) {
      if (!chrome || !chrome.storage || !chrome.storage.local) return;
      var o = {};
      o[KEY] = { comments: list, updatedAt: Date.now() };
      chrome.storage.local.set(o);
    },

    onStoreChange: function (fn) {
      try {
        if (chrome && chrome.storage && chrome.storage.onChanged &&
            typeof chrome.storage.onChanged.addEventListener === 'function') {
          chrome.storage.onChanged.addEventListener(function (changes, area) {
            if (area !== 'local' || !changes[KEY]) return;
            var v = changes[KEY].newValue;
            fn((v && Array.isArray(v.comments)) ? v.comments.slice() : []);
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
