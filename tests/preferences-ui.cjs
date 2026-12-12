// Exercise the real settings renderer with the chat fixture in an isolated Electron partition.
const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const { mkdirSync, writeFileSync } = require('node:fs');
const { join, resolve } = require('node:path');

const output = resolve('.test-build', 'ui');
const renderer = resolve(process.env.SAFINA_TEST_RENDERER || 'dist/renderer', 'index.html');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(output, { recursive: true });
app.disableHardwareAcceleration();
app.setPath('userData', join(output, 'preferences-profile'));

async function verify() {
  const window = new BrowserWindow({
    show: false, width: 1320, height: 860, useContentSize: true, frame: false,
    webPreferences: {
      partition: 'preferences', preload: join(__dirname, 'ui-preload.cjs'),
      additionalArguments: ['--dark-test', '--settings-fixture'], offscreen: true, backgroundThrottling: false,
    },
  });
  const page = window.webContents;
  const errors = [];
  page.on('console-message', (_, level, message) => { if (level >= 3) errors.push(message); });
  const run = (source) => page.executeJavaScript(source);
  const until = async (condition) => {
    for (let i = 0; i < 120; i++) {
      if (await run(condition)) return;
      await wait(30);
    }
    throw Error(condition + '\n' + await run(`JSON.stringify({
      theme: document.documentElement.dataset.theme,
      appearance: localStorage.getItem('pi-studio:appearance'),
      focus: document.activeElement.tagName,
      hex: $('.st-hex input[type=text]')?.value,
      width: innerWidth, height: innerHeight,
    })`) + '\n' + await run('document.body.innerText') + '\n' + errors.join('\n'));
  };
  const snap = async (name) => {
    await wait(240);
    page.invalidate();
    await wait(100);
    writeFileSync(join(output, name + '.png'), (await page.capturePage()).toPNG());
  };
  const load = async () => {
    await window.loadFile(renderer);
    await run(`
      window.$ = (selector) => document.querySelector(selector);
      window.all = (selector) => [...document.querySelectorAll(selector)];
      window.press = (key) => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {
        key, bubbles: true, cancelable: true,
      }));
      window.setInput = (selector, value) => {
        const input = $(selector);
        input.focus();
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value').set.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      };
      window.variable = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
      window.colored = (selector, key) => getComputedStyle($(selector))[key];
      void 0;
    `);
    await until("all('.thread').length === 4 && !!$('.home .send-btn')");
  };
  const settings = async () => {
    await run("$('.side-foot-settings').click()");
    await until("!!$('.modal-settings') && $('.main').inert");
    await run("$('#st-tab-appearance').click()");
    await until("!!$('.st-preset-trigger')");
  };
  const checkLayout = async () => {
    const dimensions = await run(`(() => {
      const pane = $('.modal-settings').getBoundingClientRect();
      return { pane: [pane.x, pane.y, pane.width, pane.height], target: [0,0,innerWidth,innerHeight],
        overflow: ['.st-scroll', '.st-nav-list'].map((selector) => $(selector).scrollWidth - $(selector).clientWidth),
        back: $('.st-close').getBoundingClientRect().left };
    })()`);
    // At fractional Windows scaling, innerHeight is rounded and DOMRects use CSS subpixels.
    assert.deepEqual(dimensions.pane.map(Math.round), dimensions.target);
    assert.deepEqual(dimensions.overflow, [0, 0]);
    assert.ok(dimensions.back >= 0);
  };

  try {
    await load();
    // The idle button uses a tint. Check the full accent on an actionable draft.
    assert.equal(await run("$('.home .send-btn').disabled"), true);
    const idle = await run("colored('.home .send-btn', 'backgroundColor')");
    await run("setInput('.home textarea', '主题预览')");
    await until("!$('.home .send-btn').disabled && colored('.home .send-btn', 'backgroundColor') !== " + JSON.stringify(idle));
    await wait(150);
    const original = await run("colored('.home .send-btn', 'backgroundColor')");
    await settings();
    await checkLayout();
    await run("$('#st-tab-general').click()");
    await until("!!$('[name=editor]')");
    assert.equal(await run("!!$('.st-window select, .st-window datalist')"), false);
    await run("$('[name=editor]').focus(); press('ArrowDown')");
    await until("all('.ui-select-pop [role=option]').length === 5");
    await snap('settings-editors');
    await run("press('End')");
    await until("$('.ui-select-option[data-active=true]')?.dataset.value === 'zed'");
    await run("press('Escape')");
    await until("!$('.ui-select-pop') && $('[name=editor]')?.value === 'code' && !!$('.modal-settings')");
    await run("press('c')");
    await until("!!$('.ui-select-option[data-active=true]')");
    await run("press('u')");
    await until("$('.ui-select-option[data-active=true]')?.dataset.value === 'cursor'");
    await run("press('Enter')");
    await until("!$('.ui-select-pop') && $('[name=editor]').value === 'cursor'");

    await run("$('#st-tab-instructions').click()");
    await until("!!$('.st-instructions-area:not(:disabled)')");
    await run("setInput('.st-instructions-area', '保留未保存的草稿')");
    await run("$('#st-tab-models').click()");
    await until("$('[name=defaultThinking]')?.value === 'high'");
    const reads = await run("fixture.state().modelReads");
    await run("$('[name=defaultModel]').click()");
    await until("all('.mp-provider').length === 2 && fixture.state().modelReads > " + reads);
    await run("$('.mp-provider[data-provider=qwen]').click()");
    await until("$('.mp-option')?.dataset.value === 'qwen/beta'");
    await snap('settings-models');
    await run("$('.mp-option').click()");
    await until("$('[name=defaultModel]').value === 'qwen/beta' && !$('[name=defaultThinking]').disabled");
    assert.equal(await run("pi.readPiConfig().then(config => config.defaultThinkingLevel)"), undefined);
    await run("$('[name=defaultThinking]').click()");
    await until("!!$('.ui-select-option[data-value=low]')");
    assert.equal(await run("!!$('.ui-select-option[data-value=high]')"), false);
    await run("$('.ui-select-option[data-value=low]').click()");
    await until("$('[name=defaultThinking]').value === 'low'");
    await run("$('#st-tab-instructions').click()");
    await until("$('.st-instructions-area')?.value === '保留未保存的草稿'");

    await run("$('#st-tab-appearance').click()");
    await until("!!$('.st-preset-trigger')");
    const rimToggle = "$('input[name=composerRimGlow]')";
    const storedPrefs = "JSON.parse(localStorage.getItem('pi-studio:prefs-v2'))";
    assert.equal(await run(rimToggle + ".closest('.st-card').querySelectorAll('input, button').length"), 1);
    await run(rimToggle + ".click()");
    await until("!$('.composer-rim-track') && " + storedPrefs + ".composerRimGlow === false");
    await run(rimToggle + ".click()");
    await until("!!$('.rim-glow') && " + storedPrefs + ".composerRimGlow === true");
    assert.equal(await run("getComputedStyle($('.rim-glow')).animationDuration"), '36s');
    assert.equal(await run(storedPrefs + ".rimSpeed"), undefined);
    await run(rimToggle + ".scrollIntoView({block:'center'})");
    await snap('settings-motion');
    await run("$('.st-preset-trigger').scrollIntoView({block:'center'})");
    await run("$('.st-preset-trigger').click()");
    await until("!!$('.ui-select-pop')");
    await snap('settings-themes');
    await run("$('.ui-select-pop [data-value=grove]').click()");
    await until("document.documentElement.dataset.preset === 'grove' && !$('.ui-select-pop')");
    await snap('settings');
    assert.notEqual(await run("colored('.home .send-btn', 'backgroundColor')"), original);
    const green = await run("variable('--cta-bg')");
    await run("all('.st-swatches button')[4].click()");
    await until("all('.st-swatches button')[4].getAttribute('aria-pressed') === 'true'");
    const accent = await run("variable('--cta-bg')");
    assert.notEqual(accent, green);
    await run(`setInput('.st-hex input[type=text]', '#F19CBB')`);
    await run("press('Enter')");
    await until("variable('--cta-bg') === '#f19cbb'");
    await wait(200);
    assert.equal(await run("colored('.home .send-btn', 'backgroundColor')"), 'rgb(241, 156, 187)');
    assert.equal(await run("colored('.seg-opt.active', 'backgroundColor')"), 'rgb(241, 156, 187)');
    await run("all('.st-choice-card')[1].click()");
    await until("document.documentElement.dataset.theme === 'light'");
    assert.notEqual(await run("variable('--cta-bg')"), '#f19cbb');
    window.setContentSize(880, 580);
    await until('Math.abs(innerWidth - 880) <= 3 && Math.abs(innerHeight - 580) <= 3');
    await checkLayout();
    await snap('settings-narrow');
    await run("$('[name=font]').scrollIntoView({block:'end'}); $('[name=font]').click()");
    await until("!!$('.ui-select-pop')");
    assert.ok(await run(`(() => {
      const menu = $('.ui-select-pop').getBoundingClientRect();
      return menu.left >= 0 && menu.top >= 0 && menu.right <= innerWidth && menu.bottom <= innerHeight;
    })()`));
    await run("$('.ui-select-option[data-value=system]').click()");
    await until("!$('.ui-select-pop') && document.documentElement.dataset.uiFont === 'system'");
    await run("all('.st-choice-card')[2].click()");
    await until("variable('--cta-bg') === '#f19cbb'");
    await run("$('.st-close').click()");
    await until("!$('.modal-settings') && !$('.main').inert");

    await load();
    assert.equal(await run('document.documentElement.dataset.preset'), 'grove');
    assert.equal(await run("variable('--cta-bg')"), '#f19cbb');
    await settings();
    assert.equal(await run("document.documentElement.dataset.uiFont"), 'system');
    await run("$('.st-style-card .icon-btn').click()");
    await until("variable('--cta-bg') === " + JSON.stringify(green));
    await run("setInput('.st-search input', '刷新本地会话')");
    await until("all('.st-nav-item').length === 1 && !!$('.st-refresh')");
    await checkLayout();
    await run("$('.st-refresh').click()");
    await until("$('.st-toast')?.textContent.includes('已刷新')");
    assert.equal(await run("all('.thread').length"), 4);
    await run("setInput('.st-search input', 'no such preference')");
    await until("!!$('.st-no-results')");
    await run("press('Escape')");
    await until("!$('.st-no-results') && all('.st-nav-item').length === 8");
    await run("press('Escape')");
    await until("!$('.modal-settings') && !$('.main').inert");
    assert.deepEqual(errors, []);
    assert.deepEqual(await run('fixture.state().actions'), []);
  } finally {
    window.destroy();
  }
}

app.whenReady().then(verify).then(() => {
  console.log('Settings, palettes, restart persistence, and local chat refresh passed');
  app.exit(0);
}).catch((error) => { console.error(error); app.exit(1); });
