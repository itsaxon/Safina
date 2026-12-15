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
  page.on('console-message', (event) => { if (event.level === 'error') errors.push(event.message); });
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
    await win.loadFile(resolve(process.env.SAFINE_TEST_RENDERER || 'dist/renderer', 'index.html'));
    await run('(' + installHelpers.toString() + ')()');
    await until("order().length === 3 && $('.home textarea')");
    await until("$('.home-scope')?.textContent.includes('本机主目录') && !$('.home-scope')?.textContent.includes('C:/Demo')");
  };

  try {
    await load();
    const recent = ['safine', 'gallery', 'daily-chat'];
    assert.deepEqual(await run('order()'), recent);
    assert.deepEqual(await run("all('.side-nav-row').map(el => el.dataset.page)"),
      ['board', 'schedule', 'media', 'video', 'more']);
    await until("$('.thread-options')");
    assert.ok(await run("!!$('.proj-head .proj-heading')?.closest('h2') && !!$('.chat-head .chat-heading')?.closest('h2')"),
      'Section labels should expose heading semantics');
    const rowA11y = await run(`(() => {
      const option = $('.thread-options');
      return {
        option: option.getAttribute('aria-label'),
        row: $('.thread-row .thread')?.getAttribute('aria-label'),
      };
    })()`);
    assert.ok(rowA11y.option?.endsWith('更多操作') && rowA11y.option.length > 4, JSON.stringify(rowA11y));
    assert.ok(rowA11y.row && !rowA11y.row.includes('23:'), JSON.stringify(rowA11y));
    assert.ok(await run("$('.chat-create') && !chats().length"), 'New chat remains available with an empty history');
    assert.ok(await run("$('.chat-list .side-empty')?.textContent.includes('暂无对话') && !$('.chat-list .side-empty-btn')"),
      'An empty chat section should explain itself without a duplicate New chat button');
    assert.ok(await run("all('.proj-head .icon-btn, .proj-heading svg').every(el => getComputedStyle(el).opacity === '0')"));
    await click('[data-page=more]');
    await until("document.activeElement.dataset.action === 'packages'");
    assert.deepEqual(await run("all('.sidebar-menu button').map(el => el.textContent)"), ['扩展市场', '自定义侧栏']);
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
    const manual = ['gallery', 'safine', 'daily-chat'];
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
    await until("$('.home-scope').textContent.includes('safine') && !$('.home-scope').textContent.includes('C:/Demo')");
    await click('.chat-create');
    await until("$('.home-scope').textContent.includes('safine') && document.activeElement === $('.home textarea')");
    await click('.side-new-chat-btn');
    await until("$('.home-scope').textContent.includes('safine') && document.activeElement === $('.home textarea')");
    await run("document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', ctrlKey: true, bubbles: true, cancelable: true }))");
    await until("$('.home-scope').textContent.includes('safine') && document.activeElement === $('.home textarea')");
    await run("$('.home-scope').click()");
    await until("$('.ui-select-pop [role=option]')");
    await run("all('.ui-select-option')[0].click()");
    await until("$('.home-scope').textContent.includes('本机主目录') && !$('.home-scope').textContent.includes('C:/Demo') && !$('.ui-select-pop')");
    await click('.side-new-chat-btn');
    await until("$('.home-scope').textContent.includes('本机主目录') && document.activeElement === $('.home textarea')");
    assert.deepEqual(await run('chats()'), created.slice(1));
    await click('.chat-options');
    await click('[data-action=chat-generated]');
    await click('.chat-options');
    await click('[data-action=chat-recent]');
    assert.deepEqual(await run('chats()'), latest);
    await click('.proj-create');
    await until("order().includes('sketchbook')");

    // Large histories must stay searchable past both initial page sizes.
    await run(`
      localStorage.setItem('fixture-large', '1');
      localStorage.removeItem('safine:project-list-v1');
      localStorage.setItem('safine:pinned-v1', JSON.stringify([{kind: 'session', id: 'history-0'}]));
    `);
    win.setContentSize(1250, 890);
    await load();
    await until("$('.is-pinned-row .thread-origin')?.textContent === 'safine' && chats().length === 10");
    assert.ok(await run("all('.thread').length < 30 && !threads().includes('设计规范与组件库')"));
    assert.equal(await run("$('.proj-children .side-show-more span').textContent"), '795');
    const threadCount = await run('threads().length');
    await click('.proj-children .side-show-more');
    await until(`threads().length === ${threadCount + 40}`);
    const chatCount = await run('chats().length');
    await click('.chat-list .side-show-more');
    await until(`chats().length === ${chatCount + 40}`);
    await click('.side-head-tools [aria-expanded]');
    await until("document.activeElement.matches('.side-search input')");
    await page.insertText('设计');
    await until("$('.side-result-count')?.textContent === '5' && all('.thread-title mark').length === 5");
    await hover('.home-avatar');
    await snap('sidebar-search');
    await click('[data-scope=projects]');
    await until("all('.thread').length === 3 && !$('.chat-head') && !$('.is-pinned-row')");
    await run("press('ArrowDown')");
    await until("document.activeElement === $('.thread')");
    await run("press('ArrowDown')");
    await until("document.activeElement === all('.thread')[1]");
    await run("press('Escape')");
    await until("document.activeElement.matches('.side-search input')");
    await click('[data-scope=pinned]');
    await until("all('.thread').length === 1 && $('.is-pinned-row')");
    await click('.side-search-box button');
    await page.insertText('阅读笔记');
    await until("$('.side-result-count')?.textContent === '1593'");
    assert.ok(await run("all('.thread').length <= 50"));
    await click('.side-search-box button');
    await page.insertText('DEMO\\safine ＱＷＥＮ [v2]');
    await until("threads()[0] === '设计稿归档 [v2]' && all('.thread').length === 1");
    await run("press('Enter')");
    await until("!$('.side-search') && $('.thread.active .thread-title')?.textContent === '设计稿归档 [v2]' && $('.md')");
    assert.ok(await run("all('.thread').length < 30 && !$('.thread.active').closest('.side-wrap').inert"));
    await snap('sidebar-current');
    await hover('.thread.active');
    const options = '.thread.active + .thread-options';
    await until("getComputedStyle($('.thread.active + .thread-options')).opacity === '1'");
    assert.ok(await run("rect('.thread.active .thread-title').width > rect('.thread.active').width * 0.7"));
    await click(options);
    await until("$('.sidebar-menu [data-action=rename]') && $('.thread-options[aria-expanded=true]')");
    await snap('sidebar-menu');
    await run("press('Escape')");
    await until("document.activeElement.matches('.thread-options') && !$('.sidebar-menu')");
    await click('.proj-row');
    await until("$('.proj-row.has-active')?.ariaExpanded === 'false'");
    await click('.side-rail-toggle');
    await until("$('.app.rail-collapsed') && !$('.side-wrap').inert && !!$('.side-nav-row') && !$('.tb-search')");
    await run("document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true }))");
    await until("!$('.app.rail-collapsed') && document.activeElement.matches('.side-search input')");
    await page.insertText('设计规范');
    await until("all('.thread').length === 1");
    await run("press('ArrowDown')");
    await until("document.activeElement.matches('.is-pinned-row')");
    await run("press('ContextMenu')");
    await until("document.activeElement.dataset.action === 'pin'");
    assert.deepEqual(await run("all('.sidebar-menu button').map(el => el.textContent)"), ['取消置顶', '重命名', '删除对话']);
    await snap('sidebar-actions');
    await run("press('Escape')");
    await until("!$('.sidebar-menu') && document.activeElement.matches('.thread')");
    await run("press('F2')");
    await until("document.activeElement.matches('.thread-rename-box input')");
    await run("press('Escape')");
    await until("$('.thread') && !$('.thread-rename-box')");
    await click('[data-scope=pinned]');
    await run("$('.thread').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))");
    await until("$('.sidebar-menu')");
    await click('[data-action=pin]');
    await until("!$('.is-pinned-row') && threads()[0] === '设计规范与组件库' && $('[data-scope=all]').ariaPressed === 'true'");
    const macHeader = await run(`(() => {
      const app = $('.app');
      app.classList.add('platform-mac');
      const wrap = $('.side-wrap').getBoundingClientRect();
      const toggle = $('.side-rail-toggle').getBoundingClientRect();
      const search = $('.side-search-btn').getBoundingClientRect();
      const compose = $('.side-new-chat-btn').getBoundingClientRect();
      app.classList.add('is-fullscreen');
      const fullscreenLeft = $('.side-rail-toggle').getBoundingClientRect().left;
      const centerY = el => el.top + el.height / 2;
      const result = {
        brand: Boolean($('.side-brand-title, .side-brand-btn')),
        toggleLeft: Math.round(toggle.left),
        fullscreenLeft: Math.round(fullscreenLeft),
        sameRow: [search, compose].every(el => Math.abs(centerY(el) - centerY(toggle)) <= 2),
        searchBeforeCompose: search.left < compose.left,
        inside: toggle.left >= wrap.left && compose.right <= wrap.right,
        top: Math.round(toggle.top),
      };
      app.classList.remove('platform-mac', 'is-fullscreen');
      return result;
    })()`);
    assert.equal(macHeader.brand, false, 'The pure toolbar has no wordmark');
    assert.equal(macHeader.toggleLeft, 78);
    assert.equal(macHeader.fullscreenLeft, 20);
    assert.equal(macHeader.searchBeforeCompose, true);
    assert.equal(macHeader.inside, true);
    assert.ok(macHeader.sameRow, 'The toolbar buttons share one row');
    assert.ok(macHeader.top <= 34, 'The toolbar sits at the top of the sidebar');
    await click('.side-rail-toggle');
    await until("$('.app.rail-collapsed')");
    await wait(250);
    const macRail = await run(`(() => {
      const app = $('.app');
      app.classList.add('platform-mac');
      const wrap = $('.side-wrap').getBoundingClientRect();
      const toggle = $('.side-rail-toggle').getBoundingClientRect();
      const result = {
        visible: toggle.width > 0 && toggle.height > 0,
        offset: Math.round((toggle.left + toggle.width / 2 - (wrap.left + wrap.width / 2)) * 100) / 100,
        contained: toggle.left >= wrap.left && toggle.right <= wrap.right,
        toolsHidden: getComputedStyle($('.side-head-tools')).display === 'none',
      };
      app.classList.remove('platform-mac');
      return result;
    })()`);
    assert.deepEqual(macRail, { visible: true, offset: 0, contained: true, toolsHidden: true },
      'The collapsed rail keeps the centered panel toggle and hides top-bar tools');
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
