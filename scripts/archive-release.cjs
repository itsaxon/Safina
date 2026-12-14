// Archive a packaged release into release/<version>/ following the repo convention:
// installers + blockmap + latest.yml + builder-debug.yml + SHA256SUMS.txt +
// doc snapshots + win-unpacked + previews (screenshots and offline index.html).
//
// Usage:
//   node scripts/archive-release.cjs [version] [--previews <dir>] [--no-unpacked]
//        [--docs-from <git-ref>] [--motion <file>]
//
// Defaults: version from package.json, previews from .test-build/ui (test snaps),
// docs from the working tree, win-unpacked copied from release/win-unpacked.
// Run after `npm run dist`. Moving artifacts out of the release root keeps only
// the working build output there; each version folder is a self-contained delivery.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const argv = process.argv.slice(2);
const flag = (name) => {
  const i = argv.indexOf('--' + name);
  if (i < 0) return undefined;
  const value = argv[i + 1];
  if (!value || value.startsWith('--')) throw Error('--' + name + ' needs a value');
  argv.splice(i, 2);
  return value;
};
const noUnpacked = argv.includes('--no-unpacked');
if (noUnpacked) argv.splice(argv.indexOf('--no-unpacked'), 1);
const previewsDir = flag('previews') || '.test-build/ui';
const docsFrom = flag('docs-from');
const motionFile = flag('motion');
const version = argv[0] || require(path.join(root, 'package.json')).version;
if (!/^\d+\.\d+\.\d+$/.test(version)) throw Error('Invalid version: ' + version);

const release = path.join(root, 'release');
const dest = path.join(release, version);
fs.mkdirSync(dest, { recursive: true });
const log = (msg) => console.log('  ' + msg);

// 1. Installers and blockmap: move out of the release root.
const artifacts = [
  `Safine-Setup-${version}.exe`,
  `Safine-Setup-${version}.exe.blockmap`,
  `Safine-Portable-${version}.exe`,
];
for (const name of artifacts) {
  const from = path.join(release, name);
  const to = path.join(dest, name);
  if (fs.existsSync(to)) { log('keep ' + name); continue; }
  if (!fs.existsSync(from)) throw Error('Missing artifact: ' + from + ' (run npm run dist first)');
  try {
    fs.renameSync(from, to);
    log('moved ' + name);
  } catch (error) {
    if (error.code !== 'EBUSY' && error.code !== 'EPERM') throw error;
    // The file is locked (usually a running portable build). Copy it into the
    // archive and leave the original in place; never touch the user's process.
    fs.copyFileSync(from, to);
    log('copied ' + name + ' (original locked, left in release root)');
  }
}

// 2. latest.yml: move when it describes this version, otherwise rebuild it from
// the archived installer so older versions keep accurate sha512/size metadata.
const setup = path.join(dest, artifacts[0]);
const rootLatest = path.join(release, 'latest.yml');
const sha512 = crypto.createHash('sha512').update(fs.readFileSync(setup)).digest('base64');
const size = fs.statSync(setup).size;
if (fs.existsSync(rootLatest) && fs.readFileSync(rootLatest, 'utf8').startsWith('version: ' + version + '\n')) {
  fs.renameSync(rootLatest, path.join(dest, 'latest.yml'));
  log('moved latest.yml');
} else {
  const releaseDate = fs.statSync(setup).mtime.toISOString();
  fs.writeFileSync(path.join(dest, 'latest.yml'),
    `version: ${version}\nfiles:\n  - url: ${artifacts[0]}\n    sha512: ${sha512}\n    size: ${size}\npath: ${artifacts[0]}\nsha512: ${sha512}\nreleaseDate: '${releaseDate}'\n`);
  log('rebuilt latest.yml from the archived installer');
}
const rootDebug = path.join(release, 'builder-debug.yml');
if (fs.existsSync(rootDebug)) {
  const target = path.join(dest, 'builder-debug.yml');
  if (!fs.existsSync(target)) {
    if (version === require(path.join(root, 'package.json')).version) fs.renameSync(rootDebug, target);
    else fs.copyFileSync(rootDebug, target);
    log('archived builder-debug.yml');
  }
}

// 3. Doc snapshots, optionally taken from a git ref instead of the working tree.
const docs = [
  ['docs/SAFINE-ZH.md', 'SAFINE-ZH.md'],
  ['docs/MODEL-ICONS.md', 'MODEL-ICONS.md'],
  ['docs/MODEL-THINKING.md', 'MODEL-THINKING.md'],
  ['resources/real-media/providers.local.example.json', 'providers.local.example.json'],
];
for (const [src, name] of docs) {
  const target = path.join(dest, name);
  if (fs.existsSync(target)) continue;
  if (docsFrom) {
    fs.writeFileSync(target, execFileSync('git', ['show', `${docsFrom}:${src}`], { cwd: root, maxBuffer: 64 * 1024 * 1024 }));
  } else {
    fs.copyFileSync(path.join(root, src), target);
  }
  log('doc ' + name + (docsFrom ? ` (from ${docsFrom})` : ''));
}

// 4. Unpacked build (skip with --no-unpacked when the root holds a different version).
const unpacked = path.join(release, 'win-unpacked');
const destUnpacked = path.join(dest, 'win-unpacked');
if (!noUnpacked && fs.existsSync(unpacked) && !fs.existsSync(destUnpacked)) {
  fs.cpSync(unpacked, destUnpacked, { recursive: true });
  log('copied win-unpacked');
}

// 5. Checksums (portable first, matching earlier releases).
const sums = [artifacts[2], artifacts[0]].map((name) => {
  const hash = crypto.createHash('sha256').update(fs.readFileSync(path.join(dest, name))).digest('hex');
  return `${hash}  ${name}`;
}).join('\n') + '\n';
fs.writeFileSync(path.join(dest, 'SHA256SUMS.txt'), sums);
log('wrote SHA256SUMS.txt');

// 6. Previews: copy the known test screenshots that exist, then build the offline page.
const groups = [
  ['图像创作', [
    ['studio', '创作首页（深色）'], ['image-light', '浅色画布'], ['image-wide', '宽屏画布'],
    ['image-narrow-empty', '窄窗口空画布'], ['image-models', '模型菜单'], ['image-batch', '批量生成'],
    ['generated', '单张成图'], ['image-narrow', '窄窗口成图'], ['image-result', '大图查看'],
    ['image-settings', '图像模型设置'], ['gallery-auto', '成图自动入库'], ['gallery', '我的图库'],
    ['gallery-viewer', '作品查看器'],
  ]],
  ['生成动画', [['animation-dark', '生成动画（深色）'], ['animation-light', '生成动画（浅色）']]],
  ['视频创作', [
    ['video-create', '新建项目'], ['video-script', '剧本与分集'], ['video-assets', '场景与版本'],
    ['video-shots', '分镜与视频'], ['video-edit', '剪辑与配音'], ['video-selection', '选择镜头'],
    ['video-completed', '整集完成'], ['video-library', '素材库'], ['video-tasks', '任务队列'],
    ['video-settings', '视频模型设置'],
  ]],
  ['深色与窄窗口', [
    ['generated-dark', '成图（深色）'], ['video-create-dark', '深色首页'], ['video-resume-dark', '恢复视频任务'],
    ['video-assets-narrow', '资产管理'], ['video-edit-narrow', '成片预览'],
  ]],
];
const previews = path.join(dest, 'previews');
fs.mkdirSync(previews, { recursive: true });
const srcDir = path.resolve(root, previewsDir);
const present = [];
for (const [title, items] of groups) {
  const kept = [];
  for (const [name, caption] of items) {
    const src = path.join(srcDir, name + '.png');
    if (!fs.existsSync(src)) continue;
    fs.copyFileSync(src, path.join(previews, name + '.png'));
    kept.push([name, caption]);
  }
  if (kept.length) present.push([title, kept]);
}
let motionLink = '';
if (motionFile) {
  fs.copyFileSync(path.resolve(root, motionFile), path.join(previews, 'Safine-image-motion.html'));
  motionLink = '<a href="Safine-image-motion.html">动效演示（独立页面）</a>';
  log('copied motion demo');
}
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const nav = present.map(([title, items]) =>
  `<h2>${esc(title)}</h2>` + items.map(([name, caption]) => `<a href="#${name}">${esc(caption)}</a>`).join('') +
  (title === '生成动画' ? motionLink : '')).join('');
const figures = present.flatMap(([, items]) => items.map(([name, caption]) =>
  `<figure id="${name}"><figcaption>${esc(caption)}</figcaption><a href="${name}.png"><img alt="${esc(caption)}" src="${name}.png"></a></figure>`)).join('');
const first = present[0]?.[1][0][0] || 'studio';
const html = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Safine ${version} · 界面预览</title>
<style>
:root {color-scheme:light dark; --ink:light-dark(#17171a,#f7f7f8);--bg:light-dark(#fafafa,#121215);--secondary:light-dark(#68687a,#b3b3bf);--line:light-dark(#e2e2e5,#323237);--focus:light-dark(#2052c9,#98c0ff)}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.6 "Segoe UI","Microsoft YaHei UI",sans-serif;display:flex}nav{position:sticky;top:0;overflow:auto;flex:none;width:206px;height:100vh;border-right:1px solid var(--line);padding:18px}h1{font-size:22px;letter-spacing:-.6px;margin:0 6px 20px}nav small{color:var(--secondary);font:12px monospace}h2{font-size:12px;color:var(--secondary);font-weight:500;padding:0 7px;margin:18px 0 4px}a{display:block;text-decoration:none;color:inherit}nav a{padding:5px 8px;border-radius:7px;font-size:13px}nav a:hover,nav a.active{color:var(--focus);background:color-mix(in srgb,var(--focus) 10%,transparent)}main{flex:1;min-width:0;padding:24px 3vw}figure{margin:0;display:none}figure:target{display:block}figcaption{margin:4px 0 20px;font-size:21px;font-weight:600}img{display:block;max-width:100%;max-height:calc(100vh - 150px);border:1px solid var(--line);border-radius:10px;box-shadow:0 16px 44px #0001;cursor:zoom-in}p{font-size:12px;color:var(--secondary);margin:16px 0}@media(max-width:760px){body{display:block}nav{width:100%;height:165px;border-bottom:1px solid var(--line);padding:6px}nav a{display:inline-block}h1,h2{margin:0}h2{display:inline}main{padding:16px}}
</style><nav><h1>Safine <small>${version}</small></h1>${nav}</nav><main>${figures}<p>桌面版实测截图，使用演示数据。</p></main>
<script>function sync(){const nodes=[...document.querySelectorAll('nav a')]; if(!nodes.some(el=>el.hash===location.hash)) location.replace('#${first}'); nodes.forEach(el=>el.classList.toggle('active',el.hash===location.hash));window.scrollTo(0,0)}window.addEventListener('hashchange',sync);sync()</script></html>`;
fs.writeFileSync(path.join(previews, 'index.html'), html);
log(`previews: ${present.reduce((n, [, items]) => n + items.length, 0)} screenshots + index.html`);
console.log(`Archived Safine ${version} -> ${dest}`);
