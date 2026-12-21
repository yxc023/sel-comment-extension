import { cp, mkdtemp, readFile, writeFile, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** 找可用的 Chrome for Testing / Chromium（Chrome 137+ 正式版禁用了 --load-extension） */
export async function findChrome() {
  const list = [];
  if (process.env.CHROME_PATH) list.push(process.env.CHROME_PATH);

  const roots = [
    join(homedir(), 'Library/Caches/ms-playwright'),     // macOS
    join(homedir(), '.cache/ms-playwright'),             // Linux
    join(homedir(), 'AppData/Local/ms-playwright'),      // Windows
  ];
  for (const r of roots) {
    if (!existsSync(r)) continue;
    const dirs = (await readdir(r)).filter((d) => d.startsWith('chromium-')).sort().reverse();
    for (const d of dirs) {
      for (const bin of [
        join(r, d, 'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'),
        join(r, d, 'chrome-mac/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'),
        join(r, d, 'chrome-linux/chrome'),
        join(r, d, 'chrome-linux64/chrome'),
        join(r, d, 'chrome-win/chrome.exe'),
      ]) {
        if (existsSync(bin)) list.push(bin);
      }
    }
  }
  return list.find((p) => existsSync(p)) || null;
}

/**
 * 启动一个装了本插件的浏览器上下文（headless）。
 * 测试副本会把 manifest 加上 host_permissions:<all_urls> + tabs —— headless 下没法真的点
 * 工具栏图标去触发 activeTab 授权，其余与正式插件完全一致。
 */
export async function launchWithExtension() {
  const profile = await mkdtemp(join(tmpdir(), 'selc-profile-'));
  const extDir = await mkdtemp(join(tmpdir(), 'selc-ext-'));
  await cp(join(ROOT, 'extension'), extDir, { recursive: true });

  const manifest = JSON.parse(await readFile(join(extDir, 'manifest.json'), 'utf8'));
  manifest.host_permissions = ['<all_urls>'];
  manifest.permissions = [...manifest.permissions, 'tabs'];
  await writeFile(join(extDir, 'manifest.json'), JSON.stringify(manifest, null, 2));

  const exe = await findChrome();
  const ctx = await chromium.launchPersistentContext(profile, {
    headless: true,
    ...(exe ? { executablePath: exe } : { channel: 'chromium' }),
    args: [`--disable-extensions-except=${extDir}`, `--load-extension=${extDir}`],
  });

  let sw = ctx.serviceWorkers().find((w) => w.url().includes('background.js'));
  if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 });
  return { ctx, sw };
}

/** 不带插件、只开一个普通浏览器上下文（测内嵌版用） */
export async function launchPlain() {
  const exe = await findChrome();
  const browser = await chromium.launch({
    headless: true,
    ...(exe ? { executablePath: exe } : { channel: 'chromium' }),
  });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  return { browser, ctx };
}
