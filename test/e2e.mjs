/* E2E：用真实 Chrome（Playwright launchPersistentContext + --load-extension）加载插件，
 * 跑一遍「开启 → 选择模式点选元素 → 写评论 → 提交 → 图标/面板/划词 → 关闭 → 重开恢复」
 *
 * 用法：
 *   cd test && npm i        # 装 playwright-core
 *   node e2e.mjs
 *   CHROME_PATH=... node e2e.mjs   # 可选：指定 Chrome for Testing
 * 可用环境变量：
 *   CHROME_PATH  指定 Chrome for Testing 可执行文件
 *
 * 为什么用 Playwright：Chrome 137+ 正式版禁用了 --load-extension；缘 CDP 裸跑
 * headless 时 executeScript 不生效（缺 Playwright 默认带的那组启动参数）。
 * 测试用的插件副本会把 manifest 加上 host_permissions:<all_urls> + tabs
 *（headless 下没法真的点工具栏图标触发 activeTab 授权，其余完全一致）。
 */
import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT, launchWithExtension } from './helper.mjs';

const HTTP_PORT = 9411;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ' — ' + detail : ''}`);
}

/* ---------------- 静态服务器 ---------------- */
const html = await readFile(join(ROOT, 'test/fixture.html'));
const server = createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(html);
});
await new Promise((r) => server.listen(HTTP_PORT, '127.0.0.1', r));

/* ---------------- 启动 ---------------- */
const { ctx, sw } = await launchWithExtension();
// 验证「复制」真的进了剪贴板
await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: `http://127.0.0.1:${HTTP_PORT}` });

let exitCode = 0;
try {
  const page = ctx.pages()[0] || await ctx.newPage();
  await page.setViewportSize({ width: 1280, height: 900 });

  /* --- 1. service worker 就绪（helper 已等待） --- */
  check('扩展 service worker 已启动', !!sw && sw.url().includes('background.js'), sw?.url());

  /* --- 2. 打开测试页 --- */
  await page.goto(`http://127.0.0.1:${HTTP_PORT}/fixture.html`);
  const tabId = await sw.evaluate(async (port) => {
    const tabs = await chrome.tabs.query({});
    const t = tabs.find((x) => (x.url || '').includes(`127.0.0.1:${port}`));
    return t ? t.id : null;
  }, HTTP_PORT);
  check('拿到测试页 tabId', !!tabId, String(tabId));

  /* --- 3. 开启插件 --- */
  await sw.evaluate(async (id) => { await self.__selcEnable(id); return true; }, tabId);
  await sleep(500);
  check('开启：控制条挂载在 Shadow DOM 里（样式隔离）',
    await page.evaluate(() => {
      const h = document.getElementById('selc-ext-host');
      return !!(h && h.shadowRoot && h.shadowRoot.querySelector('.sc-ctl'));
    }) === true);
  check('开启：工具栏角标 = ON',
    (await sw.evaluate((id) => chrome.action.getBadgeText({ tabId: id }), tabId)) === 'ON');

  /* --- 3.5 页面弹层不会被控制条 / 选择模式弄没了 --- */
  // 屏蔽层会盖住整页，所以页面元素用坐标点（真实用户就是这么点的；locator.click 会因被遮挡而失败）
  async function pointOf(sel) {
    const box = await page.locator(sel).boundingBox();
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  }
  async function clickAt(sel) {
    const p = await pointOf(sel);
    await page.mouse.click(p.x, p.y);
  }
  async function moveAt(sel) {
    const p = await pointOf(sel);
    await page.mouse.move(p.x, p.y);
  }

  const pickBtn = page.locator('.sc-ctl [data-act=pick]');
  await page.locator('#dd-toggle').click();
  await sleep(150);
  check('弹层：下拉已打开', await page.evaluate(() => !document.getElementById('dd-panel').hidden));

  await page.locator('#dd-input').click();   // 先把焦点放进下拉里的输入框
  await sleep(100);
  await pickBtn.click();                     // 再点控制条的「选择模式」
  await sleep(200);
  const popupAfterPick = await page.evaluate(() => ({
    open: !document.getElementById('dd-panel').hidden,
    closes: window.__ddCloseCount,
  }));
  check('点控制条的「选择模式」不会关掉页面弹层',
    popupAfterPick.open === true && popupAfterPick.closes === 0, JSON.stringify(popupAfterPick));
  await pickBtn.click();                     // 关掉选择模式，回到普通态
  await sleep(150);

  /* --- 3.6 按住 Alt 临时选择模式（不用点任何按钮，弹层当然不关） --- */
  await page.keyboard.down('Alt');
  await sleep(150);
  check('按住 Alt：临时进入选择模式',
    await page.evaluate(() => document.documentElement.hasAttribute('data-selc-picker')) === true);
  await moveAt('#dd-item');
  await sleep(120);
  await clickAt('#dd-item');
  await sleep(300);
  const holdPickInfo = await page.evaluate(() => {
    const s = document.getElementById('selc-ext-host').shadowRoot;
    return {
      quick: !!s.querySelector('.sc-quick'),
      head: s.querySelector('.sc-quick-h')?.innerText || '',
      popupOpen: !document.getElementById('dd-panel').hidden,
      closes: window.__ddCloseCount,
      pickerAttr: document.documentElement.hasAttribute('data-selc-picker'),
    };
  });
  check('按住 Alt 点选弹层里的元素：弹出评论卡、弹层仍在、拾取态退出',
    holdPickInfo.quick === true && holdPickInfo.popupOpen === true &&
    holdPickInfo.closes === 0 && holdPickInfo.pickerAttr === false,
    JSON.stringify(holdPickInfo));

  /* 选完弹层里的元素，必须能直接在评论卡里打字 */
  await page.keyboard.type('弹层里的评论');
  await sleep(150);
  const typed = await page.evaluate(() => {
    const s = document.getElementById('selc-ext-host').shadowRoot;
    const ta = s.querySelector('.sc-quick textarea');
    return { value: ta ? ta.value : '(无评论卡)', focused: s.activeElement === ta, pageKeys: window.__pageKeys };
  });
  check('弹层里选完元素：评论卡输入框能直接打字',
    typed.value === '弹层里的评论' && typed.focused === true, JSON.stringify(typed));
  check('写评论时：键盘事件不漏给页面', typed.pageKeys === 0, `pageKeys=${typed.pageKeys}`);

  /* 评论卡开着时，点页面上的按钮不能真的点到页面 */
  await clickAt('#page-btn');
  await sleep(150);
  const afterBlockedClick = await page.evaluate(() => ({
    pageClicks: window.__pageClicks,
    quick: !!document.getElementById('selc-ext-host').shadowRoot.querySelector('.sc-quick'),
  }));
  check('写评论时：页面点击被屏蔽（页面按钮不触发、评论卡不丢）',
    afterBlockedClick.pageClicks === 0 && afterBlockedClick.quick === true, JSON.stringify(afterBlockedClick));

  await page.keyboard.press('Escape');        // 关掉评论卡（不提交评论，不影响后面的计数）
  await sleep(150);
  const afterEsc = await page.evaluate(() => {
    const s = document.getElementById('selc-ext-host').shadowRoot;
    return {
      quick: !!s.querySelector('.sc-quick'),
      popupOpen: !document.getElementById('dd-panel').hidden,
      closes: window.__ddCloseCount,
      blocking: document.documentElement.hasAttribute('data-selc-block'),
    };
  });
  check('Esc：只关评论卡，不泄露给页面（弹层没被关）、屏蔽层撤掉',
    afterEsc.quick === false && afterEsc.popupOpen === true &&
    afterEsc.closes === 0 && afterEsc.blocking === false, JSON.stringify(afterEsc));
  await page.keyboard.up('Alt');
  await sleep(150);
  check('松开 Alt：仍退出选择模式（不会残留拾取态）',
    await page.evaluate(() => !document.documentElement.hasAttribute('data-selc-picker')) === true);
  check('弹层全程未被我们的 UI 关掉',
    await page.evaluate(() => !document.getElementById('dd-panel').hidden) === true);

  /* --- 3.7 选择模式下按 Esc：只退拾取，不关页面弹层 --- */
  await page.keyboard.down('Alt');
  await sleep(150);
  await page.keyboard.press('Escape');
  await sleep(150);
  const escPicker = await page.evaluate(() => ({
    picker: document.documentElement.hasAttribute('data-selc-picker'),
    popupOpen: !document.getElementById('dd-panel').hidden,
    closes: window.__ddCloseCount,
  }));
  check('选择模式下按 Esc：退拾取、不关页面弹层',
    escPicker.picker === false && escPicker.popupOpen === true && escPicker.closes === 0, JSON.stringify(escPicker));
  await page.keyboard.up('Alt');
  await sleep(150);
  await page.evaluate(() => { document.getElementById('dd-panel').hidden = true; });

  /* --- 3.8 原生 dialog.showModal()：host 自动搬进 dialog，能标注、Esc 不关 dialog --- */
  await page.locator('#open-dlg').click();
  await sleep(200);
  const adopted = await page.evaluate(() => {
    const h = document.getElementById('selc-ext-host');
    const dlg = document.getElementById('native-dlg');
    return { inDialog: dlg.contains(h), open: dlg.open };
  });
  check('页面打开原生 <dialog>.showModal()：我们的 host 自动搬进 dialog',
    adopted.inDialog === true && adopted.open === true, JSON.stringify(adopted));

  await page.keyboard.down('Alt');
  await sleep(150);
  await moveAt('#dlg-btn');
  await sleep(120);
  await clickAt('#dlg-btn');
  await sleep(300);
  const dlgPick = await page.evaluate(() => ({
    head: document.getElementById('selc-ext-host').shadowRoot.querySelector('.sc-quick-h')?.innerText || '',
    open: document.getElementById('native-dlg').open,
  }));
  check('原生 dialog 里能正常拾取元素（评论卡 + dialog 仍在）',
    /dialog 里的按钮/.test(dlgPick.head) && dlgPick.open === true, JSON.stringify(dlgPick));

  await page.keyboard.press('Escape');
  await sleep(150);
  const dlgEsc = await page.evaluate(() => ({
    quick: !!document.getElementById('selc-ext-host').shadowRoot.querySelector('.sc-quick'),
    open: document.getElementById('native-dlg').open,
  }));
  check('Esc 只关评论卡：原生 dialog 没被顺手关掉',
    dlgEsc.quick === false && dlgEsc.open === true, JSON.stringify(dlgEsc));
  await page.keyboard.up('Alt');
  await sleep(150);

  await page.evaluate(() => { document.getElementById('native-dlg').close(); });
  await sleep(250);
  check('dialog 关闭后：host 自动搬回 body',
    await page.evaluate(() => document.getElementById('selc-ext-host').parentElement === document.body) === true);

  /* --- 3.9 我们 UI 的点击不漏给页面的 document 捕获阶段监听 --- */
  await page.evaluate(() => { window.__docCaptureClicks = 0; });
  await pickBtn.click();
  await sleep(150);
  const pickAfterShield = await page.evaluate(() => document.documentElement.hasAttribute('data-selc-picker'));
  await pickBtn.click();
  await sleep(150);
  const docCapture = await page.evaluate(() => ({
    clicks: window.__docCaptureClicks,
    picker: document.documentElement.hasAttribute('data-selc-picker'),
  }));
  check('控制条点击：页面 document 捕获监听一条也收不到（重放给 shadow 里自己的 handler）',
    pickAfterShield === true && docCapture.picker === false && docCapture.clicks === 0,
    JSON.stringify({ ...docCapture, pickAfterShield }));

  /* --- 4. 「选择模式」 --- */
  await pickBtn.click();
  await sleep(200);
  check('选择模式开启：页面进入拾取态（cursor 切换属性）',
    await page.evaluate(() => document.documentElement.hasAttribute('data-selc-picker')) === true);

  /* --- 5. hover + 点选页面元素（#submit-btn） --- */
  await moveAt('#submit-btn');
  await sleep(150);
  const tipText = await page.evaluate(() => {
    const tip = document.getElementById('selc-ext-host').shadowRoot.querySelector('.sc-tip');
    return tip && tip.style.display === 'block' ? tip.innerText : '';
  });
  check('选择模式：hover 出元素标签 + path', /button/.test(tipText), tipText.replace(/\n/g, ' | '));

  await clickAt('#page-btn');     // 点的是页面按钮，但页面自己不应该收到任何点击
  await sleep(300);
  const afterPickPageBtn = await page.evaluate(() => ({
    pageClicks: window.__pageClicks,
    head: document.getElementById('selc-ext-host').shadowRoot.querySelector('.sc-quick-h')?.innerText || '',
  }));
  check('选择模式点页面按钮：页面自身 click 不触发（被屏蔽）、直接弹评论卡',
    afterPickPageBtn.pageClicks === 0 && /页面按钮/.test(afterPickPageBtn.head),
    JSON.stringify(afterPickPageBtn));
  await page.keyboard.press('Escape');
  await sleep(150);
  await pickBtn.click();          // 点选一次就退出了拾取，再开一次继续测
  await sleep(150);
  await clickAt('#submit-btn');
  await sleep(300);
  const quickHead = await page.evaluate(() => {
    const q = document.getElementById('selc-ext-host').shadowRoot.querySelector('.sc-quick');
    return q ? q.querySelector('.sc-quick-h').innerText : '';
  });
  check('点选元素：弹出就地评论卡', /评论/.test(quickHead), quickHead);

  /* --- 6. 写评论并提交 --- */
  await page.locator('.sc-quick textarea').fill('这个按钮文案不清楚，建议改成「发送意向单」');
  await page.locator('.sc-quick [data-act=send]').click();
  await sleep(400);

  const after = await page.evaluate(() => {
    const s = document.getElementById('selc-ext-host').shadowRoot;
    return {
      markers: s.querySelectorAll('.sc-marker').length,
      quick: !!s.querySelector('.sc-quick'),
      cnt: s.querySelector('.sc-ctl .cnt')?.textContent || '',
    };
  });
  check('提交评论：元素旁出现 💬 图标', after.markers === 1, JSON.stringify(after));
  check('提交评论：评论卡自动关闭', after.quick === false);
  check('提交评论：控制条计数 = 1', after.cnt === '1');

  /* --- 7. 存储核查 --- */
  const stored = await sw.evaluate(async () => {
    const r = await chrome.storage.local.get(['selc:v1']);
    return r['selc:v1'] || null;
  });
  const c0 = stored?.comments?.[0];
  check('评论已写入 chrome.storage.local', !!c0 && /发送意向单/.test(c0.text || ''),
    c0 ? `${c0.label} | ${c0.path}` : '空');
  check('评论带三级锚点（mark + cssPath + 摘录）', !!(c0?.mark && c0?.path && c0?.quote),
    `mark=${c0?.mark} path=${c0?.path}`);

  /* --- 8. 评论栏面板 --- */
  await page.locator('.sc-ctl [data-act=panel]').click();
  await sleep(300);
  const panel = await page.evaluate(() => {
    const p = document.getElementById('selc-ext-host').shadowRoot.querySelector('.sc-panel');
    if (!p) return null;
    return {
      count: p.querySelector('#scCmtCount')?.textContent,
      items: p.querySelectorAll('.sc-item').length,
      text: p.querySelector('.sc-item-t')?.textContent || '',
    };
  });
  check('评论栏：当前页列出 1 条评论', panel?.count === '1' && panel?.items === 1, JSON.stringify(panel));

  /* --- 9. 划词评论（选区 toolbar） --- */
  await page.evaluate(() => {
    const p = document.querySelector('#card-1 p');
    const range = document.createRange();
    range.selectNodeContents(p);
    const sel = getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    const r = range.getBoundingClientRect();
    p.dispatchEvent(new MouseEvent('mouseup', {
      bubbles: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2,
    }));
  });
  await sleep(300);
  const tbInfo = await page.evaluate(() => {
    const s = document.getElementById('selc-ext-host').shadowRoot;
    const tb = s.querySelector('.sc-toolbar');
    return { display: getComputedStyle(tb).display, buttons: [...tb.querySelectorAll('button')].map((b) => b.innerText) };
  });
  check('划选文字：浮出 toolbar（复制 / 评论）', tbInfo.display === 'flex' && tbInfo.buttons.length === 2, JSON.stringify(tbInfo));
  await page.screenshot({ path: join(ROOT, 'test/screenshot.png') });
  check('截图已保存 test/screenshot.png', true);

  /* --- 10. 关闭插件 --- */
  await sw.evaluate(async (id) => { await self.__selcToggle(id); return true; }, tabId);
  await sleep(400);
  check('关闭插件：UI / 页面样式 / 拾取态全部撤干净',
    await page.evaluate(() => !document.getElementById('selc-ext-host')
      && !document.getElementById('selc-ext-page-style')
      && !document.documentElement.hasAttribute('data-selc-picker')) === true);
  check('关闭后：角标清空',
    (await sw.evaluate((id) => chrome.action.getBadgeText({ tabId: id }), tabId)) === '');

  /* --- 11. 重开：评论仍在（持久化） --- */
  await sw.evaluate(async (id) => { await self.__selcEnable(id); return true; }, tabId);
  await sleep(800);
  const back = await page.evaluate(() => {
    const s = document.getElementById('selc-ext-host')?.shadowRoot;
    return { markers: s ? s.querySelectorAll('.sc-marker').length : -1, cnt: s?.querySelector('.sc-ctl .cnt')?.textContent };
  });
  check('重新开启：评论从存储恢复、图标重新出现', back.markers === 1 && back.cnt === '1', JSON.stringify(back));

  /* --- 12. 刷新页面后仍在（跨页面加载） --- */
  await page.reload();
  await sleep(900);
  const afterReload = await page.evaluate(() => {
    const s = document.getElementById('selc-ext-host')?.shadowRoot;
    return { markers: s ? s.querySelectorAll('.sc-marker').length : -1, cnt: s?.querySelector('.sc-ctl .cnt')?.textContent };
  });
  check('刷新页面：评论仍能按锚点找回', afterReload.markers === 1 && afterReload.cnt === '1', JSON.stringify(afterReload));

  /* --- 12.5 归档 / 历史：复制全部 / 复制全部并归档 / 归档 --- */
  await page.locator('.sc-ctl [data-act=panel]').click();
  await sleep(300);
  const foot = await page.evaluate(() => {
    const s = document.getElementById('selc-ext-host').shadowRoot;
    const vis = (sel) => { const b = s.querySelector(sel); return b && getComputedStyle(b).display !== 'none' ? b.innerText.trim() : null; };
    return {
      copy: vis('#scCmtCopyAll'), copyArchive: vis('#scCmtCopyArchive'), archive: vis('#scCmtArchive'),
      clear: vis('#scCmtClear'), clearArch: vis('#scCmtClearArch'),
    };
  });
  check('评论栏底部：复制全部 / 复制全部并归档 / 归档 / 清空本页（「清空历史」只在历史 tab 显示）',
    foot.copy === '复制全部' && foot.copyArchive === '复制全部并归档' && foot.archive === '归档'
    && foot.clear === '清空本页' && foot.clearArch === null, JSON.stringify(foot));

  const readStore = () => sw.evaluate(async () => {
    const r = await chrome.storage.local.get(['selc:v1']);
    const v = r['selc:v1'] || {};
    return { comments: v.comments || [], archives: v.archives || [] };
  });
  const readClipboard = () => page.evaluate(() => navigator.clipboard.readText()).catch(() => '');
  const panelState = () => page.evaluate(() => {
    const s = document.getElementById('selc-ext-host').shadowRoot;
    return {
      markers: s.querySelectorAll('.sc-marker').length,
      items: s.querySelectorAll('.sc-item').length,
      cnt: s.querySelector('.sc-ctl .cnt')?.textContent || '',
    };
  });

  await page.locator('#scCmtCopyAll').click();
  await sleep(250);
  const clip1 = await readClipboard();
  const st1 = await readStore();
  check('「复制全部」：剪贴板拿到带上下文全文；不归档、评论仍在',
    /【评论】/.test(clip1) && /发送意向单/.test(clip1) && st1.archives.length === 0 && st1.comments.length === 1,
    `clipLen=${clip1.length} archives=${st1.archives.length} comments=${st1.comments.length}`);

  await page.locator('#scCmtCopyArchive').click();
  await sleep(300);
  const clip2 = await readClipboard();
  const st2 = await readStore();
  const ui2 = await panelState();
  check('「复制全部并归档」：复制 + 归档一条（含复制口径全文）',
    /【评论】/.test(clip2) && st2.archives.length === 1 && st2.archives[0].count === 1
    && /发送意向单/.test(st2.archives[0].text || ''), `clipLen=${clip2.length} archives=${st2.archives.length}`);
  check('归档 = 从评论列表里移走：comments 清空、图标 / 列表都消失',
    st2.comments.length === 0 && ui2.markers === 0 && ui2.items === 0 && ui2.cnt === '',
    JSON.stringify({ ...ui2, comments: st2.comments.length }));

  // 再放一条评论回来，测「归档」（只归档、不复制）
  const pageUrl = `http://127.0.0.1:${HTTP_PORT}/fixture.html`;
  await sw.evaluate(async (url) => {
    const r = await chrome.storage.local.get(['selc:v1']);
    const v = r['selc:v1'] || { comments: [], archives: [] };
    v.comments.push({
      id: 'c-more', route: url, page: '元素评论插件 · 测试页', label: 'button · 发出意向',
      path: '#submit-btn', mark: '', anchor: '', tag: 'button', quote: '', text: '第二条评论（归档测试）', createdAt: Date.now(),
    });
    await chrome.storage.local.set({ 'selc:v1': v });
    return v.comments.length;
  }, pageUrl);
  await sleep(400);
  await page.locator('#scCmtArchive').click();
  await sleep(300);
  const st3 = await readStore();
  const ui3 = await panelState();
  check('「归档」：只归档不复制 — 归档 1 → 2，评论同样被移出页面',
    st3.archives.length === 2 && st3.comments.length === 0 && ui3.markers === 0 && ui3.items === 0,
    `archives=${st3.archives.length} comments=${st3.comments.length} markers=${ui3.markers}`);

  await page.locator('.sc-tabs button[data-tab=arch]').click();
  await sleep(250);
  const hist = await page.evaluate(() => {
    const s = document.getElementById('selc-ext-host').shadowRoot;
    const p = s.querySelector('.sc-panel');
    const first = p.querySelector('.sc-arch');
    const vis = (el) => el && getComputedStyle(el).display !== 'none';
    return {
      badge: p.querySelector('#scArchCount')?.textContent,
      title: p.querySelector('#scCmtTitle')?.textContent,
      count: p.querySelector('#scCmtCount')?.textContent,
      archives: p.querySelectorAll('.sc-arch').length,
      text: first?.querySelector('.sc-arch-t')?.textContent || '',
      anchorHidden: !vis(p.querySelector('#scCmtAnchor')),
      inputHidden: !vis(p.querySelector('.sc-input')),
      clearArchShown: vis(p.querySelector('#scCmtClearArch')),
      copyHidden: !vis(p.querySelector('#scCmtCopyAll')),
    };
  });
  check('历史 tab：列出 2 条归档（头部「历史归档 2」），每条带文本文档全文',
    hist.archives === 2 && hist.badge === '2' && hist.title === '历史归档' && hist.count === '2' && /【评论】/.test(hist.text),
    JSON.stringify({ archives: hist.archives, badge: hist.badge, title: hist.title }));
  check('历史 tab：隐藏锚点 / 输入框，底部只剩「清空历史」',
    hist.anchorHidden && hist.inputHidden && hist.clearArchShown && hist.copyHidden, JSON.stringify(hist));

  await page.locator('.sc-arch [data-act=acp]').first().click();
  await sleep(250);
  const clip3 = await readClipboard();
  check('历史里「复制」一条归档：拿到该次归档的全文', /【评论】/.test(clip3), `clipLen=${clip3.length}`);

  await page.locator('.sc-arch [data-act=adel]').first().click();
  await sleep(250);
  const st4 = await readStore();
  check('历史里「删除」：归档少一条（评论不会回来）', st4.archives.length === 1 && st4.comments.length === 0,
    `archives=${st4.archives.length} comments=${st4.comments.length}`);

  // 回到「当前页」tab 并收起面板，衔接下一段
  await page.locator('.sc-tabs button[data-tab=cur]').click();
  await sleep(200);
  await page.locator('.sc-ctl [data-act=panel]').click();
  await sleep(200);

  /* --- 13. 评论栏「清空」跟着 tab 走：当前页 → 清空本页；全部 → 清空全部 --- */
  await sw.evaluate(async () => {
    const r = await chrome.storage.local.get(['selc:v1']);
    const v = r['selc:v1'] || { comments: [] };
    v.comments.push({
      id: 'c-foreign', route: 'https://other.example/x', page: '别页', label: 'div',
      path: '#x', mark: '', tag: 'div', quote: '', text: '别的页面的评论', createdAt: Date.now(),
    });
    await chrome.storage.local.set({ 'selc:v1': v });
    return v.comments.length;
  });
  await page.locator('.sc-ctl [data-act=panel]').click();
  await sleep(400);
  const panelTexts = () => page.evaluate(() => {
    const s = document.getElementById('selc-ext-host').shadowRoot;
    return {
      clear: s.querySelector('#scCmtClear')?.textContent || '',
      items: s.querySelectorAll('.sc-item').length,
    };
  });
  const beforeClear = await panelTexts();
  check('评论栏「当前页」tab：按钮是「清空本页」', beforeClear.clear === '清空本页', JSON.stringify(beforeClear));

  await page.locator('.sc-tabs button[data-tab=all]').click();
  await sleep(200);
  const allTab = await panelTexts();
  check('切到「全部」tab：按钮变成「清空全部」', allTab.clear === '清空全部', JSON.stringify(allTab));
  await page.locator('#scCmtClear').click();
  await sleep(300);
  const afterClearAll = await sw.evaluate(async () => {
    const r = await chrome.storage.local.get(['selc:v1']);
    return (r['selc:v1']?.comments || []).length;
  });
  const afterClearUi = await page.evaluate(() => {
    const s = document.getElementById('selc-ext-host').shadowRoot;
    return { markers: s.querySelectorAll('.sc-marker').length, items: s.querySelectorAll('.sc-item').length };
  });
  check('「全部」tab 下清空：连其它页面的评论一起清掉',
    afterClearAll === 0 && afterClearUi.markers === 0 && afterClearUi.items === 0,
    JSON.stringify({ stored: afterClearAll, ...afterClearUi }));

  const archAfterClear = (await readStore()).archives;
  check('清空评论不影响历史归档（归档仍在）', archAfterClear.length === 1, `archives=${archAfterClear.length}`);

  await page.locator('.sc-tabs button[data-tab=arch]').click();
  await sleep(200);
  await page.locator('#scCmtClearArch').click();
  await sleep(250);
  const archFinal = (await readStore()).archives;
  check('历史 tab 的「清空历史」：归档清零', archFinal.length === 0, `archives=${archFinal.length}`);
} catch (e) {
  console.error('💥 测试异常：', e);
  exitCode = 1;
} finally {
  await ctx.close();
  server.close();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n———— ${results.length - failed.length}/${results.length} 通过 ————`);
process.exit(failed.length ? 1 : exitCode);
