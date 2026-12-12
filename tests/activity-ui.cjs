// Exercise the production renderer with deterministic usage and no live agent.
const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const { mkdirSync, mkdtempSync, writeFileSync } = require('node:fs');
const { resolve, join } = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');

const out = resolve(process.env.SAFINA_TEST_ACTIVITY_OUT || '.test-build/ui');
mkdirSync(out, { recursive: true });
app.setPath('userData', mkdtempSync(join(out, 'activity-')));
app.disableHardwareAcceleration();
// The second theme gets a fresh in-memory session after the first window closes.
app.on('window-all-closed', () => {});

function helpers() {
  window.$ = selector => document.querySelector(selector);
  window.all = selector => [...document.querySelectorAll(selector)];
  window.center = selector => {
    const box = $(selector).getBoundingClientRect();
    return { x: Math.round(box.left + box.width / 2), y: Math.round(box.top + box.height / 2) };
  };
  window.reachable = selector => {
    const node = $(selector);
    if (!node) return false;
    const box = node.getBoundingClientRect();
    const { x, y } = center(selector);
    return box.width > 0 && box.height > 0 && box.left >= 0 && box.top >= 0
      && box.right <= innerWidth + 1 && box.bottom <= innerHeight + 1
      && node.contains(document.elementFromPoint(x, y));
  };
  window.checkPoint = selector => {
    const chart = $('.activity-chart').getBoundingClientRect();
    const readout = $('.activity-number');
    const box = readout.getBoundingClientRect();
    const value = readout.querySelector('strong').getBoundingClientRect();
    const active = $(selector);
    const css = getComputedStyle(active);
    const header = getComputedStyle(readout);
    return {
      unique: all('.activity-chart [data-active]').length === 1 && active.hasAttribute('data-active'),
      outline: css.outlineStyle, border: css.borderTopStyle, shadow: css.boxShadow, filter: css.filter,
      clear: getComputedStyle($('.activity-chart')).outlineStyle === 'none'
        && !$('.activity-tooltip, .activity-chart [title], .activity-number[title]')
        && header.boxShadow === 'none' && header.backgroundColor === 'rgba(0, 0, 0, 0)',
      inline: box.bottom <= chart.top && box.left >= chart.left - 1 && box.right <= chart.right + 1
        && value.right <= box.right + 1,
    };
  };
  // Observe synthesized non-silent buffers before the muted WebContents sink.
  window.sounds = 0;
  const start = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (...args) {
    if (this.buffer?.getChannelData(0).some(value => Math.abs(value) > .001)) window.sounds++;
    return start.apply(this, args);
  };
}

async function verify(dark) {
  const win = new BrowserWindow({
    frame: false, width: 1380, height: 900, useContentSize: true, show: false,
    webPreferences: {
      partition: 'activity-' + dark, offscreen: true, backgroundThrottling: false,
      preload: join(__dirname, 'activity-preload.cjs'), additionalArguments: dark ? ['--dark-test'] : [],
    },
  });
  const errors = [];
  const page = win.webContents;
  page.setAudioMuted(true);
  page.on('console-message', (_, level, message) => { if (level >= 3) errors.push(message); });
  const run = source => page.executeJavaScript(source);
  const until = async condition => {
    for (let attempt = 0; attempt < 120; attempt++) {
      if (await run('Boolean(' + condition + ')')) return;
      await wait(40);
    }
    throw Error(condition + '\n' + await run('document.body.innerText.slice(-550)') + '\n' + errors.join('\n'));
  };
  const click = selector => run(`$(${JSON.stringify(selector)}).click()`);
  const key = keyCode => {
    page.sendInputEvent({ type: 'keyDown', keyCode });
    page.sendInputEvent({ type: 'keyUp', keyCode });
  };
  const snap = async name => {
    await wait(240);
    page.invalidate();
    await wait(100);
    writeFileSync(join(out, 'activity-' + name + '.png'), (await page.capturePage()).toPNG());
  };
  const checkLayout = async () => {
    const hidden = await run(`['.activity-source', '.activity-year', '.activity-chart', '.activity-modes', '.activity-play',
      '.home textarea', '.home-scope', '.home .send-btn'].filter(selector => !reachable(selector))`);
    assert.deepEqual(hidden, [], 'Activity and composer controls should remain reachable');
    const overflow = await run(`['.home','.home-dock','.activity-chart','.activity-number'].map(selector => {
      const { scrollWidth, clientWidth } = $(selector);
      return { selector, scrollWidth, clientWidth };
    }).filter(box => box.scrollWidth > box.clientWidth + 1)`);
    assert.deepEqual(overflow, []);
  };
  const ready = (source, mode, tokens) => until(`!!$('.token-activity[data-state=ready][data-source=${source}][data-mode=${mode}] .activity-number[data-tokens="${tokens}"]')`);
  const inspect = async (selector, value) => {
    await until(`$('.activity-number[data-inspecting] strong')?.textContent === '${value.toLocaleString('zh-CN')}' && $(${JSON.stringify(selector)})?.hasAttribute('data-active')`);
    assert.deepEqual(await run(`checkPoint(${JSON.stringify(selector)})`),
      { unique: true, outline: 'none', border: 'none', shadow: 'none', filter: 'none', clear: true, inline: true }, selector);
  };
  const select = async (kind, value, screenshot) => {
    await click('.activity-' + kind);
    const choice = `.ui-select-option[data-value="${value}"]`;
    await until(`reachable('${choice}')`);
    if (screenshot) await snap(screenshot);
    await click(choice);
    await until("!$('.ui-select-pop')");
  };
  const game = async () => {
    const open = "!!$('dialog.bubble-wrap[open]')";
    const index = n => `.bubble-cell[data-index="${n}"]`;
    await run("$('.activity-chart').focus(); $('.activity-chart').click()");
    await until(open + " && reachable('.bubble-cell')");
    const total = await run("all('.bubble-surface button.bubble-cell').length");
    assert.ok(total > 8);
    assert.equal(await run("Number($('.bubble-count').dataset.total)"), total);
    const count = n => until(`$('.bubble-count')?.dataset.count === '${n}' && all('.bubble-cell[data-popped=true]').length === ${n}`);
    await count(0);
    const start = await run(`center('${index(0)}')`);
    const end = await run(`center('${index(3)}')`);
    page.sendInputEvent({ type: 'mouseDown', button: 'left', ...start, clickCount: 1 });
    await count(1);
    assert.equal(await run("window.sounds"), 1);
    // A single long move must also hit the bubbles between the two samples.
    page.sendInputEvent({ type: 'mouseMove', modifiers: ['leftButtonDown'], ...end });
    await count(4);
    page.sendInputEvent({ type: 'mouseUp', button: 'left', ...end, clickCount: 1 });
    await click(index(0));
    await count(4);
    await click('.bubble-mute');
    await until("$('.bubble-mute').getAttribute('aria-pressed') === 'true'");
    const sounds = await run('window.sounds');
    await run(`$('${index(4)}').focus()`);
    key('Enter');
    await count(5);
    assert.ok(await run(`$('${index(4)}').dataset.popped === 'true'`));
    assert.equal(await run('window.sounds'), sounds);
    await click('.bubble-reset');
    await count(0);
    await until("document.activeElement === $('.bubble-cell')");
    // A few popped bubbles show the depth of the two states side by side.
    await run("for (const n of [2, 10, 12, 13, 19, 21, 26, 33, 42, 49]) all('.bubble-cell')[n]?.click()");
    await click('.bubble-mute');
    await until("$('.bubble-mute').getAttribute('aria-pressed') === 'false'");
    await snap(dark ? 'game-dark' : 'game');
    await click('.bubble-mute');
    await run("all('.bubble-cell[data-popped=false]').forEach(cell => cell.click())");
    await count(total);
    await click('.bubble-reset');
    await count(0);
    key('Escape');
    await until("!$('dialog.bubble-wrap[open]')");
    await click('.activity-play');
    await until(open + " && reachable('.bubble-close')");
    await click('.bubble-close');
    await until("!$('dialog.bubble-wrap[open]')");
  };

  try {
    await win.loadFile(resolve(process.env.SAFINA_TEST_RENDERER || 'dist/renderer', 'index.html'));
    // A hidden window can update activeElement without dispatching focus and
    // blur. Emulate actual focus without taking focus from the user's apps.
    page.debugger.attach('1.3');
    await page.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true });
    await run('(' + helpers.toString() + ')()');
    const { days } = await run("pi.tokenActivity('pi')");
    const today = days.at(-1);
    const year = Number(today.date.slice(0, 4));
    const monday = new Date(today.date + 'T12:00:00');
    monday.setDate(monday.getDate() - (monday.getDay() + 6) % 7);
    const sum = rows => rows.reduce((tokens, day) => tokens + day.tokens, 0);
    const week = sum(days.filter(day => new Date(day.date + 'T12:00:00') >= monday));
    const dayCell = day => `.activity-day[data-date="${day.date}"][data-tokens="${day.tokens}"]`;
    await ready('pi', 'daily', today.tokens);
    await until(`document.documentElement.dataset.theme === '${dark ? 'dark' : 'light'}' && $('.home .mp-trigger')?.value && $('${dayCell(today)}')`);
    await checkLayout();
    assert.equal(await run("all('.activity-day').length"), new Date(year, 1, 29).getDate() === 29 ? 366 : 365);
    assert.ok(await run(`all('.activity-day').every(cell => cell.dataset.date <= '${today.date}' || cell.dataset.tokens === '0')`));
    await snap(dark ? 'dark' : 'light');
    await game();
    const hoverDay = async screenshot => {
      const bounds = () => run("$('.activity-chart').getBoundingClientRect().toJSON()");
      const before = await bounds();
      const point = await run(`center('${dayCell(today)}')`);
      page.sendInputEvent({ type: 'mouseMove', ...point });
      await inspect(dayCell(today), today.tokens);
      assert.ok(await run("!$('.activity-marker')"));
      assert.deepEqual(await bounds(), before, 'Hover should not shift the chart');
      await snap(screenshot);
      page.sendInputEvent({ type: 'mouseMove', x: 1, y: 1 });
      await until("!$('.activity-number[data-inspecting]') && !$('.activity-chart [data-active]')");
      await ready('pi', 'daily', today.tokens);
      assert.deepEqual(await bounds(), before);
    };
    await hoverDay(dark ? 'hover-dark' : 'hover');
    await run("$('.activity-chart').focus()");
    key('Right');
    await inspect(dayCell(today), today.tokens);
    key('Home');
    const firstDay = `.activity-day[data-date="${year}-01-01"]`;
    await inspect(firstDay, Number(await run(`$('${firstDay}').dataset.tokens`)));
    key('End');
    await inspect(dayCell(today), today.tokens);
    key('Escape');
    await until("!$('.activity-number[data-inspecting]') && !$('.activity-chart [data-active]') && document.activeElement === $('.activity-chart')");
    if (!dark) {
      await click('.activity-modes button[data-mode=weekly]');
      await ready('pi', 'weekly', week);
      await until(`!!$('.activity-week[data-tokens="${week}"]')`);
      await snap('weekly');
      await run("$('.activity-chart').focus()");
      key('End');
      await inspect(`.activity-week[data-active][data-tokens="${week}"]`, week);
      await snap('weekly-hover');
      await click('.activity-modes button[data-mode=total]');
      await ready('pi', 'total', sum(days));
      await until("!!$('.activity-total svg')");
      await snap('total');
      await run("$('.activity-chart').focus()");
      key('End');
      await inspect('.activity-marker', sum(days));
      await snap('total-hover');
      await run("$('.activity-play').focus()");
      await until("!$('.activity-number[data-inspecting]') && !$('.activity-marker')");
      await click('.activity-modes button[data-mode=daily]');
      await ready('pi', 'daily', today.tokens);
      await select('source', 'codex', 'source');
      const codex = await run("pi.tokenActivity('codex')");
      assert.notEqual(codex.days.at(-1).tokens, today.tokens);
      await ready('codex', 'daily', codex.days.at(-1).tokens);
      await select('year', year - 1);
      await ready('codex', 'daily', sum(codex.days.filter(day => Number(day.date.slice(0, 4)) === year - 1)));
      await until(`!!$('${dayCell(codex.days[0])}') && !$('${dayCell(codex.days.at(-1))}')`);
      // Fractional pointer positions in a grid gap must pick the nearer cell.
      const jan8 = `.activity-day[data-date="${year - 1}-01-08"]`;
      await run(`{
        const next = $('${jan8}').getBoundingClientRect();
        const prev = $('.activity-day').getBoundingClientRect();
        $('.activity-chart').dispatchEvent(new PointerEvent('pointermove', { bubbles: true,
          clientX: next.left - (next.left - prev.right) / 3, clientY: next.top + next.height / 2 }));
      }`);
      await inspect(jan8, 0);
      await select('year', year);
      await until(`!!$('${dayCell(codex.days.at(-1))}')`);
      await select('source', 'pi');
      await ready('pi', 'daily', today.tokens);
      win.setContentSize(880, 580);
      await until('Math.abs(innerWidth - 880) <= 2 && Math.abs(innerHeight - 580) <= 2');
      await snap('narrow');
      await checkLayout();
      await hoverDay('hover-narrow');
      // Keep the longest agent name and the full date range clear of the mode buttons.
      await select('source', 'claude');
      await click('.activity-modes button[data-mode=weekly]');
      const claude = await run("pi.tokenActivity('claude')");
      const claudeWeek = sum(claude.days.filter(day => new Date(day.date + 'T12:00:00') >= monday));
      await ready('claude', 'weekly', claudeWeek);
      await run("$('.activity-chart').focus()");
      key('End');
      await inspect('.activity-week[data-active]', claudeWeek);
      await checkLayout();
      await click('.activity-play');
      await until("reachable('.bubble-cell:last-child') && reachable('.bubble-reset') && reachable('.bubble-close')");
      assert.ok(await run("!reachable('.home textarea')"));
      key('Escape');
      await until("!$('dialog.bubble-wrap[open]') && reachable('.home textarea')");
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
  console.log('Token activity and bubble wrap passed in light and dark mode.');
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
