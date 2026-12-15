// Exercise the production renderer with synthetic workspace and transcript data.
const { app, BrowserWindow } = require('electron');
const { join, resolve } = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const out = resolve('.test-build', 'workbench');
fs.mkdirSync(out, { recursive: true });
app.disableHardwareAcceleration();
app.setPath('userData', join(out, 'profile'));
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

async function verify(dark) {
  const win = new BrowserWindow({
    show: false, width: dark ? 970 : 1360, height: 850, useContentSize: true, frame: false,
    webPreferences: {
      preload: join(__dirname, 'workbench-preload.cjs'), partition: 'workbench-' + dark,
      offscreen: true, backgroundThrottling: false, additionalArguments: dark ? ['--dark-test'] : [],
    },
  });
  const page = win.webContents;
  const errors = [];
  page.on('console-message', (event) => { if (event.level === 'error') errors.push(event.message); });
  const run = (source) => page.executeJavaScript(source);
  const until = async (condition) => {
    for (let n = 0; n < 100; n++) {
      if (await run('Boolean(' + condition + ')')) return;
      await sleep(30);
    }
    throw Error('Timed out: ' + condition + '\n' + await run('document.body.innerText') + '\n' + errors.join('\n'));
  };
  const snap = async (name) => {
    await sleep(200);
    page.invalidate();
    await sleep(100);
    fs.writeFileSync(join(out, name + '.png'), (await page.capturePage()).toPNG());
  };
  try {
    await win.loadFile(resolve('dist/renderer/index.html'));
    await run(`
      window.$ = (selector) => document.querySelector(selector);
      window.all = (selector) => [...document.querySelectorAll(selector)];
      window.press = (key) => document.activeElement.dispatchEvent(
        new KeyboardEvent('keydown', {key, bubbles: true, cancelable: true}));
      window.typeText = (text) => {
        const input = $('.wb-search input');
        input.focus();
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, text);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      };
      void 0;
    `);
    await until("$('.thread') && $('.tb-acts button') !== null");
    await run("$('.tb-acts button').click()");
    await until("$('.wb-action[data-tool=folder]') !== null");
    assert.equal(await run("$('.wb-action[data-tool=terminal]')"), null);
    await run("$('.tb-acts button').click(); $('.thread').click()");
    await until("$('.msg-assistant .md') !== null");
    await run("$('.tb-acts button').click()");
    await until("$('.wb-branch')?.textContent.includes('feature/demo') && $('.wb-row[title=report]') !== null");
    assert.equal(await run("all('.wb-source').length"), 2, 'Duplicate, failed and outside reads are excluded');
    assert.equal(await run("all('.wb-activity').length"), 2);
    await run("$('.wb-activity summary').click()");
    await until("$('.wb-activity[open] li')?.innerText.includes('review')");
    await run("$('.wb-activity summary').click()");
    await snap(dark ? 'narrow-dark' : 'overview');
    assert.equal(await run("$('.wb-scroll').scrollWidth <= $('.wb-scroll').clientWidth"), true);
    assert.deepEqual(errors, []);
    if (dark) return;

    await run("$('.wb-source:has(img)').click()");
    await until("$('.wb-image img')?.naturalWidth === 1");
    await run("$('.wb-image').click()");
    await until("$('.wb-image.is-zoomed') !== null");
    await run("$('.wb-tab-close').click()");
    await until("$('.wb-project') !== null");
    await run("$('.wb-action[data-tool=terminal]').click(); $('.wb-source').click()");
    await until("$('.wb-text')?.textContent.includes('src/index.ts')");
    assert.equal(await run("$('.wb-text script')"), null);
    await run("$('.wb-preview-bar button:last-child').click(); $('.wb-tab-add').click()");
    await until("$('.wb-inner.is-new') !== null");
    await run("$('.wb-expand').click()");
    await until("$('.wb.is-expanded') !== null");
    await snap('new-tab');
    await run("typeText('file:///blocked'); press('Enter')");
    await until("$('.wb-empty') !== null");
    await run("typeText('https://example.org/demo'); press('Enter')");
    await until("fixture.actions().includes('https://example.org/demo')");
    await run("typeText('api')");
    await until("all('.wb-result').length === 1");
    await run("press('Enter')");
    await until("$('.wb-text')?.textContent.includes('tests/api.ts')");
    await run("$('.wb-tab-slot.is-active .wb-tab-close').click()");
    await until("$('.wb-search input')?.value === 'api'");
    await run("press('Escape')");
    await until("$('.wb-inner.is-new') !== null");
    await run("press('Escape')");
    await until("$('.wb') && !$('.wb.is-expanded')");
    await run("$('.wb-action[data-tool=changes]').click()");
    await until("all('.wb .diff-file').length === 2");
    await snap('changes');
    await run("$('.wb-tab').click()");
    await until("$('.wb-row[title=report]') !== null");
    await run("$('.wb-row[title=report]').click()");
    await until("$('.wb .content-drawer')?.innerText.includes('项目摘要')");
    await run("$('.tb-acts button').click()");
    await until("!$('.right-rail')");
    await run("$('.tb-acts button').click()");
    await until("$('.wb-action[data-tool=changes]') !== null");
    await run("$('.wb-action[data-tool=changes]').click()");
    await until("$('.diff-review-btn') !== null");
    await run("$('.diff-review-btn').click()");
    await until("!$('.right-rail') && $('.composer textarea')?.value.includes('@tests/api.ts')");
    assert.deepEqual(await run('fixture.actions()'), [
      'terminal:C:/Demo', 'editor:C:/Demo/src/index.ts', 'https://example.org/demo',
    ]);
    assert.deepEqual(errors, []);
  } finally { win.destroy(); }
}
app.whenReady().then(async () => {
  await verify(false);
  await verify(true);
  console.log('Workbench smoke tests passed');
  app.exit(0);
}).catch((error) => { console.error(error); app.exit(1); });
app.on('window-all-closed', () => {});
