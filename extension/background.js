/* 元素评论 · SelComment —— background service worker (MV3)
 *
 * 职责：
 *   · 点击工具栏图标 / 快捷键 (Alt+Shift+C) → 在当前 tab 上开启或关闭评论层
 *   · 用 activeTab + scripting 注入（不申请 <all_urls> 宿主权限，装完不会自动跑在任何页面）
 *   · 记住每个 tab 的开关状态，同一 tab 内跳转后自动重新注入
 */

const STATE_KEY = (tabId) => `on:${tabId}`;

/** 每个 tab 的开关状态（存 storage.session，SW 被杀也不丢） */
async function isOn(tabId) {
  const k = STATE_KEY(tabId);
  const r = await chrome.storage.session.get(k);
  return !!r[k];
}

async function setOn(tabId, on) {
  const k = STATE_KEY(tabId);
  if (on) await chrome.storage.session.set({ [k]: true });
  else await chrome.storage.session.remove(k);
  await updateBadge(tabId, on);
}

async function updateBadge(tabId, on) {
  try {
    await chrome.action.setBadgeText({ tabId, text: on ? 'ON' : '' });
    await chrome.action.setBadgeBackgroundColor({ tabId, color: '#e8a33d' });
  } catch (e) {
    /* tab 可能已关闭 */
  }
}

/** 注入 content.js（幂等：脚本自带 window.__SELC_EXT__ 守卫） */
async function injectContent(tabId) {
  await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
}

/** 调 content.js 暴露的 API */
async function callApi(tabId, method) {
  const res = await chrome.scripting.executeScript({
    target: { tabId },
    func: (m) => (window.__SELC_EXT__ ? window.__SELC_EXT__[m]() : null),
    args: [method],
  });
  return res && res[0] ? res[0].result : null;
}

async function enable(tabId) {
  await injectContent(tabId);
  await callApi(tabId, 'activate');
  await setOn(tabId, true);
}

async function disable(tabId) {
  await callApi(tabId, 'deactivate');
  await setOn(tabId, false);
}

async function toggleTab(tabId) {
  const on = await isOn(tabId);
  try {
    if (on) {
      await disable(tabId);
      return false;
    }
    await enable(tabId);
    return true;
  } catch (e) {
    // chrome:// 等受限页、或导航到新源后 activeTab 失效
    console.warn('[sel-comment] 注入失败：', e && e.message);
    await setOn(tabId, false);
    return false;
  }
}

/* ---------------- 入口 ---------------- */

chrome.action.onClicked.addListener((tab) => {
  if (!tab || tab.id == null) return;
  void toggleTab(tab.id);
});

chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command !== 'toggle-sel-comment') return;
  let t = tab;
  if (!t) {
    const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
    t = active;
  }
  if (t && t.id != null) void toggleTab(t.id);
});

/** tab 内跳转（含 SPA 的整页刷新）后，如果这个 tab 之前是开启的，自动重新注入 */
chrome.tabs.onUpdated.addListener(async (tabId, info, tab) => {
  if (info.status !== 'complete') return;
  if (!(await isOn(tabId))) return;
  // 无法注入的页面（chrome://、扩展商店等）跳过
  const url = (tab && tab.url) || '';
  if (!/^(https?|file):/i.test(url)) {
    await setOn(tabId, false);
    return;
  }
  try {
    await enable(tabId);
  } catch (e) {
    await setOn(tabId, false);
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  void chrome.storage.session.remove(STATE_KEY(tabId));
});

/** 给 E2E 测试留的入口（正常使用不会走到） */
self.__selcToggle = toggleTab;
self.__selcEnable = enable;
