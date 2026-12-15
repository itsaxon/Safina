// Verify composer anchoring in the production renderer without real projects or clipboard access.
const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const { mkdirSync, writeFileSync } = require('node:fs');
const { join, resolve } = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');

const out = resolve('.test-build', 'ui');
mkdirSync(out, { recursive: true });
app.disableHardwareAcceleration();
app.setPath('userData', join(out, 'home-profile'));

// Runs in the renderer. Numbered thumbnails make clipping and ordering visible.
function installHelpers() {
  window.$ = selector => document.querySelector(selector);
  window.all = selector => Array.from(document.querySelectorAll(selector));
  window.rect = selector => $(selector).getBoundingClientRect();
  window.hit = selector => {
    const r = rect(selector);
    return $(selector).contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
  };
  window.press = key => document.activeElement.dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  window.pasteSwatches = async () => {
    const transfer = new DataTransfer();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 96;
    const ctx = canvas.getContext('2d');
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = 'hsl(' + (195 + i * 22) + ', 50%, 37%)';
      ctx.fillRect(0, 0, 96, 96);
      ctx.fillStyle = 'white';
      ctx.font = 'bold 32px sans-serif';
      ctx.fillText('0' + (i + 1), 30, 60);
      const blob = await new Promise(done => canvas.toBlob(done, 'image/png'));
      transfer.items.add(new File([blob], 'sample-' + i + '.png', { type: 'image/png' }));
    }
    $('.home textarea').dispatchEvent(new ClipboardEvent('paste', {
      clipboardData: transfer, bubbles: true, cancelable: true,
    }));
  };
}

async function verify() {
  const win = new BrowserWindow({
    show: false, frame: false, width: 1440, height: 900, useContentSize: true,
    webPreferences: {
      partition: 'home-layout', preload: join(__dirname, 'home-layout-preload.cjs'),
      offscreen: true, backgroundThrottling: false,
    },
  });
  const page = win.webContents;
  const errors = [];
  page.on('console-message', (event) => { if (event.level === 'error') errors.push(event.message); });
  const run = source => page.executeJavaScript(source);
  const until = async condition => {
    for (let n = 0; n < 120; n++) {
      if (await run('Boolean(' + condition + ')')) return;
      await wait(30);
    }
    throw Error(condition + '\n' + await run('document.body.innerText') + '\n' + errors.join('\n'));
  };
  const snap = async name => {
    await wait(220);
    page.invalidate();
    await wait(100);
    writeFileSync(join(out, name + '.png'), (await page.capturePage()).toPNG());
  };
  const checkCenter = async () => {
    assert.ok(await run(`(() => {
      const center = rect('.home-center');
      const children = [...$('.home-center').children];
      const avatar = $('.home-center .home-avatar');
      const overview = $('.home-center .home-overview');
      const activity = $('.home-center .token-activity');
      if (!avatar || !overview || !activity || children.length !== 1 ||
        !children[0].matches('.home-overview')) return false;
      const box = avatar.getBoundingClientRect();
      const activityBox = activity.getBoundingClientRect();
      return !$('.home .home-intro') && !$('.home .home-title') &&
        !$('.home .home-subtitle') && !$('.home .home-action') &&
        Math.abs(box.left + box.right - center.left - center.right) <= 2 &&
        Math.abs(activityBox.left + activityBox.right - center.left - center.right) <= 2 &&
        box.bottom < activityBox.top && activityBox.bottom < rect('.home-dock').top;
    })()`), 'The home center should contain the centered avatar and token activity above the dock');
  };
  const checkDock = async () => {
    const layout = await run(`(() => {
      const home = rect('.home');
      const composer = rect('.home .composer');
      const controls = ['.comp-bar .home-scope', '.composer textarea', '.home .pill-plus-btn', '.comp-bar .mp-trigger', '.send-btn'];
      if ($('.home-mention')) controls.push('.home-mention');
      const hidden = controls.filter(selector => {
        const r = rect(selector);
        return r.left < home.left - 1 || r.right > home.right + 1 || r.top < rect('.titlebar').bottom - 1 ||
          r.bottom > innerHeight + 1 || r.width < 1 || r.height < 1 || !hit(selector);
      });
      const overflow = ['.home', '.home-dock', '.composer', '.comp-bar'].filter(selector =>
        $(selector).scrollWidth > $(selector).clientWidth + 1);
      return { hidden, overflow, home: home.toJSON(), composer: composer.toJSON(), size: [innerWidth, innerHeight],
        gap: innerHeight - composer.bottom,
        offset: (home.left + home.right - composer.left - composer.right) / 2 };
    })()`);
    assert.deepEqual(layout.hidden, [], JSON.stringify(layout));
    assert.deepEqual(layout.overflow, [], 'Only the attachment strip should scroll horizontally');
    assert.ok(Math.abs(layout.offset) <= 2 && layout.gap >= 10 && layout.gap <= 16, JSON.stringify(layout));
    return layout.gap;
  };

  try {
    await win.loadFile(resolve(process.env.SAFINE_TEST_RENDERER || 'dist/renderer', 'index.html'));
    await run('(' + installHelpers.toString() + ')()');
    await until("$('.home > .home-center .home-avatar img.is-dark')?.naturalWidth && $('.home > .home-dock .mp-trigger')?.value && $('.proj-children .thread')");
    await checkDock();
    await run("$('.home-scope').click()");
    await until("all('.ui-select-option').some(item => item.textContent.includes('safine'))");
    await run("all('.ui-select-option').find(item => item.textContent.includes('safine')).click()");
    await until("$('.home-scope').textContent.includes('safine') && !$('.ui-select-pop')");
    await run("$('.tb-home-acts button').click()");
    await until("$('.home-workspace .wb-project')");
    assert.ok(await run("!$('.home').inert && !$('.home-dismiss-workspace').clientWidth"));
    await snap('home-project');
    await checkDock();
    assert.ok(await run("rect('.home-dock').right <= rect('.wb').left + 1"));
    await checkCenter();
    await run("$('.wb-expand').click()");
    await until("$('.wb.is-expanded') && $('.home').inert");
    await run("$('.wb-expand').click()");
    await until("!$('.wb.is-expanded') && !$('.home').inert");
    await run("$('.home textarea').focus()");
    await page.insertText('请结合八张配色样张，检查首页与设置页在不同主题下的可读性。');
    await until("$('.home textarea').value.startsWith('请结合')");

    // Resize while the workbench is open, then dismiss it via the exposed backdrop.
    win.setContentSize(880, 580);
    await until('Math.abs(innerWidth - 880) <= 3 && Math.abs(innerHeight - 580) <= 3');
    await until("$('.home').inert && document.elementFromPoint(rect('.home').left + 12, innerHeight / 2) === $('.home-dismiss-workspace')");
    await run("$('.home-dismiss-workspace').click()");
    await until("!$('.wb') && !$('.home').inert && $('.home textarea').value.startsWith('请结合')");
    await until("hit('.home .send-btn') && rect('.home').bottom <= innerHeight + 1");
    const gap = await checkDock();
    await checkCenter();
    await run("$('.home textarea').focus(); pasteSwatches()");
    await until("all('.attach-item').length === 8 && all('.attach-item img').every(img => img.naturalWidth)");
    const draft = [
      '',
      '逐一比较下列状态，记录需要调整的控件与对应文件。',
      ...Array.from({ length: 8 }, (_, i) => '样张 0' + (i + 1) + '，比较选中、悬停和禁用时的颜色。'),
      '请先检查',
    ].join('\n');
    await page.insertText(draft);
    await until("$('.home textarea').value.endsWith('请先检查') && hit('.home-mention')");
    await run("$('.home-mention').focus(); $('.home-mention').click()");
    await until("document.activeElement === $('.home textarea') && $('.home textarea').value.endsWith('@')");
    // Hidden BrowserWindows update activeElement but don't dispatch focusin.
    await run("if (!document.hasFocus()) $('.home textarea').dispatchEvent(new FocusEvent('focusin', { bubbles: true }))");
    await until("all('.cmd-palette .cmd-item').length === 12 && !$('.home .send-btn').disabled");
    await until("rect('.attach-item:last-child').right <= rect('.attach-strip').right + 1");
    await snap('home-attachments');
    assert.ok(Math.abs(await checkDock() - gap) <= 2, 'The draft should grow upwards');
    assert.ok(await run("$('.home textarea').scrollHeight > $('.home textarea').clientHeight"));
    assert.ok(await run(`(() => {
      const palette = rect('.cmd-palette');
      return palette.top >= rect('.titlebar').bottom - 1 && palette.bottom <= rect('.home-scope').top + 1 &&
        palette.left >= 0 && palette.right <= innerWidth + 1 && hit('.cmd-palette-head') && hit('.cmd-item.active');
    })()`), 'The file picker must fit above the composer');
    await run("press('ArrowUp')");
    await until("$('.cmd-item:last-child.active') && hit('.cmd-item:last-child')");
    await run("press('Tab')");
    await until("!$('.cmd-palette') && $('.home textarea').value.endsWith('@src/renderer/components/ThemeSettings.tsx ')");
    await page.insertText('@');
    await until("$('.cmd-item:first-child.active')");
    await run("press('Enter')");
    await until("!$('.cmd-palette') && $('.home textarea').value.endsWith('@src/renderer/components/HomeView.tsx ')");
    assert.equal(await run("all('.attach-item').length"), 8);
    await checkDock();
    assert.deepEqual(errors, []);
  } finally {
    win.destroy();
  }
}

async function verifyNoPi() {
  const win = new BrowserWindow({
    show: false, frame: false, width: 1000, height: 700, useContentSize: true,
    webPreferences: {
      partition: 'home-no-pi', preload: join(__dirname, 'home-layout-preload.cjs'),
      offscreen: true, backgroundThrottling: false, additionalArguments: ['--no-pi'],
    },
  });
  const page = win.webContents;
  const errors = [];
  page.on('console-message', (event) => { if (event.level === 'error') errors.push(event.message); });
  const run = source => page.executeJavaScript(source);
  const until = async condition => {
    for (let n = 0; n < 120; n++) {
      if (await run('Boolean(' + condition + ')')) return;
      await wait(30);
    }
    throw Error(condition + '\n' + await run('document.body.innerText') + '\n' + errors.join('\n'));
  };
  try {
    await win.loadFile(resolve('dist/renderer/index.html'));
    await run("window.$ = (selector) => document.querySelector(selector); void 0");
    await until("$('.home-readiness') && $('.home textarea')");
    const notice = await run(`(() => {
      const node = $('.home-readiness');
      return {
        title: node.querySelector('strong')?.textContent,
        body: node.querySelector('.home-readiness-copy span')?.textContent,
        action: node.querySelector('.home-readiness-action')?.textContent.trim(),
        actions: document.querySelectorAll('.home-action').length,
      };
    })()`);
    assert.equal(notice.title, '未检测到 pi');
    assert.ok(notice.body.includes('本地 pi CLI') && notice.body.includes('本地运行时'));
    assert.equal(notice.action, '打开设置');
    assert.equal(notice.actions, 0);
    await wait(160);
    page.invalidate();
    await wait(80);
    writeFileSync(join(out, 'home-readiness.png'), (await page.capturePage()).toPNG());

    await run("$('.home textarea').focus()");
    await page.insertText('保留草稿');
    await until("$('.home textarea').value === '保留草稿'");
    await run("$('.home-readiness-action').click()");
    await until("$('.modal-settings') && $('.st-nav-item.active')?.textContent.includes('本地运行时')");
    assert.equal(await run("$('.st-title')?.textContent"), '本地运行时');
    await run("$('.st-close').click()");
    await until("!$('.modal-settings')");
    assert.equal(await run("$('.home textarea').value"), '保留草稿');
    assert.deepEqual(errors, []);
  } finally {
    win.destroy();
  }
}

app.on('window-all-closed', () => {});
app.whenReady().then(verify).then(verifyNoPi).then(() => {
  console.log('Home layout, project, workbench, file picker and pi readiness passed');
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
