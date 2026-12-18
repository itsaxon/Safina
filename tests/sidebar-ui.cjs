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
    await win.loadFile(resolve(process.env.SAFINA_TEST_RENDERER || 'dist/renderer', 'index.html'));
    await run('(' + installHelpers.toString() + ')()');
    await until("order().length === 3 && $('.home textarea')");
    await until("$('.home-scope')?.textContent.includes('默认工作区') && !$('.home-scope')?.textContent.includes('C:/Demo')");
  };
  const reload = async () => {
    await win.loadFile(resolve(process.env.SAFINA_TEST_RENDERER || 'dist/renderer', 'index.html'));
    await run('(' + installHelpers.toString() + ')()');
    await until("$('.home textarea')");
  };

  try {
    await load();
    assert.equal(await run("$('.side-back-btn').disabled && $('.side-forward-btn').disabled"), true,
      'History controls start disabled');
    assert.ok(await run("$('.side-new-chat')?.offsetHeight > 0 && $('.side-new-chat span')?.textContent === '新建对话'"),
      'The full-width new chat button sits below the toolbar');
    const recent = ['safina', 'gallery', 'daily-chat'];
    assert.deepEqual(await run('order()'), recent);
    assert.deepEqual(await run("all('.side-nav-row').map(el => el.dataset.page)"),
      ['media', 'more']);
    const align = await run(`(() => {
      const box = el => el.getBoundingClientRect();
      const center = r => r.top + r.height / 2;
      const newRow = box($('.side-new-chat'));
      const newIcon = box($('.side-new-chat svg'));
      const newLabel = box($('.side-new-chat span'));
      const row = box($('.side-nav-row[data-page="media"]'));
      const icon = box($('.side-nav-row[data-page="media"] svg'));
      const label = box($('.side-nav-row[data-page="media"] .side-nav-label'));
      return {
        text: Math.abs(newLabel.left - label.left),
        iconLeft: Math.abs(newIcon.left - icon.left),
        iconWidth: Math.abs(newIcon.width - icon.width),
        iconCenterY: Math.abs((center(newIcon) - center(newRow)) - (center(icon) - center(row))),
      };
    })()`);
    assert.ok(Object.values(align).every(delta => delta <= 1),
      'New chat and nav rows share the same icon and text alignment: ' + JSON.stringify(align));
    const rowRhythm = await run(`(() => {
      const center = el => {
        const rect = el.getBoundingClientRect();
        return rect.top + rect.height / 2;
      };
      const centers = [$('.side-new-chat'), ...all('.side-nav-group .side-nav-row')].map(center);
      return centers.slice(1).map((value, index) => value - centers[index]);
    })()`);
    assert.ok(rowRhythm.length >= 2 && rowRhythm.every(gap => Math.abs(gap - rowRhythm[0]) <= 1),
      'New chat and navigation rows must share the same vertical rhythm: ' + JSON.stringify(rowRhythm));
    await until("order().length === 3 && !$('.proj-children') && all('.proj-row[aria-expanded=false]').length === 3");
    await click('.proj-row');
    await until("$('.thread-options')");
    assert.equal(await run("all('.side .thread .lucide-message-circle').length"), 0,
      'Chat rows do not repeat a speech-bubble glyph beside every title');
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
    assert.ok(await run("$('.chat-heading').getAttribute('aria-expanded') === 'false' && !$('.chat-list')"),
      'an empty chat list folds once projects have sessions');
    await click('.chat-heading');
    await until("!!$('.chat-list')");
    assert.ok(await run("$('.chat-list .side-empty')?.textContent.includes('暂无对话') && !$('.chat-list .side-empty-btn')"),
      'An empty chat section should explain itself without a duplicate New chat button');
    assert.ok(await run("all('.proj-head .icon-btn, .proj-heading svg').every(el => getComputedStyle(el).opacity === '0')"));
    await click('[data-page=more]');
    await until("document.activeElement.dataset.action === 'video'");
    assert.deepEqual(await run("all('.sidebar-menu button').map(el => el.textContent)"),
      ['视频创作', '自定义边栏']);
    const menuIcons = await run(`(() => {
      const read = action => {
        const svg = $('.sidebar-menu [data-action="' + action + '"] svg');
        return {
          base: ['width', 'height', 'viewBox', 'fill', 'stroke', 'stroke-width']
            .map(name => svg.getAttribute(name)).join('|'),
          shapes: [...svg.children].map(el => el.tagName.toLowerCase() + ':' +
            [...el.attributes].map(a => a.name + '=' + a.value).sort().join(',')),
        };
      };
      return {
        video: read('video'), customize: read('customize'),
      };
    })()`);
    const iconBase = '16|16|0 0 24 24|none|currentColor|1.5';
    assert.deepEqual(menuIcons, {
      video: { base: iconBase, shapes: [
        'rect:height=14,rx=2.5,width=18,x=3,y=5',
        'path:d=M10.2 9.2 15 12l-4.8 2.8V9.2Z',
      ] },
      customize: { base: iconBase, shapes: [
        'path:d=M4 8.5h3',
        'circle:cx=9,cy=8.5,r=2',
        'path:d=M11 8.5h9',
        'path:d=M4 15.5h9',
        'circle:cx=15,cy=15.5,r=2',
        'path:d=M17 15.5h3',
      ] },
    });
    assert.equal(await run("all('.sidebar-menu h3, .sidebar-menu small').length"), 0);
    await snap('sidebar-more');
    await run("press('Escape')");
    await until("!$('.sidebar-menu') && document.activeElement.dataset.page === 'more'");
    await run("press('ArrowRight')");
    await until("$('.sidebar-menu')");
    await run("press('End'); document.activeElement.click()");
    await until("$('.side-custom-pop')?.contains(document.activeElement)");
    const customize = await run(`(() => {
      const pop = $('.side-custom-pop');
      const section = name => $('.sc-section[data-section="' + name + '"]');
      const read = name => [...section(name).querySelectorAll('.sc-row')].map(row => ({
        label: row.querySelector('.sc-row-label').textContent,
        pressed: row.querySelector('.sc-pin')?.getAttribute('aria-pressed'),
      }));
      return {
        lists: all('.side-custom-pop .sc-list').length,
        labels: all('.side-custom-pop .sc-label').map(el => el.textContent),
        sections: all('.side-custom-pop .sc-section').map(el => el.dataset.section),
        pinned: read('pinned'),
        hidden: read('hidden'),
        pins: all('.side-custom-pop .sc-pin').length,
        grips: all('.side-custom-pop .sc-grip').length,
        checkboxes: all('.side-custom-pop input[type=checkbox]').length,
        more: Boolean($('.sc-row[data-nav="more"]')),
        rowBackgrounds: [...new Set(all('.side-custom-pop .sc-row').map(el => getComputedStyle(el).backgroundColor))],
        done: $('.side-custom-pop .sc-done')?.textContent,
        hint: $('.side-custom-pop .sc-hint')?.textContent,
        text: pop?.innerText || '',
      };
    })()`);
    assert.equal(customize.lists, 2);
    assert.deepEqual(customize.sections, ['pinned', 'hidden']);
    assert.deepEqual(customize.labels, ['常驻侧边栏', '收起至「更多」']);
    assert.deepEqual(customize.pinned, [{ label: '图像创作', pressed: 'true' }]);
    assert.deepEqual(customize.hidden, [{ label: '视频创作', pressed: 'false' }]);
    assert.equal(customize.pins, 2);
    assert.equal(customize.grips, 2);
    assert.equal(customize.checkboxes, 0);
    assert.equal(customize.more, false);
    assert.deepEqual(customize.rowBackgrounds, ['rgba(0, 0, 0, 0)']);
    assert.equal(customize.done, '完成');
    assert.equal(customize.hint, '拖拽调整顺序');
    assert.ok(!/快捷入口|侧栏分区|置顶|项目|对话|默认显示条数|列表密度|在对话列表中显示生成内容|显示类型图标与状态|显示底栏|恢复默认设置/.test(customize.text),
      'Customize sidebar should only keep quick nav visibility/order controls');
    const placement = await run(`(() => {
      const side = $('.side').getBoundingClientRect();
      const pop = $('.side-custom-pop').getBoundingClientRect();
      return { left: pop.left, sideRight: side.right, top: pop.top, viewport: innerHeight };
    })()`);
    assert.ok(placement.left >= placement.sideRight - 4 && placement.top >= 0 && placement.top < placement.viewport,
      'The shortcut organizer opens beside the rail inside the viewport: ' + JSON.stringify(placement));
    await snap('sidebar-customize');

    // Unpinning and pinning use the same persisted order.
    await run("$('.sc-section[data-section=pinned] .sc-row[data-nav=media] .sc-pin').click()");
    await until("all('.sc-section[data-section=pinned] .sc-row').length === 0 && all('.sc-section[data-section=hidden] .sc-row').map(row => row.dataset.nav).join(',') === 'video,media'");
    await run("$('.sc-section[data-section=hidden] .sc-row[data-nav=media] .sc-pin').click()");
    await until("all('.sc-section[data-section=pinned] .sc-row').map(row => row.dataset.nav).join(',') === 'media' && all('.sc-section[data-section=hidden] .sc-row').map(row => row.dataset.nav).join(',') === 'video'");

    // Dragging a hidden shortcut into the pinned section pins it too.
    await run(`(() => {
      const grip = $('.sc-section[data-section="hidden"] .sc-row[data-nav="video"] .sc-grip');
      const dataTransfer = new DataTransfer();
      grip.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer }));
      const list = $('.sc-section[data-section="pinned"] .sc-list');
      const bounds = list.getBoundingClientRect();
      const clientY = bounds.bottom - 1;
      list.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer, clientY }));
      list.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer, clientY }));
    })()`);
    await until("all('.sc-section[data-section=pinned] .sc-row').map(row => row.dataset.nav).join(',') === 'media,video' && all('.sc-section[data-section=hidden] .sc-row').length === 0");
    await run("press('Escape')");
    await until("!$('.side-custom-pop') && document.activeElement.dataset.page === 'more'");
    await load();
    assert.deepEqual(await run("all('.side-nav-row').map(el => el.dataset.page)"), ['media', 'video', 'more']);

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
    await until("$('.home-scope').textContent.includes('safina') && !$('.home-scope').textContent.includes('C:/Demo')");
    await click('.side-new-chat');
    await until("$('.home-scope').textContent.includes('safina') && document.activeElement === $('.home textarea')");
    await click('.chat-create');
    await until("$('.home-scope').textContent.includes('safina') && document.activeElement === $('.home textarea')");
    await run("document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', ctrlKey: true, bubbles: true, cancelable: true }))");
    await until("$('.home-scope').textContent.includes('safina') && document.activeElement === $('.home textarea')");
    await run("$('.home-scope').click()");
    await until("$('.ui-select-pop [role=option]')");
    await run("all('.ui-select-option')[0].click()");
    await until("$('.home-scope').textContent.includes('默认工作区') && !$('.home-scope').textContent.includes('C:/Demo') && !$('.ui-select-pop')");
    await click('.chat-create');
    await until("$('.home-scope').textContent.includes('默认工作区') && document.activeElement === $('.home textarea')");
    assert.deepEqual(await run('chats()'), created.slice(1));
    await click('.chat-options');
    await click('[data-action=chat-generated]');
    await click('.chat-options');
    await click('[data-action=chat-recent]');
    assert.deepEqual(await run('chats()'), latest);
    assert.ok(await run("!!$('.proj-create') && !$('.proj-list .side-empty-btn')"),
      'Projects header exposes the hover add-project action without a duplicate empty-state button');

    // Large histories must stay searchable past both initial page sizes.
    await run(`
      localStorage.setItem('fixture-large', '1');
      localStorage.removeItem('safina:project-list-v1');
      localStorage.setItem('safina:pinned-v1', JSON.stringify([{kind: 'session', id: 'history-0'}]));
    `);
    win.setContentSize(1250, 890);
    await load();
    await until("$('.is-pinned-row .thread-origin')?.textContent === 'safina' && chats().length === 10 && !$('.proj-children')");
    await click('.proj-row');
    await until("$('.proj-children .side-show-more span')?.textContent === '795'");
    assert.ok(await run("all('.thread').length < 30 && !threads().includes('设计规范与组件库')"));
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
    await page.insertText('DEMO\\safina ＱＷＥＮ [v2]');
    await until("threads()[0] === '设计稿归档 [v2]' && all('.thread').length === 1");
    await run("press('Enter')");
    await until("!$('.side-search') && $('.thread.active .thread-title')?.textContent === '设计稿归档 [v2]' && $('.md')");
    assert.ok(await run("all('.thread').length < 30 && !$('.thread.active').closest('.side-wrap').inert"));
    await snap('sidebar-current');
    await hover('.thread.active');
    const options = '.thread.active + .thread-options';
    await until("getComputedStyle($('.thread.active + .thread-options')).opacity === '1'");
    const activeFit = await run(`({
      title: rect('.thread.active .thread-title').width,
      row: rect('.thread.active').width,
      titleText: $('.thread.active .thread-title')?.textContent,
    })`);
    assert.ok(activeFit.title > activeFit.row * 0.6 && activeFit.title > 100, JSON.stringify(activeFit));
    await click(options);
    await until("$('.sidebar-menu [data-action=rename]') && $('.thread-options[aria-expanded=true]')");
    await snap('sidebar-menu');
    await run("press('Escape')");
    await until("document.activeElement.matches('.thread-options') && !$('.sidebar-menu')");
    await click('.proj-row');
    await until("$('.proj-row.has-active')?.ariaExpanded === 'false'");
    await click('.side-rail-toggle');
    await until("$('.app.rail-collapsed') && !$('.side-wrap') && !$('.side-nav-row')"
      + " && $('.tb-left-chrome .tb-rail-toggle') && $('.tb-left-chrome .tb-new-chat')");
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
    await click('.side-search-btn');
    await until("!$('.side-search') && $('.chat-create')");
    await click('.chat-create');
    await until("$('.home') && !$('.side-back-btn').disabled && $('.side-forward-btn').disabled");
    await click('.chat-list .thread');
    await until("!$('.home') && $('.thread.active')");
    const visitedTitle = await run("$('.thread.active .thread-title').textContent");
    await click('.side-back-btn');
    await until("$('.home') && !$('.side-forward-btn').disabled");
    await click('.side-forward-btn');
    await until("!$('.home') && $('.thread.active .thread-title')?.textContent === " + JSON.stringify(visitedTitle));
    await click('.side-back-btn');
    await until("$('.home')");
    const winHeader = await run(`(() => {
      const bar = $('.side-top-bar');
      const wrap = $('.side-wrap').getBoundingClientRect();
      const toggle = $('.side-rail-toggle').getBoundingClientRect();
      const back = $('.side-back-btn').getBoundingClientRect();
      const forward = $('.side-forward-btn').getBoundingClientRect();
      const search = $('.side-search-btn').getBoundingClientRect();
      return {
        height: Math.round(bar.getBoundingClientRect().height),
        paddingLeft: getComputedStyle(bar).paddingLeft,
        toolsDisplay: getComputedStyle($('.side-head-tools')).display,
        toggleLeft: Math.round(toggle.left),
        toggleGap: Math.round(back.left - toggle.right),
        forwardGap: Math.round(forward.left - back.right),
        searchGap: Math.round(search.left - forward.right),
        order: toggle.right <= back.left && back.right <= forward.left && forward.right <= search.left,
        searchInset: Math.round(wrap.right - search.right),
      };
    })()`);
    assert.ok(winHeader.height === 44 && winHeader.paddingLeft === '20px'
      && winHeader.toolsDisplay === 'contents' && winHeader.toggleLeft === 20
      && winHeader.toggleGap === 1 && winHeader.forwardGap === 1
      && winHeader.searchGap > 50 && winHeader.order
      && Math.abs(winHeader.searchInset - 15) <= 1,
      'The sidebar toolbar keeps back/forward beside the toggle and search at the right: '
        + JSON.stringify(winHeader));
    const macHeader = await run(`(async () => {
      const app = $('.app');
      const wrapEl = $('.side-wrap');
      const barEl = $('.side-top-bar');
      const savedWidth = wrapEl.style.width;
      const savedTransition = wrapEl.style.transition;
      const settle = () => new Promise(resolve => setTimeout(resolve, 40));
      const read = () => {
        const wrap = wrapEl.getBoundingClientRect();
        const toggle = $('.side-rail-toggle').getBoundingClientRect();
        const back = $('.side-back-btn').getBoundingClientRect();
        const forward = $('.side-forward-btn').getBoundingClientRect();
        const search = $('.side-search-btn').getBoundingClientRect();
        const searchStyle = getComputedStyle($('.side-search-btn'));
        const centerY = el => el.top + el.height / 2;
        return {
          brand: Boolean($('.side-brand-title, .side-brand-btn')),
          barHeight: Math.round(barEl.getBoundingClientRect().height),
          barPad: getComputedStyle(barEl).paddingLeft,
          barPadTop: getComputedStyle(barEl).paddingTop,
          barPadBottom: getComputedStyle(barEl).paddingBottom,
          toolsDisplay: getComputedStyle($('.side-head-tools')).display,
          toggleLeft: Math.round(toggle.left),
          toggleCenterY: Math.round(toggle.top + toggle.height / 2),
          leftGap: Math.round(back.left - toggle.right),
          forwardGap: Math.round(forward.left - back.right),
          searchGap: Math.round(search.left - forward.right),
          sameRow: [back, forward, search].every(el => Math.abs(centerY(el) - centerY(toggle)) <= 2),
          order: toggle.right <= back.left && back.right <= forward.left && forward.right <= search.left,
          inside: toggle.left >= wrap.left && search.right <= wrap.right,
          top: Math.round(toggle.top),
          fourButtons: ['.side-rail-toggle', '.side-back-btn', '.side-forward-btn', '.side-search-btn']
            .every(selector => $(selector) && $(selector).offsetParent)
            && !$('.side-new-chat-btn') && !$('.rail-customize-btn'),
          searchFrame: searchStyle.borderTopWidth === '0px' && searchStyle.borderRightWidth === '0px'
            && searchStyle.backgroundColor === 'rgba(0, 0, 0, 0)',
        };
      };
      app.classList.add('platform-mac');
      await settle();
      const narrow = read();
      wrapEl.style.transition = 'none';
      wrapEl.style.width = '360px';
      await settle();
      const wide = read();
      wrapEl.style.width = '212px';
      await settle();
      const tightest = read();
      wrapEl.style.width = savedWidth;
      void wrapEl.getBoundingClientRect();
      wrapEl.style.transition = savedTransition;
      app.classList.add('is-fullscreen');
      await settle();
      const fullscreenLeft = $('.side-rail-toggle').getBoundingClientRect().left;
      app.classList.remove('platform-mac', 'is-fullscreen');
      await settle();
      return { narrow, wide, tightest, fullscreenLeft: Math.round(fullscreenLeft) };
    })()`);
    assert.equal(macHeader.narrow.brand, false, 'The pure toolbar has no wordmark');
    assert.equal(macHeader.narrow.barHeight, 44, JSON.stringify(macHeader));
    assert.equal(macHeader.narrow.barPad, '91px');
    assert.equal(macHeader.narrow.barPadTop, '2px');
    assert.equal(macHeader.narrow.barPadBottom, '0px');
    assert.equal(macHeader.narrow.toggleCenterY, 23);
    assert.equal(macHeader.narrow.toolsDisplay, 'contents');
    assert.equal(macHeader.narrow.toggleLeft, 91, JSON.stringify(macHeader));
    assert.equal(macHeader.fullscreenLeft, 20);
    assert.equal(macHeader.narrow.order, true, 'The toolbar keeps toggle, back, forward and search in order');
    assert.equal(macHeader.narrow.inside, true);
    assert.equal(macHeader.narrow.fourButtons, true, 'The sidebar top has exactly those four buttons');
    assert.equal(macHeader.narrow.searchFrame, true, 'Search has no frame');
    assert.ok(macHeader.narrow.sameRow, 'The toolbar buttons share one row');
    assert.ok(macHeader.narrow.top <= 34, 'The toolbar sits at the top of the sidebar');
    assert.equal(macHeader.narrow.leftGap, 1, 'Toggle and back sit together: ' + JSON.stringify(macHeader));
    assert.equal(macHeader.narrow.forwardGap, 1, 'Back and forward sit together: ' + JSON.stringify(macHeader));
    assert.equal(macHeader.wide.leftGap, macHeader.narrow.leftGap);
    assert.ok(macHeader.wide.searchGap > 50,
      'Search stays at the far right of the macOS toolbar: ' + JSON.stringify(macHeader));
    assert.equal(macHeader.tightest.inside, true, 'The toolbar still fits at the minimum rail width');
    assert.equal(macHeader.tightest.order, true);
    assert.equal(macHeader.tightest.fourButtons, true);
    assert.ok(macHeader.tightest.leftGap >= 0 && macHeader.tightest.forwardGap >= 0,
      'The minimum rail width does not overlap the navigation buttons');
    await click('.side-wrap .side-rail-toggle');
    await until("$('.app.rail-collapsed') && !$('.side-wrap')");
    await wait(250);
    const collapsed = await run(`(() => {
      const app = $('.app');
      const read = () => {
        const titlebar = $('.titlebar');
        return {
          side: Boolean($('.side-wrap')),
          railIcons: Boolean($('.side-nav-row')),
          home: titlebar.classList.contains('is-home'),
          controls: all('.tb-left-chrome .icon-btn').map(el => el.className),
          paddingLeft: getComputedStyle(titlebar).paddingLeft,
          height: Math.round(titlebar.getBoundingClientRect().height),
        };
      };
      app.classList.add('platform-mac');
      const mac = read();
      app.classList.add('is-fullscreen');
      const fullscreen = read();
      app.classList.remove('platform-mac', 'is-fullscreen');
      const win = read();
      return { mac, fullscreen, win };
    })()`);
    for (const state of [collapsed.mac, collapsed.fullscreen, collapsed.win]) {
      assert.equal(state.side, false, 'The folded sidebar is removed, not a 52px rail');
      assert.equal(state.railIcons, false, 'No sidebar icons remain at the far left');
      assert.equal(state.home, true, 'The default no-conversation home keeps its floating titlebar');
      assert.equal(state.controls.length, 2, 'Only the sidebar toggle and new-chat button remain');
      assert.ok(state.controls.every(name => name.includes('tb-rail-toggle') || name.includes('tb-new-chat')));
      assert.equal(state.height, 44);
    }
    assert.equal(collapsed.mac.paddingLeft, '91px', 'macOS reserves room for the window controls');
    assert.equal(collapsed.fullscreen.paddingLeft, '20px');
    assert.equal(collapsed.win.paddingLeft, '20px', 'Windows matches fullscreen macOS');

    // Old configs that still mention removed shortcuts load safely; retained
    // choices survive and More only shows what is left.
    await run(`localStorage.setItem('safina:sidebar-config-v3', JSON.stringify({
      navOrder: ['board', 'schedule', 'media', 'video', 'packages', 'more'],
      visibleNavItems: { board: false, schedule: false, media: true, video: true, packages: false, more: true },
      includeGeneratedInRecents: true,
    }))`);
    await load();
    assert.deepEqual(await run("all('.side-nav-row').map(el => el.dataset.page)"),
      ['media', 'video', 'more'], 'Removed shortcuts are pruned from saved nav config');
    await click('[data-page=more]');
    await until("document.activeElement.dataset.action === 'customize'");
    assert.deepEqual(await run("all('.sidebar-menu button').map(el => el.textContent)"),
      ['自定义边栏'], 'More still opens the sidebar organizer with every shortcut pinned');

    // Without sessions both sections start expanded; the empty side folds as
    // soon as the other side has sessions, and a manual choice sticks.
    await run("localStorage.setItem('fixture-empty', '1'); localStorage.removeItem('fixture-chats'); localStorage.removeItem('fixture-large'); localStorage.removeItem('safina:pinned-v1'); localStorage.removeItem('safina:project-list-v1'); localStorage.removeItem('safina:chat-list-v1')");
    await reload();
    await until("!!$('.proj-list .side-empty') && !!$('.chat-list .side-empty')");
    assert.ok(await run("$('.proj-heading').ariaExpanded === 'true' && $('.chat-heading').ariaExpanded === 'true'"),
      'both sections start expanded when there are no sessions');
    await run("localStorage.removeItem('fixture-empty')");
    await load();
    assert.ok(await run("$('.proj-heading').ariaExpanded === 'true' && !!$('.proj-list') && $('.chat-heading').ariaExpanded === 'false' && !$('.chat-list')"),
      'an empty chat list folds once projects have sessions');
    await click('.chat-heading');
    await until("!!$('.chat-list .side-empty')");
    await load();
    assert.ok(await run("$('.chat-heading').ariaExpanded === 'true' && !!$('.chat-list')"),
      'a manual expansion is kept after reload');
    await run("localStorage.removeItem('safina:project-list-v1'); localStorage.removeItem('safina:chat-list-v1'); localStorage.setItem('fixture-chats', '1'); localStorage.setItem('fixture-chats-only', '1')");
    await reload();
    await until("chats().length > 0 && $('.proj-heading').ariaExpanded === 'false'");
    assert.ok(await run("!$('.proj-list') && $('.chat-heading').ariaExpanded === 'true' && !!$('.chat-list')"),
      'an empty project list folds once chats have sessions');
    await run("localStorage.removeItem('fixture-chats-only')");
    await load();
    assert.ok(await run("$('.proj-heading').ariaExpanded === 'true' && $('.chat-heading').ariaExpanded === 'true' && !!$('.proj-list') && !!$('.chat-list')"),
      'both sections stay expanded when both have sessions');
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
