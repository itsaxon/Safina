// Exercise the production single-shot video page without desktop IPC, real
// projects, provider keys or network calls.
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

function buildMovie() {
  const source = resolve('tests/fixtures/inspiration.png');
  const file = join(profile, 'clip.webm');
  const ffmpeg = process.env.FFMPEG_PATH || (process.platform === 'win32'
    ? resolve('node_modules/@ffmpeg-installer/win32-x64/ffmpeg.exe')
    : 'ffmpeg');
  execFileSync(ffmpeg, [
    '-nostdin', '-v', 'error', '-loop', '1', '-framerate', '8', '-i', source, '-t', '5',
    '-vf', 'scale=576:324:force_original_aspect_ratio=increase,crop=576:324', '-an',
    '-c:v', 'libvpx', '-b:v', '350k', '-pix_fmt', 'yuv420p', '-threads', '2', file,
  ], { windowsHide: true, timeout: 20000 });
  return readFileSync(file);
}

const webm = buildMovie();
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
    for (let i = 0; i < 180; i++) {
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
  const snap = async name => {
    await run("[...document.querySelectorAll('video')].forEach(v => v.pause())");
    await wait(180);
    const overflow = await run("['.video-studio', '.vc-content', 'body'].filter(s => $(s)?.scrollWidth > $(s)?.clientWidth + 1)");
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
    await until("$('.video-studio') && !$('[data-vc=tab-create]')?.disabled");
  };

  try {
    await load();
    assert.equal(await run('document.documentElement.dataset.theme'), en ? 'dark' : 'light');
    assert.equal(await run("$('.video-studio').getAttribute('aria-label')"), en ? 'Create videos' : '视频创作');
    assert.equal(await run("!!$('[name=dramaTitle]') || !!$('.vs-projects') || !!$('.vs-script-box')"), false,
      'old storyboard UI must be gone');
    assert.equal(await run("!!$('[data-vc=request]') || !!$('.vc-code') || /cURL|Authorization|查看完整请求/.test($('.video-studio').innerText)"), false,
      'no API request/code UI');
    assert.ok(await run("!!$('.vc-draft-layer') && $('.vc-prompt-input').getBoundingClientRect().height >= 280"),
      'empty state and a long prompt field');
    assert.ok(await run("$('[data-vc=generate]').disabled && !$('[data-vc=tab-records]').disabled"));
    await snap(en ? 'empty-dark' : 'empty');

    // Model picker: switching to a provider without a key blocks generation and
    // exposes a direct route to settings. Switch back to the connected provider.
    await click('[data-vc=model]');
    await until("all('.vc-model-option').length === 3");
    await click('[data-vc-model="minimax"]');
    await until("$('[data-vc=missing-key]') && $('[data-vc=model]').innerText.includes('MiniMax')");
    assert.ok(await run("$('[data-vc=generate]').disabled"));
    await click('[data-vc=model]');
    await until("all('.vc-model-option').length === 3");
    await click('[data-vc-model="ark"]');
    await until("!$('[data-vc=missing-key]') && $('[data-vc=model]').innerText.includes('Seedance')");

    const prompt = en ? 'Winds over the ridge, tilt slowly upward.' : '山脊上的风，镜头缓慢上摇。';
    await fill('[name=videoPrompt]', prompt);
    await until('!$("[data-vc=generate]").disabled');
    await click('[data-vc=reference]');
    await until("$('.vc-ref-tile img')?.complete && $('.vc-ref-tile img')?.naturalWidth > 0 && $('[data-vc=reference-remove]')");
    assert.equal(await run("JSON.parse(localStorage.getItem('fixture:picked'))"), 1);

    await click('[data-vc-param="ratio"]');
    await until("$('.vc-settings') && $('[data-vc-ratio=\"16:9\"]').getAttribute('aria-pressed') === 'true'");
    await snap(en ? 'settings-dark' : 'settings');
    await click('[data-vc-ratio="9:16"]');
    await click('[data-vc-resolution="1080p"]');
    await click('[data-vc-duration="8"]');
    await click('[data-vc-audio="off"]');
    await until("$('[data-vc-param=ratio]').innerText.includes('9:16') && $('[data-vc-param=resolution]').innerText.includes('1080P') && $('[data-vc-param=duration]').innerText.includes('8s')");
    await click('[data-vc=settings-close]');
    await until("!$('.vc-settings')");

    await run("localStorage.setItem('fixture:hold', 'movie')");
    await click('[data-vc=generate]');
    await until("$('.vc-generating-layer') && $('[data-vc=cancel]')");
    assert.equal(await run("$('[data-vc=generate]').disabled"), true);
    assert.equal(await run("$('.vc-prompt-input').readOnly"), true);
    const queued = await run('jobs().at(-1)');
    assert.deepEqual({
      provider: queued.provider, ratio: queued.ratio, resolution: queued.resolution, duration: queued.duration,
      audio: queued.audio, mode: queued.mode, refs: queued.references.length,
    }, { provider: 'ark', ratio: '9:16', resolution: '1080p', duration: 8, audio: false, mode: 'first', refs: 1 });
    assert.equal(await run("localStorage.getItem('fixture:hold')"), 'movie');
    await snap(en ? 'generating-dark' : 'generating');
    await run("localStorage.removeItem('fixture:hold')");
    await until("!$('.vc-generating-layer') && $('.vc-video') && $('.vc-stage-status').innerText.includes(" +
      JSON.stringify(en ? 'Done' : '已完成') + ")");
    await previewFrame();
    const title = en ? 'Winds over the ridge' : '山脊上的风';
    await until('$(".vc-stage-title").innerText === ' + JSON.stringify(title));
    const take = await run('lib().takes[0]');
    assert.equal(take.status, 'done');
    assert.equal(take.provider, 'ark');
    assert.equal(take.prompt, prompt);
    assert.equal(take.ratio, '9:16');
    assert.equal(take.resolution, '1080p');
    assert.equal(take.duration, 8);
    assert.equal(take.audio, false);
    assert.match(take.file.id, /\.webm$/);
    assert.ok(take.reference.id.endsWith('.png'));
    assert.ok(take.taskId && take.elapsedMs >= 0);
    assert.equal(await run("!!$('.vc-failed-layer')"), false);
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

    // A rejected provider request becomes a failed history row without video.
    await run("localStorage.setItem('fixture:failMovie', '1')");
    await click('[data-vc=generate]');
    await until("$('.vc-failed-layer') && $('.vc-failed-layer').innerText.includes('内容审核未通过')");
    assert.equal(await run("$('[data-vc=download]')"), null);
    assert.equal(await run('lib().takes.length'), 2);
    assert.equal(await run('lib().takes[0].status'), 'failed');
    assert.equal(await run('lib().takes[0].file'), undefined);

    // New take resets only the composer.
    await click('[data-vc=new]');
    await until("$('.vc-draft-layer') && $('.vc-prompt-input').value === ''");
    assert.ok(await run("$('[data-vc=generate]').disabled"));
    await click('.vc-draft-sample');
    await until("$('.vc-prompt-input').value.length > 5 && !$('[data-vc=generate]').disabled");

    // Cancelling a held provider job leaves the draft and history untouched.
    await run("localStorage.setItem('fixture:hold', 'movie')");
    const jobsBeforeCancel = await run('jobs().length');
    await click('[data-vc=generate]');
    await until("$('.vc-generating-layer') && $('[data-vc=cancel]')");
    await click('[data-vc=cancel]');
    await until("!$('.vc-generating-layer') && $('.vc-draft-layer')");
    assert.equal(await run('lib().takes.length'), 2);
    assert.ok(await run('jobs().length') > jobsBeforeCancel);
    assert.equal(await run("$('[data-vc=generate]').disabled"), false);
    await run("localStorage.removeItem('fixture:hold')");

    // Settings opens on the video pane and no longer contains storyboard instructions.
    await click('[data-vc=connection]');
    await until("$('#st-tab-videos')?.getAttribute('aria-selected') === 'true'");
    await until("!!$('.mp-pane[data-media-kind=video]') && !!$('.mp-configured .mp-card[data-provider=ark]') && !!$('.mp-configured .mp-card[data-provider=wan]') && !!$('.mp-builtin-grid .mp-card[data-provider=minimax]')");
    assert.equal(await run("!!$('.st-instructions-area')"), false);
    assert.equal(await run("$('.mp-pane[data-media-kind=video] .st-title').textContent"), en ? 'Video models' : '视频模型');
    assert.ok(await run("!!$('.mp-card[data-provider=ark] .mp-brand-logo img') && !!$('.mp-card[data-provider=wan] .mp-brand-logo img') && !!$('.mp-card[data-provider=minimax] .mp-brand-logo img')"));
    assert.equal(await run("$('.mp-card[data-provider=minimax] .mp-badge--muted')?.textContent"), 'MiniMax H3');
    assert.equal(await run("$('[name=defaultVideoModel]').value"), 'ark');
    await snap(en ? 'preferences-dark' : 'preferences');
    await click('.mp-builtin-grid .mp-card[data-provider=minimax] .mp-edit-btn');
    await until("!!$('.model-provider-modal') && !!$('#video-key-input:not(:disabled)') && $('.mp-static-value')?.textContent.includes('MiniMax')");
    await until("!!$('.mp-model-note--list .mp-model-item')?.textContent.includes('MiniMax-H3')");
    await fill('#video-key-input', 'video-secret-key');
    await click('.mp-save-btn');
    await until("!$('.model-provider-modal') && !!$('.mp-configured .mp-card[data-provider=minimax] .mp-badge--enabled')");
    assert.equal(await run("all('.mp-configured .mp-card').length"), 3);
    await click('.mp-configured .mp-card[data-provider=minimax] .mp-edit-btn');
    await until("!!$('.model-provider-modal') && !!$('.video-key-editor [name=remove]')");
    await click('.video-key-editor [name=remove]');
    await until("!!$('.video-key-editor [name=confirm-remove]')");
    await click('.video-key-editor [name=confirm-remove]');
    await until("!$('.model-provider-modal') && !!$('.mp-builtin-grid .mp-card[data-provider=minimax]')");
    await click('.st-close');
    await until("!$('.modal-settings')");

    // Records: counts, search, status filter, and opening a completed take.
    await click('[data-vc=tab-records]');
    await until("$('.vc-records') && all('.vc-record-row').length === 2");
    assert.equal(await run("$('.vc-take')"), null);
    assert.ok(await run("!$('.vc-records').innerText.includes('费用') && !$('.vc-records').innerText.includes('cURL')"));
    assert.ok(await run("$('.vc-record-status.failed') && all('.vc-record-row')[0].innerText.includes('内容审核未通过')"));
    const taskId = await run("lib().takes.find(take => take.status === 'done').taskId");
    await fill('[name=videoSearch]', taskId);
    await until("all('.vc-record-row').length === 1 && $('.vc-record-row').innerText.includes(" +
      JSON.stringify(en ? 'Done' : '已完成') + ")");
    await fill('[name=videoSearch]', '');
    await until("all('.vc-record-row').length === 2");
    await click('[data-vc-filter="failed"]');
    await until("all('.vc-record-row').length === 1 && $('.vc-record-row').classList.contains('is-failed')");
    await click('[data-vc-filter="done"]');
    await until("all('.vc-record-row').length === 1 && !$('.vc-record-row').classList.contains('is-failed')");
    await click('[data-vc-filter="all"]');
    await until("all('.vc-record-row').length === 2");
    await snap(en ? 'records-dark' : 'records');
    await click('.vc-record-row:not(.is-failed)');
    await until("$('.vc-panel#vc-panel-create') && $('.vc-video')");
    assert.equal(await run("$('.vc-prompt-input').value"), prompt);

    // Reloading must restore takes without repeating any job.
    const jobCount = await run('jobs().length');
    await load();
    await until("lib().takes.length === 2 && $('.vc-video')");
    assert.equal(await run('jobs().length'), jobCount);
    assert.equal(await run("$('.vc-stage-title').innerText"), title);

    win.setContentSize(960, 640);
    await until("Math.abs(innerWidth - 960) <= 2 && Math.abs(innerHeight - 640) <= 2");
    await until("getComputedStyle($('.vc-create')).display === 'flex' && $('.vc-inspector').getBoundingClientRect().top > $('.vc-stage-col').getBoundingClientRect().top");
    await snap(en ? 'narrow-dark' : 'narrow');

    if (!en) {
      // A clean light 16:9 take for the site/README screenshot.
      win.setContentSize(1440, 940);
      await until("Math.abs(innerWidth - 1440) <= 2 && Math.abs(innerHeight - 940) <= 2");
      await click('[data-vc=new]');
      await until("$('.vc-draft-layer')");
      await fill('[name=videoPrompt]', '清晨薄雾贴着湖面，木屋倒影轻晃，镜头缓慢前推。');
      await click('[data-vc=reference]');
      await until("$('.vc-ref-tile img')?.naturalWidth > 0");
      await click('[data-vc=generate]');
      await until("!$('.vc-generating-layer') && $('.vc-video') && $('.vc-stage-status').innerText.includes('已完成')");
      await previewFrame();
      await snap('poster');
    }
    assert.deepEqual(errors, []);
  } finally {
    if (page.debugger.isAttached()) page.debugger.detach();
    win.destroy();
  }
}

app.whenReady().then(async () => {
  await verify(false);
  await verify(true);
  console.log('Single-shot video creation, history, playback, settings and persistence passed in Chinese and English.');
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
