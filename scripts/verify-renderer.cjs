// Run against a fresh, isolated Safine smoke profile only:
// node scripts/verify-renderer.cjs [loopback-port] [timeout-seconds]
const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');

const port = Number(process.argv[2] || 9445);
const seconds = Number(process.argv[3] || 45);
const origin = 'safine-media://studio';

async function connect() {
  assert.ok(Number.isInteger(port) && port > 0 && port <= 65535, 'Invalid loopback port');
  assert.ok(Number.isFinite(seconds) && seconds >= 5, 'Allow at least five seconds');
  assert.equal(typeof WebSocket, 'function', 'Use Node.js 22.4+ with WebSocket');
  const response = await fetch(`http://127.0.0.1:${port}/json/list`, {
    redirect: 'error', signal: AbortSignal.timeout(5000),
  });
  const targets = (await response.json()).filter(target => target.type === 'page' &&
    /^file:\/\/.*\/dist\/renderer\/index\.html(?:[?#].*)?$/.test(target.url));
  assert.equal(targets.length, 1, 'Expected one packaged Safine page on the selected port');
  const url = new URL(targets[0].webSocketDebuggerUrl);
  assert.equal(url.origin, `ws://127.0.0.1:${port}`);
  assert.equal(url.pathname, '/devtools/page/' + targets[0].id);
  const socket = new WebSocket(url);
  const pending = new Map();
  const contexts = new Map();
  const errors = [];
  let sequence = 0;
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const id = ++sequence;
    const timeout = setTimeout(() => {
      pending.delete(id);
      reject(new Error('DevTools did not respond to ' + method));
    }, 5000);
    pending.set(id, message => {
      clearTimeout(timeout);
      if (message.error) reject(new Error(method + ': ' + message.error.message));
      else resolve(message.result);
    });
    socket.send(JSON.stringify({ id, method, params, sessionId }));
  });

  socket.addEventListener('message', ({ data }) => {
    const { id, method, params, sessionId, ...reply } = JSON.parse(data);
    if (id) {
      pending.get(id)?.(reply);
      pending.delete(id);
    } else if (method === 'Target.attachedToTarget' && params.targetInfo.type === 'iframe') {
      // Chromium may put cross-origin studio frames in separate processes.
      void send('Runtime.enable', {}, params.sessionId).catch(error => errors.push(error.message));
    } else if (method === 'Runtime.executionContextCreated') {
      const context = params.context;
      if (context.auxData?.isDefault && context.origin === origin) {
        contexts.set(sessionId + ':' + context.id, { id: context.id, sessionId });
      }
    } else if (method === 'Runtime.executionContextDestroyed') {
      contexts.delete(sessionId + ':' + params.executionContextId);
    } else if (method === 'Runtime.executionContextsCleared' || method === 'Target.detachedFromTarget') {
      const owner = method === 'Target.detachedFromTarget' ? params.sessionId : sessionId;
      for (const [key, context] of contexts) if (context.sessionId === owner) contexts.delete(key);
    } else if (method === 'Runtime.exceptionThrown') {
      const info = params.exceptionDetails;
      errors.push(info.exception?.description?.split('\n')[0] || info.text);
    }
  });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { socket.close(); reject(Error('DevTools connection timed out')); }, 5000);
    socket.addEventListener('open', () => { clearTimeout(timer); resolve(); }, { once: true });
    socket.addEventListener('error', () => { clearTimeout(timer); reject(Error('DevTools connection failed')); });
  });
  const evaluate = async (expression, context) => {
    const result = await send('Runtime.evaluate', {
      expression, contextId: context?.id, awaitPromise: true, returnByValue: true,
    }, context?.sessionId);
    if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description || 'Renderer check failed');
    return result.result.value;
  };
  return { socket, send, contexts, errors, evaluate };
}

async function verify() {
  const { socket, send, contexts, errors, evaluate } = await connect();
  const deadline = Date.now() + seconds * 1000;
  async function waitFor(label, check) {
    while (Date.now() < deadline) {
      if (errors.length) throw Error(errors.join('\n'));
      if (await check()) return;
      await delay(100);
    }
    throw Error('Timed out checking ' + label);
  }
  const until = (label, expression) => waitFor(label, () => evaluate(expression));
  async function click(selector) {
    // Require a visible, enabled button with a clickable center. Use isolated local drafts.
    // Never submit a task, chat or generation request.
    await until(selector, `(() => {
      const button = document.querySelector(${JSON.stringify(selector)});
      if (!button || button.disabled) return false;
      const rect = button.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
      if (!hit || !button.contains(hit)) return false;
      button.click();
      return true;
    })()`);
  }
  // Nav rows collapsed into the More menu by the default sidebar layout.
  async function openNav(page) {
    const row = `.side-nav-row[data-page=${page}]`;
    if (await evaluate(`!!document.querySelector(${JSON.stringify(row)})`)) {
      await click(row);
      return;
    }
    await click('.side-nav-row[data-page=more]');
    const item = `.sidebar-menu [data-action=${page}]`;
    await until('more menu ' + page, `!!document.querySelector(${JSON.stringify(item)})`);
    await click(item);
  }
  async function studio(view, condition) {
    await until(view + ' readiness message', `
      document.querySelector('.media-studio:not([hidden]) iframe:not([hidden])')?.src.endsWith('#${view}') &&
      !document.querySelector('.media-center[role=status]')`);
    await waitFor(view + ' frame content', async () => {
      for (const context of contexts.values()) {
        const ready = await evaluate(`
          location.origin === '${origin}' && document.readyState === 'complete' &&
          document.documentElement.dataset.activeView === '${view}' &&
          typeof window.pi === 'undefined' && typeof window.require === 'undefined' &&
          (${condition})`, context);
        if (ready) return true;
      }
      return false;
    });
  }
  try {
    await send('Runtime.enable');
    await send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
    await until('Safine home', `document.title.startsWith('Safine') &&
      document.querySelector('.side-rail-toggle')?.clientWidth > 0 &&
      document.querySelector('.home .composer textarea:not(:disabled)')?.clientWidth > 0 &&
      document.querySelector('.home-dock .mp-trigger') && document.querySelector('.home-scope') &&
      document.querySelector('.home-center > .home-overview .token-activity .token-heat-cell') &&
      typeof window.pi?.tokenActivity === 'function' &&
      typeof window.pi?.tasks?.list === 'function'`);
    assert.equal(await evaluate('window.pi.tasks.list().then(items => items.length)'), 0,
      'Expected a new, empty smoke profile');
    assert.ok(await evaluate(`document.querySelector('.home-center > .home-overview > .home-avatar-wrap')
      && typeof window.pi.tokenActivity === 'function'`), 'Expected the portrait and pi token activity');
    console.log('  OK  Home, portrait, token activity, sidebar toolbar, composer, model picker and task IPC');
    await click('.side-foot-settings');
    await until('full-width settings', `document.querySelector('.modal-settings')?.clientWidth >= window.innerWidth - 2`);
    await click('#st-tab-appearance');
    await until('theme picker', `Boolean(document.querySelector('.st-preset-trigger'))`);
    await click('.st-close');
    await click('.side-new-chat-btn');
    await openNav('board');
    await until('task board', `document.querySelectorAll('.task-board .task-column').length === 5 &&
      !document.querySelector('.task-tabs') &&
      document.querySelector('.task-board .task-new:not(:disabled)')?.clientWidth > 0 &&
      !document.querySelector('.task-board [role=alert], .task-card')`);
    console.log('  OK  Task board with five empty columns');
    await click('.side-new-chat-btn');
    await openNav('schedule');
    await until('schedule view', `document.querySelector('.task-board[data-view=schedule]') &&
      !document.querySelector('.task-tabs, .task-column') &&
      document.querySelector('.task-empty .task-button:not(:disabled)')?.clientWidth > 0 &&
      !document.querySelector('.task-board [role=alert]')`);
    console.log('  OK  Scheduled tasks and empty state');
    await click('.side-new-chat-btn');
    await click('.side-nav-row[data-page=media]');
    await studio('generate', `document.querySelector('#gen-prompt')?.clientHeight > 0 &&
      document.querySelector('#gen-submit')?.clientWidth > 0 &&
      document.querySelectorAll('#gen-model-menu button[data-gen-model]').length > 0 &&
      document.querySelector('#gen-empty')?.clientHeight > 0 &&
      document.querySelector('#gen-ratio [aria-pressed="true"]')?.clientHeight > 0 &&
      !document.querySelector('#ideas,#history-title,#gen-search') &&
      !document.querySelector('#gen-settings-open,#gen-drawer,#gen-keystate,.gen-led') &&
      document.querySelector('link[rel=stylesheet]')?.getAttribute('href') === 'creator.css' &&
      document.fonts.load('500 13px "Inter Variable"').then(faces => faces.length > 0)`);
    assert.equal(await evaluate("!!document.querySelector('.tb-return')"), false);
    console.log('  OK  Isolated generation frame, prompt and model catalogue');
    await click('.media-selector button:nth-child(2)');
    await studio('prompt', `Boolean(document.querySelector('#grid') && document.querySelector('#favorites'))`);
    await until('empty gallery', `!!document.querySelector('.media-center h2') && !document.querySelector('.media-start')`);
    console.log('  OK  Isolated gallery frame and empty library');
    await openNav('video');
    await until('video studio', `document.querySelector('.video-studio [name=dramaTitle]')?.clientWidth > 0 &&
      document.querySelector('[data-drama=create]')?.disabled && document.querySelector('[data-drama=plan]')?.disabled`);
    await evaluate(`(() => {
      const input = document.querySelector('[name=dramaTitle]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input, 'Offline smoke');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await click('[data-drama=create]');
    await until('saved project', `window.pi.video.load().then(lib => lib.projects[0]?.title === 'Offline smoke')`);
    await click('[data-step=shots]');
    await click('[data-drama=add-shot]');
    await until('manual shot', `window.pi.video.load().then(lib => lib.projects[0].episodes[0].shots.length === 1)`);
    await click('[data-step=edit]');
    await until('edit workspace', `document.querySelector('[data-drama=cut]')?.clientWidth > 0`);
    console.log('  OK  Packaged video studio, project storage, shots and timeline');
    await click('.side-new-chat-btn');
    await until('return home', `Boolean(document.querySelector('.comp-bar .home-scope'))`);
    assert.deepEqual(errors, []);
  } finally {
    socket.close();
  }
}

verify().catch(error => {
  console.error('FAIL  ' + error.message);
  process.exitCode = 1;
});
