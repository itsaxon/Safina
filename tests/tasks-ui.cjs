// Offscreen regression test with a real task controller and synthetic sessions.
const { app, BrowserWindow, ipcMain } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { TaskController } = require('../dist/main/tasks.js');
const { taskChannels } = require('../dist/shared/tasks.js');

app.disableHardwareAcceleration();
const out = path.resolve('.test-build', 'ui');
fs.mkdirSync(out, { recursive: true });
app.setPath('userData', path.join(out, 'task-profile'));
app.on('window-all-closed', () => {});
const root = fs.mkdtempSync(path.join(out, 'task-fixture-'));
const cwd = path.join(root, 'safina');
fs.mkdirSync(cwd);
const calls = [];
const stopped = [];
let sequence = 0;
const host = {
  async listSessions() { return []; },
  async create(input) { return { ...input, id: 'chat-' + ++sequence }; },
  async prompt(id, text) { calls.push({ id, text }); },
  async getTranscript(id) {
    return [
      { kind: 'message', seq: 1, role: 'user', text: calls.find((call) => call.id === id)?.text },
      { kind: 'message', seq: 2, role: 'assistant', text: id === 'chat-1' ? '已生成本周的项目进展摘要。' :
        id === 'chat-3' ? '已更新安装说明和 Windows 常见问题。' : '已补充 Windows 下的卸载步骤，并核对了安装说明。' },
    ];
  },
  async closeSession() {},
  async abort(id) { stopped.push(id); },
};

async function verify(tasks, dark) {
  const win = new BrowserWindow({
    show: false, width: dark ? 840 : 1280, height: dark ? 570 : 800,
    useContentSize: true, frame: false,
    webPreferences: {
      preload: path.join(__dirname, 'tasks-ui-preload.cjs'), sandbox: false, contextIsolation: true,
      partition: 'test-tasks-' + dark, offscreen: true, backgroundThrottling: false,
      additionalArguments: dark ? ['--tasks-dark'] : [],
    },
  });
  const page = win.webContents;
  const errors = [];
  page.on('console-message', (event) => { if (event.level === 'error') errors.push(event.message); });
  const run = (js) => page.executeJavaScript(js);
  const until = async (js) => {
    for (let n = 0; n < 150; n++) {
      if (await run('Boolean(' + js + ')')) return;
      await delay(25);
    }
    throw Error(js + ' timed out\n' + await run('document.body.innerText') + '\n' + errors.join('\n'));
  };
  const snap = async (name) => {
    await delay(180);
    page.invalidate();
    await delay(100);
    fs.writeFileSync(path.join(out, name + '.png'), (await page.capturePage()).toPNG());
  };
  const navigate = async view => {
    await until("$('.side-nav-row[data-page=" + view + "]') || $('.side-nav-row[data-page=more]')");
    if (await run("!!$('.side-nav-row[data-page=" + view + "]')")) {
      await run("$('.side-nav-row[data-page=" + view + "]').click()");
    } else {
      await run("$('.side-nav-row[data-page=more]').click()");
      await until("$('.sidebar-menu [data-action=" + view + "]')");
      await run("$('.sidebar-menu [data-action=" + view + "]').click()");
    }
    await until("$('.task-board[data-view=" + view + "] .task-new:not(:disabled)')");
    assert.equal(await run("!!$('.task-tabs')"), false);
  };
  const choose = async (selector, value) => {
    await run(`$(${JSON.stringify(selector)}).scrollIntoView({block:'center'}); $(${JSON.stringify(selector)}).click()`);
    const target = JSON.stringify('.ui-select-option[data-value="' + value + '"]');
    await until(`$(${target})`);
    assert.ok(await run(`(() => {
      const row = $(${target});
      const r = row.getBoundingClientRect();
      return row.contains(document.elementFromPoint(r.left + 10, r.top + r.height / 2));
    })()`), selector + ' must open above its container');
    await run(`$(${target}).click()`);
    await until("!$('.ui-select-pop')");
  };
  try {
    await win.loadFile(path.resolve(process.env.SAFINA_TEST_RENDERER || 'dist/renderer', 'index.html'));
    await run(`
      window.$ = (sel) => document.querySelector(sel);
      window.all = (sel) => [...document.querySelectorAll(sel)];
      window.fill = (sel, value) => {
        const el = $(sel);
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, value);
        el.dispatchEvent(new Event('input', {bubbles: true}));
      };
      window.weekly = () => all('.task-card, .task-schedule-row').find(el => el.innerText.includes('项目进展周报'));
      window.clickWeekly = sel => weekly().querySelector(sel).click();
      void 0;
    `);
    await navigate('board');
    assert.equal(await run("document.documentElement.dataset.theme"), dark ? 'dark' : 'light');
    assert.equal(await run("all('.task-column').length"), 5);
    assert.equal(await run("!!$('.task-tabs, .task-schedule-row')"), false);
    if (dark) {
      assert.equal(await run("$('.task-toolbar h1').innerText.trim()"), 'Task board');
      assert.equal(await run("$('.task-board').scrollWidth <= $('.task-board').clientWidth"), true);
      await snap('board-narrow-dark');
      await navigate('schedule');
      await until("$('.task-schedule-row')");
      await run("$('.task-new').click()");
      await until("$('.task-dialog[open]')");
      assert.equal(await run("$('.task-dialog-footer').getBoundingClientRect().bottom <= innerHeight"), true);
      assert.equal(await run("$('.task-dialog').scrollWidth <= $('.task-dialog').clientWidth"), true);
      assert.match(await run("$('.task-permissions').innerText"), /permissions/);
      assert.equal(await run("$('.task-permissions').getBoundingClientRect().bottom <= $('.task-dialog-footer').getBoundingClientRect().top"), true);
      assert.equal(await run("$('.task-form-scroll').getBoundingClientRect().bottom <= $('.task-permissions').getBoundingClientRect().top"), true);
      await snap('task-editor-dark');
      await run("$('.task-form-scroll').scrollTop = $('.task-form-scroll').scrollHeight");
      await until("$('.task-model-options').getBoundingClientRect().bottom <= $('.task-permissions').getBoundingClientRect().top");
      await choose('[name=schedule]', 'weekly');
      await until("$('.task-week')");
      await run("$('.task-dialog-header button').click()");
      await until("!$('.task-dialog')");
      await navigate('board');
      await navigate('schedule');
      await until("$('.task-schedule-row')");
      assert.deepEqual(errors, []);
      return;
    }

    await snap('board-empty');
    await run("$('.task-new').click()");
    await until("$('.task-editor') && $('input[name=cwd]').value");
    assert.equal(await run("!!$('[name=schedule], [name=time], [name=at]')"), false);
    await run(`fill('[name=title]', '整理使用手册'); fill('[name=prompt]', '更新安装说明，补充 Windows 下的常见问题。');
      fill('[name=checklist]', '安装说明完整')`);
    await choose('[name=priority]', 'high');
    await run("$('.task-submit').click()");
    await until("$('[data-status=todo] .task-card') && !$('.task-editor')");
    await choose('.task-move', 'doing');
    await until("$('[data-status=doing] .task-card')");
    await navigate('schedule');
    assert.equal(await run("!!$('.task-card, .task-column, .task-schedule-row')"), false);
    await run("$('.task-new').click()");
    await until("$('.task-editor') && $('input[name=cwd]').value");
    assert.equal(await run("!!$('[name=status], [name=priority], [name=checklist], .task-editor select, .task-editor datalist')"), false);
    await run(`fill('[name=title]', '整理周报'); fill('[name=prompt]', '汇总本周已合并的变更和待跟进事项。');
      void 0`);
    await choose('[name=schedule]', 'once');
    await until("$('[name=at]')");
    await run("fill('[name=at]', '2001-01-01T11:00'); $('.task-submit').click()");
    await until("$('.task-dialog-error')");
    assert.equal((await tasks.list()).length, 1);
    await choose('[name=schedule]', 'weekly');
    await until("$('.task-week')");
    await run("$('.task-weekdays').click()");
    await until("all('.task-week button[aria-pressed=true]').length === 5");
    await run(`all('.task-week button[aria-pressed]').forEach((el,i) => {
      if ((el.getAttribute('aria-pressed') === 'true') !== (i === 4)) el.click();
    }); fill('[name=time]', '16:00')`);
    assert.match(await run("$('.task-permissions').innerText"), /权限/);
    await run("$('.task-submit').click()");
    await until("$('.task-schedule-row') && !$('.task-editor')");
    assert.deepEqual((await tasks.list())[0].schedule, { kind: 'weekly', time: '16:00', weekdays: [5] });
    await run("$('.task-edit').click()");
    await until("$('.task-editor')");
    await run("fill('[name=title]', '项目进展周报'); $('.task-submit').click()");
    await until("weekly() && !$('.task-editor')");
    await until("$('.task-schedule-row')");
    await run("clickWeekly('.task-pause')");
    await until("weekly().innerText.includes('已暂停')");
    assert.equal((await tasks.list())[0].nextRunAt, undefined);
    await run("clickWeekly('.task-pause')");
    await until("weekly().innerText.includes('下次运行')");
    await run("clickWeekly('.task-run')");
    await until("$('.task-run-confirm')");
    assert.equal(calls.length, 0);
    await run("$('.task-run-confirm').click()");
    await until("$('.task-cancel') && $('.task-open-chat')");
    assert.equal(calls[0].text, '汇总本周已合并的变更和待跟进事项。');
    tasks.onSessionEvent({ sessionId: 'chat-1', kind: 'raw', event: { type: 'agent_settled' } });
    await until("$('.task-run-status.is-success')");
    await run("$('.task-result').click()");
    await until("$('.task-run-body')?.innerText.includes('已生成本周')");
    await run("$('.task-dialog-header button').click()");
    await until("!$('.task-dialog')");

    const save = (title, prompt, schedule, status = 'todo', priority) => tasks.save({ title, prompt, cwd, schedule, status, priority });
    await save('检查依赖更新', '列出有新版本的依赖，标注可能不兼容的改动。', {kind:'weekly', time:'10:00', weekdays:[1,3]});
    const daily = await save('每日构建检查', '检查桌面端构建日志，汇总失败原因和建议。', {kind:'daily', time:'09:00'});
    await tasks.run(daily.id);
    await until("all('.task-schedule-row').length === 3 && $('.task-cancel')");
    await snap('schedule');
    await run("$('.task-cancel').click()");
    await until("$('.task-run-status.is-cancelled')");
    assert.deepEqual(stopped, ['chat-2']);
    await navigate('board');
    await until("all('.task-card').length === 1");
    assert.equal(await run("!!weekly()"), false);
    await run("$('.task-run').click()");
    await until("$('.task-run-confirm')");
    await run("$('.task-run-confirm').click()");
    await until("$('.task-cancel') && $('.task-open-chat')");
    assert.match(calls[2].text, /安装说明完整/);
    tasks.onSessionEvent({ sessionId: 'chat-3', kind: 'raw', event: { type: 'agent_settled' } });
    await until("$('[data-status=review] .task-review')");
    await run("$('.task-review').click()");
    await until("$('.task-approve:disabled')");
    await run("$('.task-return').click()");
    await until("$('.task-return-field textarea')");
    await run("fill('.task-return-field textarea', '补充卸载说明'); $('.task-return-confirm').click()");
    await until("$('[data-status=todo] .task-returned')");
    await run("$('.task-run').click()");
    await until("$('.task-run-confirm')");
    await run("$('.task-run-confirm').click()");
    await until("$('.task-cancel') && $('.task-open-chat')");
    assert.match(calls[3].text, /补充卸载说明/);
    tasks.onSessionEvent({ sessionId: 'chat-4', kind: 'raw', event: { type: 'agent_settled' } });
    await until("$('[data-status=review] .task-review')");
    await save('导入旧版配置', '确认旧版偏好设置的兼容范围。', null, 'planning', 'low');
    await save('改进空白页', '整理无项目时的导航和输入体验。', null, 'todo');
    const active = await save('核对项目依赖', '检查依赖和当前版本是否兼容。', null, 'todo', 'high');
    await tasks.run(active.id);
    await save('统一中文文案', '核对菜单、弹窗及错误提示。', null, 'done');
    await until("all('.task-card').length === 5 && $('.task-cancel')");
    await snap('board');
    await tasks.cancel(active.id);
    await run("$('.task-review').click()");
    await until("$('.task-approve:disabled') && $('.task-history')");
    await snap('board-review');
    await run("$('.task-checks input').click()");
    await until("$('.task-approve:not(:disabled)')");
    await run("$('.task-approve').click()");
    await until("all('[data-status=done] .task-card').length === 2");
    await choose('[name=priorityFilter]', 'high');
    await until("all('.task-card').length === 2");
    await choose('[name=priorityFilter]', '');
    await run("fill('.task-search input', '使用手册')");
    await until("all('.task-card').length === 1");
    await run("$('.task-search button').click()");
    await until("all('.task-card').length === 5");
    await run("$('.task-edit').click()");
    await until("$('.task-delete')");
    await run("$('.task-delete').click()");
    await until("$('.task-delete-confirm')");
    assert.equal((await tasks.list()).length, 8);
    await run("$('.task-delete-confirm').click()");
    await until("all('.task-card').length === 4");
    await navigate('schedule');
    await run("clickWeekly('.task-open-chat')");
    await until("$('.msg-assistant')?.innerText.includes('已生成本周')");
    assert.deepEqual(errors, []);
  } finally {
    win.destroy();
  }
}

app.whenReady().then(async () => {
  const controller = new TaskController(host, {
    file: path.join(root, 'tasks.json'), autoSchedule: false,
    onChange: (items) => BrowserWindow.getAllWindows().forEach((w) => w.webContents.send(taskChannels.change, items)),
  });
  for (const key of ['list', 'save', 'move', 'remove', 'run', 'cancel', 'setPaused']) {
    ipcMain.handle(taskChannels[key], (_, ...args) => controller[key](...args));
  }
  ipcMain.handle('fixture:folder', () => cwd);
  ipcMain.handle('fixture:transcript', (_, id) => host.getTranscript(id));
  try {
    await verify(controller, false);
    await verify(controller, true);
  } finally {
    await controller.close();
    assert.equal(path.dirname(root), out);
    assert.match(path.basename(root), /^task-fixture-/);
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 });
  }
  console.log('Task board and schedule UI passed');
  app.exit(0);
}).catch((error) => {
  console.error(error);
  app.exit(1);
});
