#!/usr/bin/env node
/* scripts/build.mjs —— 把 src/core.js 与两个适配器分别拼成两个自包含产物：
 *
 *   extension/content.js  ← src/extension-adapter.js + src/core.js
 *   embed/sel-comment.js  ← src/embed-adapter.js    + src/core.js
 *
 * 零依赖、纯字符串拼接；改完 src/ 或新增功能后跑 `npm run build`。
 */
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => readFile(join(ROOT, f), 'utf8');

const banner = (adapter) =>
  `/* ⚠️ 本文件由 scripts/build.mjs 生成（src/${adapter} + src/core.js）—— 别直接改，改 src/ 后跑 npm run build */\n`;

const core = await read('src/core.js');
const targets = [
  { out: 'extension/content.js', adapter: 'src/extension-adapter.js', adapterName: 'extension-adapter.js' },
  { out: 'embed/sel-comment.js', adapter: 'src/embed-adapter.js', adapterName: 'embed-adapter.js' },
];

for (const t of targets) {
  const adapter = await read(t.adapter);
  await writeFile(join(ROOT, t.out), banner(t.adapterName) + adapter + '\n' + core);
  console.log(`✓ ${t.out}`);
}
