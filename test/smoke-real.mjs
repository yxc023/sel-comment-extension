/* 真站点烟雾测试：node smoke-real.mjs [url]
 * 在任意 URL 上开启插件，检查 host / 控制条挂载 & 页面无报错，并存一张截图。
 */
import { join } from 'node:path';
import { ROOT, launchWithExtension } from './helper.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const url = process.argv[2] || 'https://example.com/';

const { ctx, sw } = await launchWithExtension();
const page = ctx.pages()[0] || await ctx.newPage();
await page.setViewportSize({ width: 1280, height: 900 });

const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });

await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });

const tabId = await sw.evaluate(async () => (await chrome.tabs.query({ active: true }))[0].id);
await sw.evaluate(async (id) => { await self.__selcEnable(id); }, tabId);
await sleep(600);

const state = await page.evaluate(() => {
  const h = document.getElementById('selc-ext-host');
  const s = h?.shadowRoot;
  const r = s?.querySelector('.sc-ctl')?.getBoundingClientRect();
  return {
    host: !!h,
    ctl: !!s?.querySelector('.sc-ctl'),
    ctlRect: r ? { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) } : null,
  };
});
console.log('url:', page.url());
console.log('state:', JSON.stringify(state));
console.log('page errors:', errs.length ? errs.slice(0, 5) : 'none');
await page.screenshot({ path: join(ROOT, 'test/screenshot-real.png') });
await ctx.close();
