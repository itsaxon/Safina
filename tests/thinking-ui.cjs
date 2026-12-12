// Verify live turn feedback with actual streaming React updates and Electron paints.
const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const { mkdirSync, writeFileSync } = require('node:fs');
const { join, resolve } = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');

const out = resolve('.test-build/ui');
const renderer = resolve(process.env.SAFINA_TEST_RENDERER || 'dist/renderer', 'index.html');
mkdirSync(out, { recursive: true });
app.setPath('userData', join(out, 'thinking-profile'));
app.disableHardwareAcceleration();

async function verify() {
  const win = new BrowserWindow({
    show: false, width: 1220, height: 790, useContentSize: true, frame: false,
    webPreferences: {
      preload: join(__dirname, 'ui-preload.cjs'), partition: 'thinking-test',
      offscreen: true, backgroundThrottling: false, additionalArguments: ['--dark-test'],
    },
  });
  const page = win.webContents;
  const run = source => page.executeJavaScript(source);
  async function until(condition) {
    for (let i = 0; i < 125; i++) {
      if (await run(condition)) return;
      await wait(40);
    }
    throw Error('Timed out: ' + condition);
  }
  try {
    await win.loadFile(renderer);
    await run("window.$ = selector => document.querySelector(selector); void 0");
    await until("!!$('.thread')");
    await run("[...document.querySelectorAll('.thread')].find(el => el.innerText.includes('检查项目构建结果')).click()");
    await until("!!$('.msg-assistant .md')");
    page.debugger.attach();
    for (const mode of ['reduce', 'no-preference']) {
      const reduced = mode === 'reduce';
      await page.debugger.sendCommand('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-motion', value: mode }],
      });
      await until(`matchMedia('(prefers-reduced-motion: ${mode})').matches`);
      await run(`
        fixture.event('transcript_reset', { items: [
          {kind:'message', role:'user', seq:1, text:'帮我看一下项目的构建配置。'}
        ] });
        fixture.event('meta', { meta:{status:'running'} });
      `);
      await until("!!$('.thinking-dots i')");
      await wait(120);
      const dots = await run(`[...document.querySelectorAll('.thinking-dots i')].map(el => [
        getComputedStyle(el).animationIterationCount, getComputedStyle(el).animationName
      ])`);
      assert.equal(dots.length, 3);
      for (const dot of dots) assert.deepEqual(dot, ['infinite', reduced ? 'waiting-fade' : 'dot-bounce']);

      await run("fixture.event('thinking_delta', {seq:2, text:'正在检查配置'})");
      await until("!!$('.work-toggle.is-live .spin') && !$('.thinking-dots')");
      await wait(120);
      const rect = await run(`(() => {
        window.ring = $('.work-toggle.is-live .spin');
        window.animation = ring.getAnimations()[0];
        const box = ring.getBoundingClientRect();
        return { x: Math.round(box.x + box.width/2) - 7, y: Math.round(box.y + box.height/2) - 7,
          width: 14, height: 14 };
      })()`);
      assert.equal(await run('animation?.playState'), 'running');
      assert.equal(await run('getComputedStyle(ring).animationDuration'), reduced ? '1.8s' : '0.9s');
      const before = (await page.capturePage(rect)).toBitmap();
      writeFileSync(join(out, 'thinking-' + mode + '-a.png'), (await page.capturePage()).toPNG());
      const movement = await run(`(async () => {
        const start = animation.currentTime;
        const transforms = new Set();
        for (let n = 0; n < 12; n++) {
          fixture.event('thinking_delta', {seq:2, text:'。'});
          await new Promise(done => setTimeout(done, 26));
          transforms.add(getComputedStyle(ring).transform);
        }
        return { count: transforms.size, duration: animation.currentTime - start,
          stable: $('.work-toggle .spin') === ring && ring.getAnimations()[0] === animation };
      })()`);
      assert.ok(movement.stable && movement.count > 2 && movement.duration > 150, JSON.stringify(movement));
      const after = (await page.capturePage(rect)).toBitmap();
      writeFileSync(join(out, 'thinking-' + mode + '-b.png'), (await page.capturePage()).toPNG());
      assert.ok(after.some((byte, i) => Math.abs(byte - before[i]) > 32), 'Progress ring did not repaint');
      console.log('Thinking spinner', mode, movement);

      await run(`
        fixture.event('transcript', {item:{kind:'message', seq:2, role:'assistant', text:'',
          thinking:'正在检查配置', thinkingStreaming:false, streaming:false}});
        window.call = {id:'inspect', name:'read', input:{path:'package.json'}, status:'running'};
        fixture.event('transcript', {item:{kind:'tool', seq:3, call}});
        $('.work-toggle').click();
      `);
      await until("$('.wstep-ico.running .spin')?.getAnimations()[0]?.playState === 'running'");
      await run(`
        fixture.event('transcript', {item:{kind:'tool', seq:3, call:{...call, status:'ok'}}});
        fixture.event('meta', {meta:{status:'idle'}});
      `);
      await until("!$('.work-group .spin') && !$('.thinking-dots') && !!$('.work-ico-muted')");
    }
  } finally {
    if (page.debugger.isAttached()) page.debugger.detach();
    win.destroy();
  }
}

app.whenReady().then(verify).then(() => app.exit(0), error => {
  console.error(error);
  app.exit(1);
});
