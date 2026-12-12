// Isolated renderer exercise. No real projects or preferences are touched.
const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const { mkdirSync, writeFileSync } = require('node:fs');
const { join, resolve } = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');

const out = resolve('.test-build', 'ui');
mkdirSync(out, { recursive: true });
app.disableHardwareAcceleration();
app.setPath('userData', join(out, 'sidebar-profile'));

function installHelpers() {
  window.$ = selector => document.querySelector(selector);
  window.all = selector => Array.from(document.querySelectorAll(selector));
  window.rect = selector => $(selector).getBoundingClientRect();
  window.press = (key, altKey = false) => document.activeElement.dispatchEvent(
    new KeyboardEvent('keydown', { key, altKey, bubbles: true, cancelable: true }));
  window.order = () => all('.proj-name').map(el => el.textContent);
  window.threads = () => all('.proj-children .thread').map(el => el.title.split('\n')[0]);
  window.chats = () => all('.chat-list .thread-title').map(el => el.textContent);
  window.drag = (from, to) => {
    const dataTransfer = new DataTransfer();
    const fire = (el, type) => el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer }));
    fire(from, 'dragstart');
    fire(to, 'dragover');
    fire(to, 'drop');
    fire(from, 'dragend');
  };
}

async function verify() {
  const win = new BrowserWindow({
    show: false, frame: false, width: 1000, height: 726, useContentSize: true,
    webPreferences: {
      partition: 'sidebar-ui', preload: join(__dirname, 'sidebar-ui-preload.cjs'),
      offscreen: true, backgroundThrottling: false,
    },
  });
  const page = win.webContents;
  const errors = [];
  page.on('console-message', (_, level, message) => { if (level >= 3) errors.push(message); });
  const run = source => page.executeJavaScript(source);
  const until = async condition => {
    for (let n = 0; n < 100; n++) {
      if (await run('Boolean(' + condition + ')')) return;
      await wait(25);
    }
    throw Error(condition + '\n' + await run('document.body.innerText') + '\n' + errors.join('\n'));
  };
  const click = selector => run("$('" + selector + "').click()");
  const hover = async selector => {
    const { x, y, width, height } = await run("rect('" + selector + "').toJSON()");
    page.sendInputEvent({ type: 'mouseMove', x: Math.round(x + width / 2), y: Math.round(y + height / 2) });
  };
  const snap = async name => {
    await wait(160);
    page.invalidate();
    await wait(80);
    writeFileSync(join(out, name + '.png'), (await page.capturePage()).toPNG());
  };
  const load = async () => {
    await win.loadFile(resolve(process.env.SAFINA_TEST_RENDERER || 'dist/renderer', 'index.html'));
    await run('(' + installHelpers.toString() + ')()');
    await until("order().length === 3 && $('.home textarea')");
  };

  try {
    await load();
    const recent = ['safina', 'gallery', 'daily-chat'];
    assert.deepEqual(await run('order()'), recent);
    assert.ok(await run("$('.chat-create') && !chats().length"), 'New chat remains available with an empty history');
    assert.ok(await run("all('.proj-head .icon-btn, .proj-heading svg').every(el => getComputedStyle(el).opacity === '0')"));
    await click('[data-page=more]');
    await until("document.activeElement.dataset.action === 'gallery'");
    assert.deepEqual(await run("all('.sidebar-menu button').map(el => el.textContent)"), ['我的图库', '扩展市场', '自定义侧栏']);
    assert.equal(await run("all('.sidebar-menu h3, .sidebar-menu small').length"), 0);
    await snap('sidebar-more');
    await run("press('Escape')");
    await until("!$('.sidebar-menu') && document.activeElement.dataset.page === 'more'");
    await run("press('ArrowRight')");
    await until("$('.sidebar-menu')");
    await run("press('End'); document.activeElement.click()");
    await until("$('.side-custom-pop')?.contains(document.activeElement)");
    await run("press('Escape')");
    await until("!$('.side-custom-pop') && document.activeElement.dataset.page === 'more'");

    await hover('.proj-head');
    await until("all('.proj-head .icon-btn, .proj-heading svg').every(el => getComputedStyle(el).opacity === '1')");
    await click('.proj-heading');
    await until("!$('.proj-list')");
    await click('.proj-heading');
    await click('.proj-options');
    await click('[data-action=toggle-projects]');
    await until("order().length === 3 && !$('.proj-children')");
    await load();
    assert.equal(await run('threads().length'), 0);
    await click('.side-head-tools [aria-expanded]');
    await until("document.activeElement.matches('.side-search input')");
    await page.insertText('发布日志');
    await until("threads().length === 1 && threads()[0] === '准备发布日志'");
    await run("press('Escape')");
    await until("!$('.side-search') && order().length === 3 && !$('.proj-children')");
    await click('.proj-options');
    await until("$('[data-action=toggle-projects]')?.textContent === '展开所有项目'");
    await click('[data-action=toggle-projects]');
    await until("threads().length === 4");
    await click('.proj-options');
    await hover('[data-action=sort]');
    await until("$('[data-action=recent]')?.ariaChecked === 'true'");
    await snap('sidebar-projects');
    await run("press('ArrowRight')");
    await until("document.activeElement.dataset.action === 'recent'");
    await run("press('ArrowLeft')");
    await until("!$('[data-action=recent]') && document.activeElement.dataset.action === 'sort'");
    await run("press('ArrowRight')");
    await until("document.activeElement.dataset.action === 'recent'");
    await run("press('ArrowDown'); document.activeElement.click()");
    await until("$('.proj-row').draggable && document.activeElement === $('.proj-options')");
    await run("drag(...all('.proj-row'))");
    const manual = ['gallery', 'safina', 'daily-chat'];
    assert.deepEqual(await run('order()'), manual);
    await run("all('.thread')[1].focus(); press('ArrowDown', true)");
    await until("threads()[1] === '准备发布日志' && document.activeElement === all('.thread')[2]");
    await load();
    assert.deepEqual(await run('order()'), manual);
    assert.equal(await run('threads()[1]'), '准备发布日志');
    await run("drag(...all('.thread'))");
    assert.equal(await run('threads()[1]'), '准备发布日志', 'Dropping across projects must not move a chat');
    await click('.proj-options');
    await click('[data-action=sort]');
    await click('[data-action=recent]');
    await until("!$('.proj-row').draggable");
    assert.deepEqual(await run('order()'), recent);
    assert.equal(await run('threads()[0]'), '梳理交互流程');
    await click('.proj-options');
    await click('[data-action=sort]');
    await click('[data-action=manual]');
    await until("$('.proj-row').draggable");
    assert.deepEqual(await run('order()'), manual);
    assert.equal(await run('threads()[1]'), '准备发布日志');
    await run("drag(all('.thread')[1], all('.thread')[2])");
    await until("threads()[1] === '梳理交互流程'");
    await run("$('.proj-row').focus(); press('ArrowDown', true)");
    await until("document.activeElement === all('.proj-row')[1]");
    assert.deepEqual(await run('order()'), recent);
    await click('.proj-options');
    await click('[data-action=toggle-projects]');
    await run("localStorage.setItem('fixture-chats', '1')");
    await load();
    const latest = ['对比两种设计方案', '整理旅行计划', '行程表', '每周阅读摘要'];
    const created = ['行程表', '整理旅行计划', '每周阅读摘要', '对比两种设计方案'];
    assert.deepEqual(await run('chats()'), latest);
    assert.ok(await run("all('.chat-head .icon-btn, .chat-heading svg').every(el => getComputedStyle(el).opacity === '0')"));
    await hover('.chat-head');
    await until("all('.chat-head .icon-btn, .chat-heading svg').every(el => getComputedStyle(el).opacity === '1')");
    await click('.chat-options');
    await until("document.activeElement.dataset.action === 'chat-recent'");
    assert.deepEqual(await run("all('.sidebar-menu button').map(el => el.textContent)"), ['最近更新', '创建时间', '显示生成内容']);
    assert.ok(await run("$('.sidebar-menu [role=menuitemcheckbox]').ariaChecked === 'true' && rect('.sidebar-menu').bottom < innerHeight"));
    await snap('sidebar-chats');
    await run("press('ArrowDown'); document.activeElement.click()");
    await until("!$('.sidebar-menu') && document.activeElement === $('.chat-options')");
    assert.deepEqual(await run('chats()'), created);
    await run("press('ArrowDown')");
    await until("document.activeElement.dataset.action === 'chat-created'");
    await click('[data-action=chat-generated]');
    assert.deepEqual(await run('chats()'), created.slice(1));
    await click('.chat-heading');
    await until("!$('.chat-list')");
    await load();
    assert.ok(await run("$('.chat-heading').ariaExpanded === 'false' && !$('.chat-list')"));
    await click('.side-head-tools [aria-expanded]');
    await until("document.activeElement.matches('.side-search input')");
    await page.insertText('旅行');
    await until("chats().length === 1 && chats()[0] === '整理旅行计划'");
    await page.insertText('无结果');
    await until("!$('.chat-head') && $('.side-empty')?.textContent === '没有匹配的对话'");
    await run("press('Escape')");
    await until("!$('.side-search') && !$('.chat-list')");
    await click('.proj-add-btn');
    await until("$('.home-scope').textContent.includes('safina')");
    await click('.chat-create');
    await until("$('.home-scope').textContent.includes('此计算机') && document.activeElement === $('.home textarea')");
    assert.deepEqual(await run('chats()'), created.slice(1));
    await click('.chat-options');
    await click('[data-action=chat-generated]');
    await click('.chat-options');
    await click('[data-action=chat-recent]');
    assert.deepEqual(await run('chats()'), latest);
    await click('.proj-create');
    await until("order().includes('sketchbook')");
    assert.deepEqual(errors, []);
  } finally {
    win.destroy();
  }
}

app.on('window-all-closed', () => {});
app.whenReady().then(verify).then(() => {
  console.log('Sidebar menus, project and chat ordering, folding, search, new chat scope and persistence passed');
  app.quit();
}).catch(error => { console.error(error); app.exit(1); });
