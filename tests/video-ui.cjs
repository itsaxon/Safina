// Exercise the production single-shot video page without desktop IPC, real
// projects, provider keys or network calls.
//
// The page now mirrors image creation: media header (创作台 / 图库), a filmstrip
// on the left, the video canvas in the middle and the prompt composer on the
// right. These assertions cover that structure as well as the existing
// generation, history, playback, settings and persistence behavior.
const { app, BrowserWindow, protocol } = require('electron');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { mkdirSync, mkdtempSync, readFileSync, writeFileSync } = require('node:fs');
const { join, resolve } = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');

const out = resolve(process.env.SAFINA_TEST_VIDEO_OUT || '.test-build/ui');
const renderer = resolve(process.env.SAFINA_TEST_RENDERER || 'dist/renderer', 'index.html');
mkdirSync(out, { recursive: true });
const profile = mkdtempSync(join(out, 'video-test-'));
app.setPath('userData', profile);
app.disableHardwareAcceleration();
app.on('window-all-closed', () => {});
protocol.registerSchemesAsPrivileged([{
  scheme: 'safina-video', privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true },
}]);

// macOS hosts commonly have no FFmpeg. Prefer an explicit FFMPEG_PATH (or the
// bundled Windows binary), then the PATH, and finally encode a short clip with
// Chromium's own MediaRecorder so the test never needs an external download.
async function recordMovie() {
  const win = new BrowserWindow({
    width: 640, height: 360, show: false,
    webPreferences: { offscreen: true, backgroundThrottling: false },
  });
  try {
    await win.loadURL('data:text/html,<html><body></body></html>');
    const payload = await win.webContents.executeJavaScript(`(async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 640; canvas.height = 360;
      const ctx = canvas.getContext('2d');
      const stream = canvas.captureStream(24);
      const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp8') ? 'video/webm;codecs=vp8' : 'video/webm';
      const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 300000 });
      const chunks = [];
      recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
      const stopped = new Promise(resolve => { recorder.onstop = resolve; });
      recorder.start(200);
      let t = 0;
      const timer = setInterval(() => {
        t += 1 / 24;
        const gradient = ctx.createLinearGradient(0, 0, 640, 360);
        gradient.addColorStop(0, 'hsl(' + ((t * 36) % 360) + ' 52% 28%)');
        gradient.addColorStop(1, 'hsl(' + ((t * 36 + 100) % 360) + ' 48% 52%)');
        ctx.fillStyle = gradient; ctx.fillRect(0, 0, 640, 360);
        ctx.beginPath();
        ctx.arc(320 + Math.sin(t * 1.5) * 190, 156 + Math.cos(t) * 44, 32, 0, Math.PI * 2);
        ctx.fillStyle = '#fff0c4'; ctx.fill();
        ctx.fillStyle = 'rgba(10, 14, 24, .34)'; ctx.fillRect(0, 268, 640, 92);
      }, 1000 / 24);
      await new Promise(resolve => setTimeout(resolve, 2800));
      clearInterval(timer);
      recorder.stop();
      await stopped;
      stream.getTracks().forEach(track => track.stop());
      const bytes = new Uint8Array(await new Blob(chunks, { type: 'video/webm' }).arrayBuffer());
      let text = '';
      for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return btoa(text);
    })()`);
    return Buffer.from(payload, 'base64');
  } finally {
    win.destroy();
  }
}

async function buildMovie() {
  const source = resolve('tests/fixtures/inspiration.png');
  const file = join(profile, 'clip.webm');
  const ffmpeg = process.env.FFMPEG_PATH || (process.platform === 'win32'
    ? resolve('node_modules/@ffmpeg-installer/win32-x64/ffmpeg.exe')
    : 'ffmpeg');
  try {
    execFileSync(ffmpeg, [
      '-nostdin', '-v', 'error', '-loop', '1', '-framerate', '8', '-i', source, '-t', '5',
      '-vf', 'scale=576:324:force_original_aspect_ratio=increase,crop=576:324', '-an',
      '-c:v', 'libvpx', '-b:v', '350k', '-pix_fmt', 'yuv420p', '-threads', '2', file,
    ], { windowsHide: true, timeout: 20000, stdio: 'ignore' });
    return readFileSync(file);
  } catch (error) {
    if (process.env.FFMPEG_PATH) throw error;
    return recordMovie();
  }
}

let webm;
const png = readFileSync(resolve('tests/fixtures/inspiration.png'));

function helpers() {
  window.$ = selector => document.querySelector(selector);
  window.all = selector => [...document.querySelectorAll(selector)];
  window.lib = () => JSON.parse(localStorage.getItem('fixture:library')) || { takes: [] };
  window.jobs = () => JSON.parse(localStorage.getItem('fixture:jobs')) || [];
  window.saved = () => JSON.parse(localStorage.getItem('fixture:saved')) || null;
  window.setValue = (selector, value) => {
    const input = $(selector);
    input.focus();
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value').set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.blur();
  };
  window.reachable = selector => {
    const control = $(selector);
    if (!control || control.disabled || !control.getClientRects().length) return false;
    const { left, top, width, height } = control.getBoundingClientRect();
    return width > 0 && height > 0 && control.contains(document.elementFromPoint(left + width / 2, top + height / 2));
  };
  window.rect = selector => {
    const r = $(selector)?.getBoundingClientRect();
    return r ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height } : null;
  };
}

async function verify(en) {
  const win = new BrowserWindow({
    frame: false, width: 1440, height: 940, useContentSize: true, show: false,
    webPreferences: {
      partition: en ? 'video-en' : 'video-zh', preload: join(__dirname, 'video-preload.cjs'),
      offscreen: true, backgroundThrottling: false, additionalArguments: en ? ['--video-en'] : [],
    },
  });
  const page = win.webContents;
  page.setAudioMuted(true);
  const errors = [];
  page.session.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] },
    (_, callback) => { errors.push('Unexpected network request'); callback({ cancel: true }); });
  page.session.protocol.handle('safina-video', request => {
    const url = new URL(request.url);
    const name = decodeURIComponent(url.pathname.slice(1));
    const extension = name.split('.').pop();
    const data = extension === 'webm' ? webm : extension === 'png' ? png : null;
    if (url.host !== 'library' || !data) return new Response(null, { status: 404 });
    const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.get('range') || '');
    const start = Number(range?.[1] || 0);
    const end = Math.min(data.length - 1, Number(range?.[2] || data.length - 1));
    if (start > end) return new Response(null, { status: 416 });
    const headers = {
      'Content-Type': extension === 'webm' ? 'video/webm' : 'image/png', 'Accept-Ranges': 'bytes',
      'Content-Length': String(end - start + 1), 'X-Content-Type-Options': 'nosniff',
    };
    if (range) headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + data.length;
    return new Response(data.subarray(start, end + 1), { status: range ? 206 : 200, headers });
  });
  page.on('console-message', (event) => { if (event.level === 'error') errors.push(event.message); });
  const run = script => page.executeJavaScript(script);
  const until = async expression => {
    for (let i = 0; i < 200; i++) {
      if (await run('Boolean(' + expression + ')')) return;
      await wait(35);
    }
    throw Error(expression + '\n' + JSON.stringify([win.getContentSize(), await run('[innerWidth, innerHeight, devicePixelRatio]')])
      + '\n' + await run('document.body.innerText.slice(-1400)') + '\n' + errors.join('\n'));
  };
  const click = async selector => {
    const key = JSON.stringify(selector);
    await until('$(' + key + ')?.getClientRects().length && !$(' + key + ').disabled');
    await run('$(' + key + ').scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" })');
    await until('reachable(' + key + ')');
    await run('$(' + key + ').click()');
  };
  const fill = async (selector, text) => {
    await until('$(' + JSON.stringify(selector) + ')?.getClientRects().length');
    await run('setValue(' + JSON.stringify(selector) + ',' + JSON.stringify(text) + ')');
  };
  const modelOption = id => '[data-vc-model=' + JSON.stringify(id) + ']';
  const snap = async name => {
    await run("[...document.querySelectorAll('video')].forEach(v => v.pause())");
    await wait(180);
    const overflow = await run("['.video-studio', '.vc-content', '.vc-create', '.vc-gallery', 'body'].filter(s => $(s)?.scrollWidth > $(s)?.clientWidth + 1)");
    assert.deepEqual(overflow, [], 'horizontal overflow in ' + name);
    page.invalidate();
    await wait(80);
    writeFileSync(join(out, 'video-' + name + '.png'), (await page.capturePage()).toPNG());
  };
  const previewFrame = async () => {
    await until("$('.vc-video')?.readyState >= 2");
    await run("(() => { const v = $('.vc-video'); v.pause(); v.currentTime = .2; })()");
    await until("Math.abs(($('.vc-video')?.currentTime || 0) - .2) < .25");
    await wait(100);
  };
  const load = async () => {
    await win.loadFile(renderer);
    if (!page.debugger.isAttached()) page.debugger.attach('1.3');
    await page.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true });
    await run('(' + helpers.toString() + ')()');
    await until("$('.home textarea') && ($('.side-nav-row[data-page=video]') || $('.side-nav-row[data-page=more]'))");
    if (await run("!!$('.side-nav-row[data-page=video]')")) {
      await click('.side-nav-row[data-page=video]');
    } else {
      await click('.side-nav-row[data-page=more]');
      await until("$('.sidebar-menu [data-action=video]')");
      await click('.sidebar-menu [data-action=video]');
    }
    await until("$('.video-studio') && $('[data-vc=tab-create]') && $('.vc-prompt-input')");
    await run("document.activeElement?.blur?.()");
  };

  try {
    await load();
    assert.equal(await run('document.documentElement.dataset.theme'), en ? 'dark' : 'light');
    assert.equal(await run("$('.video-studio').getAttribute('aria-label')"), en ? 'Create videos' : '视频创作');
    assert.equal(await run("!!$('[name=dramaTitle]') || !!$('.vs-projects') || !!$('.vs-script-box')"), false,
      'old storyboard UI must be gone');
    assert.equal(await run("!!$('[data-vc=request]') || !!$('.vc-code') || /cURL|Authorization|查看完整请求/.test($('.video-studio').innerText)"), false,
      'no API request/code UI');

    // Same media header as image creation: 44px drag band with a 创作台 / 图库 selector.
    assert.equal(await run("!!$('.video-studio > .media-header .media-selector')"), true, 'media header + selector');
    assert.equal(await run("Math.round($('.video-studio > .media-header').getBoundingClientRect().height)"), 44);
    assert.equal(await run("all('.video-studio .media-selector [role=tab]').length"), 2);
    assert.equal(await run("$('[data-vc=tab-create]').getAttribute('aria-selected')"), 'true');
    assert.equal(await run("$('[data-vc=tab-records]').getAttribute('aria-selected')"), 'false');
    assert.ok(await run("$('[data-vc=tab-create]').innerText.includes(" + JSON.stringify(en ? 'Create' : '创作台') + ") && $('[data-vc=tab-records]').innerText.includes(" + JSON.stringify(en ? 'Library' : '作品库') + ")"));
    assert.equal(await run("$('.video-studio > .media-header').getBoundingClientRect().top"), 0,
      'the video header owns the top chrome (App Titlebar must be removed for this page)');

    // Three columns: filmstrip · canvas · composer, sharing the top edge.
    const layout = await run("({ film: rect('.vc-film'), center: rect('.vc-center'), composer: rect('.vc-composer'), grid: getComputedStyle($('.vc-create')).gridTemplateColumns.split(' ').length })");
    assert.equal(layout.grid, 3, 'three column grid');
    assert.ok(layout.film && layout.center && layout.composer);
    assert.ok(layout.film.right < layout.center.left && layout.center.right < layout.composer.left, 'film · canvas · composer order');
    assert.ok(Math.abs(layout.film.top - layout.composer.top) < 2 && Math.abs(layout.center.top - layout.composer.top) < 2,
      'columns share a top edge');

    assert.ok(await run("$('.vc-monitor').dataset.mode === 'draft' && !$('.vc-draft-layer') && !$('.vc-meta-pill')"), 'clean draft empty canvas without overlays');
    assert.ok(await run("$('.vc-film-empty') && $('.vc-prompt-input').getBoundingClientRect().height >= 190"), 'long prompt field');
    assert.equal(await run("all('.vc-bench-card').length"), 4, 'prompt, model, ratio and specs cards');
    assert.equal(await run("$('[data-vc=generate]').disabled"), true);
    assert.equal(await run("$('[data-vc=tab-records]').disabled"), false);
    assert.ok(await run("!!$('.vc-cost-card') && $('.vc-cost-pill').innerText.includes('¥')"), 'estimated cost pill in footer');
    await snap(en ? 'empty-dark' : 'empty');

    // Collapsing the sidebar moves the same sidebar/new-chat controls into the
    // media header, like image creation; reopening returns both normal widths.
    await click('.side-rail-toggle');
    await until("$('.app').classList.contains('rail-collapsed') && !!$('.video-studio .media-header .tb-left-chrome')");
    assert.ok(await run("!!$('.video-studio .media-header .tb-left-chrome .tb-rail-toggle') && !!$('.video-studio .media-header .tb-left-chrome .tb-new-chat')"));
    assert.equal(await run("$('.video-studio > .media-header').getBoundingClientRect().top"), 0);
    await snap(en ? 'collapsed-dark' : 'collapsed');
    await click('.video-studio .media-header .tb-rail-toggle');
    await until("!$('.app').classList.contains('rail-collapsed') && !$('.video-studio .media-header .tb-left-chrome')");
    await run("document.activeElement?.blur?.()");
    await until("$('.vc-create') && getComputedStyle($('.vc-create')).gridTemplateColumns.split(' ').length === 3");

    // First run with no credentials: the model field says 未配置 instead of
    // naming the unconfigured default model. There is no cost estimate and
    // the settings entry beside the field stays available.
    await run("Promise.all([window.pi.video.keys('ark', null), window.pi.video.keys('wan', null)]).then(() => window.dispatchEvent(new Event('safina:video-keys')))");
    await until("$('[data-vc=model]').dataset.unconfigured === 'true' && $('[data-vc=model]').innerText.includes(" + JSON.stringify(en ? 'Not configured' : '未配置') + ")");
    assert.equal(await run("!!$('.vc-cost-card')"), false, 'no estimate for an unconfigured model');
    assert.equal(await run("!!$('[data-vc=model] .vc-model-fallback')"), true, 'unconfigured state uses the layers icon');
    assert.equal(await run("!!$('[data-vc=settings]')"), true, 'settings button remains in the unconfigured state');
    assert.equal(await run("!!$('.vc-key-warning')"), false, 'no standalone key warning banner');
    assert.equal(await run("getComputedStyle($('[data-vc=model]')).opacity"), '0.55', 'unconfigured model trigger dims like image studio');
    const fieldSurfaces = await run(`(() => {
      const card = getComputedStyle($('[data-vc=model]').closest('.vc-bench-card')).backgroundColor;
      const ratio = [...document.querySelectorAll('[data-vc-ratio]')].find(button => button.getAttribute('aria-pressed') !== 'true');
      return [getComputedStyle($('[data-vc=model]')).backgroundColor, ratio && getComputedStyle(ratio).backgroundColor, card];
    })()`);
    assert.equal(fieldSurfaces[0], fieldSurfaces[2], 'the model field uses the raised surface, not the page black');
    assert.equal(fieldSurfaces[1], fieldSurfaces[2], 'unselected ratio options use the raised surface, not the page black');
    await snap(en ? 'unconfigured-dark' : 'unconfigured');
    await run("Promise.all([window.pi.video.keys('ark', 'stored'), window.pi.video.keys('wan', 'stored')]).then(() => window.dispatchEvent(new Event('safina:video-keys')))");
    await until("$('[data-vc=model]').dataset.unconfigured === 'false' && !!$('.vc-cost-card')");
    assert.equal(await run("getComputedStyle($('[data-vc=model]')).opacity"), '1', 'configured model trigger is full-strength again');

    // Without a remembered choice, removing the first provider selects the
    // first remaining provider and does not turn that fallback into a preference.
    await run("window.pi.video.keys('ark', null).then(() => window.dispatchEvent(new Event('safina:video-keys')))");
    await until("$('[data-vc=model]').dataset.provider === 'wan'");
    await click('[data-vc=settings]');
    await until("$('#st-tab-videos')?.getAttribute('aria-selected') === 'true' && $('[name=defaultVideoModel]')?.value === 'wan' && !!$('.mp-configured .mp-card[data-provider=wan] .mp-badge--default')");
    await click('.st-close');
    await until("!$('.modal-settings')");
    await run("window.pi.video.keys('ark', 'stored').then(() => window.dispatchEvent(new Event('safina:video-keys')))");
    await until("$('[data-vc=model]').dataset.provider === 'ark'");

    // Model picker: a provider without a key blocks generation; the settings
    // button remains the direct route to settings and switching back restores
    // the ready state.
    const initialProvider = await run("$('[data-vc=model]').dataset.provider");
    assert.ok(initialProvider, 'model trigger exposes its provider id');
    await click('[data-vc=model]');
    await until("all('.vc-model-option').length === 3 && !!$('[data-vc-model=\"bailian-token-plan\"][data-vc-model-id=\"happywan\"]')");
    assert.equal(await run("all('.vc-model-option .mp-brand-logo').length"), 3, 'provider logos in the menu');
    assert.ok(await run("all('.vc-model-option').some(o => o.dataset.key === 'on') && all('.vc-model-option').some(o => o.dataset.key === 'off')"));
    await snap(en ? 'models-dark' : 'models');
    const missing = await run("all('.vc-model-option').find(o => o.dataset.key === 'off')?.dataset.vcModel");
    assert.ok(missing, 'fixture exposes a provider without a key');
    await click(modelOption(missing));
    await until("$('[data-vc=model]').dataset.provider === " + JSON.stringify(missing));
    assert.ok(await run("$('[data-vc=generate]').disabled"), 'missing key disables generation');
    assert.equal(await run("!!$('.vc-cost-card')"), false, 'no estimate for a provider without a key');
    assert.equal(await run("!!$('.vc-key-warning')"), false, 'no standalone key warning banner');
    await click('[data-vc=settings]');
    await until("$('#st-tab-videos')?.getAttribute('aria-selected') === 'true' && !!$('.mp-pane[data-media-kind=video]')");
    assert.equal(await run("!!$('.st-instructions-area')"), false);
    await click('.st-close');
    await until("!$('.modal-settings')");
    await click('[data-vc=model]');
    await until("all('.vc-model-option').length === 3 && !!$('[data-vc-model=\"bailian-token-plan\"][data-vc-model-id=\"happywan\"]')");
    await click(modelOption(initialProvider));
    await until("$('[data-vc=model]').dataset.provider === " + JSON.stringify(initialProvider));
    assert.equal(await run("!!$('.vc-cost-card')"), true, 'the estimate returns for a configured model');

    const prompt = en ? 'Winds over the ridge, tilt slowly upward.' : '山脊上的风，镜头缓慢上摇。';
    await fill('[name=videoPrompt]', prompt);
    await until('!$("[data-vc=generate]").disabled');
    await click('[data-vc=reference]');
    await until("$('.vc-ref-tile img')?.complete && $('.vc-ref-tile img')?.naturalWidth > 0 && $('[data-vc=reference-remove]')");
    assert.equal(await run("JSON.parse(localStorage.getItem('fixture:picked'))"), 1);
    assert.ok(await run("!!$('.vc-frame .vc-reference-image')"), 'first frame previews on the canvas');

    // Video parameters live directly under the prompt; no popover panel.
    await click('[data-vc-ratio="9:16"]');
    await until("$('[data-vc-ratio=\"9:16\"]').getAttribute('aria-pressed') === 'true'");
    const resolution = await run("all('[data-vc-resolution]').at(-1).dataset.vcResolution");
    await click('[data-vc-resolution="' + resolution + '"]');
    await click('[data-vc-duration="8"]');
    await click('[data-vc-audio="off"]');
    await until("$('[data-vc-duration=\"8\"]').getAttribute('aria-pressed') === 'true' && $('[data-vc-audio=off]').getAttribute('aria-pressed') === 'true' && $('[data-vc-resolution=\"" + resolution + "\"]').getAttribute('aria-pressed') === 'true'");
    assert.equal(await run("!!$('.vc-settings')"), false, 'video parameters are inline, not a settings popover');
    assert.ok(await run("!!$('.vc-cost-pill') && $('.vc-cost-pill').innerText.trim().length > 0"));

    // Hold the provider job to inspect the progress state and queued request.
    await run("localStorage.setItem('fixture:hold', 'movie')");
    await click('[data-vc=generate]');
    await until("$('.vc-generating-layer') && $('[data-vc=cancel]')");
    assert.equal(await run("$('[data-vc=generate]').disabled"), true);
    assert.equal(await run("$('.vc-prompt-input').readOnly"), true);
    assert.equal(await run("$('.vc-monitor').dataset.mode"), 'generating');
    const motion = await run("(() => { const s = $('.vc-generating-sheen'); if (!s) return null; const st = getComputedStyle(s); return { name: st.animationName, duration: parseFloat(st.animationDuration) }; })()");
    assert.ok(motion && motion.name !== 'none' && motion.duration > 0, 'progress keeps a visible ambient animation');
    const queued = await run('jobs().at(-1)');
    assert.deepEqual({
      provider: queued.provider, ratio: queued.ratio, resolution: queued.resolution, duration: queued.duration,
      audio: queued.audio, mode: queued.mode, refs: queued.references.length,
    }, { provider: initialProvider, ratio: '9:16', resolution, duration: 8, audio: false, mode: 'first', refs: 1 });
    assert.equal(await run("localStorage.getItem('fixture:hold')"), 'movie');
    await snap(en ? 'generating-dark' : 'generating');
    await run("localStorage.removeItem('fixture:hold')");
    await until("!$('.vc-generating-layer') && $('.vc-video') && $('.vc-monitor').dataset.mode === 'result'");
    await previewFrame();
    const title = en ? 'Winds over the ridge' : '山脊上的风';
    await until('$(".vc-frame").getAttribute("aria-label") === ' + JSON.stringify(title));
    const take = await run('lib().takes[0]');
    assert.equal(take.status, 'done');
    assert.equal(take.provider, initialProvider);
    assert.equal(take.prompt, prompt);
    assert.equal(take.ratio, '9:16');
    assert.equal(take.resolution, resolution);
    assert.equal(take.duration, 8);
    assert.equal(take.audio, false);
    assert.match(take.file.id, /\.webm$/);
    assert.ok(take.reference.id.endsWith('.png'));
    assert.ok(take.taskId && take.elapsedMs >= 0);
    assert.equal(await run("!!$('.vc-failed-layer')"), false);
    assert.equal(await run("all('.vc-film-thumb').length"), 1);
    assert.equal(await run("$('.vc-film-thumb').getAttribute('aria-pressed')"), 'true');
    assert.ok(await run("!!$('.vc-film-thumb video')"), 'filmstrip shows the generated take');
    assert.equal(await run("$('.vc-stage-title')"), null, 'old stage header is gone');
    await snap(en ? 'result-dark' : 'result');

    // Save a copy through the injected dialog function.
    await click('[data-vc=download]');
    await until("!!localStorage.getItem('fixture:saved')");
    const saved = await run('saved()');
    assert.equal(saved.id, take.file.id);
    assert.equal(saved.name, title);

    // Playback controls operate on a real <video>.
    await until("$('.vc-video')?.readyState >= 2");
    await click('[data-vc=play]');
    await until("$('.vc-video').paused === false && $('.vc-timecode').innerText.includes(':')");
    await run("$('.vc-video').currentTime = 1.2");
    await until("$('.vc-video').currentTime > .8");
    await click('[data-vc=play]');
    await until("$('.vc-video').paused === true");

    // A rejected provider request becomes a failed take without a video.
    await run("localStorage.setItem('fixture:failMovie', '1')");
    await click('[data-vc=generate]');
    await until("$('.vc-failed-layer') && $('.vc-failed-layer').innerText.includes('内容审核未通过')");
    assert.equal(await run("$('[data-vc=download]')"), null);
    assert.equal(await run("$('.vc-monitor').dataset.mode"), 'failed');
    assert.equal(await run('lib().takes.length'), 2);
    assert.equal(await run('lib().takes[0].status'), 'failed');
    assert.equal(await run('lib().takes[0].file'), undefined);
    assert.equal(await run("all('.vc-film-thumb').length"), 2);
    await snap(en ? 'failed-dark' : 'failed');

    // New take resets only the composer.
    await click('[data-vc=new]');
    await until("$('.vc-monitor').dataset.mode === 'draft' && $('.vc-prompt-input').value === ''");
    assert.ok(await run("$('[data-vc=generate]').disabled"));
    await fill('[name=videoPrompt]', '银河横跨雪山山脊，镜头沿山脊缓慢上摇。');
    await until("$('.vc-prompt-input').value.length > 5 && !$('[data-vc=generate]').disabled");

    // Cancelling a held provider job leaves the draft and history untouched.
    await run("localStorage.setItem('fixture:hold', 'movie')");
    const jobsBeforeCancel = await run('jobs().length');
    await click('[data-vc=generate]');
    await until("$('.vc-generating-layer') && $('[data-vc=cancel]')");
    await click('[data-vc=cancel]');
    await until("!$('.vc-generating-layer') && $('.vc-monitor').dataset.mode === 'draft'");
    assert.equal(await run('lib().takes.length'), 2);
    assert.ok(await run('jobs().length') > jobsBeforeCancel);
    assert.equal(await run("$('[data-vc=generate]').disabled"), false);
    await run("localStorage.removeItem('fixture:hold')");

    // The footer key state opens video model settings directly.
    await click('[data-vc=settings]');
    await until("$('#st-tab-videos')?.getAttribute('aria-selected') === 'true'");
    await until("!!$('.mp-pane[data-media-kind=video]')");
    assert.equal(await run("!!$('.st-instructions-area')"), false);
    await snap(en ? 'preferences-dark' : 'preferences');
    await click('.st-close');
    await until("!$('.modal-settings')");

    // Gallery: card grid, counts, search, status filters, and opening a take.
    await click('[data-vc=tab-records]');
    await until("$('#vc-panel-records .vc-gallery') && all('.vc-card').length === 2");
    assert.equal(await run("$('[data-vc=tab-records]').getAttribute('aria-selected')"), 'true');
    assert.equal(await run("all('.vc-filter').length"), 3);
    assert.ok(await run("!$('.vc-gallery').innerText.includes('费用') && !$('.vc-gallery').innerText.includes('cURL')"));
    assert.ok(await run("$('.vc-card.is-failed') && $('.vc-card.is-failed').innerText.includes('内容审核未通过')"));
    assert.equal(await run("all('.vc-card video').length"), 1);
    assert.equal(await run("all('.vc-card-duration').length"), 2);
    assert.ok(await run("$('.vc-gallery-meta').innerText.includes('1')"), 'gallery summary');
    const taskId = await run("lib().takes.find(take => take.status === 'done').taskId");
    await fill('[name=videoSearch]', taskId);
    await until("all('.vc-card').length === 1 && $('.vc-card').innerText.includes(" + JSON.stringify(en ? 'Done' : '已完成') + ")");
    await fill('[name=videoSearch]', '');
    await until("all('.vc-card').length === 2");
    await click('[data-vc-filter="failed"]');
    await until("all('.vc-card').length === 1 && $('.vc-card').classList.contains('is-failed')");
    await click('[data-vc-filter="done"]');
    await until("all('.vc-card').length === 1 && !$('.vc-card').classList.contains('is-failed')");
    await click('[data-vc-filter="all"]');
    await until("all('.vc-card').length === 2");
    await snap(en ? 'gallery-dark' : 'gallery');
    await click('.vc-card:not(.is-failed)');
    await until("$('#vc-panel-create') && $('.vc-video')");
    assert.equal(await run("$('.vc-prompt-input').value"), prompt);

    // Reloading must restore takes without repeating any job.
    const jobCount = await run('jobs().length');
    await load();
    await until("lib().takes.length === 2 && $('.vc-video')");
    assert.equal(await run('jobs().length'), jobCount);
    assert.equal(await run("$('.vc-frame').getAttribute('aria-label')"), title);
    assert.equal(await run("all('.vc-film-thumb').length"), 2);

    // Narrow window: filmstrip folds away first, then the meta bar; the
    // composer stays to the right of the canvas until the stacked layout.
    win.setContentSize(960, 640);
    await until("Math.abs(innerWidth - 960) <= 2 && Math.abs(innerHeight - 640) <= 2");
    await until("$('.vc-create') && $('.vc-composer')");
    const narrow = await run("({ main: $('.main').clientWidth, film: getComputedStyle($('.vc-film')).display, center: rect('.vc-center'), composer: rect('.vc-composer'), create: getComputedStyle($('.vc-create')).display })");
    if (narrow.main <= 900) assert.equal(narrow.film, 'none', 'filmstrip hides on narrow columns');
    if (narrow.main > 640) {
      assert.ok(narrow.center.right <= narrow.composer.left + 1 && Math.abs(narrow.center.top - narrow.composer.top) < 2,
        'canvas and composer stay side by side');
    } else {
      assert.equal(narrow.create, 'flex', 'stacked layout on very narrow columns');
      assert.ok(narrow.composer.top >= narrow.center.bottom - 1, 'composer sits under the canvas when stacked');
    }
    await snap(en ? 'narrow-dark' : 'narrow');

    // The smallest window the app allows (880x580) still keeps canvas + composer
    // side by side without clipping or horizontal overflow.
    win.setContentSize(880, 580);
    await until("Math.abs(innerWidth - 880) <= 2 && Math.abs(innerHeight - 580) <= 2");
    await until("$('.vc-create') && $('.vc-composer')");
    const min = await run("({ main: $('.main').clientWidth, film: getComputedStyle($('.vc-film')).display, create: getComputedStyle($('.vc-create')).display, center: rect('.vc-center'), composer: rect('.vc-composer') })");
    if (min.main > 640) {
      assert.equal(min.film, 'none');
      assert.ok(min.center.right <= min.composer.left + 1, 'canvas and composer stay side by side at 880x580');
    }
    await snap(en ? 'min-dark' : 'min');

    if (!en) {
      // A clean light 16:9 take for the site/README screenshot.
      win.setContentSize(1440, 940);
      await until("Math.abs(innerWidth - 1440) <= 2 && Math.abs(innerHeight - 940) <= 2");
      await click('[data-vc=new]');
      await until("$('.vc-monitor').dataset.mode === 'draft'");
      await fill('[name=videoPrompt]', '清晨薄雾贴着湖面，木屋倒影轻晃，镜头缓慢前推。');
      await click('[data-vc=reference]');
      await until("$('.vc-ref-tile img')?.naturalWidth > 0");
      await click('[data-vc=generate]');
      await until("!$('.vc-generating-layer') && $('.vc-video') && $('.vc-monitor').dataset.mode === 'result'");
      await previewFrame();
      await snap('poster');

      // Same viewport as the image creator reference screenshot (1270x830).
      win.setContentSize(1270, 830);
      await until("Math.abs(innerWidth - 1270) <= 2 && Math.abs(innerHeight - 830) <= 2");
      await until("$('.vc-create') && getComputedStyle($('.vc-create')).gridTemplateColumns.split(' ').length === 3 && getComputedStyle($('.vc-film')).display !== 'none'");
      await snap('light-1270');
    }
    assert.deepEqual(errors, []);
  } finally {
    if (page.debugger.isAttached()) page.debugger.detach();
    win.destroy();
  }
}

app.whenReady().then(async () => {
  webm = await buildMovie();
  await verify(false);
  await verify(true);
  console.log('Single-shot video creation, history, playback, settings and persistence passed in Chinese and English.');
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
