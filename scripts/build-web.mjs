#!/usr/bin/env node
// Builds the web version of Adukku for https://ariyoo.app/adukku/ into dist-web/.
//
//   npm run build:web
//
// 1. Copies the SQLite WebAssembly file from sql.js into public/ (served next to the app).
// 2. Exports the app for the web with the /adukku base path.
// 3. Checks the output has everything the page and the offline helper need.
import { copyFileSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const out = join(root, 'dist-web');
const base = process.env.ADUKKU_WEB_BASE_URL || '/adukku';

copyFileSync(join(root, 'node_modules/sql.js/dist/sql-wasm-browser.wasm'), join(root, 'public/sql-wasm-browser.wasm'));
rmSync(out, { recursive: true, force: true });

const r = spawnSync('npx', ['expo', 'export', '--platform', 'web', '--output-dir', out, '--clear'], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, ADUKKU_WEB_BASE_URL: base, NODE_ENV: 'production' },
});
if (r.status !== 0) process.exit(r.status ?? 1);

const must = ['index.html', 'manifest.json', 'sw.js', 'register-sw.js', 'sql-wasm-browser.wasm', 'icons/icon-512.png', 'icons/apple-touch-icon.png'];
const missing = must.filter(f => !existsSync(join(out, f)));
if (missing.length) {
  console.error(`Missing from the web build: ${missing.join(', ')}`);
  process.exit(1);
}
const html = readFileSync(join(out, 'index.html'), 'utf8');
if (!html.includes(`src="${base}/_expo/static/js/web/`)) {
  console.error(`index.html does not load the app from ${base}/_expo/`);
  process.exit(1);
}
console.log(`Web build ready in dist-web/ (served from ${base}/)`);
