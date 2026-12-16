#!/usr/bin/env node
// Builds the web version of Adukku for https://ariyoo.app/adukku/ into dist-web/.
//
//   npm run build:web
//
// 1. Copies the SQLite WebAssembly file from sql.js into public/ (served next to the app).
// 2. Exports the app for the web with the /adukku base path.
// 3. Checks the output has everything the page and the offline helper need.
import { copyFileSync, existsSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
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

// Fonts and icons land in assets/node_modules/, which most .gitignore files skip and some hosts
// won't serve. Move them to assets/pkg/ and point the code there, under a new bundle name.
const nm = join(out, 'assets/node_modules');
if (existsSync(nm)) {
  renameSync(nm, join(out, 'assets/pkg'));
  const jsDir = join(out, '_expo/static/js/web');
  let html = readFileSync(join(out, 'index.html'), 'utf8');
  for (const name of readdirSync(jsDir).filter(f => f.endsWith('.js'))) {
    const code = readFileSync(join(jsDir, name), 'utf8').split(`${base}/assets/node_modules/`).join(`${base}/assets/pkg/`);
    const hash = createHash('md5').update(code).digest('hex');
    const renamed = name.replace(/-[0-9a-f]{32}\.js$/, `-${hash}.js`);
    rmSync(join(jsDir, name));
    writeFileSync(join(jsDir, renamed), code);
    html = html.split(name).join(renamed);
  }
  writeFileSync(join(out, 'index.html'), html);
}

// The offline helper stores, at install, everything the app needs to open with no
// network: the versioned app script, the fonts and icons it uses, and the page
// icons. Its cache is named after them, so each build installs fresh copies.
{
  const walk = dir =>
    readdirSync(join(out, dir), { withFileTypes: true }).flatMap(e =>
      e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name).split('\\').join('/')],
    );
  const wanted = f =>
    f.startsWith('_expo/static/js/web/') ||
    f.startsWith('icons/') ||
    f === 'favicon.ico' ||
    /^assets\/pkg\/@expo-google-fonts\/space-grotesk\/(600SemiBold|700Bold)\//.test(f) ||
    /^assets\/pkg\/@expo\/vector-icons\/.*\/Ionicons\.[0-9a-f]+\.ttf$/.test(f) ||
    f.startsWith('assets/pkg/@react-navigation/');
  const files = walk('.').map(f => f.replace(/^\.\//, '')).filter(wanted).sort();
  if (!files.some(f => f.startsWith('_expo/static/js/web/')) || !files.some(f => f.includes('Ionicons'))) {
    console.error('The offline list is missing the app script or the icon font');
    process.exit(1);
  }
  const urls = files.map(f => `${base}/${f}`);
  const version = createHash('md5').update(urls.join('\n')).digest('hex').slice(0, 12);
  const swPath = join(out, 'sw.js');
  const sw = readFileSync(swPath, 'utf8');
  const filled = sw
    .replace('const PRECACHE = []; // filled in by the build', `const PRECACHE = ${JSON.stringify(urls)};`)
    .replace("const CACHE = 'adukku-app-dev'; // renamed by the build", `const CACHE = 'adukku-app-${version}';`);
  if (filled === sw || filled.includes('adukku-app-dev')) {
    console.error('Could not fill in the offline list in sw.js');
    process.exit(1);
  }
  writeFileSync(swPath, filled);
  console.log(`Offline helper stores ${urls.length} files (cache adukku-app-${version})`);
}

const must = ['assets/pkg', 'index.html', 'manifest.json', 'sw.js', 'register-sw.js', 'sql-wasm-browser.wasm', 'icons/icon-512.png', 'icons/apple-touch-icon.png'];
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
