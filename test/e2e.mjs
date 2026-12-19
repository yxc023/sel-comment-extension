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

  /* --- 4. 「选择模式」 --- */
  const pickBtn = page.locator('.sc-ctl [data-act=pick]');
  await pickBtn.click();
  await sleep(200);
  check('选择模式开启：页面进入拾取态（cursor 切换属性）',
    await page.evaluate(() => document.documentElement.hasAttribute('data-selc-picker')) === true);

  /* --- 5. hover + 点选页面元素（#submit-btn） --- */
  await page.locator('#submit-btn').hover();
  await sleep(150);
  const tipText = await page.evaluate(() => {
    const tip = document.getElementById('selc-ext-host').shadowRoot.querySelector('.sc-tip');
    return tip && tip.style.display === 'block' ? tip.innerText : '';
  });
  check('选择模式：hover 出元素标签 + path', /button/.test(tipText), tipText.replace(/\n/g, ' | '));

  await page.locator('#submit-btn').click();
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
