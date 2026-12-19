// Exercise the production renderer inside Electron, using an in-memory partition and a fake bridge.
const { app, BrowserWindow } = require('electron');
const { join, resolve } = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const out = resolve('.test-build', 'ui');
fs.mkdirSync(out, { recursive: true });
app.disableHardwareAcceleration();
app.setPath('userData', join(out, 'profile'));
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

async function verify(dark) {
  const win = new BrowserWindow({
    show: false, width: 1220, height: 800, useContentSize: true, frame: false,
    webPreferences: {
      preload: join(__dirname, 'ui-preload.cjs'), partition: 'test-' + dark,
      offscreen: true, backgroundThrottling: false, additionalArguments: dark ? ['--dark-test'] : [],
    },
  });
  const page = win.webContents;
  const errors = [];
  page.on('console-message', (event) => { if (event.level === 'error') errors.push(event.message); });
  const run = (source) => page.executeJavaScript(source).catch(error => {
    throw Error(source + '\n' + error.message + '\n' + errors.join('\n'));
  });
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
    await sleep(120);
    fs.writeFileSync(join(out, name + '.png'), (await page.capturePage()).toPNG());
  };
  const checkToolbar = async () => {
    const layout = await run(`(() => {
      const box = selector => $(selector).getBoundingClientRect();
      const shell = box('.composer-shell');
      const trigger = box('.usage-trigger');
      const send = box('.send-btn');
      const controls = ['.pill-plus-btn', '.usage-trigger', '.mp-trigger', '.queue-btn', '.steer-btn', '.send-btn']
        .filter(selector => $(selector));
      const obscured = controls.filter(selector => {
        const r = box(selector);
        const center = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return !$(selector).contains(center) || r.left < shell.left || r.right > shell.right;
      });
      return {
        obscured, width: shell.width, gap: innerHeight - shell.bottom,
        aligned: Math.abs(trigger.top + trigger.bottom - send.top - send.bottom) < 2,
        between: box('.pill-plus-btn').right <= trigger.left && trigger.right <= box('.mp-trigger').left,
        overflow: $('.comp-bar').scrollWidth - $('.comp-bar').clientWidth,
        position: ((trigger.left + trigger.right) / 2 - shell.left) / shell.width,
      };
    })()`);
    assert.deepEqual(layout.obscured, [], JSON.stringify(layout));
    assert.ok(layout.aligned && layout.between && layout.overflow < 2, JSON.stringify(layout));
    assert.ok(layout.gap >= 10 && layout.gap <= 16, JSON.stringify(layout));
    const align = await run(`(() => {
      const inner = $('.transcript-inner'); const composer = $('.composer');
      if (!inner || !composer) return null;
      const cs = getComputedStyle(inner); const r = inner.getBoundingClientRect(); const c = composer.getBoundingClientRect();
      return { left: r.left + parseFloat(cs.paddingLeft), right: r.right - parseFloat(cs.paddingRight), cl: c.left, cr: c.right };
    })()`);
    if (align) assert.ok(Math.abs(align.left - align.cl) <= 1 && Math.abs(align.right - align.cr) <= 1, JSON.stringify(align));
    return layout;
  };
  const checkReadingLayout = async () => {
    // Measure CSS pixels, so the reading scale stays consistent across Windows DPI settings.
    const text = [
      '先按拍摄日期整理原片，再为选中的照片导出预览图。这样即使换了设备，也可以从文件名找回对应的原片。',
      '## 一、按用途选择格式',
      '| 用途 | 推荐格式 | 保留内容 |\n| --- | --- | --- |\n| 长期保存 | RAW | 原始拍摄数据 |\n| 共享预览 | JPEG | 调整后的画面 |',
      '## 二、整理和导出',
      '1. **保留原片**。复制存储卡中的文件，按拍摄日期建立目录。\n2. **筛选照片**。给需要精修的照片加上星标。\n3. **导出预览**。保留原文件编号，便于接收反馈后查找。',
      '交付前，随机打开几张照片，确认方向和颜色都符合预期。',
    ].join('\n\n');
    await run(`fixture.event('transcript_reset', { items: [
      { kind:'message', role:'user', seq:1, text:'旅行结束后，如何整理照片，方便和朋友分享？', entryId:'q1' },
      { kind:'message', role:'assistant', seq:2, text:${JSON.stringify(text)}, timestamp:new Date(2026, 2, 1, 15, 55).getTime(),
        turnStats:{ model:'demo/deepseek-v4.1-flash', outputTokens:380, durationMs:5000 } }
    ] })`);
    await until("$('.md table') && $('.turn-speed-pill')?.textContent === '76 tok/s'");
    const metrics = await run(`(() => {
      const px = (selector, key) => parseFloat(getComputedStyle($(selector))[key]);
      return {
        width: Math.round($('.md').getBoundingClientRect().width),
        body: px('.md p', 'fontSize'), line: Math.round(px('.md p', 'lineHeight') * 10) / 10,
        weight: getComputedStyle($('.md p')).fontWeight,
        paragraph: px('.md p', 'marginBottom'), title: px('.md h2', 'fontSize'),
        titleGap: px('.md h2', 'marginBottom'),
        listGap: px('.md li', 'marginBottom'), indent: px('.md ol', 'paddingLeft'),
        cell: px('.md td', 'fontSize'), cellPadding: px('.md td', 'paddingTop'),
        rowHeight: Math.round($('.md tbody tr').getBoundingClientRect().height),
        tableBorder: px('.md-table-wrap', 'borderTopWidth'), cellBorder: px('.md td', 'borderRightWidth'),
      };
    })()`);
    assert.deepEqual(metrics, {
      width: 736, body: 13, line: 22.8, weight: '400', paragraph: 4, title: 16, titleGap: 5,
      listGap: 0, indent: 28, cell: 13, cellPadding: 12, rowHeight: 41,
      tableBorder: 0, cellBorder: 0,
    });
    assert.equal(await run("Math.abs($('.md').getBoundingClientRect().left - $('.composer').getBoundingClientRect().left) < 1"), true);
    await snap('typography');
    win.setContentSize(1020, 800);
    await until("innerWidth < 1024 && $('.transcript-inner').getBoundingClientRect().width <= 769");
    assert.equal(await run(`(() => {
      const inner = $('.transcript-inner').getBoundingClientRect();
      const pad = parseFloat(getComputedStyle($('.transcript-inner')).paddingLeft);
      const box = $('.composer').getBoundingClientRect();
      return Math.abs(inner.left + pad - box.left) <= 1 && Math.abs(inner.right - pad - box.right) <= 1;
    })()`), true, 'Answer column and composer stay aligned inside the narrow breakpoint');
    win.setContentSize(1220, 800);
    await until("innerWidth > 1210");
    await run("pi.getTranscript('chat').then(items => fixture.event('transcript_reset', {items}))");
    await until("$('.work-toggle') && !$('.md table')");
  };
  const checkReplyFooter = async () => {
    const parts = "all('.msg-turn-stats > *').map(node => node.textContent)";
    const expected = ['15:55', 'DeepSeek V4.1 Flash', '75 tok/s'];
    const isVisible = "['.msg-actions', '.msg-turn-stats', '.turn-time', '.turn-model', '.turn-speed-pill'].every(selector => $(selector).checkVisibility({opacityProperty:true, visibilityProperty:true}) && $(selector).clientWidth > 0)";
    const move = async hovering => {
      const { left, top } = await run("$('.msg-assistant').getBoundingClientRect().toJSON()");
      page.sendInputEvent({ type: 'mouseMove', x: hovering ? Math.round(left + 25) : Math.round(left - 40), y: Math.round(top + 12) });
      await until("$('.msg-assistant').matches(':hover') === " + hovering);
      assert.deepEqual(await run(parts), expected);
      await until('(' + isVisible + ') === ' + hovering);
      assert.ok(await run("all('.msg-action-btns > button').length === 2 && all('.msg-action-btns > button').every(el => el.checkVisibility({opacityProperty:true, visibilityProperty:true}))"));
    };
    await move(false);
    await move(true);
    await snap(dark ? 'reply-hover-dark' : 'reply-hover');
    await move(false);
    await run("$('.msg-action-btns button').focus()");
    page.sendInputEvent({ type: 'keyDown', keyCode: 'Tab' });
    page.sendInputEvent({ type: 'keyUp', keyCode: 'Tab' });
    await until(isVisible);
    await run("$('.composer textarea').focus()");
    await until('!(' + isVisible + ')');
  };
  const checkTurnNavigation = async () => {
    assert.equal(await run("$('.turn-nav')"), null);
    const rounds = [
      ['想做一本旅行相册，从哪一步开始？', '先按拍摄日期整理原片，再选出最能代表旅程的照片。'],
      ['怎么筛掉重复的照片？', '把同一场景的照片放在一起，优先保留表情自然、光线清楚的那一张。'],
      ['给我一个简单的章节顺序。', '可以从出发、抵达、街头漫步写到返程，按时间顺序串起旅程。'],
      ['封面用哪张照片更好？', '**选一张留白充足的风景照**，把标题放在天空或湖面上，避开画面主体。'],
      ['照片说明应该写什么？', '记录地名、时间，以及只有你知道的那一小段故事。'],
      ['横图和竖图怎么搭配？', '横图适合铺满跨页，竖图可以两张并排，中间留出一致的间距。'],
      ['怎样让整本相册的颜色更统一？', '先确定一张参考图，再把同一组照片的白平衡和对比度调整到接近的范围。'],
      ['导出时需要保留哪些文件？', '保留原片、编辑后的高质量照片，以及方便家人查看的小尺寸预览图。'],
      ['发给朋友时，文件名怎么取？', '用拍摄日期、地点和原片编号命名。比如 `2026-10-12-杭州-032.jpg`，方便之后找到原片。'],
      ['最后帮我列个分享前的检查清单。', '1. 检查照片顺序和说明文字。\n2. 确认分享范围，移除不想公开的位置信息。\n3. 用手机和电脑分别打开预览图，检查画质。'],
    ];
    const history = rounds.flatMap(([question, answer], i) => [
      { kind: 'message', role: 'user', seq: i * 2 + 1, text: question, entryId: 'q' + i },
      { kind: 'message', role: 'assistant', seq: i * 2 + 2, text: answer },
    ]);
    const reset = items => run("fixture.event('transcript_reset', {items:" + JSON.stringify(items) + "})");
    const current = index => "$('.turn-tick[aria-current]') === all('.turn-tick')[" + index + "]";
    const atQuestion = id => "Math.abs($('#question-" + id + "').getBoundingClientRect().top - $('.transcript').getBoundingClientRect().top - 20) < 3";
    const hover = async index => {
      const r = await run("all('.turn-tick')[" + index + "].getBoundingClientRect().toJSON()");
      page.sendInputEvent({ type: 'mouseMove', x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) });
      await until("$('.turn-preview') && all('.turn-tick')[" + index + "].matches(':hover')");
    };
    await reset(history);
    await until("all('.turn-tick').length === 10 && " + current(9));
    await hover(3);
    await until("$('.turn-preview strong').textContent === '封面用哪张照片更好？'");
    assert.ok(await run("$('.turn-preview p').textContent.startsWith('选一张留白充足的风景照')"));
    await snap(dark ? 'turns-dark' : 'turns');
    await run("all('.turn-tick')[3].click()");
    await until(current(3) + ' && ' + atQuestion(7));
    await run("fixture.event('transcript', {item:{kind:'message',role:'assistant',seq:20,text:'新增内容'.repeat(300),streaming:true}})");
    await until("all('.md').at(-1).textContent.startsWith('新增内容')");
    await until(atQuestion(7));
    page.sendInputEvent({ type: 'mouseMove', x: 50, y: 50 });
    await run("all('.turn-tick')[3].focus(); press('ArrowUp')");
    await until("document.activeElement === all('.turn-tick')[2] && $('.turn-preview')");
    await run("press('Enter')");
    await until(current(2) + ' && ' + atQuestion(5));
    await run("$('.transcript').scrollTop = 0");
    await until(current(0));
    await run("$('.composer textarea').focus(); $('.jump-pill').click()");
    await until(current(9));
    if (!dark) {
      win.setContentSize(880, 580);
      await until("innerWidth < 890");
      await reset(Array.from({ length: 6 }, (_, n) => history.map(item => ({ ...item, seq: n * 20 + item.seq }))).flat());
      await until("all('.turn-tick').length === 60 && ($('.jump-pill') || " + current(59) + ")");
      await run("$('.jump-pill')?.click()");
      await until("all('.turn-tick').length === 60 && " + current(59));
      assert.ok(await run("$('.turn-rail').scrollTop > 0 && $('.turn-rail').getBoundingClientRect().right <= $('.msg-assistant').getBoundingClientRect().left"));
      await hover(58);
      assert.ok(await run("$('.turn-preview').getBoundingClientRect().bottom < $('.transcript').getBoundingClientRect().bottom"));
      await run("all('.turn-tick')[58].focus(); press('Home')");
      await until("document.activeElement === $('.turn-tick') && $('.turn-rail').scrollTop === 0");
      await run("press('Enter')");
      await until(current(0));
      await run("all('.turn-tick')[35].click()");
      await until(current(35) + ' && ' + atQuestion(71));
      await run("openChat('桌面端性能')");
      await until("!$('.turn-nav') && $('.work-toggle')");
      await run("openChat('检查项目')");
      await until("all('.turn-tick').length === 60 && " + current(59));
      win.setContentSize(1220, 800);
      await until("innerWidth > 1200");
    }
    await run("pi.getTranscript('chat').then(items => fixture.event('transcript_reset', {items}))");
    await until("!$('.turn-nav') && $('.work-toggle')");
  };
  const checkSuggestion = async () => {
    const suggestion = '帮我补一个能在提交前自动运行的代码检查脚本';
    const show = text => run("fixture.event('suggestion', { text: " + JSON.stringify(text) + " })");
    const height = await run("$('.composer').offsetHeight");
    await show(suggestion);
    await until("$('.comp-input-wrap .suggestion-text')?.clientWidth > 0");
    assert.ok(await run(`(() => {
      const input = $('.composer textarea');
      const hint = $('.suggestion-text');
      const box = input.getBoundingClientRect();
      const r = hint.getBoundingClientRect();
      const target = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return target === input && r.left >= box.left && r.top >= box.top && r.bottom <= box.bottom &&
        !input.value && !input.placeholder && $('.send-btn').disabled && !$('.composer').innerText.includes('建议追问') &&
        getComputedStyle(hint).color !== getComputedStyle(input).color &&
        getComputedStyle(hint).fontSize === getComputedStyle(input).fontSize;
    })()`), 'The hint should share the empty input line without capturing text clicks');
    const glow = await run(`(() => {
      const suggestion = $('.inline-suggestion');
      const field = $('.composer-suggestion-field');
      const beam = $('.suggestion-beam');
      const stage = $('.suggestion-beam__stage');
      const core = $('.suggestion-beam__core');
      const haze = $('.suggestion-beam__haze');
      const dust = $('.suggestion-dust');
      if (!suggestion || !field || !beam || !stage || !core || !haze || !dust) return null;
      const fieldStyle = getComputedStyle(field);
      const beamStyle = getComputedStyle(beam);
      const stageStyle = getComputedStyle(stage);
      const coreStyle = getComputedStyle(core);
      const hazeStyle = getComputedStyle(haze);
      const cursor = getComputedStyle(suggestion, '::before');
      const coreFace = getComputedStyle(core, '::before');
      const hazeFace = getComputedStyle(haze, '::before');
      const text = getComputedStyle($('.suggestion-text'));
      const lead = $('.suggestion-lead');
      const divider = getComputedStyle($('.composer'), '::after');
      const motes = all('.suggestion-mote');
      return {
        ariaHidden: field.getAttribute('aria-hidden'),
        fieldPointer: fieldStyle.pointerEvents,
        fieldBlend: fieldStyle.mixBlendMode,
        beamMask: beamStyle.maskImage || beamStyle.webkitMaskImage,
        stageMask: stageStyle.maskImage || stageStyle.webkitMaskImage,
        beamPointer: beamStyle.pointerEvents,
        coreFilter: coreStyle.filter,
        coreClip: coreFace.clipPath,
        coreBg: coreFace.backgroundImage,
        corePointer: coreStyle.pointerEvents,
        hazeFilter: hazeStyle.filter,
        hazeClip: hazeFace.clipPath,
        hazeBg: hazeFace.backgroundImage,
        hazePointer: hazeStyle.pointerEvents,
        cursorContent: cursor.content,
        cursorBg: cursor.backgroundColor,
        cursorBgImage: cursor.backgroundImage,
        cursorShadow: cursor.boxShadow,
        cursorRadius: cursor.borderRadius,
        cursorWidth: cursor.width,
        cursorHeight: cursor.height,
        cursorPointer: cursor.pointerEvents,
        caretColor: getComputedStyle($('.composer textarea')).caretColor,
        textColor: text.color,
        textFill: text.webkitTextFillColor,
        textWeight: text.fontWeight,
        textBg: text.backgroundImage,
        textClip: text.webkitBackgroundClip || text.backgroundClip,
        textFilter: text.filter,
        hasLeadSplit: Boolean(lead),
        dividerContent: divider.content,
        dividerBg: divider.backgroundImage,
        moteCount: motes.length,
        moteAnimation: motes[0] ? getComputedStyle(motes[0]).animationName : '',
        motePointer: motes[0] ? getComputedStyle(motes[0]).pointerEvents : '',
        moteSizes: motes.map(el => parseFloat(getComputedStyle(el).width)),
        moteOpacity: motes.map(el => parseFloat(getComputedStyle(el).getPropertyValue('--o'))),
        moteRunning: motes[0] ? motes[0].getAnimations().map(a => a.playState + ':' + a.animationName) : [],
      };
    })()`);
    assert.ok(glow
      && glow.ariaHidden === 'true'
      && glow.fieldPointer === 'none'
      && glow.fieldBlend === (dark ? 'screen' : 'normal')
      && glow.beamPointer === 'none' && glow.corePointer === 'none' && glow.hazePointer === 'none' && glow.motePointer === 'none'
      && glow.beamMask.includes('linear-gradient') && glow.stageMask.includes('linear-gradient')
      && glow.coreFilter.includes('blur(10px)') && glow.hazeFilter.includes('blur(14px)')
      && glow.coreClip.startsWith('polygon') && glow.hazeClip.startsWith('polygon')
      && glow.coreBg.includes('linear-gradient') && glow.hazeBg.includes('linear-gradient')
      && glow.cursorContent !== 'none'
      && glow.cursorBg !== 'rgba(0, 0, 0, 0)' && glow.cursorBg !== 'transparent'
      && glow.cursorBgImage === 'none'
      && glow.cursorRadius === '9999px'
      && glow.cursorWidth === '2px' && glow.cursorHeight === '20px'
      && glow.cursorShadow.includes('5px') && glow.cursorShadow.includes('14px')
      && glow.cursorPointer === 'none'
      && glow.caretColor === 'rgba(0, 0, 0, 0)'
      && glow.textColor === 'rgba(0, 0, 0, 0)' && glow.textFill === 'rgba(0, 0, 0, 0)'
      && glow.textWeight === '400'
      && glow.textBg.includes('linear-gradient') && glow.textClip === 'text'
      && glow.textFilter.includes('drop-shadow')
      && !glow.hasLeadSplit
      && glow.dividerContent !== 'none' && glow.dividerBg.includes('linear-gradient')
      && glow.moteCount === 15
      && glow.moteAnimation.includes('suggestion-mote-drift')
      && glow.moteAnimation.includes('suggestion-mote-breathe')
      && glow.moteSizes.every(size => size >= 0.75 && size <= 1.55)
      && glow.moteOpacity.every(opacity => opacity >= 0.15 && opacity <= 0.5)
      && glow.moteRunning.some(state => state === 'running:suggestion-mote-drift')
      && glow.moteRunning.some(state => state === 'running:suggestion-mote-breathe'),
      'The follow-up suggestion should show a luminous cursor, volumetric cone, dust and lit text: ' + JSON.stringify(glow));
    const moteMotion = "(() => { const el = all('.suggestion-mote')[1]; const c = getComputedStyle(el); return c.opacity + '|' + c.translate; })()";
    const moteBefore = await run(moteMotion);
    await sleep(800);
    assert.notEqual(await run(moteMotion), moteBefore, 'Suggestion dust motes should drift and breathe');
    assert.equal(await run("$('.composer').offsetHeight"), height);
    await sleep(700);
    await snap(dark ? 'suggestion-dark' : 'suggestion');
    await run("$('.composer textarea').focus(); press('Tab', { isComposing: true }); press('Enter')");
    assert.equal(await run("$('.composer textarea').value"), '');
    await run("press('Escape')");
    await until("!$('.inline-suggestion') && !$('.composer-suggestion-field') && !!$('.composer textarea').placeholder");
    assert.notEqual(await run("getComputedStyle($('.composer textarea')).caretColor"), 'rgba(0, 0, 0, 0)');
    await show(suggestion.repeat(5));
    await until("$('.suggestion-text')?.scrollWidth > $('.suggestion-text')?.clientWidth");
    assert.equal(await run("$('.composer').offsetHeight"), height);
    assert.ok(await run("$('.suggestion-fill').getBoundingClientRect().right < $('.composer textarea').getBoundingClientRect().right"));
    await run("typeText('我自己写')");
    await until("!$('.inline-suggestion') && $('.composer textarea').value === '我自己写'");
    await run("typeText('')");
    await until("$('.suggestion-fill')");
    await run("$('.suggestion-fill').click()");
    await until("!$('.inline-suggestion') && $('.composer textarea').value.length > 0");
    assert.equal(await run("$('.composer textarea').value"), suggestion.repeat(5));
    await run("typeText('')");
    assert.equal(await run('fixture.state().prompts'), 0);
  };
  const checkAvatar = async (scope) => {
    const selector = scope + ' .home-avatar img.is-' + (dark ? 'dark' : 'light');
    await until("$('" + selector + "')?.naturalWidth > 0");
    const avatar = await run(`(() => {
      const area = $('${scope}');
      const images = [...area.querySelectorAll('.home-avatar img')].filter(img => img.clientWidth);
      const rect = $('${selector}').getBoundingClientRect();
      const target = (area.querySelector('.home-dock') || area).getBoundingClientRect();
      return {
        labels: images.map(img => img.alt),
        heading: area.querySelector('.home-avatar-wrap').textContent.trim(),
        offset: rect.x + rect.width / 2 - target.x - target.width / 2,
        size: rect.width,
        aboveInput: rect.top >= 0 && rect.bottom < $('.composer').getBoundingClientRect().top,
      };
    })()`);
    assert.deepEqual(avatar.labels, ['Safina']);
    assert.equal(avatar.heading, '');
    const [min, max] = scope === '.home' ? [108, 144] : [86, 116];
    assert.ok(Math.abs(avatar.offset) <= 1 && avatar.size >= min && avatar.size <= max && avatar.aboveInput,
      JSON.stringify(avatar));
  };
  const checkHome = async () => {
    await checkAvatar('.home');
    const info = await run(`(() => ({
      intro: Boolean($('.home .home-intro')),
      title: Boolean($('.home .home-title')),
      subtitle: Boolean($('.home .home-subtitle')),
      actions: document.querySelectorAll('.home .home-action').length,
      logoHidden: $('.home .safina-logo-wrap')?.getAttribute('aria-hidden') ?? null,
      compose: $('.chat-create')?.getAttribute('aria-label'),
      sendOpacity: getComputedStyle($('.home .send-btn')).opacity,
    }))()`);
    assert.deepEqual(info, {
      intro: false, title: false, subtitle: false, actions: 0, logoHidden: null, compose: '新对话', sendOpacity: '0.28',
    });
  };
  try {
    await win.loadFile(resolve('dist/renderer/index.html'));
    await run(`
      window.$ = (sel) => document.querySelector(sel);
      window.all = (sel) => [...document.querySelectorAll(sel)];
      window.openChat = (title) => all('.thread').find((t) => t.textContent.includes(title)).click();
      window.press = (key, extra = {}) => document.activeElement.dispatchEvent(
        new KeyboardEvent('keydown', { key, ...extra, bubbles: true, cancelable: true }));
      window.typeText = (text, selector = '.composer textarea') => {
        const el = $(selector);
        el.focus();
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, text);
        el.dispatchEvent(new Event('input', { bubbles: true }));
      };
      window.confirm = () => { throw Error('Native confirmation used'); };
      void 0;
    `);
    await until("all('.thread').length >= 3 && $('.side-rail-toggle') && $('.chat-create') && $('.proj-row')");
    // Projects start collapsed; expand the group so its thread is part of the feed.
    await run("$('.proj-row').click()");
    await until("all('.thread').length === 4 && $('.proj-children .thread')");
    await checkHome();
    assert.equal(await run("all('.home canvas:not(.home-click-ripple), .home-hero-fx').length"), 0);
    assert.equal(await run("getComputedStyle($('.home-avatar-wrap'), '::before').content"), 'none');
    await until("$('.home .mp-trigger .model-icon[data-brand=deepseek]')?.naturalWidth > 0");
    await run("$('.home .pill-plus-btn').click()");
    await until("$('.home .pill-plus-menu [role=menuitem]')");
    assert.deepEqual(await run("all('.home .pill-plus-menu [role=menuitem]').map(el => el.textContent.trim())"),
      ['添加图片', '粘贴图片']);
    assert.equal(await run("$('.home .pill-plus-btn').ariaLabel"), '添加图片');
    assert.ok(await run(`(() => {
      let opened = false;
      $('.home input[type=file]').addEventListener('click', event => {
        event.preventDefault();
        opened = true;
      }, { once: true });
      $('.home .pill-plus-menu [role=menuitem]').click();
      return opened;
    })()`));
    await until("!$('.home .pill-plus-menu')");
    assert.equal(await run("getComputedStyle($('.proj-children')).borderLeftWidth"), '0px');
    assert.equal(await run("all('.proj-children .thread').length"), 1);
    assert.equal(await run("all('.home-shortcuts, .nav-hist-btns, select').length"), 0);
    await run("$('.home-scope').click()");
    await until("$('.ui-select-pop [role=option]')");
    await snap(dark ? 'scope-dark' : 'scope');
    await run("all('.ui-select-option').find(item => item.innerText.includes('safina')).click()");
    await until("$('.home-scope').textContent.includes('safina')");
    assert.ok(await run("$('.home-scope').textContent.includes('safina') && !$('.home-scope').textContent.includes('C:/Demo')"));
    await run("$('.home-scope').click()");
    await until("$('.ui-select-pop [role=option]')");
    await run("$('.ui-select-option').click()");
    await until("$('.home-scope').textContent.includes('默认工作区') && !$('.home-scope').textContent.includes('C:/Demo')");
    assert.ok(await run("$('.home-scope').getAttribute('aria-label').includes('工作位置') && $('.home-scope').getAttribute('aria-label').includes('默认工作区') && !$('.home-scope').getAttribute('aria-label').includes('C:/Demo')"));
    assert.ok(await run("$('.side-foot-settings').clientWidth >= $('.side-foot').clientWidth - 24"));
    assert.ok(await run(`(() => {
      const rect = $('.side-foot-settings').getBoundingClientRect();
      return !!document.elementFromPoint(rect.right - 8, rect.y + 12)?.closest('.side-foot-settings');
    })()`));
    await snap(dark ? 'home-dark' : 'home');
    await run("openChat('检查项目')");
    await until("$('.msg-assistant .md') !== null");
    assert.equal(await run("all('.work-group').length"), 1);
    assert.equal(await run("all('.msg-actions').length"), 1);
    assert.equal(await run("$('.work-toggle').getAttribute('aria-expanded')"), 'false');
    assert.equal(await run("$('.md').textContent.includes('我先')"), false);
    assert.equal(await run("document.documentElement.dataset.theme"), dark ? 'dark' : 'light');
    await until("$('.usage-trigger') !== null");
    await checkReplyFooter();
    const { position } = await checkToolbar();
    assert.ok(position > .35 && position < .53, 'Position of the usage control: ' + position);
    assert.ok(await run("$('.usage-trigger').clientHeight === 24 && $('.usage-trigger').clientWidth < 185"));
    await until("JSON.stringify(all('.usage-trigger > span').map(el => el.innerText)) === JSON.stringify(['0%', '1%', '75 tok/s'])");
    assert.deepEqual(await run("all('.usage-trigger > span').map(el => el.innerText)"), ['0%', '1%', '75 tok/s']);
    await run("$('.usage-trigger').click()");
    await until("$('.usage-pop') !== null");
    assert.ok(await run("$('.usage-pop').innerText.includes('1.3k') && $('.usage-pop').innerText.includes('tokens')"));
    assert.equal(await run("$('.ctx-box .compact-btn').innerText.trim()"), '压缩');
    await snap(dark ? 'usage-dark' : 'usage');
    await run("$('.usage-pop .compact-btn').focus(); press('Escape')");
    await until("!$('.usage-pop') && document.activeElement === $('.usage-trigger')");
    await snap(dark ? 'chat-dark' : 'chat');
    await checkSuggestion();
    if (!dark) await checkReadingLayout();
    await checkTurnNavigation();
    assert.deepEqual(errors, []);
    await sleep(240);
    await run("$('.thread-options').click()");
    await until("$('.sidebar-menu [data-action=delete]')");
    await run("$('.sidebar-menu [data-action=delete]').click()");
    await until("$('.delete-chat[open]')");
    assert.equal(await run("document.activeElement.textContent"), '取消');
    await snap(dark ? 'delete-dark' : 'delete');
    await run("$('.delete-chat footer button').click()");
    await until("!$('.delete-chat')");
    assert.deepEqual(await run("fixture.state().actions"), []);
    if (dark) {
      await run("fixture.event('transcript_reset', {items: []})");
      await checkAvatar('.transcript-empty');
      await run("$('.tb-title-btn').click()");
      await until("$('.tb-menu .danger')");
      await run("$('.tb-menu .danger').click()");
      await until("$('#delete-name')?.innerText === '检查项目构建结果'");
      assert.equal(await run("all('.delete-chat p').length"), 1);
      assert.equal(await run("$('#delete-notice').textContent"), '确定删除「检查项目构建结果」吗？');
      await snap('delete-chat');
      await run("$('.delete-chat').dispatchEvent(new Event('cancel', { cancelable: true }))");
      await until("!$('.delete-chat')");
      assert.deepEqual(await run("fixture.state().actions"), []);
      for (const [title, scope] of [['桌面端性能优化', 'safina'], ['检查项目', '默认工作区']]) {
        await run("openChat('" + title + "')");
        await until("$('.tb-title')?.textContent.includes('" + title + "')");
        await run("press('b', {ctrlKey:true})");
        await until("$('.app.rail-collapsed') && !$('.side-wrap') && !$('.side-nav-row')"
          + " && $('.tb-left-chrome .tb-rail-toggle') && $('.tb-left-chrome .tb-new-chat')");
        if (scope === 'safina') await snap('collapsed');
        await run("$('.tb-left-chrome .tb-new-chat').click()");
        await until("$('.home') && $('.app.rail-collapsed') && !$('.side-wrap')"
          + " && $('.home-scope')?.textContent.includes('" + scope + "')");
        await run("$('.tb-left-chrome .side-rail-toggle').click()");
        await until("!$('.app.rail-collapsed') && $('.side-wrap') && !$('.tb-left-chrome')");
        await run("$('.chat-create').click()");
        await until("$('.home-scope')?.textContent.includes('" + scope + "')");
        await until("!$('.tb-new') && all('.thread').length === 4 && $('.thread').clientWidth > 0");
      }
      assert.deepEqual(errors, []);
      return;
    }
    await run("$('.work-toggle').click()");
    await until("$('.work-progress')?.textContent.includes('我先')");
    await run("$('.wstep:has(.wstep-ico.error)').click()");
    await until("$('.tool-pane')?.textContent.includes('Missing script')");
    assert.equal(await run("$('.tool-pane').textContent.split('Missing script').length"), 2);
    await snap('details');
    await run("$('.work-toggle').click(); typeText('保留草稿')");
    await run(`const transfer = new DataTransfer();
      transfer.items.add(new File([Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='), c => c.charCodeAt(0))], 'test.png', { type: 'image/png' }));
      $('.composer textarea').dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }))`);
    await until("$('.attach-item') !== null");
    await run("openChat('整理更新')");
    await until("fixture.state().slowReads === 1");
    await run("openChat('检查项目')");
    await until("$('.composer textarea').value === '保留草稿'");
    await run("openChat('整理更新')");
    await until("fixture.state().slowReads === 2 && $('.md') !== null");
    assert.equal(await run("$('.composer textarea').value"), '');
    assert.equal(await run("all('.attach-item').length"), 0);
    await run("openChat('交互设计')");
    await until("$('.transcript-empty button') !== null");
    await run("$('.transcript-empty button').click()");
    await until("$('.md') !== null");
    await run("press('k', { ctrlKey: true })");
    await until("$('.side-search input') !== null");
    await run("typeText('不匹配', '.side-search input')");
    await until("all('.thread').length === 0");
    await run("$('.side-search-btn').click()");
    await until("all('.thread').length === 4");
    await run("openChat('检查项目')");
    await until("$('.composer textarea').value === '保留草稿'");
    assert.equal(await run("all('.attach-item').length"), 1);
    await run("$('.attach-remove').click()");
    await run("fixture.event('meta',{ meta: { status:'running' } })");
    await until("$('.send-btn.is-stop') && $('.queue-btn') && $('.steer-btn')");
    await checkToolbar();
    win.setContentSize(880, 580);
    await until("Math.abs(innerWidth - 880) < 3 && Math.abs($('.main').clientHeight - 580) < 3");
    await run(`
      fixture.event('meta', { meta: { model:'demo/deepseek-v4.1-flash-1017-extended-context', thinking:'high' } });
      fixture.event('stats', { stats: {
        userMessages: 1, toolCalls: 3, cost: 0.003,
        tokens: { total: 118432, input: 117900, output: 532, cacheRead: 0, cacheWrite: 0 },
        contextUsage: { tokens: 118432, contextWindow: 128000, percent: 92.53 }, avgTokPerSec: 189,
      } });
    `);
    await until("$('.mp-trigger').title.includes('extended-context') && $('.usage-context').innerText.includes('93%')");
    await checkToolbar();
    await snap('chat-running-narrow');
    await run("$('.usage-trigger').click()");
    await until("$('.usage-pop .compact-btn:disabled')");
    await run("press('Escape')");
    await until("!$('.usage-pop') && $('.send-btn.is-stop')");
    win.setContentSize(1080, 800);
    await until("Math.abs(innerWidth - 1080) < 3 && Math.abs($('.main').clientHeight - 800) < 3");
    await run("$('.tb-acts button').click()");
    await until("$('.wb') && $('.composer').clientWidth < 590");
    await checkToolbar();
    await run("$('.usage-trigger').click()");
    await until("$('.usage-pop .compact-btn:disabled')");
    assert.ok(await run(`(() => {
      const panel = $('.usage-pop');
      const r = panel.getBoundingClientRect();
      return panel.scrollWidth <= panel.clientWidth && r.top >= $('.titlebar').getBoundingClientRect().bottom &&
        r.right <= $('.wb').getBoundingClientRect().left && r.left >= $('.chat-column').getBoundingClientRect().left;
    })()`));
    await run("$('.composer textarea').focus(); $('.composer textarea').dispatchEvent(new FocusEvent('focusin',{bubbles:true}))");
    await until("!$('.usage-pop')");
    await run("$('.tb-acts button').click(); fixture.event('meta', {meta:{model:'demo/deepseek-v4.1-flash'}})");
    await until("!$('.wb')");
    win.setContentSize(1220, 800);
    await until("Math.abs(innerWidth - 1220) < 3 && $('.composer').clientWidth >= 660");
    await run("$('.side-foot-settings').click()");
    await until("$('.modal-settings') !== null");
    await snap('settings');
    await run("press('Escape')");
    await until("$('.modal-settings') === null");
    assert.deepEqual(await run("fixture.state().actions"), []);
    await run("$('.queue-btn').click()");
    await until("fixture.state().actions.includes('steered')");
    await run("typeText('排队测试')");
    await run("press('Enter', { isComposing: true })");
    assert.equal(await run("$('.composer textarea').value"), '排队测试');
    await run("press('Enter')");
    await until("fixture.state().actions.includes('queued')");
    await run(`
      fixture.event('transcript',{item:{kind:'message', role:'user', seq:7, text:'第二轮'}});
      fixture.event('delta',{seq:8, text:'开始'});
      fixture.event('delta',{seq:8, text:'检查'});
    `);
    await until("all('.md').at(-1)?.textContent === '开始检查'");
    await run(`
      fixture.event('transcript',{item:{kind:'message', role:'assistant', seq:8, text:'开始检查', streaming:false}});
      fixture.event('transcript',{item:{kind:'tool', seq:9, call:{name:'read', id:'r2', status:'ok'}}});
      fixture.event('delta',{seq:10, text:'完成'});
      fixture.event('transcript',{item:{kind:'message', role:'assistant', seq:10, text:'完成', streaming:false}});
    `);
    await run("fixture.event('raw',{ event:{ type:'agent_settled' } })");
    await until("$('.send-btn.is-stop') === null");
    assert.equal(await run("all('.msg-actions').length"), 2);
    assert.equal(await run("all('.md').at(-1).textContent"), '完成');
    await run("fixture.event('suggestion',{ text:'如何添加检查脚本？' })");
    await until("$('.suggestion-text') !== null");
    assert.equal(await run("$('.composer textarea').value"), '');
    await run("$('.composer textarea').focus(); press('Tab')");
    await until("$('.composer textarea').value === '如何添加检查脚本？'");
    assert.equal(await run("fixture.state().prompts"), 0);
    await run("$('.thread-options').click()");
    await until("$('.sidebar-menu [data-action=delete]')");
    await run("$('.sidebar-menu [data-action=delete]').click()");
    await until("$('.delete-chat[open]')");
    const name = await run("$('#delete-name').innerText");
    await run("$('.delete-confirm').click(); $('.delete-confirm').click()");
    await until("$('.delete-confirm:disabled')");
    await until("$('.delete-chat [role=alert]')?.innerText.includes('File in use')");
    assert.equal(await run("all('.thread').length"), 4);
    assert.equal(await run("fixture.state().actions.filter(s => s.startsWith('attempt:')).length"), 1);
    await run("$('.delete-confirm').click()");
    await until("!$('.delete-chat') && all('.thread').length === 3");
    assert.equal(await run("fixture.state().actions.filter(s => s.startsWith('deleted:')).length"), 1);
    assert.ok(!await run("all('.thread').map(t => t.innerText)").then(titles => titles.some(t => t.includes(name))));
    win.setContentSize(880, 580);
    await run("$('.tb-acts button').click()");
    await until("$('.right-rail') !== null");
    await snap('narrow');
    await run("$('.tb-acts button').click(); $('.chat-create').click()");
    await until("$('.home') !== null");
    await checkHome();
    await snap('home-narrow');
    await run("typeText('测试消息')");
    await run("$('.composer textarea').dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }))");
    await until("$('.attach-item') !== null");
    await run("press('Enter')");
    await until("$('.send-btn.is-stop') !== null");
    await run("$('.send-btn.is-stop').click()");
    await until("fixture.state().actions.includes('closed:new1')");
    assert.equal(await run("fixture.state().prompts"), 0);
    assert.equal(await run("$('.home textarea').value"), '测试消息');
    await run("$('.home .send-btn').click()");
    await until("$('.notice-error') !== null");
    assert.equal(await run("$('.composer textarea').value"), '测试消息');
    assert.equal(await run("all('.attach-item').length"), 1);
    assert.equal(await run("all('.msg-pending, .send-btn.is-stop').length"), 0);
    assert.deepEqual(errors, []);
  } finally {
    win.destroy();
  }
}

app.on('window-all-closed', () => {}); // Each theme gets a fresh isolated window.
app.whenReady().then(async () => {
  await verify(false);
  await verify(true);
  console.log('Electron UI checks passed');
  app.exit(0);
}).catch((error) => { console.error(error); app.exit(1); });
