/* 内嵌版 E2E：普通浏览器打开一个 `<script src="/sel-comment.js">` 的页面，
 * 走一遍「自动挂载 → 选择模式点选 → 写评论 → 图标/面板/划词 → 刷新恢复 → 配置项 → 销毁/重建」
 *
 * 用法：cd test && npm i && node embed.e2e.mjs
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { writeFile } from 'node:fs/promises';
import { ROOT, launchPlain } from './helper.mjs';

const HTTP_PORT = 9413;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ' — ' + detail : ''}`);
}

/* ---------------- 静态服务器：测试页 + embed/sel-comment.js ---------------- */
const html = await readFile(join(ROOT, 'test/embed-fixture.html'));
const script = await readFile(join(ROOT, 'embed/sel-comment.js'));
const server = createServer((req, res) => {
  if (req.url.startsWith('/sel-comment.js')) {
    res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8' });
    res.end(script);
    return;
  }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(html);
});
await new Promise((r) => server.listen(HTTP_PORT, '127.0.0.1', r));

const { browser, ctx } = await launchPlain();

/* 选择模式下页面被屏蔽层盖住，Playwright 的 locator.click() 会认为「被拦截」，
   所以这里用真实鼠标坐标事件（跟用户鼠标一样，落在屏蔽层上由我们的逻辑处理） */
async function pointAt(page, sel) {
  return page.evaluate((q) => {
    const r = document.querySelector(q).getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  }, sel);
}
let exitCode = 0;
try {
  const page = await ctx.newPage();
  await page.goto(`http://127.0.0.1:${HTTP_PORT}/embed-fixture.html`);
  await sleep(400);

  const SH = `document.getElementById('selc-host')?.shadowRoot`;
  const state = () => page.evaluate((sh) => {
    const s = eval(sh);
    if (!s) return null;
    return {
      ctl: !!s.querySelector('.sc-ctl'),
      markers: s.querySelectorAll('.sc-marker').length,
      cnt: s.querySelector('.sc-ctl .cnt')?.textContent || '',
      quick: !!s.querySelector('.sc-quick'),
      panel: !!s.querySelector('.sc-panel'),
    };
  }, SH);

  /* --- 1. 自动挂载 + API --- */
  const st0 = await state();
  check('加载脚本即自动挂载：Shadow DOM 里出现控制条', st0?.ctl === true);
  check('window.SelComment API 齐备（旧版 API 名兼容）',
    await page.evaluate(() => {
      const api = window.SelComment || {};
      return ['init', 'refresh', 'setPicker', 'togglePicker', 'openPanel', 'closePanel',
        'setIconsVisible', 'setExpandAll', 'getComments', 'getCurrentComments',
        'clearCurrent', 'commentToText', 'config'].every((k) => k in api);
    }) === true);
  check('配置生效：config.storageKey = selc-embed-test',
    (await page.evaluate(() => window.SelComment.config.storageKey)) === 'selc-embed-test');

  /* --- 2. 页面「恶意 CSS」进不来（Shadow DOM 隔离） --- */
  const iso = await page.evaluate((sh) => {
    const s = eval(sh);
    const btn = s.querySelector('.sc-ctl [data-act=pick]');
    const cs = getComputedStyle(btn);
    const host = document.getElementById('selc-host');
    return { color: cs.color, fontSize: cs.fontSize, hostDisplay: getComputedStyle(host).display, hostVisible: host.getBoundingClientRect().width >= 0 };
  }, SH);
  check('页面 CSS（.sc-ctl button{color:red!important;font-size:40px!important}）打不进 Shadow DOM',
    iso.color !== 'rgb(255, 0, 0)' && iso.fontSize !== '40px', JSON.stringify(iso));
  check('页面 #selc-host{display:none!important} 挡不住宿主（内联 !important 兜底）',
    iso.hostDisplay !== 'none', `display=${iso.hostDisplay}`);

  /* --- 3. 选择模式点选元素 → 评论 --- */
  await page.locator('.sc-ctl [data-act=pick]').click();
  await sleep(150);
  check('选择模式开启', await page.evaluate(() => document.documentElement.hasAttribute('data-selc-picker')) === true);

  const pBtn = await pointAt(page, '#submit-btn');
  await page.mouse.move(pBtn.x, pBtn.y);
  await sleep(120);
  const tip = await page.evaluate((sh) => {
    const t = eval(sh)?.querySelector('.sc-tip');
    return t && t.style.display === 'block' ? t.innerText : '';
  }, SH);
  check('hover 出元素标签 + path', /button/.test(tip), tip.replace(/\n/g, ' | '));

  await page.mouse.click(pBtn.x, pBtn.y);
  await sleep(250);
  check('点选弹出就地评论卡', (await state())?.quick === true);

  await page.locator('.sc-quick textarea').fill('内嵌版：按钮文案建议改成「发送意向单」');
  await page.locator('.sc-quick [data-act=send]').click();
  await sleep(300);

  const st1 = await state();
  check('提交评论：出现 💬 图标、评论卡关闭、计数 = 1', st1?.markers === 1 && st1?.quick === false && st1?.cnt === '1', JSON.stringify(st1));

  /* --- 4. 存储：localStorage 里是评论数组 --- */
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('selc-embed-test') || 'null'));
  check('评论写进 localStorage[selc-embed-test]（裸数组）', Array.isArray(stored) && stored.length === 1);
  const c0 = stored?.[0] || {};
  check('评论字段齐全（route=pageFile() / page / label / path / mark / quote / text）',
    c0.route === 'index.html' && !!c0.page && !!c0.label && !!c0.path && !!c0.mark && !!c0.quote && /发送意向单/.test(c0.text || ''),
    JSON.stringify({ route: c0.route, path: c0.path, mark: c0.mark }));
  check('页面显式标注的 data-anchor 被记进锚点（最稳的一级）', c0.anchor === 'intent:submit', `anchor=${c0.anchor}`);

  /* --- 5. 评论栏 --- */
  await page.locator('.sc-ctl [data-act=panel]').click();
  await sleep(250);
  const panel = await page.evaluate((sh) => {
    const p = eval(sh)?.querySelector('.sc-panel');
    if (!p) return null;
    return { count: p.querySelector('#scCmtCount')?.textContent, items: p.querySelectorAll('.sc-item').length };
  }, SH);
  check('评论栏：当前页 1 条', panel?.count === '1' && panel?.items === 1, JSON.stringify(panel));

  await page.screenshot({ path: join(ROOT, 'test/screenshot-embed.png') });
  check('截图已保存 test/screenshot-embed.png', true);

  /* --- 5.5 归档 / 历史（localStorage：KEY 存评论，KEY:archives 存归档） --- */
  const ARCH_KEY = 'selc-embed-test:archives';
  const foot = await page.evaluate((sh) => {
    const p = eval(sh)?.querySelector('.sc-panel');
    const vis = (sel) => { const b = p.querySelector(sel); return b && getComputedStyle(b).display !== 'none' ? b.innerText.trim() : null; };
    return { copy: vis('#scCmtCopyAll'), copyArchive: vis('#scCmtCopyArchive'), archive: vis('#scCmtArchive'), clearArch: vis('#scCmtClearArch') };
  }, SH);
  check('底部：复制全部 / 复制全部并归档 / 归档（「清空历史」只在历史 tab 显示）',
    foot.copy === '复制全部' && foot.copyArchive === '复制全部并归档' && foot.archive === '归档' && foot.clearArch === null,
    JSON.stringify(foot));

  // 内嵌版跟页面同世界：直接 stub 剪贴板拿复制内容
  const stubClipboard = () => page.evaluate(() => {
    window.__copied = '';
    try {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: (t) => { window.__copied = t; return Promise.resolve(); } } });
    } catch (e) { /* ignore */ }
  });
  await stubClipboard();

  const readArch = () => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || '[]'), ARCH_KEY);
  const readComments = () => page.evaluate(() => JSON.parse(localStorage.getItem('selc-embed-test') || '[]'));
  const panelState = (sh) => page.evaluate((x) => {
    const s = eval(x);
    return {
      markers: s.querySelectorAll('.sc-marker').length,
      items: s.querySelectorAll('.sc-item').length,
      cnt: s.querySelector('.sc-ctl .cnt')?.textContent || '',
    };
  }, sh);

  await page.locator('#scCmtCopyAll').click();
  await sleep(200);
  const copied1 = await page.evaluate(() => window.__copied);
  const a0 = await readArch();
  const c1 = await readComments();
  check('「复制全部」：复制出全文，不归档、评论仍在',
    /【评论】/.test(copied1) && a0.length === 0 && c1.length === 1,
    `clipLen=${copied1.length} archives=${a0.length} comments=${c1.length}`);

  await page.locator('#scCmtCopyArchive').click();
  await sleep(250);
  const copied2 = await page.evaluate(() => window.__copied);
  const a1 = await readArch();
  const c2 = await readComments();
  const u2 = await panelState(SH);
  check('「复制全部并归档」：复制 + 归档（含复制口径全文）',
    /【评论】/.test(copied2) && a1.length === 1 && a1[0].count === 1 && /【评论】/.test(a1[0].text || ''),
    `clipLen=${copied2.length} archives=${a1.length}`);
  check('归档 = 从评论列表里移走：comments 清空、图标 / 列表消失',
    c2.length === 0 && u2.markers === 0 && u2.items === 0 && u2.cnt === '',
    JSON.stringify({ ...u2, comments: c2.length }));

  // 放一条评论回来（换页面重载让它被加载），测「归档」（只归档不复制）
  const commentBack = {
    id: 'c-back', route: 'index.html', page: '元素评论 · 内嵌版测试页', label: 'button · 发出意向',
    path: '#submit-btn', mark: '', anchor: 'intent:submit', tag: 'button', quote: '',
    text: '第二条评论（归档测试）', createdAt: Date.now(),
  };
  await page.evaluate((c) => localStorage.setItem('selc-embed-test', JSON.stringify([c])), commentBack);
  await page.reload();
  await sleep(500);
  await page.locator('.sc-ctl [data-act=panel]').click();
  await sleep(250);
  await stubClipboard();
  await page.locator('#scCmtArchive').click();
  await sleep(250);
  const a2 = await readArch();
  const c3 = await readComments();
  const u3 = await panelState(SH);
  check('「归档」：只归档不复制（归档 1 → 2），评论同样被移出页面',
    a2.length === 2 && c3.length === 0 && u3.markers === 0 && u3.items === 0,
    `archives=${a2.length} comments=${c3.length} markers=${u3.markers}`);

  await page.locator('.sc-tabs button[data-tab=arch]').click();
  await sleep(200);
  const hist = await page.evaluate((sh) => {
    const p = eval(sh).querySelector('.sc-panel');
    const first = p.querySelector('.sc-arch');
    const vis = (el) => el && getComputedStyle(el).display !== 'none';
    return {
      archives: p.querySelectorAll('.sc-arch').length,
      text: first?.querySelector('.sc-arch-t')?.textContent || '',
      badge: p.querySelector('#scArchCount')?.textContent,
      title: p.querySelector('#scCmtTitle')?.textContent,
      inputHidden: !vis(p.querySelector('.sc-input')),
      clearArchShown: vis(p.querySelector('#scCmtClearArch')),
    };
  }, SH);
  check('历史 tab：2 条归档 + 文本全文（头部「历史归档」），输入区隐藏，底部是「清空历史」',
    hist.archives === 2 && hist.badge === '2' && hist.title === '历史归档' && /【评论】/.test(hist.text) && hist.inputHidden && hist.clearArchShown,
    JSON.stringify(hist));

  await page.screenshot({ path: join(ROOT, 'test/screenshot-archive.png') });
  check('历史 tab 截图已保存 test/screenshot-archive.png', true);

  await page.locator('.sc-arch [data-act=acp]').first().click();
  await sleep(150);
  const copiedArch = await page.evaluate(() => window.__copied);
  check('历史里「复制」一条归档：拿到归档全文', /【评论】/.test(copiedArch), `clipLen=${copiedArch.length}`);

  await page.locator('.sc-arch [data-act=adel]').first().click();
  await sleep(200);
  const a3 = await readArch();
  const c4 = await readComments();
  check('历史里「删除」：归档少一条（评论不会回来）', a3.length === 1 && c4.length === 0,
    `archives=${a3.length} comments=${c4.length}`);

  await page.locator('.sc-tabs button[data-tab=cur]').click();
  await sleep(150);
  // 放回一条评论：后面的「刷新恢复 / destroy / 路由」断言依赖页面上有 1 条
  await page.evaluate((c) => localStorage.setItem('selc-embed-test', JSON.stringify([c])), commentBack);

  /* --- 6. 划词 toolbar --- */
  await page.evaluate(() => {
    const p = document.querySelector('#card-1 p');
    const range = document.createRange();
    range.selectNodeContents(p);
    const sel = getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    const r = range.getBoundingClientRect();
    p.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }));
  });
  await sleep(250);
  const tb = await page.evaluate((sh) => {
    const el = eval(sh)?.querySelector('.sc-toolbar');
    return el ? getComputedStyle(el).display : '';
  }, SH);
  check('划选文字浮出 toolbar', tb === 'flex', `display=${tb}`);

  /* --- 7. exclude：.no-comment 区域里的元素拾取不到 --- */
  await page.keyboard.press('Escape');           // 关掉面板（若有）
  await page.evaluate(() => window.SelComment.setPicker(true));
  const pNo = await pointAt(page, '#no-comment-btn');
  await page.mouse.move(pNo.x, pNo.y);
  await page.mouse.click(pNo.x, pNo.y);
  await sleep(200);
  const st2 = await state();
  check('exclude 生效：.no-comment 里的按钮点不出评论卡', st2?.quick === false, JSON.stringify(st2));
  await page.evaluate(() => window.SelComment.setPicker(false));

  /* --- 8. 刷新后评论恢复 --- */
  await page.reload();
  await sleep(500);
  const st3 = await state();
  check('刷新后：评论从 localStorage 恢复、图标出现', st3?.markers === 1 && st3?.cnt === '1', JSON.stringify(st3));

  /* --- 9. destroy / init --- */
  const destroyed = await page.evaluate(() => {
    window.SelComment.destroy();
    return !document.getElementById('selc-host') && !document.getElementById('selc-page-style');
  });
  check('SelComment.destroy() 撤干净（host + 页面样式）', destroyed === true);
  const rebuilt = await page.evaluate(() => {
    window.SelComment.init();
    return !!document.getElementById('selc-host')?.shadowRoot?.querySelector('.sc-ctl');
  });
  check('SelComment.init() 能重新挂载', rebuilt === true);

  /* --- 10. 路由切换（pageFile = hash）--- */
  await page.evaluate(() => { location.hash = '#other/page'; });
  await sleep(600);
  const otherRoute = await state();
  check('hash 变化 = 另一页：该页 0 条评论', otherRoute?.cnt === '' && otherRoute?.markers === 0, JSON.stringify(otherRoute));
} catch (e) {
  console.error('💥 测试异常：', e);
  exitCode = 1;
} finally {
  await browser.close();
  server.close();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n———— ${results.length - failed.length}/${results.length} 通过 ————`);
process.exit(failed.length ? 1 : exitCode);
