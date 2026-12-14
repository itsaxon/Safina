// Measure actual composited pixels in a private window. No real pi sessions or providers.
const { app, BrowserWindow, nativeImage } = require('electron');
const assert = require('node:assert/strict');
const { mkdirSync, writeFileSync } = require('node:fs');
const { join, resolve } = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');

const out = resolve('.test-build', 'ui');
const renderer = resolve(process.env.SAFINE_TEST_RENDERER || 'dist/renderer', 'index.html');
mkdirSync(out, { recursive: true });
app.disableHardwareAcceleration();
app.setPath('userData', join(out, 'rim-profile'));

// Runs in the renderer. Find the actual CSS path coordinates without assuming where
// Chromium starts the inset path or how far its corner arcs extend.
function locateGlow() {
  const glow = document.querySelector('.composer > .composer-rim-track > .rim-mask > .rim-glow');
  const mask = glow.parentElement;
  const rect = mask.getBoundingClientRect();
  const radius = parseFloat(getComputedStyle(mask).borderTopRightRadius);
  const inset = radius * (1 - Math.SQRT1_2);
  glow.style.animationPlayState = 'paused';
  function locate(x, y) {
    let best = { error: Infinity };
    function sample(distance) {
      glow.style.setProperty('offset-distance', distance + '%', 'important');
      const box = glow.getBoundingClientRect();
      const error = Math.hypot(box.x + box.width / 2 - x, box.y + box.height / 2 - y);
      if (error < best.error) best = { distance, error, x, y };
    }
    for (let i = 0; i < 100; i++) sample(i);
    const nearest = best.distance;
    for (let i = -50; i <= 50; i++) sample(nearest + i / 50);
    return best;
  }
  return {
    width: innerWidth, height: innerHeight, span: glow.getBoundingClientRect().width / 2,
    top: locate(rect.x + rect.width / 2, rect.top),
    corner: locate(rect.right - inset, rect.top + inset),
    side: locate(rect.right, rect.y + rect.height / 2),
  };
}

// Measure the strongest change across the thin anti-aliased rim, ignoring channel order.
function difference(before, after, viewport) {
  const { width, height, data } = after;
  const sx = width / viewport.width;
  const sy = height / viewport.height;
  return (x, y) => {
    let peak = 0;
    for (let row = Math.floor((y - 3) * sy); row <= Math.ceil((y + 3) * sy); row++) {
      for (let col = Math.floor((x - 1) * sx); col <= Math.ceil((x + 1) * sx); col++) {
        const index = (row * width + col) * 4;
        let delta = 0;
        for (let i = index; i < index + 3; i++) delta += Math.abs(data[i] - before.data[i]);
        peak = Math.max(peak, delta / 3);
      }
    }
    return peak;
  };
}

function checkFalloff(sample, { top, span }, name) {
  const peak = sample(top.x, top.y);
  assert.ok(peak > 18, name + ' is not visible at the top center: ' + peak);
  for (const direction of [-1, 1]) {
    const values = Array.from({ length: Math.ceil(span) + 1 }, (_, i) =>
      sample(top.x + direction * i, top.y) / peak);
    const profile = Array.from({ length: 11 }, (_, i) => values[Math.round(i * span / 10)]);
    const diagnostic = name + ' profile ' + profile.map(value => value.toFixed(2)).join(' ');
    // A staircase can have the right average brightness. Check individual steps as
    // well as sustained falloff at multiple distances on each side of the crest.
    assert.ok(profile[10] < .12, diagnostic);
    for (let i = 0; i < 8; i++) assert.ok(profile[i] - profile[i + 2] > .045, diagnostic);
    for (let i = 1; i < values.length; i++) {
      assert.ok(Math.abs(values[i] - values[i - 1]) < .1 + 3 / peak, diagnostic + ' at pixel ' + i);
    }
    console.log(diagnostic);
  }
  return peak;
}

function controls(page) {
  const run = source => page.executeJavaScript(source);
  const until = async condition => {
    for (let i = 0; i < 100; i++) {
      if (await run('Boolean(' + condition + ')')) return;
      await wait(30);
    }
    throw Error('Timeout: ' + condition);
  };
  const checkTiming = async () => {
    const timing = await run(`(() => {
      const style = getComputedStyle(document.querySelector('.rim-glow'));
      return [style.animationDuration, style.animationTimingFunction, style.animationIterationCount, style.animationPlayState];
    })()`);
    assert.deepEqual(timing, ['36s', 'linear', 'infinite', 'running']);
  };
  return { run, until, checkTiming };
}

async function verifyPreferences() {
  // Skip the chat fixture here: it seeds new preferences on every page load.
  const win = new BrowserWindow({
    show: false, webPreferences: { partition: 'rim-settings', offscreen: true, backgroundThrottling: false },
  });
  const { run, until, checkTiming } = controls(win.webContents);
  const load = async () => {
    await win.loadFile(renderer);
    await until("!!document.querySelector('.composer-shell')");
  };
  try {
    await load();
    const enabled = "!!document.querySelector('.rim-glow')";
    assert.equal(await run(enabled), await run("!matchMedia('(prefers-reduced-motion: reduce)').matches"));
    await run("localStorage.setItem('safine:prefs-v2', JSON.stringify({composerRimGlow:true, rimSpeed:'brisk'}))");
    await load();
    await checkTiming();
    await run("localStorage.setItem('safine:prefs-v2', JSON.stringify({composerRimGlow:false, rimSpeed:'medium'}))");
    await load();
    assert.equal(await run(enabled), false);
  } finally {
    win.destroy();
  }
}

async function verify(dark) {
  const win = new BrowserWindow({
    show: false, frame: false, width: 1180, height: 800, useContentSize: true,
    webPreferences: {
      preload: join(__dirname, 'ui-preload.cjs'), partition: 'rim-' + dark,
      offscreen: true, backgroundThrottling: false, additionalArguments: dark ? ['--dark-test'] : [],
    },
  });
  const page = win.webContents;
  const { run, until, checkTiming } = controls(page);
  const capture = async (name, point) => {
    await run("document.querySelector('.composer-rim-track').style.visibility = '" + (point ? 'visible' : 'hidden') + "'");
    if (point) await run("document.querySelector('.rim-glow').style.setProperty('offset-distance', '" + point.distance + "%', 'important')");
    await run('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))');
    page.invalidate();
    await wait(80);
    const png = (await page.capturePage()).toPNG();
    writeFileSync(join(out, name + '.png'), png);
    // Decode at 1x so bitmap indices are physical pixels even at fractional Windows scaling.
    const image = nativeImage.createFromBuffer(png);
    return { ...image.getSize(), data: image.toBitmap() };
  };
  const measure = async surface => {
    const name = 'rim-' + surface + (dark ? '-dark' : '-light');
    await until("!!document.querySelector('.rim-glow')");
    await run("document.querySelector('.composer textarea').focus(); void 0");
    await checkTiming();
    const progress = "getComputedStyle(document.querySelector('.rim-glow')).offsetDistance";
    const initial = await run(progress);
    await until(progress + ' !== ' + JSON.stringify(initial));
    await wait(220);
    const path = await run('(' + locateGlow + ')()');
    for (const point of [path.top, path.corner, path.side]) {
      assert.ok(point.error < 2, name + ' misses the rim ' + JSON.stringify(point));
    }
    const off = await capture(name + '-off');
    const top = await capture(name + '-top', path.top);
    const peak = checkFalloff(difference(off, top, path), path, name);
    for (const position of ['corner', 'side']) {
      const point = path[position];
      const sample = difference(off, await capture(name + '-' + position, point), path);
      assert.ok(sample(point.x, point.y) > peak * .35, name + ' vanished at ' + position);
      assert.ok(sample(path.top.x, path.top.y) < peak * .12, name + ' left a bright trail at center');
    }
    if (surface === 'chat') {
      await run("document.querySelector('.usage-trigger').click()");
      await until("!!document.querySelector('.usage-pop')");
      const hidden = await capture(name + '-panel-off');
      const lit = await capture(name + '-panel-on', path.top);
      assert.ok(difference(hidden, lit, path)(path.top.x, path.top.y) < 4, name + ' light crosses the usage panel');
    }
  };
  try {
    await win.loadFile(renderer);
    await until("document.querySelectorAll('.thread').length === 4");
    await measure('home');
    await run("[...document.querySelectorAll('.thread')].find(el => el.innerText.includes('检查项目')).click()");
    await until("!!document.querySelector('.msg-assistant .md')");
    await run("fixture.event('meta', { meta: { status: 'running' } })");
    await until("!!document.querySelector('.composer-shell.is-running .rim-glow')");
    await checkTiming();
    await run("fixture.event('meta', { meta: { status: 'idle' } })");
    await until("!document.querySelector('.composer-shell.is-running')");
    await measure('chat');
  } finally {
    win.destroy();
  }
}

app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  await verifyPreferences();
  await verify(true);
  await verify(false);
  console.log('Composer rim checks passed');
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
