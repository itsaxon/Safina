const { app, BrowserWindow } = require('electron');
const { mkdirSync, writeFileSync } = require('node:fs');
const { join, resolve } = require('node:path');
const assert = require('node:assert/strict');
const { setTimeout: wait } = require('node:timers/promises');
const out = resolve('.test-build', 'ui');
mkdirSync(out, { recursive: true });
app.disableHardwareAcceleration();
app.setPath('userData', join(out, 'models-profile'));

async function verify() {
  const win = new BrowserWindow({
    show: false, frame: false, width: 1140, height: 760, useContentSize: true,
    webPreferences: {
      partition: 'model-test', preload: join(__dirname, 'models-ui-preload.cjs'),
      offscreen: true, backgroundThrottling: false,
    },
  });
  const page = win.webContents;
  const errors = [];
  page.on('console-message', (_, level, message) => { if (level >= 3) errors.push(message); });
  const run = (source) => page.executeJavaScript(source);
  const until = async (condition) => {
    for (let i = 0; i < 100; i++) {
      if (await run(condition)) return;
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
  try {
    await win.loadFile(resolve(process.env.SAFINA_TEST_RENDERER || 'dist/renderer', 'index.html'));
    await run("window.$ = s => document.querySelector(s); window.all = s => Array.from(document.querySelectorAll(s)); void 0");
    await until("$('.home .mp-trigger')?.value === 'openai/gpt-test'");
    await run("$('.mp-trigger').click()");
    await until("document.activeElement === $('.mp-search input') && all('.mp-option').length === 41");
    assert.deepEqual(await run("all('.mp-provider').map(b => b.dataset.provider)"), ['openai', 'qwen-token-plan-individual-cn']);
    assert.ok(await run("$('.mp-list').scrollHeight > $('.mp-list').clientHeight"));
    await snap('models-home');

    const searchY = await run("$('.mp-search').getBoundingClientRect().y");
    await press('ArrowRight');
    await until("all('.mp-option').length === 13");
    assert.equal(await run("$('.mp-search').getBoundingClientRect().y"), searchY);
    await press('Enter');
    await until("$('.mp-trigger').value.endsWith('/qwen-plus') && !$('.mp-popover')");
    assert.equal(await run("!!$('.mp-effort')"), false);
    await run("failNextRefresh(); $('.mp-trigger').click()");
    await until("$('.mp-refresh button') && all('.mp-option').length === 13");
    await run("$('.mp-refresh button').click()");
    await until("!$('.mp-refresh') && document.activeElement === $('.mp-search input')");
    await page.insertText('no-such-model');
    await until("$('.mp-status') && !$('.mp-option')");
    await press('Escape');
    await until("!$('.mp-popover') && document.activeElement === $('.mp-trigger')");

    await run("$('.thread').click()");
    await until("$('.mp-trigger')?.value === 'openai/gpt-test' && !$('.home')");
    await run("$('.mp-trigger').click()");
    await until("document.activeElement === $('.mp-search input')");
    await run("all('.mp-provider')[1].click()");
    await until("all('.mp-option').length === 13");
    await snap('models-chat');
    await run("all('.mp-provider')[0].click()");
    await page.insertText('deepseek');
    await until("all('.mp-option').length === 1");
    await press('Enter');
    const selected = 'qwen-token-plan-individual-cn/deepseek/x';
    await until("$('.mp-trigger').value.endsWith('/deepseek/x')");
    assert.deepEqual(await run('modelActions()'), [['chat', selected]]);
    await run("$('.mp-effort').click()");
    await until("all('.ui-select-option').length === 2");
    assert.deepEqual(await run("all('.ui-select-option').map(el => el.dataset.value)"), ['high', 'max']);
    await press('ArrowDown');
    await press('Enter');
    await until("$('.mp-effort').value === 'max'");
    assert.deepEqual(await run('modelActions()'), [['chat', selected], ['chat', 'max']]);

    win.setContentSize(750, 500);
    await until("innerWidth < 770 && !!$('.mp-trigger')");
    await wait(200);
    await run("$('.mp-trigger').click()");
    await until("!!$('.mp-popover')");
    await wait(120);
    await snap('models-small');
    const bounds = await run("$('.mp-popover').getBoundingClientRect().toJSON()");
    assert.ok(bounds.left >= 0 && bounds.right <= await run('innerWidth') && bounds.top >= 0 && bounds.bottom <= await run('innerHeight'), JSON.stringify(bounds));
    await press('Escape');

    // A modal task editor lives in the top layer. Its model list must remain interactive.
    await run("$('.side-nav-row[data-page=board]').click()");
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
    console.log('Model picker UI passed');
  } finally {
    win.destroy();
  }
}
app.whenReady().then(verify).then(() => app.quit(), (error) => { console.error(error); app.exit(1); });
