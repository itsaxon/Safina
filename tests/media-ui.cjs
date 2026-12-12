// Electron smoke test of the shipped private protocol, UI and library importer.
const { app, BrowserWindow, dialog } = require('electron');
const { resolve, join } = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { registerMediaScheme, registerMedia } = require('../dist/main/media.js');
const out = resolve('.test-build/ui');
fs.mkdirSync(out, { recursive: true });
const profile = fs.mkdtempSync(join(out, 'studio-'));
app.setPath('userData', profile);
app.disableHardwareAcceleration();
registerMediaScheme();
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

async function verify() {
  for (const name of ['ARK_API_KEY', 'OPEN_AI_API_KEY', 'OPENAI_API_KEY']) delete process.env[name];
  let generationRequests = 0;
  // Only the original provider adapter calls this main-process fetch.
  globalThis.fetch = async (url, init) => {
    assert.match(String(url), /^https:\/\/ark\.cn-beijing\.volces\.com\/api\/v3\/images\/generations$/);
    assert.equal(init.headers.Authorization, 'Bearer safina-synthetic-key');
    generationRequests++;
    return Response.json({ data: [{ b64_json: fs.readFileSync(resolve('build/icon.png')).toString('base64') }] });
  };
  const project = join(profile, 'demo');
  fs.mkdirSync(project);
  fs.copyFileSync(resolve('build/icon.png'), join(project, 'demo.png'));
  const works = [{ id: '10', image: 'demo.png', title: 'Safina', prompt: '一座海边灯塔', tags: ['Landscape'] },
    { id: '11', image: '../outside.png' }];
  fs.writeFileSync(join(project, 'works.js'), 'window.GALLERY_WORKS = ' + JSON.stringify(works) + ';');
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [project] });
  registerMedia(resolve('resources/real-media'), join(profile, 'library'));
  const win = new BrowserWindow({
    show: false, width: 1270, height: 830, useContentSize: true, frame: false,
    webPreferences: { preload: join(__dirname, 'ui-preload.cjs'), offscreen: true,
      backgroundThrottling: false, additionalArguments: ['--dark-test'] },
  });
  const page = win.webContents;
  const errors = [];
  page.on('console-message', (_, level, message) => { if (level >= 3) { errors.push(message); console.error(message); } });
  const run = (source) => page.executeJavaScript(source);
  const sub = (hash, source) => {
    const frame = page.mainFrame.frames.find((f) => hash === '#' ? !f.url.endsWith('#generate') : f.url.includes(hash));
    return frame ? frame.executeJavaScript(source) : false;
  };
  const until = async (condition, hash) => {
    for (let n = 0; n < 125; n++) {
      if (await (hash ? sub(hash, condition) : run(condition))) return;
      await sleep(50);
    }
    console.error(page.mainFrame.frames.map((f) => f.url), await run('document.body.innerText.slice(-200)'));
    for (const frame of page.mainFrame.frames) console.error(await frame.executeJavaScript('document.body.innerText.slice(0,250)'));
    throw Error('Timed out: ' + condition);
  };
  const snap = async (name) => {
    await sleep(500);
    page.invalidate();
    await sleep(120);
    fs.writeFileSync(join(out, name + '.png'), (await page.capturePage()).toPNG());
  };
  await win.loadFile(resolve('dist/renderer/index.html'));
  await run("window.$ = s => document.querySelector(s); void 0");
  await until("!!$('.home-shortcuts button')");
  await run("$('.home-shortcuts button:last-child').click()");
  await until("$('.media-studio iframe') && !$('.media-center')");
  await until("!!window.RealMediaGenerate?.mounted", '#generate');
  assert.equal(await sub('#generate', 'typeof window.pi'), 'undefined');
  assert.equal(await sub('#generate', 'typeof window.require'), 'undefined');
  assert.equal(await sub('#generate', "fetch('/server/config.mjs').then(r => r.status)"), 404);
  assert.equal(await sub('#generate', "fetch('/api/providers/config',{method:'POST'}).then(r => r.status)"), 403);
  await until("!!document.querySelector('#gen-prompt')", '#generate');
  await snap('studio');
  await sub('#generate', "document.querySelector('#gen-keystate').click()");
  await until("!!$('#studio-key-input:not(:disabled)')");
  await run("$('#studio-key-input').value = 'safina-synthetic-key'; $('.studio-key-dialog button[type=submit]').click()");
  await until("!$('.studio-key-dialog')");
  await until("document.querySelector('#gen-keystate').dataset.state === 'on'", '#generate');
  const enc = fs.readFileSync(join(profile, 'library', 'ark.enc'));
  assert.equal(enc.includes('safina-synthetic-key'), false);
  assert.equal(await sub('#generate', "fetch('/ark.enc').then(r => r.status)"), 404);
  await sub('#generate', "const p = document.querySelector('#gen-prompt'); p.value='Test'; p.dispatchEvent(new Event('input', {bubbles:true})); document.querySelector('#gen-submit').click()");
  await until("document.querySelector('[data-cell-key] img')?.naturalWidth > 0", '#generate');
  assert.equal(generationRequests, 1);
  await sub('#generate', "document.querySelector('[data-cell-key]').click()");
  await until("document.querySelector('#gen-lb-image').naturalWidth > 0", '#generate');
  await sub('#generate', "document.querySelector('#gen-lb-close').click()");
  await run("$('.studio-keys').click()");
  await until("!!$('.studio-forget')");
  await run("$('.studio-forget').click()");
  await until("!$('#studio-key-input')");
  await run("$('.studio-key-dialog button[type=submit]').click()");
  await until("!$('.studio-key-dialog')");
  assert.equal(fs.existsSync(join(profile, 'library', 'ark.enc')), false);
  await until("document.querySelector('#gen-keystate').dataset.state === 'off'", '#generate');
  await run("$('.media-selector button:last-child').click()");
  await until("!!$('.media-start')");
  await run("$('.media-start button:last-child').click()");
  await until("$('.media-notice')?.textContent.includes('已导入 1 项') && !$('.media-center')");
  await until("document.querySelector('#grid img')?.naturalWidth > 0", '#prompt');
  await snap('gallery');
  await sub('#prompt', "document.querySelector('#grid .card__open').click()");
  await until("document.querySelector('#viewer').getAttribute('aria-hidden') === 'false' && document.querySelector('#v-img').naturalWidth > 0", '#');
  await sleep(1200);
  const viewer = page.mainFrame.frames.find(f => !f.url.endsWith('#generate'));
  await viewer.executeJavaScript("document.querySelector('#v-gen').click()");
  await until("document.querySelector('#gen-prompt').value.includes('海边灯塔')", '#generate');
  await run("$('.media-selector button:last-child').click()");
  await viewer.executeJavaScript("document.querySelector('#v-reference').click()");
  await until("document.querySelector('#gen-ref-list').dataset.refCount === '1'", '#generate');
  await run("$('.media-selector button:last-child').click()");
  await viewer.executeJavaScript("document.querySelector('#v-attach').click()");
  await until("!!$('.home .attach-item')");
  await run("$('.side-nav-row[data-page=media]').click(); $('.media-selector button:first-child').click()");
  assert.equal(await sub('#generate', "document.querySelector('#gen-prompt').value"), '一座海边灯塔');
  await run("$('.media-tools button:nth-child(2)').click()");
  await until("$('.media-notice')?.textContent.includes('已导入 0 项')");
  await run("$('.media-selector button:first-child').click()");
  await sub('#generate', "document.querySelector('[data-cell-key]').click()");
  await until("document.querySelector('#gen-lb-sync:not(:disabled)') !== null", '#generate');
  await sub('#generate', "document.querySelector('#gen-lb-sync').click()");
  await until("$('.media-selector small')?.textContent === '2'");
  await run("$('.media-selector button:last-child').click()");
  await until("document.querySelectorAll('#grid .card__open').length === 2", '#prompt');
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [resolve('resources/real-media/apple-touch-icon.png')] });
  await run("$('.media-tools button:first-child').click()");
  await until("$('.media-selector small')?.textContent === '3'");
  await until("document.querySelectorAll('#grid .card__open').length === 3", '#prompt');
  assert.deepEqual(errors, []);
  console.log('Image studio passed: protocol isolation, gallery import, viewer, prompt reuse, chat attachments, state and deduplication.');
  app.exit(0);
}
app.whenReady().then(verify).catch((error) => { console.error(error); app.exit(1); });
