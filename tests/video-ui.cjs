// Exercise the production renderer without running the desktop main process,
// launching pi, writing real projects or allowing any network requests.
const { app, BrowserWindow, protocol } = require('electron');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { mkdirSync, mkdtempSync, readFileSync, writeFileSync } = require('node:fs');
const { join, resolve } = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');

const out = resolve(process.env.SAFINE_TEST_VIDEO_OUT || '.test-build/ui');
const renderer = resolve(process.env.SAFINE_TEST_RENDERER || 'dist/renderer', 'index.html');
mkdirSync(out, { recursive: true });
const profile = mkdtempSync(join(out, 'video-test-'));
app.setPath('userData', profile);
app.disableHardwareAcceleration();
app.on('window-all-closed', () => {});
protocol.registerSchemesAsPrivileged([{
  scheme: 'safine-video', privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true },
}]);

function helpers() {
  window.$ = selector => document.querySelector(selector);
  window.all = selector => [...document.querySelectorAll(selector)];
  window.lib = () => JSON.parse(localStorage.getItem('fixture:library')) || { projects: [], files: [] };
  window.project = () => lib().projects[0];
  window.episode = () => project()?.episodes[0];
  window.jobs = () => JSON.parse(localStorage.getItem('fixture:jobs')) || [];
  window.finished = () => JSON.parse(localStorage.getItem('fixture:finished')) || [];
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

// Use the product's own local vector cover for the synthetic storyboard. The
// only supported still job in this fixture is GPT Image 2.5 Flare 1K Low.
async function cover(landscape) {
  const svg = $('.vs-poster svg').cloneNode(true);
  const canvas = document.createElement('canvas');
  canvas.width = landscape ? 1536 : 864;
  canvas.height = landscape ? 864 : 1536;
  svg.setAttribute('width', canvas.width);
  svg.setAttribute('height', canvas.height);
  const image = new Image();
  image.src = 'data:image/svg+xml,' + encodeURIComponent(new XMLSerializer().serializeToString(svg));
  await image.decode();
  canvas.getContext('2d').drawImage(image, 0, 0);
  return canvas.toDataURL().split(',')[1];
}

function movie(still, landscape) {
  const name = landscape ? 'landscape' : 'portrait';
  const source = join(profile, name + '.png');
  const file = join(profile, name + '.webm');
  const ffmpeg = process.env.FFMPEG_PATH || (process.platform === 'win32'
    ? resolve('node_modules/@ffmpeg-installer/win32-x64/ffmpeg.exe')
    : 'ffmpeg');
  writeFileSync(source, still);
  execFileSync(ffmpeg, [
    '-nostdin', '-v', 'error', '-loop', '1', '-framerate', '8', '-i', source, '-t', '5',
    '-vf', landscape ? 'scale=576:324' : 'scale=324:576', '-c:v', 'libvpx', '-b:v', '450k', '-pix_fmt', 'yuv420p', '-threads', '2', file,
  ], { windowsHide: true, timeout: 20000 });
  return readFileSync(file);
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
  let png, webm;
  page.session.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] },
    (_, callback) => { errors.push('Unexpected network request'); callback({ cancel: true }); });
  page.session.protocol.handle('safine-video', request => {
    const url = new URL(request.url);
    const video = url.pathname.endsWith('.webm');
    const data = video ? webm : png;
    if (url.host !== 'library' || !data) return new Response(null, { status: 404 });
    const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.get('range') || '');
    const start = Number(range?.[1] || 0);
    const end = Math.min(data.length - 1, Number(range?.[2] || data.length - 1));
    if (start > end) return new Response(null, { status: 416 });
    const headers = {
      'Content-Type': video ? 'video/webm' : 'image/png', 'Accept-Ranges': 'bytes',
      'Content-Length': String(end - start + 1),
    };
    if (range) headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + data.length;
    return new Response(data.subarray(start, end + 1), { status: range ? 206 : 200, headers });
  });
  page.on('console-message', (event) => { if (event.level === 'error') errors.push(event.message); });
  const run = script => page.executeJavaScript(script);
  const until = async expression => {
    for (let i = 0; i < 150; i++) {
      if (await run('Boolean(' + expression + ')')) return;
      await wait(35);
    }
    throw Error(expression + '\n' + JSON.stringify([win.getContentSize(), await run('[innerWidth, innerHeight, devicePixelRatio]')])
      + '\n' + await run('document.body.innerText.slice(-1300)') + '\n' + errors.join('\n'));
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
  const action = name => click('[data-drama="' + name + '"]');
  const step = name => click('[data-step="' + name + '"]');
  const dropdown = async (name, value) => {
    await click('[name=' + name + ']');
    await click('.ui-select-option[data-value="' + value + '"]');
    await until('$("[name=' + name + ']").value === ' + JSON.stringify(value));
  };
  const complete = async (name, kind) => {
    const count = await run('jobs().length');
    await action(name);
    await until('jobs().length > ' + count + ' && finished().includes(jobs()[' + count + '].id)');
    const item = await run('jobs()[' + count + ']');
    assert.equal(item.kind, kind);
    if (kind === 'write') assert.equal(item.input.action, name);
    return item;
  };
  const snap = async name => {
    if (await run("!!$('.vs-player video')")) {
      await until("$('.vs-player video').readyState >= 2");
      await run("$('.vs-player video').play().then(() => true)");
      await until("$('.vs-player video').currentTime > .3");
      await run("$('.vs-player video').pause()");
    }
    await wait(200);
    const overflow = await run("['.video-studio', 'body'].filter(s => $(s).scrollWidth > $(s).clientWidth + 1)");
    assert.deepEqual(overflow, [], 'horizontal overflow in ' + name);
    page.invalidate();
    await wait(90);
    writeFileSync(join(out, 'video-' + name + '.png'), (await page.capturePage()).toPNG());
  };
  const load = async () => {
    await win.loadFile(renderer);
    // Trims commit on blur. Hidden offscreen windows otherwise update the
    // active element without delivering the corresponding focus events.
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
    await until("$('.video-studio')");
  };

  try {
    await load();
    await until("$('[name=dramaTitle]') && $('[name=dramaIdea]') && $('.vs-poster svg')");
    assert.equal(await run("document.documentElement.dataset.theme"), en ? 'dark' : 'light');
    assert.equal(await run("$('.video-studio').ariaLabel"), en ? 'Create videos' : '视频创作');
    assert.ok(await run("$('[data-drama=create]').disabled && $('[data-drama=plan]').disabled"));
    const title = en ? 'The Last Light' : '守塔人的来信';
    await fill('[name=dramaTitle]', title);
    await click('.vs-script-box button');
    await until("$('[name=dramaIdea]').value.length > 10");
    if (!en) await click('.vs-segments button:nth-child(2)');
    png = Buffer.from(await run('(' + cover.toString() + ')(' + en + ')'), 'base64');
    webm = movie(png, en);
    await snap(en ? 'create-dark' : 'create');
    if (en) {
      await action('create');
      await until("episode()?.source && $('[name=script]')");
      assert.equal(await run('jobs().length'), 0);
      await complete('rewrite', 'write');
      await until("episode().script.includes('light keeps turning')");
      await complete('extract', 'write');
      await until('project().assets.length === 3');
      await complete('storyboard', 'write');
    } else {
      const planning = await complete('plan', 'write');
      assert.ok(planning.input.text.includes('守塔人'));
      assert.equal(await run('jobs().length'), 1, 'Planning must not start paid media jobs');
    }
    await until("episode()?.shots.length === 2 && $('[name=script]')?.value.length > 20");
    assert.equal(await run('project().title'), title);
    assert.equal(await run('project().ratio'), en ? '16:9' : '9:16');
    assert.equal(await run('lib().files.length'), 0);
    assert.equal(await run("$('[data-step=script]').ariaPressed"), 'true');
    await snap(en ? 'script-dark' : 'script');
    if (en) {
      await step('shots');
      await complete('prompts', 'write');
      await until("episode().shots.every(s => s.prompt.startsWith('35 mm'))");
      await snap('shots-dark');
      await step('script');
      await action('storyboard');
      await until("$('dialog[open] [data-drama=confirm]')");
      await click('dialog[open] .vs-actions button:first-child');
      assert.equal(await run('jobs().length'), 4, 'A dismissed replacement must keep the shots');
      await run("localStorage.setItem('fixture:hold','write')");
      await action('rewrite');
      await until("$('.vs-now progress')?.value === 56");
      await action('tasks');
      await until("$('dialog[open] .vs-version progress')?.value === 56");
      await snap('tasks-dark');
      await click('dialog[open] .vs-version button');
      await until("localStorage.getItem('fixture:cancelled') && !$('.vs-now') && $('dialog').innerText.includes('Stopped')");
      await click('dialog[open] header button');
      assert.ok(await run("episode().shots.every(s => s.prompt.startsWith('35 mm'))"));
      // Stopping local polling must preserve the provider task id, including
      // across a renderer restart. Resume must reuse the exact request.
      await step('shots');
      await click('.vs-board [aria-label=Resolution]');
      await click('.ui-select-option[data-value="1080p"]');
      await run("localStorage.setItem('fixture:hold','movie')");
      await action('movie');
      await until("episode().shots[0].pending?.taskId && $('.vs-now progress')?.value === 56");
      const original = await run('jobs().at(-1)');
      const pending = await run('episode().shots[0].pending');
      assert.equal(original.taskId, undefined);
      assert.equal(original.input.resolution, '1080p');
      assert.equal(pending.taskId, 'offline-' + original.id);
      assert.deepEqual(pending.request, original.input);
      await click('.vs-now button');
      await until("!$('.vs-now') && $('[data-drama=resume]:enabled')");
      await run("localStorage.removeItem('fixture:hold')");
      await load();
      await action('open');
      await step('shots');
      await until("$('[data-drama=resume]:enabled')");
      await snap('resume-dark');
      const resumed = await complete('resume', 'movie');
      assert.equal(resumed.taskId, pending.taskId);
      assert.deepEqual(resumed.input, original.input);
      assert.equal(await run("jobs().filter(j => j.kind === 'movie' && !j.taskId).length"), 1);
      await until("episode().shots[0].clip && !episode().shots[0].pending");
      await snap('movie-dark');
    } else {
      await step('assets');
      await click('[data-asset-kind=scene]');
      const job = await complete('still', 'image');
      assert.deepEqual([job.modelId, job.tier, job.quality], ['gpt-image-2.5-flare', '1K', 'low']);
      await until("project().assets.find(a=>a.kind==='scene')?.image && all('.vs-assets img').some(i => i.naturalWidth === 864)");
      const scene = await run("project().assets.find(a=>a.kind==='scene').image");
      await snap('assets');
      await step('shots');
      const take = await complete('movie', 'movie');
      assert.ok(take.input.references.includes(scene));
      assert.equal(take.input.ratio, '9:16');
      await until("episode().shots[0].clip && !episode().shots[0].pending");
      await snap('shots');
      await action('library');
      await until("all('dialog[open] .vs-tile').length === 2 && $('dialog video')?.readyState >= 1");
      await snap('library');
      await click('dialog[open] header button');
      await step('edit');
      await until("all('[data-drama=cut]').length === 2 && $('.tl-frame video')?.readyState >= 2");
      await action('play');
      await until("$('.tl-frame video')?.currentTime > .1");
      await action('play');
      await until("$('.tl-frame video')?.paused && !$('.tl-error')");
      await fill('[name=cutDuration]', '4');
      await fill('[name=cutSubtitle]', '今晚八点，等我回来。');
      await until("episode().shots[0].duration === 4 && episode().shots[0].subtitle.includes('等我回来')");
      await snap('edit');
      assert.ok(await run("!$('[data-drama=complete]')"));
      await dropdown('renderScope', 'selected');
      await until("all('[data-drama=select-cut]').length === 2 && $('[data-drama=export]').disabled");
      await click('.tl-slot:last-child [data-drama=select-cut]');
      const subset = await complete('export', 'render');
      assert.equal(subset.input.clips.length, 1);
      assert.equal(subset.input.clips[0].path, scene);
      assert.ok(await run("!$('[data-drama=complete]')"));
      await snap('selection');
      await dropdown('renderScope', 'episode');
      const mp4 = await complete('export', 'render');
      assert.equal(mp4.input.format, 'mp4');
      assert.equal(mp4.input.clips.length, 2);
      assert.equal(mp4.input.clips[0].path, await run('episode().shots[0].clip'));
      assert.equal(mp4.input.clips[1].path, scene);
      assert.equal(mp4.input.clips[0].duration, 4);
      await until("episode().completed === false && $('[data-drama=complete]')");
      await action('complete');
      await until("episode().completed && $('[data-drama=complete]').ariaPressed === 'true'");
      await snap('completed');
      await dropdown('renderFormat', 'srt');
      const subtitles = await complete('export', 'render');
      assert.equal(subtitles.input.format, 'srt');
      assert.equal(subtitles.input.clips[0].subtitle, '今晚八点，等我回来。');
      await action('tasks');
      await until("all('dialog[open] .vs-version').length === 6");
      await snap('tasks');
      await click('dialog[open] header button');
    }
    await action('settings');
    await until("$('#st-tab-videos')?.ariaSelected === 'true' && $('[name=defaultVideoModel]')");
    await dropdown('defaultVideoModel', 'wan');
    await fill('.st-instructions-area', en ? 'Keep the horizon low.' : '保留清晰的海平线。');
    await until("localStorage.getItem('safine:video-provider') === 'wan' && localStorage.getItem('safine:writer:plan')");
    await snap(en ? 'settings-dark' : 'settings');
    await click('.st-close');
    await until("!$('.modal-settings')");
    await action('episode');
    await fill('[name=episodeTitle]', en ? 'The Answer' : '回信');
    await click('dialog[open] .vs-primary');
    await until("project().episodes.length === 2 && $('[name=source]')?.value === ''");
    const saved = await run('lib()');
    const count = await run('jobs().length');
    await load();
    await action('open');
    await until("$('[name=script]')?.value.length > 20");
    assert.deepEqual(await run('lib()'), saved, 'Reopening a saved project must not discard edits');
    assert.equal(await run('jobs().length'), count, 'Reloading must not repeat completed jobs');
    assert.equal(await run("localStorage.getItem('safine:video-provider')"), 'wan');
    if (!en) await step('edit');
    win.setContentSize(960, 640);
    // Windows scales the frame and viewport separately at fractional DPI.
    await until("Math.abs(innerWidth - 960) <= 2 && Math.abs(innerHeight - 640) <= 2");
    await snap(en ? 'script-narrow-dark' : 'edit-narrow');
    await step('assets');
    await snap(en ? 'assets-narrow-dark' : 'assets-narrow');
    await step('shots');
    await snap(en ? 'shots-narrow-dark' : 'shots-narrow');
    assert.deepEqual(errors, []);
  } finally {
    if (page.debugger.isAttached()) page.debugger.detach();
    win.destroy();
  }
}

app.whenReady().then(async () => {
  await verify(false);
  await verify(true);
  console.log('Video creation, isolated jobs, export requests and project persistence passed in Chinese and English.');
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
