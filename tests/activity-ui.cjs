// Exercise the production renderer with deterministic pi usage and no live agent.
const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const { mkdirSync, writeFileSync } = require('node:fs');
const { join, resolve } = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');

const out = resolve('.test-build/ui');
mkdirSync(out, { recursive: true });
app.setPath('userData', join(out, 'activity-profile'));
app.disableHardwareAcceleration();
app.on('window-all-closed', () => {});

function helpers() {
  window.$ = selector => document.querySelector(selector);
  window.all = selector => [...document.querySelectorAll(selector)];
  window.rect = selector => $(selector).getBoundingClientRect();
  window.reachable = selector => {
    const node = $(selector);
    if (!node) return false;
    const box = node.getBoundingClientRect();
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    const hit = document.elementFromPoint(x, y);
    return box.width > 0 && box.height > 0 && box.left >= -1 && box.top >= -1 &&
      box.right <= innerWidth + 1 && box.bottom <= innerHeight + 1 && (node === hit || node.contains(hit));
  };
  window.center = selector => {
    const box = $(selector).getBoundingClientRect();
    return { x: Math.round(box.left + box.width / 2), y: Math.round(box.top + box.height / 2) };
  };
}

const localKey = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${
  String(date.getDate()).padStart(2, '0')}`;
const formatTokens = count => {
  if (!Number.isFinite(count) || count <= 0) return '0';
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(count >= 10_000_000 ? 1 : 2)}M`;
  if (count >= 1_000) return `${(count / 1_000).toFixed(count >= 100_000 ? 0 : 1)}k`;
  return String(Math.round(count));
};
const WINDOW_WEEKS = 53;
const windowDate = (today, index) => {
  const [year, month, day] = today.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day) +
    (index - (WINDOW_WEEKS * 7 - 1)) * 86400000).toISOString().slice(0, 10);
};
const labelFor = date => {
  const [year, month, day] = date.split('-').map(Number);
  return new Intl.DateTimeFormat('zh-CN', { month: 'short', day: 'numeric' })
    .format(new Date(year, month - 1, day, 12));
};

async function verify({ dark, width, height, suffix, screen }) {
  const win = new BrowserWindow({
    show: false, frame: false, width, height, useContentSize: true,
    webPreferences: {
      partition: 'activity-' + suffix,
      preload: join(__dirname, 'activity-preload.cjs'),
      offscreen: true,
      backgroundThrottling: false,
      additionalArguments: dark ? ['--dark-test'] : [],
    },
  });
  const page = win.webContents;
  const errors = [];
  page.on('console-message', event => { if (event.level === 'error') errors.push(event.message); });
  const run = source => page.executeJavaScript(source).catch(error => {
    throw Error(source + '\n' + error.message + '\n' + errors.join('\n'));
  });
  const until = async condition => {
    for (let n = 0; n < 150; n++) {
      if (await run('Boolean(' + condition + ')')) return;
      await wait(30);
    }
    throw Error(condition + '\n' + await run('document.body.innerText') + '\n' + errors.join('\n'));
  };
  const snap = async name => {
    await wait(240);
    page.invalidate();
    await wait(100);
    writeFileSync(join(out, name + '.png'), (await page.capturePage()).toPNG());
  };
  const key = keyCode => {
    page.sendInputEvent({ type: 'keyDown', keyCode });
    page.sendInputEvent({ type: 'keyUp', keyCode });
  };

  const checkLayout = async () => {
    const layout = await run(`(() => {
      const box = selector => $(selector).getBoundingClientRect();
      const home = box('.home');
      const center = box('.home-center');
      const overview = box('.home-overview');
      const avatar = box('.home-avatar');
      const activity = box('.token-activity');
      const chart = box('.token-heat');
      const months = box('.token-months');
      const dock = box('.home-dock');
      const cells = all('.token-heat-cell[data-date]');
      const sample = cells[Math.floor(cells.length / 2)].getBoundingClientRect();
      const unreachable = ['.home textarea', '.home-scope', '.token-heat', '.home .send-btn']
        .filter(selector => !reachable(selector));
      const overflow = ['.home', '.home-center', '.home-overview', '.token-activity', '.token-heat']
        .filter(selector => { const node = $(selector); return node.scrollWidth > node.clientWidth + 1; });
      return {
        unreachable, overflow,
        centered: Math.abs((activity.left + activity.right - home.left - home.right) / 2),
        matchDock: Math.abs(activity.left - dock.left) + Math.abs(activity.right - dock.right),
        gridCentered: Math.abs((chart.left + chart.right - activity.left - activity.right) / 2),
        gridInside: chart.left >= activity.left - 1 && chart.right <= activity.right + 1,
        stacked: avatar.bottom <= activity.top && activity.bottom <= dock.top,
        inside: activity.left >= home.left - 1 && activity.right <= home.right + 1 &&
          activity.top >= box('.titlebar').bottom - 1 && activity.bottom <= dock.top + 1,
        overviewInside: overview.top >= center.top - 1 && overview.bottom <= center.bottom + 1,
        square: Math.abs(sample.width - sample.height) / sample.width,
        visible: activity.width > 100 && activity.height > 30 && chart.height > 30,
        monthsBelow: months.top >= chart.bottom,
        gap: activity.top - avatar.bottom,
        size: [innerWidth, innerHeight],
      };
    })()`);
    assert.deepEqual(layout.unreachable, [], JSON.stringify(layout));
    assert.deepEqual(layout.overflow, [], JSON.stringify(layout));
    assert.ok(layout.centered <= 2 && layout.matchDock <= 2, JSON.stringify(layout));
    assert.ok(layout.gridCentered <= 1.5 && layout.gridInside, JSON.stringify(layout));
    assert.ok(layout.stacked && layout.inside && layout.overviewInside && layout.visible && layout.monthsBelow,
      JSON.stringify(layout));
    assert.ok(layout.square <= 0.08 && layout.gap >= 10 && layout.gap <= 70, JSON.stringify(layout));
  };

  try {
    await win.loadFile(resolve(process.env.SAFINA_TEST_RENDERER || 'dist/renderer', 'index.html'));
    page.debugger.attach('1.3');
    await page.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true });
    await run('(' + helpers.toString() + ')()');
    const days = await run("pi.tokenActivity().then(result => result.days)");
    const today = localKey(new Date());
    const todayDay = days.find(day => day.date === today) ?? { date: today, tokens: 0 };
    const startDay = windowDate(today, 0);
    const expectedMonths = [];
    for (let index = 0; index < WINDOW_WEEKS * 7; index++) {
      const date = windowDate(today, index);
      if (!date.endsWith('-01')) continue;
      const [monthYear, month] = date.split('-').map(Number);
      expectedMonths.push(new Intl.DateTimeFormat('zh-CN', { month: 'short' })
        .format(new Date(monthYear, month - 1, 1)));
    }
    const dayCell = date => `.token-heat-cell[data-date="${date}"]`;
    await until(`document.documentElement.dataset.theme === '${dark ? 'dark' : 'light'}' &&
      $('.token-activity[data-state=ready]') && $('${dayCell(today)}') &&
      $('.home .mp-trigger')?.value && $('.home textarea')`);
    await until(`(() => {
      const cell = $('.token-heat-cell')?.getBoundingClientRect();
      const dpr = devicePixelRatio || 1;
      if (!cell) return false;
      const off = value => Math.abs(value * dpr - Math.round(value * dpr));
      return off(cell.width) < 0.02 && off(cell.height) < 0.02 &&
        off(cell.left) < 0.02 && off(cell.top) < 0.02;
    })()`);

    // Only the month labels may be visible in the token display.
    const copy = await run(`(() => {
      const node = $('.token-activity');
      return {
        text: node.innerText.replace(/\\s+/g, ''),
        months: all('.token-month').map(month => month.textContent).join('').replace(/\\s+/g, ''),
        children: [...node.children].map(child => child.className),
        controls: node.querySelectorAll('button, select, input, [role=button], [role=slider]').length,
        readout: Boolean($('.token-readout')),
        label: node.getAttribute('aria-label'),
      };
    })()`);
    assert.equal(copy.text, copy.months, 'The token display must not add explanatory copy');
    assert.equal(copy.months, expectedMonths.join(''));
    assert.deepEqual(copy.children, ['token-heat', 'token-months']);
    assert.equal(copy.controls, 0);
    assert.equal(copy.readout, false);
    assert.equal(copy.label, 'Token 活动');

    const cells = await run(`(() => {
      const list = all('.token-heat-cell[data-date]');
      const allCells = all('.token-heat-cell');
      const expected = new Map(${JSON.stringify(days)}.map(day => [day.date, String(day.tokens)]));
      const rect = $('.token-heat').getBoundingClientRect();
      const first = list[0].getBoundingClientRect();
      const last = list[list.length - 1].getBoundingClientRect();
      const boxes = list.map(cell => cell.getBoundingClientRect());
      const dpr = devicePixelRatio || 1;
      return {
        dates: list.length,
        padding: all('.token-heat-cell.is-pad').length,
        mismatches: list.filter(cell => cell.dataset.tokens !== (expected.get(cell.dataset.date) ?? '0')).length,
        future: list.filter(cell => cell.dataset.date > '${today}').length,
        first: list[0].dataset.date,
        last: list[list.length - 1].dataset.date,
        filled: allCells.every(cell => getComputedStyle(cell).backgroundColor !== 'rgba(0, 0, 0, 0)'),
        corners: Math.abs(first.left - rect.left) <= 1 && Math.abs(first.top - rect.top) <= 1 &&
          Math.abs(last.right - rect.right) <= 1 && Math.abs(last.bottom - rect.bottom) <= 1,
        dpr,
        sameSize: boxes.every(box => Math.abs(box.width - first.width) < 0.01 &&
          Math.abs(box.height - first.height) < 0.01),
        snapped: [first.left, first.top, first.width, first.height]
          .every(value => Math.abs(value * dpr - Math.round(value * dpr)) < 0.02),
        today: $( ${JSON.stringify(dayCell(today))} )?.dataset.tokens,
        levels: [...new Set(list.map(cell => cell.dataset.level))].sort(),
      };
    })()`);
    assert.equal(cells.dates, WINDOW_WEEKS * 7);
    assert.equal(cells.padding, 0);
    assert.equal(cells.mismatches, 0);
    assert.equal(cells.future, 0);
    assert.equal(cells.first, startDay);
    assert.equal(cells.last, today);
    assert.ok(cells.filled && cells.corners && cells.sameSize && cells.snapped, JSON.stringify(cells));
    assert.equal(cells.today, String(todayDay.tokens));
    assert.ok(cells.levels.includes('0') && cells.levels.includes('5'));
    assert.ok(cells.levels.filter(level => level !== '0').length >= 4);

    const palette = await run(`(() => {
      const levels = ['0', '1', '2', '3', '4', '5'];
      return Object.fromEntries(levels.map(level => [level, getComputedStyle(
        $('.token-heat-cell[data-date][data-level="' + level + '"]') ||
        $('.token-heat-cell[data-level="' + level + '"]')
      ).backgroundColor]));
    })()`);
    assert.equal(new Set([palette['0'], palette['1'], palette['2'], palette['3'], palette['4'], palette['5']]).size, 6);
    await checkLayout();
    await snap('activity-' + screen);

    // Hover today: exactly one highlighted cell and an inline readout above the chart.
    const chartBefore = await run("rect('.token-heat').toJSON()");
    const point = await run(`center('${dayCell(today)}')`);
    page.sendInputEvent({ type: 'mouseMove', ...point });
    await until(`$('.token-readout strong')?.textContent === ${JSON.stringify(formatTokens(todayDay.tokens))} &&
      $('${dayCell(today)}[data-active]')`);
    const hover = await run(`(() => {
      const readout = $('.token-readout');
      const chart = rect('.token-heat');
      const box = readout.getBoundingClientRect();
      const style = getComputedStyle(readout);
      return {
        date: readout.querySelector('span').textContent,
        value: readout.querySelector('strong').textContent,
        above: box.bottom <= chart.top + 1,
        visible: box.width > 0 && box.height > 0 && box.left >= 0 && box.right <= innerWidth + 1,
        active: all('.token-heat [data-active]').length === 1 &&
          $('.token-heat [data-active]').dataset.date === '${today}',
        background: style.backgroundColor,
        color: style.color,
        shadow: style.boxShadow,
      };
    })()`);
    assert.equal(hover.date, labelFor(today));
    assert.equal(hover.value, formatTokens(todayDay.tokens));
    assert.ok(hover.above && hover.visible && hover.active && hover.background !== 'rgba(0, 0, 0, 0)');
    assert.deepEqual(await run("rect('.token-heat').toJSON()"), chartBefore, 'Hover must not shift the chart');
    await snap('activity-hover-' + screen);

    // A quiet day still has an inspectable zero value.
    const quiet = await run(`(() => {
      const cell = all('.token-heat-cell[data-date]').find(node => node.dataset.tokens === '0');
      if (!cell) return null;
      const box = cell.getBoundingClientRect();
      return { date: cell.dataset.date, x: Math.round(box.left + box.width / 2),
        y: Math.round(box.top + box.height / 2) };
    })()`);
    assert.ok(quiet, 'The fixture should include an empty day');
    page.sendInputEvent({ type: 'mouseMove', x: quiet.x, y: quiet.y });
    await until(`$('.token-readout strong')?.textContent === '0' && $('${dayCell(quiet.date)}[data-active]')`);
    page.sendInputEvent({ type: 'mouseMove', x: 1, y: 1 });
    await until("!$('.token-readout') && !$('.token-heat [data-active]')");

    // Keyboard exploration reaches the same dates without adding controls.
    await run("$('.token-heat').focus()");
    await until("document.activeElement === $('.token-heat')");
    key('Home');
    const firstDay = startDay;
    const firstTokens = days.find(day => day.date === firstDay)?.tokens ?? 0;
    await until(`$('.token-readout strong')?.textContent === ${JSON.stringify(formatTokens(firstTokens))} &&
      $('${dayCell(firstDay)}[data-active]')`);
    key('End');
    await until(`$('${dayCell(today)}[data-active]')`);
    const lastIndex = WINDOW_WEEKS * 7 - 1;
    const weekIndex = Math.max(0, lastIndex - 7);
    const weekDay = windowDate(today, weekIndex);
    const weekTokens = days.find(day => day.date === weekDay)?.tokens ?? 0;
    key('Left');
    await until(`$('${dayCell(weekDay)}[data-active]') &&
      $('.token-readout strong')?.textContent === ${JSON.stringify(formatTokens(weekTokens))}`);
    const prevIndex = Math.max(0, weekIndex - 1);
    const prevDay = windowDate(today, prevIndex);
    key('Up');
    await until(`$('${dayCell(prevDay)}[data-active]')`);
    key('Escape');
    await until("!$('.token-readout') && !$('.token-heat [data-active]')");

    if (screen === 'light') {
      win.setContentSize(880, 580);
      await until('Math.abs(innerWidth - 880) <= 3 && Math.abs(innerHeight - 580) <= 3');
      await until(`(() => {
        const activity = $('.token-activity').getBoundingClientRect();
        const chart = $('.token-heat').getBoundingClientRect();
        return chart.left >= activity.left - 1 && chart.right <= activity.right + 1;
      })()`);
      await checkLayout();
      await snap('activity-narrow');
      key('End');
      await until(`$('${dayCell(today)}[data-active]')`);
      await snap('activity-narrow-hover');
      key('Escape');
    }
    assert.deepEqual(errors, []);
    return palette['0'];
  } finally {
    if (page.debugger.isAttached()) page.debugger.detach();
    win.destroy();
  }
}

app.whenReady().then(async () => {
  const lightIdle = await verify({ dark: false, width: 1440, height: 900, suffix: 'light', screen: 'light' });
  const darkIdle = await verify({ dark: true, width: 1440, height: 900, suffix: 'dark', screen: 'dark' });
  assert.notEqual(lightIdle, darkIdle, 'Idle cells must adapt to the light and dark themes');
  console.log('Home token heatmap passed in light, dark and narrow layouts.');
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
