const { app, BrowserWindow } = require('electron');
const { mkdirSync, writeFileSync } = require('node:fs');
const { join, resolve } = require('node:path');
const assert = require('node:assert/strict');
const { setTimeout: wait } = require('node:timers/promises');
const out = resolve('.test-build', 'ui');
mkdirSync(out, { recursive: true });
app.disableHardwareAcceleration();
app.setPath('userData', join(out, 'models-profile'));

async function verify(light) {
  const win = new BrowserWindow({
    show: false, frame: false, width: 1140, height: 760, useContentSize: true,
    webPreferences: {
      partition: 'model-test-' + light, preload: join(__dirname, 'models-ui-preload.cjs'),
      additionalArguments: light ? ['--models-light'] : [],
      offscreen: true, backgroundThrottling: false,
    },
  });
  const page = win.webContents;
  const errors = [];
  page.on('console-message', (event) => { if (event.level === 'error') errors.push(event.message); });
  const run = (source) => page.executeJavaScript(source).catch((error) => {
    console.error('Renderer evaluation failed:', source);
    throw error;
  });
  const until = async (condition) => {
    for (let i = 0; i < 100; i++) {
      if (await run('Boolean(' + condition + ')')) return;
      await wait(30);
    }
    throw Error(condition + '\n' + await run('document.body.innerText') + '\n' + errors.join('\n'));
  };
  const press = (key) => run("document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {bubbles:true, cancelable:true, key:'" + key + "'}))");
  const snap = async (name) => {
    await wait(180);
    page.invalidate();
    await wait(120);
    writeFileSync(join(out, name + '.png'), (await page.capturePage()).toPNG());
  };
  const center = async (selector, index = 0) => {
    const box = await run("all('" + selector + "')[" + index + "].getBoundingClientRect().toJSON()");
    return { x: Math.round(box.left + box.width / 2), y: Math.round(box.top + box.height / 2) };
  };
  const move = (position) => page.sendInputEvent({ type: 'mouseMove', ...position });
  const checkPointer = async () => {
    await run("growCatalog(); $('.mp-reload').click()");
    await until("all('.mp-option').length === 513");
    const points = await Promise.all([2, 3, 4, 5, 6].map(index => center('.mp-option', index)));
    move(points[0]);
    await until("$('.mp-submenu') && all('.mp-option')[2].dataset.active === 'true'");
    // Measure only renderer work after Chromium delivers each real mouse event.
    await run(`
      window.samples = [];
      window.probe = event => {
        const row = event.target.closest('.mp-option');
        if (!event.isTrusted || !row) return;
        const start = performance.now();
        const observer = new MutationObserver(() => {
          if (row.dataset.active !== 'true') return;
          observer.disconnect();
          samples.push(Math.round(performance.now() - start));
        });
        observer.observe(row, { attributes: true, attributeFilter: ['data-active'] });
      };
      window.addEventListener('pointermove', probe, true);
      void 0;
    `);
    const path = [1, 2, 3, 4, 2, 0, 3, 1, 4, 0];
    for (const [step, index] of path.entries()) {
      move(points[index]);
      await until('samples.length > ' + step);
    }
    const times = await run("window.removeEventListener('pointermove', probe, true); samples");
    console.log('Model hover, 513 rows (ms):', times.join(', '));
    assert.ok(times.filter(ms => ms < 80).length >= 9, 'hover should not wait for a dwell timer');
    assert.equal(await run("$('.mp-list').scrollTop"), 0);

    // Cross a neighbouring model diagonally and pause over the narrow gap.
    // The original model should own the submenu all the way across.
    await until("Math.abs($('.mp-submenu').getBoundingClientRect().top + 34 - all('.mp-option')[2].getBoundingClientRect().top) < 2");
    const target = await center('.mp-effort-option', 3);
    const gapX = Math.round(await run("$('.mp-popover').getBoundingClientRect().left") - 3);
    const between = x => ({
      x, y: Math.round(points[0].y + (target.y - points[0].y) * (x - points[0].x) / (target.x - points[0].x)),
    });
    move(between(Math.round((points[0].x + gapX) / 2)));
    await wait(30);
    move(between(gapX));
    await wait(180);
    assert.ok(await run("!!all('.mp-option')[2].querySelector('[aria-expanded=true]')"));
    move(target);
    await until("$('.mp-effort-option[data-active=true]')?.dataset.value === 'high'");
    await snap('models-pointer');
    move(points[1]);
    await until("all('.mp-option')[3].dataset.active === 'true'");
    move({ x: 10, y: 80 });
    await until("!$('.mp-submenu')");
    move(points[1]);
    await until("all('.mp-option')[3].querySelector('[aria-expanded=true]')");

    for (const index of path) {
      move(points[index]);
      await wait(10);
    }
    await until("all('.mp-option')[2].querySelector('[aria-expanded=true]')");
    page.sendInputEvent({ type: 'mouseWheel', ...points[0], deltaX: 0, deltaY: -260, canScroll: true });
    await until("$('.mp-list').scrollTop > 0 && !$('.mp-submenu')");
    await wait(230);
    const offset = await run("$('.mp-list').scrollTop");
    assert.equal(await run("!!$('.mp-submenu')"), false, 'scrolling must not reopen the submenu');
    move(points[1]);
    await until("$('.mp-submenu')");
    assert.equal(await run("$('.mp-list').scrollTop"), offset, 'hover must not move the list');

    // Wrap to the very last model and open its submenu before the scroll event fires.
    move({ x: 10, y: 80 });
    await until("!$('.mp-submenu')");
    await run("all('.mp-provider')[1].click()");
    await until("all('.mp-option')[0].dataset.active === 'true'");
    await press('ArrowUp');
    await press('ArrowRight');
    await until("$('.mp-list').scrollTop > 10000");
    await wait(100);
    assert.ok(await run("!!all('.mp-option').at(-1).querySelector('[aria-expanded=true]')"));
  };
  try {
    await win.loadFile(resolve(process.env.SAFINE_TEST_RENDERER || 'dist/renderer', 'index.html'));
    await run("window.$ = s => document.querySelector(s); window.all = s => Array.from(document.querySelectorAll(s)); void 0");

    await until("$('.home .mp-trigger')?.value === 'openai/gpt-test'");
    assert.equal(await run('document.documentElement.dataset.theme'), light ? 'light' : 'dark');
    assert.equal(await run("all('.mp-picker button').length"), 1);
    assert.equal(await run("$('.mp-trigger .mp-current-effort').dataset.value"), 'high');
    await until("$('.mp-trigger [data-brand=openai]')?.naturalWidth > 0");
    await run("$('.mp-trigger').click()");
    await until("document.activeElement === $('.mp-search input') && all('.mp-option').length === 41");
    assert.deepEqual(await run("all('.mp-provider').map(b => b.dataset.provider)"), ['openai', 'qwen-token-plan-individual-cn']);
    assert.ok(await run("$('.mp-list').scrollHeight > $('.mp-list').clientHeight"));
    assert.equal(await run("!!all('.mp-option')[1].querySelector('.mp-open-effort')"), false);
    assert.equal(await run("all('.mp-option')[1].querySelector('.mp-current-effort').textContent"), '高');
    await press('ArrowRight');
    await until("$('.mp-submenu')?.dataset.side === 'left'");
    assert.equal(await run("$('.mp-effort-option[aria-selected=true]').dataset.value"), 'high');
    // Match the image picker. Selecting or hovering never changes the type weight.
    assert.deepEqual(await run("[...new Set(all('.mp-option, .mp-effort-option').map(item => getComputedStyle(item).fontWeight))]"), ['500']);
    await snap(light ? 'models-home-light' : 'models-home');
    await press('ArrowLeft');
    await until("!$('.mp-submenu') && $('.mp-popover')");

    const searchY = await run("$('.mp-search').getBoundingClientRect().y");
    await run("all('.mp-provider')[1].click()");
    await until("all('.mp-option').length === 13");
    assert.equal(await run("$('.mp-search').getBoundingClientRect().y"), searchY);
    assert.equal(await run("!!$('.mp-option').querySelector('.mp-open-effort')"), false);
    if (light) {
      await until("all('.mp-option img').length === 13 && all('.mp-option img').every(img => img.naturalWidth > 0)");
      await run("all('.mp-option')[2].querySelector('.mp-open-effort').click()");
      await until("all('.mp-effort-option').length === 4");
      await snap('models-icons-light');
      await checkPointer();
      assert.deepEqual(errors, []);
      return;
    }
    await press('Enter');
    await until("$('.mp-trigger').value.endsWith('/qwen-plus') && !$('.mp-popover')");
    assert.equal(await run("!!$('.mp-current-effort')"), false);
    await run("failNextRefresh(); $('.mp-trigger').click()");
    await until("$('.mp-refresh') && all('.mp-option').length === 13");
    await run("$('.mp-reload').click()");
    await until("!$('.mp-refresh') && document.activeElement === $('.mp-search input')");
    await page.insertText('no-such-model');
    await until("$('.mp-status') && !$('.mp-option')");
    await press('Escape');
    await until("!$('.mp-popover') && document.activeElement === $('.mp-trigger')");
    await run("$('.mp-trigger').click()");
    await until("all('.mp-option').length === 13");
    await run("all('.mp-option')[1].querySelector('.mp-open-effort').click()");
    await until("$('.mp-effort-option[data-value=max]')");
    await run("$('.mp-effort-option[data-value=max]').click()");
    await until("$('.mp-trigger').value.endsWith('/deepseek/x') && $('.mp-current-effort')?.dataset.value === 'max'");
    assert.deepEqual(await run('modelActions()'), []);

    await run("$('.thread').click()");
    await until("$('.mp-trigger')?.value === 'openai/gpt-test' && !$('.home')");
    // Switching chats schedules a composer focus on the next animation frame;
    // let it run before opening a picker that manages its own focus.
    await wait(80);
    await run("$('.mp-trigger').click()");
    await until("document.activeElement === $('.mp-search input')");
    await run("all('.mp-provider')[1].click()");
    await until("all('.mp-option').length === 13 && all('.mp-option img').every(img => img.naturalWidth > 0)");
    assert.deepEqual(await run("all('.mp-option .model-icon').slice(0,10).map(icon => icon.dataset.brand)"),
      ['qwen', 'deepseek', 'claude', 'gemini', 'glm', 'grok', 'kimi', 'meta', 'minimax', 'mistral']);
    move(await center('.mp-option', 1));
    await until("all('.mp-effort-option').length === 2");
    await snap('models-chat');
    await press('Escape');
    await until("!$('.mp-submenu') && $('.mp-popover')");
    await run("all('.mp-provider')[0].click()");
    await page.insertText('deepseek');
    await until("all('.mp-option').length === 1");
    await run("$('.mp-open-effort').click()");
    await until("all('.mp-effort-option').length === 2");
    assert.deepEqual(await run("all('.mp-effort-option').map(el => el.dataset.value)"), ['high', 'max']);
    await run("$('.mp-effort-option[data-value=max]').click()");
    const selected = 'qwen-token-plan-individual-cn/deepseek/x';
    // Switch chats in between the two RPCs. The second command belongs to the first chat.
    await until("$('.mp-trigger:disabled[aria-busy=true]') && !$('.composer textarea').disabled");
    await run(`$('.side-nav-row[data-page="newChat"]').click()`);
    await until("$('.home .mp-trigger:not(:disabled)')");
    await run('finishSwitch()');
    await until('modelActions().length === 2');
    await run("$('.thread').click()");
    await until("!$('.home') && $('.mp-trigger:not(:disabled)')");
    await until("$('.mp-trigger').value.endsWith('/deepseek/x') && $('.mp-current-effort')?.dataset.value === 'max'");
    assert.deepEqual(await run('modelActions()'), [['chat', selected], ['chat', 'max']]);

    // Switching the current model's reasoning level must not restart that model.
    win.setContentSize(1780, 820);
    await until("innerWidth > 1700 && !!$('.mp-trigger')");
    await wait(200);
    await run("$('.mp-trigger').click()");
    await until("document.activeElement === $('.mp-search input')");
    await press('ArrowRight');
    await until("$('.mp-submenu')?.dataset.side === 'right'");
    assert.equal(await run("$('.mp-effort-option[aria-selected=true]').dataset.value"), 'max');
    await press('ArrowDown');
    await press('Enter');
    await until("$('.mp-trigger .mp-current-effort')?.dataset.value === 'high'");
    assert.deepEqual(await run('modelActions()'), [['chat', selected], ['chat', 'max'], ['chat', 'high']]);

    win.setContentSize(510, 560);
    await until("innerWidth < 520 && !!$('.mp-trigger')");
    await wait(200);
    await run("$('.mp-trigger').click()");
    await until("document.activeElement === $('.mp-search input')");
    await press('ArrowRight');
    await until("$('.mp-submenu')?.dataset.side === 'inside'");
    await snap('models-small');
    const bounds = await run("$('.mp-submenu').getBoundingClientRect().toJSON()");
    assert.ok(bounds.left >= 0 && bounds.right <= await run('innerWidth') && bounds.top >= 0 && bounds.bottom <= await run('innerHeight'), JSON.stringify(bounds));
    await run("$('.mp-back').click()");
    await until("!$('.mp-submenu') && $('.mp-popover')");
    await press('Escape');
    win.setContentSize(750, 500);
    await until("innerWidth > 720 && innerWidth < 770");
    await wait(180);

    // A modal task editor lives in the top layer. Its model list must remain interactive.
    if (await run("!!$('.side-nav-row[data-page=board]')")) {
      await run("$('.side-nav-row[data-page=board]').click()");
    } else {
      await run("$('.side-nav-row[data-page=more]').click()");
      await until("!!$('.sidebar-menu [data-action=board]')");
      await run("$('.sidebar-menu [data-action=board]').click()");
    }
    await until("$('.task-new:not(:disabled)')");
    await run("$('.task-new').click()");
    await until("$('.task-dialog[open] .task-model-options summary')");
    await run("$('.task-model-options summary').click()");
    await until("$('[name=model]')?.value === '' && $('[name=thinking]')?.disabled");
    await run("$('[name=model]').scrollIntoView({block:'center'}); $('[name=model]').click()");
    await until("all('.task-dialog .mp-option').length === 41");
    assert.ok(await run("(() => { const el = $('.mp-option'); const r = el.getBoundingClientRect(); return el.contains(document.elementFromPoint(r.left+10, r.top+10)); })()"));
    await snap('models-task');
    await press('Enter');
    await until("$('[name=model]').value === 'openai/gpt-test' && !$('[name=thinking]').disabled");
    await run("$('[name=thinking]').click()");
    await until("$('.ui-select-option[data-value=low]')");
    await run("$('.ui-select-option[data-value=low]').click()");
    await until("$('[name=thinking]').value === 'low'");
    await run("$('[name=model]').click()");
    await until("document.activeElement === $('.mp-search input')");
    await press('ArrowRight');
    await until("all('.mp-option').length === 13");
    await press('Enter');
    await until("$('[name=model]').value.endsWith('/qwen-plus') && $('[name=thinking]').value === ''");
    await run("$('[name=model]').click()");
    await until("$('.mp-default')");
    await run("$('.mp-default').click()");
    await until("$('[name=model]').value === '' && $('[name=thinking]').disabled");
    assert.deepEqual(errors, []);
  } finally {
    win.destroy();
  }
}
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  await verify(false);
  await verify(true);
  console.log('Model picker UI passed');
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
