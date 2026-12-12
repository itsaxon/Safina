// Electron smoke test of the shipped private protocol, UI and library importer.
const { app, BrowserWindow, dialog, nativeImage } = require('electron');
const { resolve, join } = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { registerMediaScheme, registerMedia } = require(resolve(process.env.SAFINA_TEST_MAIN || 'dist/main', 'media.js'));
const out = resolve(process.env.SAFINA_TEST_MEDIA_OUT || '.test-build/ui');
fs.mkdirSync(out, { recursive: true });
const profile = fs.mkdtempSync(join(out, 'studio-'));
app.setPath('userData', profile);
app.disableHardwareAcceleration();
registerMediaScheme();
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

const widePrompt = [
  '请为春季香氛系列制作一张竖版静物广告。画面安静、疏朗，像清晨刚拉开一半的窗帘。主色是橄榄绿、浅黄绿和奶油白，辅以微暖的石灰岩色。产品是一只透明的方形香水瓶，轮廓清晰，玻璃厚实，有轻微的圆角和折射。香水接近透明，只有一丝新叶的颜色。',
  '将瓶身放在画面偏左的位置，底部留出一段石台的立面，瓶盖与上边缘之间保留呼吸感。镜头与瓶身中段大致齐平，稍微向下俯拍，让人看见一点肩部和瓶底的厚度。避免广角透视，竖直线应保持稳定。瓶身占画面的主要部分，同时保留足够空间交代环境。',
  '球形金属瓶盖需要有细腻的镜面反射。亮部映出长条形的窗户，暗部保留室内轮廓，不出现摄影师、相机或灯架。瓶颈有两圈窄金属环，边缘的高光柔和连续。让光线穿过玻璃和液体，在石面上留下一小片浅绿色折射光，位置与主光方向一致。',
  '右侧放一枝白色小苍兰。细长的花茎略微弯曲，花朵自然朝向光源。花瓣有细小的纵向纹理，边缘在逆光下略显透明，花蕊是温暖的淡黄色。花枝从瓶后伸出，和瓶身有少量交叠，避免遮挡瓶盖与玻璃轮廓。只保留一枝花，让主角清晰。',
  '背景使用平整的哑光橄榄绿墙面。落在墙上的叶影由左上向右下延伸，边缘柔和，亮暗过渡自然。前景的石台是一块未抛光的浅色石灰岩，带有细小的孔洞、碎裂的边缘和轻微起伏。用一条斜向的光带划过台面，让产品底部的接触阴影真实可见。',
  '模拟中画幅相机和中长焦镜头拍摄。准确对焦在玻璃瓶的正面，保留两侧清晰的折射边线。花朵稍柔，背景轻微虚化。让不同距离的细节逐渐过渡，避免锐化光晕和过度磨皮。高光不要大面积溢出，最暗的区域仍能看见玻璃边缘。',
  '后期调色时分别检查玻璃、金属、液体和石材的质感。玻璃的亮线可以锐利一些，金属表面的反射随球面弯曲，液体的色彩从中心到边缘略微加深，石材保持柔和粗粝的触感。让每种材质在同一个光源下呈现出不同的光泽。注意瓶底吸管在液体中的折射角度，避免出现断裂的线条。花瓣与瓶身交界处留下一点暖色的反光，瓶底有顺着台面起伏的微弱光晕。',
  '整体保留自然的胶片颗粒，暖色高光与偏冷的阴影互相平衡。控制绿色的饱和度，避免荧光色和过重的黄色滤镜。画面不添加文字、标志、水印、装饰边框或多余道具。输出一张完整的竖版照片，确认瓶盖、瓶底和花朵都在画面内。请保持适合印刷的细节和层次。',
].join('\n\n');

async function verify() {
  for (const name of ['ARK_API_KEY', 'OPEN_AI_API_KEY', 'OPENAI_API_KEY']) delete process.env[name];
  const fixture = resolve('tests/fixtures/inspiration.png');
  const collage = nativeImage.createFromPath(fixture);
  assert.deepEqual(collage.getSize(), { width: 1254, height: 1254 });
  const lighthouse = collage.crop({ x: 0, y: 0, width: 627, height: 627 }).toPNG();
  const model = 'gpt-image-2.5-flare';
  const oneK = { '1:1': '1024x1024', '9:16': '864x1536', '16:9': '1536x864' };
  // Intercept every upstream call. No network fallback, including for failed assertions.
  const requests = [];
  const violations = [];
  globalThis.fetch = async (url, init) => {
    const { prompt, size, quality, model: requestedModel, n } = JSON.parse(init.body);
    try {
      assert.equal(String(url), 'https://api.openai.com/v1/images/generations');
      assert.equal(init.headers.Authorization, 'Bearer safina-synthetic-key');
      assert.equal(requestedModel, model);
      assert.equal(quality, 'low');
      assert.ok(Object.values(oneK).includes(size), 'Unexpected 1K size: ' + size);
      assert.equal(n, 1);
    } catch (error) {
      violations.push(error);
      throw error;
    }
    const { signal } = init;
    const png = await new Promise((finish, reject) => {
      signal.throwIfAborted();
      requests.push({ prompt, size, finish, signal });
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
    const [width, height] = size.split('x').map(Number);
    const result = nativeImage.createFromBuffer(png).resize({ width, height }).toPNG();
    return Response.json({ data: [{ b64_json: result.toString('base64') }] });
  };
  const project = join(profile, 'demo');
  fs.mkdirSync(project);
  fs.writeFileSync(join(project, 'demo.png'), lighthouse);
  const works = [{ id: '10', image: 'demo.png', title: 'Safina', prompt: '一座海边灯塔', tags: ['Landscape'] },
    { id: '11', image: '../outside.png' }];
  fs.writeFileSync(join(project, 'works.js'), 'window.GALLERY_WORKS = ' + JSON.stringify(works) + ';');
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [project] });
  registerMedia(resolve('resources/real-media'), join(profile, 'library'));
  const win = new BrowserWindow({
    show: false, width: 1270, height: 830, useContentSize: true, frame: false,
    webPreferences: { preload: join(__dirname, 'ui-preload.cjs'), offscreen: true,
      backgroundThrottling: false, additionalArguments: ['--dark-test'] },
  });
  const page = win.webContents;
  const errors = [];
  page.on('console-message', (_, level, message) => { if (level >= 3) { errors.push(message); console.error(message); } });
  const run = (source) => page.executeJavaScript(source);
  const sub = (hash, source) => {
    const frame = page.mainFrame.frames.find((f) => hash === '#' ? !f.url.endsWith('#generate') : f.url.includes(hash));
    return frame ? frame.executeJavaScript(source) : false;
  };
  const until = async (condition, hash) => {
    for (let n = 0; n < 125; n++) {
      if (violations.length) throw violations[0];
      if (await (hash ? sub(hash, condition) : run(condition))) return;
      await sleep(50);
    }
    console.error(page.mainFrame.frames.map((f) => f.url), await run('document.body.innerText.slice(-200)'));
    for (const frame of page.mainFrame.frames) console.error(await frame.executeJavaScript('document.body.innerText.slice(0,250)'));
    throw Error('Timed out: ' + condition);
  };
  const snap = async (name) => {
    await sleep(500);
    page.invalidate();
    await sleep(120);
    fs.writeFileSync(join(out, name + '.png'), (await page.capturePage()).toPNG());
  };
  await win.loadFile(resolve(process.env.SAFINA_TEST_RENDERER || 'dist/renderer', 'index.html'));
  await run("window.$ = s => document.querySelector(s); void 0");
  await until("!!$('.side-nav-row[data-page=media]')");
  const openImages = async () => {
    await run("$('.side-foot-settings').click()");
    await until("!!$('#st-tab-images')");
    await run("$('#st-tab-images').click()");
    await until("!!$('#studio-key-input:not(:disabled)')");
  };
  const closeSettings = async () => {
    await run("$('.st-close').click()");
    await until("!$('.st-close')");
  };
  // History maintenance must work even before opening the creation workspace.
  await openImages();
  await run("window.results = []; window.addEventListener('safina:media-history-result', e => window.results.push(e.detail)); $('[name=restoreHistory]').click()");
  await until("window.results.length === 1");
  assert.equal(await run("window.results[0].ok && !!$('.media-studio[hidden]')"), true);
  await closeSettings();
  await run("$('.side-nav-row[data-page=media]').click()");
  await until("$('.media-studio iframe') && !$('.media-center')");
  assert.equal(await run("!!$('.tb-return,.media-tools')"), false);
  await until("!!window.RealMediaGenerate?.mounted", '#generate');
  assert.equal(await sub('#generate', 'typeof window.pi'), 'undefined');
  assert.equal(await sub('#generate', 'typeof window.require'), 'undefined');
  assert.equal(await sub('#generate', "fetch('/server/config.mjs').then(r => r.status)"), 404);
  assert.equal(await sub('#generate', "fetch('/api/providers/config',{method:'POST'}).then(r => r.status)"), 403);
  await until("!!document.querySelector('#gen-prompt')", '#generate');
  const create = source => sub('#generate', source);
  const waitStudio = condition => until(condition, '#generate');
  const click = selector => create(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const setPrompt = text => create(`(() => {
    const input = document.querySelector('#gen-prompt');
    input.value = ${JSON.stringify(text)};
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  // Compare against the empty canvas at each window size. Layout is
  // independent of the next draft's aspect, the current job and its result.
  const baselines = new Map();
  const sameBox = (actual, expected, label, tolerance = 1) => {
    for (const name of ['x', 'y', 'width', 'height']) {
      assert.ok(Math.abs(actual[name] - expected[name]) <= tolerance,
        `${label} ${name}: expected ${expected[name]}, got ${actual[name]}`);
    }
  };
  const checkLayout = async () => {
    const { stage, composer, empty, promptWidth, insets, ...ui } = await create(`(() => {
      const rect = selector => document.querySelector(selector).getBoundingClientRect();
      const stage = rect('.gen-stage'), composer = rect('#gen-composer');
      const editor = rect('.prompt-editor'), submit = document.querySelector('#gen-submit');
      const reachable = selector => {
        const box = rect(selector);
        const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        return box.top >= 0 && box.bottom <= innerHeight + 1 && box.left >= 0 && box.right <= innerWidth + 1
          && !!top?.closest(selector);
      };
      return {
        stage: stage.toJSON(), composer: composer.toJSON(),
        empty: document.querySelector('#gen-empty').offsetHeight ? rect('#gen-empty').toJSON() : null,
        promptWidth: rect('#gen-prompt').width,
        insets: [stage.left, innerWidth - editor.right, stage.top, innerHeight - stage.bottom, editor.left - stage.right],
        plainSubmit: submit.textContent.trim() === '生成' && !submit.querySelector('.gen-cost,#gen-cost-total'),
        sideBySide: stage.width > 0 && stage.right <= composer.left + 1,
        fitsFrame: stage.width >= 160 && stage.height >= 190 && composer.width >= 230
          && stage.left >= -1 && stage.top >= -1 && stage.bottom <= innerHeight + 1
          && composer.right <= innerWidth + 1,
        noOverflow: ['html', '.workspace', '#gen-composer'].every(selector => {
          const element = document.querySelector(selector);
          return element.scrollWidth <= element.clientWidth + 1 && element.scrollHeight <= element.clientHeight + 1;
        }),
        prompt: reachable('#gen-prompt'),
        submit: reachable('#gen-submit'),
      };
    })()`);
    if (!Object.values(ui).every(Boolean)) {
      console.error(await create(`[innerWidth, innerHeight, ...['.workspace','.gen-stage','#gen-composer','#gen-submit'].map(selector => {
        const el = document.querySelector(selector);
        const { x, y, width, height } = el.getBoundingClientRect();
        return { selector, x, y, width, height, scrollHeight: el.scrollHeight };
      })]`));
    }
    assert.deepEqual(ui, { plainSubmit: true, sideBySide: true, fitsFrame: true, noOverflow: true, prompt: true, submit: true });
    const viewport = win.getContentSize().join('x');
    if (empty) {
      sameBox(empty, stage, 'Empty canvas', 2);
      const mark = await create("document.querySelector('#gen-empty .blank-print').getBoundingClientRect().toJSON()");
      assert.ok(mark.width > 0 && mark.width <= 172 && mark.height > 0, 'Show the compact landscape mark');
      assert.ok(Math.abs(mark.left + mark.right - stage.left - stage.right) < 2
        && Math.abs(mark.top + mark.bottom - stage.top - stage.bottom) < 2, 'Center the mark on the empty canvas');
    }
    const baseline = baselines.get(viewport);
    if (!baseline) {
      assert.ok(empty, 'Missing initial empty canvas at ' + viewport);
      baselines.set(viewport, { stage, composer });
    } else {
      sameBox(stage, baseline.stage, viewport + ' canvas');
      sameBox(composer, baseline.composer, viewport + ' controls');
    }
    if (viewport === '1920x1080' || viewport === '2048x1112') {
      assert.ok(promptWidth >= 420 && promptWidth <= 490, 'Bound the prompt line length, got ' + promptWidth);
      const [left, right, top, bottom] = insets;
      assert.ok(insets.every(px => px >= 12 && px <= 28) && Math.abs(left - right) < 1 && Math.abs(top - bottom) < 1,
        `Excess workspace gaps at ${viewport} (left, right, top, bottom, columns): ${insets}`);
      const tabOffset = await run("$('.media-selector').getBoundingClientRect().left - $('.media-studio iframe[src$=\"#generate\"]').getBoundingClientRect().left");
      assert.ok(Math.abs(stage.left - tabOffset) <= 1, 'Align the wide canvas with the creation tab');
    }
    assert.ok(await create(`(() => {
      const rows = [...document.querySelectorAll('.prompt-editor, .model-row, .ratio-row, .output-options .param, #gen-submit')]
        .filter(el => el.clientHeight).map(el => el.getBoundingClientRect());
      return rows.length >= 6 && rows.slice(1).every((row, i) => row.top >= rows[i].bottom - 1);
    })()`), 'Image prompt and output settings should stay in a vertical stack');
    return stage;
  };
  const checkTiles = async (running, done = 0, ratio) => {
    const stage = await checkLayout();
    const tiles = await create(`[...document.querySelectorAll('#gen-sheet .gen-cell')].map(cell => {
      const media = cell.querySelector('img.gen-cell__img, canvas.gen-motion');
      const style = getComputedStyle(media);
      return {
        box: cell.getBoundingClientRect().toJSON(), media: media.getBoundingClientRect().toJSON(),
        image: media instanceof HTMLImageElement, fit: style.objectFit, filter: style.filter,
        size: media.naturalWidth + 'x' + media.naturalHeight,
      };
    })`);
    assert.equal(tiles.length, running + done);
    assert.equal(tiles.filter(tile => tile.image).length, done);
    const occupied = tiles.reduce((sum, { box }) => sum + box.width * box.height, 0);
    assert.ok(occupied >= .8 * stage.width * stage.height, 'Batch should use the available grid');
    assert.equal(await create("!!document.querySelector('.gen-cell__backdrop,#gen-fit')"), false);
    for (const [i, tile] of tiles.entries()) {
      const { box } = tile;
      sameBox(tile.media, box, 'Image or motion layer ' + i, 2);
      if (tile.image) {
        assert.equal(tile.fit, 'contain');
        assert.ok(!tile.filter.includes('blur('));
        assert.equal(tile.size, oneK[ratio]);
      }
      if (tiles.length === 1) sameBox(box, stage, 'Single cell', 2);
      else {
        assert.ok(box.width > 0 && box.height > 0 && box.left >= stage.left - 1 && box.top >= stage.top - 1
          && box.right <= stage.right + 1 && box.bottom <= stage.bottom + 1, 'Grid cell outside the canvas');
        for (const { box: other } of tiles.slice(0, i)) {
          assert.ok(box.left >= other.right - 1 || box.right <= other.left + 1
            || box.top >= other.bottom - 1 || box.bottom <= other.top + 1, 'Overlapping grid cells');
        }
      }
    }
  };
  const resizeDesktop = async (width, height) => {
    win.setContentSize(width, height);
    await until(`Math.abs(innerWidth - ${width}) <= 2 && Math.abs(innerHeight - ${height}) <= 2`);
    // The isolated renderer can receive the new viewport after its parent frame.
    const [w, h] = await run(`new Promise(resolve => requestAnimationFrame(() => {
      const el = $('.media-studio iframe[src$="#generate"]');
      resolve([el.clientWidth, el.clientHeight]);
    }))`);
    await waitStudio(`Math.abs(innerWidth - ${w}) <= 1 && Math.abs(innerHeight - ${h}) <= 1`);
    await create('new Promise(resolve => requestAnimationFrame(() => resolve(true)))');
  };
  const emptyStage = `!!document.querySelector('.gen-stage:not(.has-content) div#gen-empty')?.offsetHeight
    && !document.querySelector('#gen-sheet .gen-cell')`;
  await waitStudio(emptyStage + " && !!document.querySelector('[data-gen-model]')");
  await checkLayout();
  assert.equal(await create("document.documentElement.dataset.theme"), 'dark');
  assert.equal(await create("document.querySelector('link[rel=stylesheet]').getAttribute('href')"), 'creator.css');
  assert.equal(await create("fetch('/styles.css').then(r => r.status)"), 404);
  assert.equal(await create("document.querySelector('#gen-submit').disabled"), true);
  assert.ok(await create(`document.fonts.load('500 14px "Inter Variable"').then(faces => faces.length > 0)`));
  assert.equal(await create("fetch('/inspiration.png').then(r => r.status)"), 404);
  assert.equal(await create("!!document.querySelector('#ideas,#idea-view,#toggle-ideas,#gen-search,#history-title,#gen-more,#gen-total,#gen-no-match')"), false);
  assert.equal(await create("!!document.querySelector('.pen-mark,#gen-prompt-from-work,#gen-fit')"), false);
  assert.equal(await run("!!$('.studio-key-dialog,.studio-keys')"), false);
  assert.equal(await create("!!document.querySelector('#gen-settings-open,#gen-drawer,#gen-keystate,.gen-led')"), false);
  const chooseFlare = async () => {
    await click(`[data-gen-provider=openai][data-gen-model="${model}"]`);
    await click('#gen-tier [data-tier="1K"]:enabled');
    await click('#gen-quality [data-quality=low]:enabled');
  };
  const generate = async () => {
    // The missing-key jump uses the same restricted configuration as all jobs.
    const ratio = await create("document.querySelector('#gen-ratio [aria-pressed=true]').dataset.ratio");
    assert.ok(Object.hasOwn(oneK, ratio));
    assert.deepEqual(await create(`[
      document.querySelector('#gen-model-menu [aria-selected=true]').dataset.genModel,
      document.querySelector('#gen-tier [aria-selected=true]').dataset.tier,
      document.querySelector('#gen-quality [aria-selected=true]').dataset.quality,
      document.querySelector('#gen-ref-list').dataset.refCount
    ]`), [model, '1K', 'low', '0']);
    await click('#gen-submit:enabled');
    return oneK[ratio];
  };
  await chooseFlare();
  await checkLayout();
  await snap('studio');
  for (const [width, height] of [[1920, 1080], [2048, 1112]]) {
    await resizeDesktop(width, height);
    await checkLayout();
    if (width === 1920) await snap('image-composer');
  }
  await resizeDesktop(1270, 830);
  await create(`document.querySelector('#gen-ref-input').addEventListener('click', event => {
    event.preventDefault();
    window.refPickerRequested = true;
  }, { once: true })`);
  await create("document.querySelector('#gen-empty').click()");
  assert.ok(await create("!window.refPickerRequested && !document.querySelector('#gen-empty:is(button,[tabindex]),#gen-empty button')"));
  await click('.prompt-editor [data-ref-add-more]');
  assert.ok(await create("window.refPickerRequested"));
  const ref = collage.resize({ width: 32 }).toPNG().toString('base64');
  const dropReference = selector => create(`(() => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File([Uint8Array.from(atob('${ref}'), c => c.charCodeAt(0))], 'sample.png', { type: 'image/png' }));
    const target = document.querySelector('${selector}');
    for (const type of ['dragover', 'drop']) {
      target.dispatchEvent(new DragEvent(type, { dataTransfer, bubbles: true, cancelable: true }));
      if (type === 'dragover' && document.querySelector('.prompt-editor').hasAttribute('data-drag-over') !== !!target.closest('.prompt-editor')) return false;
    }
    return !document.querySelector('[data-drag-over]');
  })()`);
  assert.ok(await dropReference('.gen-stage'));
  assert.ok(await dropReference('#gen-prompt'));
  await waitStudio("document.querySelector('#gen-ref-list').dataset.refCount === '1'");
  await snap('image-references');
  await click('#gen-ref-clear');
  await waitStudio("document.querySelector('#gen-ref-list').dataset.refCount === '0'");
  await setPrompt('一座海边灯塔');
  await click('#gen-model-chip summary');
  await until("document.querySelector('#gen-model-menu').clientHeight > 0", '#generate');
  assert.ok(await create("document.querySelector('#gen-model-menu').offsetWidth < 330"));
  const key = (hash, name) => sub(hash,
    `document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: '${name}', bubbles: true, cancelable: true }))`);
  await until("document.activeElement.matches('#gen-model-menu [role=option][aria-selected=true]')", '#generate');
  await key('#generate', 'End');
  assert.ok(await create("document.activeElement === document.querySelector('#gen-model-menu button:last-child')"));
  await key('#generate', 'Escape');
  await until("document.activeElement.matches('#gen-model-chip:not([open]) summary')", '#generate');
  await key('#generate', 'ArrowDown');
  await until("document.activeElement.matches('#gen-model-menu [aria-selected=true]')", '#generate');
  assert.deepEqual(await create("[...new Set([...document.querySelectorAll('[data-gen-model]')].map(item => getComputedStyle(item).fontWeight))]"), ['500']);
  assert.notEqual(await create("getComputedStyle(document.querySelector('[data-gen-model][aria-selected=true]'),'::after').content"), 'none');
  await snap('image-models');
  await key('#generate', 'Escape');
  await click('#gen-new');
  assert.equal(await create("document.querySelector('#gen-prompt').value"), '');
  assert.ok(await create("document.querySelector('#gen-submit').disabled"));
  for (const ratio of ['9:16', '2:3', '3:4', '4:3', '3:2', '16:9', '1:1']) {
    await click(`#gen-ratio > button[data-ratio="${ratio}"]:enabled`);
    await checkLayout();
  }
  await waitStudio("!!document.querySelector('#gen-ratio > button[data-ratio=\"1:1\"][aria-pressed=true]')");
  await click('#gen-count-plus');
  assert.equal(await create("document.querySelector('#gen-count').value"), '2');
  await checkLayout();
  await click('#gen-count-minus');
  assert.equal(await create("document.querySelector('#gen-count').value"), '1');
  win.setContentSize(880, 580);
  await waitStudio("innerHeight < 580 && innerWidth < 880");
  await snap('image-narrow-empty');
  await checkLayout();
  await click('#gen-tier summary');
  await waitStudio("document.activeElement.matches('#gen-tier [role=option][aria-selected=true]')");
  assert.ok(await create(`(() => {
    const box = document.querySelector('#gen-tier .picker-menu').getBoundingClientRect();
    return box.height > 0 && box.top >= 0 && box.bottom <= innerHeight && box.left >= 0 && box.right <= innerWidth;
  })()`));
  await key('#generate', 'Escape');
  await waitStudio("document.activeElement.matches('#gen-tier:not([open]) summary')");
  win.setContentSize(1270, 830);
  await waitStudio("innerHeight > 580 && innerWidth > 880");
  const chooseTheme = async (name, index) => {
    await run("$('.side-foot-settings').click()");
    await until("document.querySelectorAll('.st-nav-item').length > 1");
    await run("document.querySelectorAll('.st-nav-item')[1].click()");
    await until("document.querySelectorAll('.st-theme-grid .st-choice-card').length >= 3");
    await run("document.querySelectorAll('.st-theme-grid .st-choice-card')[" + index + "].click()");
    const check = "document.documentElement.dataset.theme === '" + name + "'";
    await until(check);
    await until(check, '#generate');
    await run("$('.st-close').click()");
    await until("!$('.st-close')");
  };
  await chooseTheme('light', 1);
  await snap('image-light');
  await chooseTheme('dark', 2);
  const parentAccent = await run("document.documentElement.style.getPropertyValue('--cta-bg')");
  assert.ok(parentAccent);
  assert.equal(await create("document.documentElement.style.getPropertyValue('--action')"), parentAccent);
  assert.equal(await create("getComputedStyle(document.querySelector('#gen-submit')).backgroundColor"),
    await run("(() => { const el = document.createElement('span'); el.style.color = '" + parentAccent + "'; document.body.append(el); const value = getComputedStyle(el).color; el.remove(); return value; })()"));
  // The isolated frame must keep host navigation available while typing a prompt.
  const hostShortcut = key => create(`document.querySelector('#gen-prompt').dispatchEvent(
    new KeyboardEvent('keydown', {key: '${key}', ctrlKey: true, bubbles: true, cancelable: true}))`);
  await hostShortcut('k');
  await until("document.activeElement.matches('.side-search input')");
  await run("document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape', bubbles:true, cancelable:true}))");
  await until("!$('.side-search')");
  await hostShortcut(',');
  await until("!!$('.modal-settings') && $('.side-wrap').inert");
  await closeSettings();
  // The creation frame can only request a jump to host Settings. It never receives secrets.
  await setPrompt('一座海边灯塔');
  await generate();
  await until("!!$('#studio-key-input:not(:disabled)')");
  assert.equal(await run("$('[name=imageProvider]').textContent"), 'OpenAI');
  assert.equal(requests.length, 0);
  await run("$('#studio-key-input').value = 'safina-synthetic-key'; $('.image-key-editor button[type=submit]').click()");
  await until("!!$('.image-key-editor [name=remove]:not(:disabled)')");
  await snap('image-settings');
  await closeSettings();
  assert.ok(await create("document.querySelector('#gen-prompt').value.includes('灯塔')"));
  await until("fetch('/api/providers').then(r => r.json()).then(d => d.providers.some(p => p.id === 'openai' && p.keyPresent))", '#generate');
  const enc = fs.readFileSync(join(profile, 'library', 'openai.enc'));
  assert.equal(enc.includes('safina-synthetic-key'), false);
  assert.equal(await sub('#generate', "fetch('/openai.enc').then(r => r.status)"), 404);
  // Start with an existing imported library. Only Gallery has file controls.
  await run("$('.media-selector button:last-child').click()");
  await until("!!$('.media-start')");
  assert.equal(await run("document.querySelectorAll('.media-header .media-tools button').length"), 3);
  await run("$('.media-start button:last-child').click()");
  await until("$('.media-notice')?.textContent.includes('已导入 1 项') && !$('.media-center')");
  await until("document.querySelector('#grid img')?.naturalWidth > 0", '#prompt');
  await snap('gallery-import');
  assert.equal(await sub('#prompt', "!!document.querySelector('select,datalist')"), false);
  await sub('#prompt', "document.querySelector('#category summary').click()");
  await until("document.activeElement.matches('#category [role=option][aria-selected=true]')", '#prompt');
  await key('#prompt', 'End');
  await key('#prompt', 'Enter');
  assert.ok(await sub('#prompt', "document.querySelector('#category [aria-selected=true]').value === 'Landscape'"));
  await sub('#prompt', "document.querySelector('#reset').click(); document.querySelector('#order summary').click()");
  await until("document.activeElement.matches('#order [role=option][aria-selected=true]')", '#prompt');
  await key('#prompt', 'ArrowDown');
  await key('#prompt', 'Enter');
  assert.ok(await sub('#prompt', "document.querySelector('#order [aria-selected=true]').value === 'oldest'"));
  await sub('#prompt', "document.querySelector('#order summary').click()");
  await until("document.activeElement.matches('#order [role=option][aria-selected=true]')", '#prompt');
  await key('#prompt', 'Home');
  await key('#prompt', 'Enter');
  await sub('#prompt', "document.querySelector('#grid .card__open').click()");
  await until("document.querySelector('#viewer').getAttribute('aria-hidden') === 'false' && document.querySelector('#v-img').naturalWidth > 0", '#');
  await snap('gallery-viewer');
  await sub('#', "document.querySelector('#v-favorite').click(); document.querySelector('#v-zoom-in').click()");
  await until("document.querySelector('#v-reset').textContent.includes('125%')", '#');
  const viewer = page.mainFrame.frames.find(f => !f.url.endsWith('#generate'));
  await viewer.executeJavaScript("document.querySelector('#v-gen').click()");
  await until("document.querySelector('#gen-prompt').value.includes('海边灯塔')", '#generate');
  await run("$('.media-selector button:last-child').click()");
  await viewer.executeJavaScript("document.querySelector('#v-reference').click()");
  await until("document.querySelector('#gen-ref-list').dataset.refCount === '1'", '#generate');
  await run("$('.media-selector button:last-child').click()");
  await viewer.executeJavaScript("document.querySelector('#v-attach').click()");
  await until("!!$('.home .attach-item')");
  await run("$('.side-nav-row[data-page=media]').click()");
  await until("!!$('.media-selector button:first-child[aria-pressed=true]') && !$('.media-tools')");
  await waitStudio(emptyStage);
  assert.equal(await sub('#generate', "document.querySelector('#gen-prompt').value"), '一座海边灯塔');
  await run("$('.media-selector button:last-child').click()");
  await until("!!$('.media-tools button:nth-child(2)')");
  await run("$('.media-tools button:nth-child(2)').click()");
  await until("$('.media-notice')?.textContent.includes('已导入 0 项')");
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [fixture] });
  await run("$('.media-tools button:first-child').click()");
  await until("$('.media-selector small')?.textContent === '2'");
  await until("document.querySelectorAll('#grid .card__open').length === 2", '#prompt');
  await sub('#prompt', "document.querySelector('#favorites').click()");
  await until("document.querySelectorAll('#grid .card__open').length === 1", '#prompt');
  await sub('#prompt', "document.querySelector('#favorites').click()");
  await until("document.querySelectorAll('#grid .card__open').length === 2", '#prompt');
  await run("$('.media-selector button:first-child').click()");
  await until("!$('.media-tools')");
  await waitStudio(emptyStage);
  assert.equal(await create("document.querySelector('#gen-prompt').value"), '一座海边灯塔');
  await click('#gen-new');
  await chooseFlare();

  const submit = async (prompt, expectedRequests, jobs = 1) => {
    await setPrompt(prompt);
    const expectedSize = await generate();
    await waitStudio(`document.querySelectorAll('.gen-stage.has-content .gen-cell[data-state=running] .gen-cancel:enabled[data-job-cancel]').length === ${jobs}`);
    assert.equal(requests.length, expectedRequests);
    assert.equal(requests.at(-1).prompt, prompt);
    assert.equal(requests.at(-1).size, expectedSize);
    assert.equal(await create("document.querySelectorAll('#gen-sheet .gen-cell').length"), jobs);
    assert.equal(await create("document.querySelector('#gen-empty').offsetHeight"), 0);
    await checkTiles(jobs);
  };
  // Cancel an in-flight request. The server must abort the upstream request
  // and the initial canvas must become available again.
  await click('#gen-ratio [data-ratio="9:16"]');
  await submit('日落时的海面', 1);
  await click('.gen-cancel:enabled');
  await waitStudio(emptyStage);
  assert.ok(requests[0].signal.aborted);

  const singleResult = `document.querySelector('#gen-sheet[data-count="1"] .gen-cell[data-state=done] img.gen-cell__img')?.naturalWidth > 0`;
  const galleryCount = n => until(`$('.media-selector small')?.textContent === '${n}'`);
  const checkEmpty = async prompt => {
    await waitStudio(emptyStage);
    await checkLayout();
    assert.equal(await run("!!$('.media-tools')"), false);
    assert.equal(await create("document.querySelector('#gen-prompt').value"), prompt);
  };
  // Two overlapping requests share a batch, even if the later one finishes
  // first. One pending cell represents a job, then splits into its results.
  await sub('#prompt', "window.testGalleryMounted = true");
  await click('#gen-ratio [data-ratio="1:1"]');
  await click('#gen-count-plus');
  await submit('山间小屋和草甸', 3);
  await click('#gen-count-minus');
  await submit('一座海边灯塔', 4, 2);
  requests[3].finish(lighthouse);
  await waitStudio(`document.querySelector('.gen-cell[data-state=running]')
    && document.querySelector('img.gen-cell__img')?.naturalWidth > 0`);
  await checkTiles(1, 1, '1:1');
  requests[1].finish(collage.crop({ x: 0, y: 627, width: 627, height: 627 }).toPNG());
  requests[2].finish(collage.crop({ x: 627, y: 0, width: 627, height: 627 }).toPNG());
  await waitStudio(`document.querySelectorAll('#gen-sheet[data-count="3"] img.gen-cell__img').length === 3
    && [...document.querySelectorAll('img.gen-cell__img')].every(img => img.naturalWidth > 0)`);
  assert.deepEqual(await create(`[...document.querySelectorAll('.gen-cell__img')].map(img => img.alt).sort()`),
    ['一座海边灯塔', '山间小屋和草甸', '山间小屋和草甸'].sort());
  await waitStudio("document.querySelector('#notice').hidden");
  await galleryCount(5);
  assert.ok(await sub('#prompt', "window.testGalleryMounted"), 'New batches should refresh the mounted gallery in place');
  await checkTiles(0, 3, '1:1');
  await snap('image-batch');
  // Re-clicking Create (already active) resets only the canvas.
  await run("$('.media-selector button:first-child').click()");
  await checkEmpty('一座海边灯塔');

  await click('#gen-ratio [data-ratio="16:9"]');
  const sunset = '夕阳下的海岸与灯塔，暖金色的光落在海面上，横幅风景摄影。';
  await submit(sunset, 5);
  requests[4].finish(collage.crop({ x: 1, y: 120, width: 624, height: 351 }).toPNG());
  await waitStudio(singleResult);
  await galleryCount(6);
  await checkTiles(0, 1, '16:9');
  await snap('image-landscape');
  await click('#gen-home');
  await checkEmpty(sunset);

  // Finish while viewing the already-mounted gallery. Neither manual sync
  // nor a second tab switch should be required to see this result.
  const alpine = '雪山和山间草甸，阳光洒在野花上。';
  await submit(alpine, 6);
  await run("$('.media-selector button:last-child').click()");
  await until("!!$('.media-tools')");
  await until("document.querySelectorAll('#grid .card__open').length === 6", '#prompt');
  await sub('#prompt', "document.querySelector('#favorites').click()");
  await until("document.querySelectorAll('#grid .card__open').length === 1", '#prompt');
  requests[5].finish(collage.crop({ x: 1, y: 741, width: 624, height: 351 }).toPNG());
  await galleryCount(7);
  assert.ok(await sub('#prompt', "window.testGalleryMounted && document.querySelector('#favorites').getAttribute('aria-pressed') === 'true'"));
  assert.equal(await sub('#prompt', "document.querySelectorAll('#grid .card__open').length"), 1);
  await sub('#prompt', "document.querySelector('#favorites').click()");
  await until("document.querySelectorAll('#grid .card__open').length === 7", '#prompt');
  await waitStudio(singleResult);
  await snap('gallery');
  await run("$('.media-selector button:first-child').click()");
  await checkEmpty(alpine);

  // The portrait's pixels retain their aspect while the canvas remains fixed.
  await click('#gen-ratio > button[data-ratio="9:16"]:enabled');
  assert.ok(await create(`document.querySelector('#gen-ratio [aria-pressed=true]').dataset.ratio === '9:16'`));
  const description = '斜照的晨光穿过绿叶，在橄榄绿背景上投下光影。一瓶浅绿色玻璃香水与一枝白色小苍兰，浅色石台，竖幅静物摄影。';
  await submit(description, 7);
  const checkMotion = async () => {
    await checkTiles(1);
    const fingerprint = `(() => {
      const surface = document.querySelector('.gen-cell__running canvas.gen-motion');
      if (!surface?.width || !surface?.height || !surface.offsetWidth || !surface.offsetHeight) return 0;
      const probe = document.createElement('canvas');
      probe.width = probe.height = 96;
      const ctx = probe.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(surface, 0, 0, 96, 96);
      const pixels = new Uint32Array(ctx.getImageData(0, 0, 96, 96).data.buffer);
      if (new Set(pixels).size < 8) return 0;
      return pixels.reduce((hash, rgba) => Math.imul(hash ^ rgba, 16777619), 2166136261);
    })()`;
    // Sample the actual canvas pixels. Timer text and CSS cannot fool this check.
    await waitStudio(fingerprint);
    const first = await create(fingerprint);
    await waitStudio(`[0, ${first}].indexOf(${fingerprint}) === -1`);
  };
  await checkMotion();
  await snap('animation-dark');
  await resizeDesktop(1920, 1080);
  await checkMotion();
  win.setContentSize(880, 580);
  await waitStudio("innerHeight < 580 && innerWidth < 880");
  await checkMotion();
  win.setContentSize(1270, 830);
  await waitStudio("innerHeight > 580 && innerWidth > 880");
  await chooseTheme('light', 1);
  await checkMotion();
  await snap('animation-light');
  assert.equal(requests.length, 7);
  requests[6].finish(collage.crop({ x: 788, y: 628, width: 351, height: 624 }).toPNG());
  await waitStudio(singleResult);
  await galleryCount(8);
  const checkPortrait = async () => {
    await checkTiles(0, 1, '9:16');
    assert.equal(await create("document.querySelector('.gen-cell__img').alt"), description);
    assert.equal(await create("!!document.querySelector('.gen-motion')"), false);
  };
  await checkPortrait();
  await snap('generated');
  win.setContentSize(880, 580);
  await waitStudio("innerHeight < 580 && innerWidth < 880");
  await checkPortrait();
  await snap('image-narrow');
  win.setContentSize(1270, 830);
  await waitStudio("innerHeight > 580 && innerWidth > 880");
  await chooseTheme('dark', 2);
  await checkPortrait();
  await snap('generated-dark');
  // Editing the next request must leave the current portrait intact.
  await click('#gen-ratio [data-ratio="16:9"]');
  await checkPortrait();
  await click('#gen-ratio [data-ratio="9:16"]');

  // Keep the last result in view while preparing a long OpenAI draft.
  await resizeDesktop(1920, 1080);
  await checkPortrait();
  await snap('image-desktop');
  await resizeDesktop(2048, 1112);
  assert.deepEqual(win.getContentSize(), [2048, 1112]);
  await setPrompt(widePrompt);
  await checkPortrait();
  assert.ok(await create(`(() => {
    const prompt = document.querySelector('#gen-prompt');
    prompt.scrollTop = prompt.scrollHeight;
    const scrolled = prompt.scrollTop > 0 && /auto|scroll/.test(getComputedStyle(prompt).overflowY);
    prompt.scrollTop = 0;
    return scrolled && prompt.value.length === 935 && document.querySelector('#gen-submit:enabled') !== null;
  })()`), 'Long prompts should scroll within the editor and leave the submit button enabled');
  assert.deepEqual(await create(`[...document.querySelectorAll('#gen-ratio button:enabled')].filter(button => {
    const box = button.getBoundingClientRect();
    return box.top >= 0 && box.bottom <= innerHeight && box.left >= 0 && box.right <= innerWidth
      && document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) === button;
  }).map(button => button.dataset.ratio)`), ['9:16', '2:3', '3:4', '1:1', '4:3', '3:2', '16:9']);
  await snap('image-wide');
  await setPrompt(description);
  win.setContentSize(1270, 830);
  await waitStudio("innerHeight < 830 && innerWidth < 1270");
  await checkPortrait();
  await sub('#generate', "document.querySelector('[data-cell-key]').click()");
  await until("document.querySelector('#gen-lb-image').naturalWidth > 0", '#generate');
  await snap('image-result');
  await create("document.querySelector('#gen-lb-delete').click()");
  await until("!document.querySelector('#gen-confirm').hidden", '#generate');
  assert.ok(await create("document.querySelector('#gen-confirm-title').textContent.includes('删除')"));
  await create("document.querySelector('#gen-confirm-cancel').click(); document.querySelector('#gen-lb-close').click()");
  // Resetting a draft does not discard the visible result.
  await click('#gen-new');
  assert.equal(await create("document.querySelector('#gen-prompt').value"), '');
  await checkPortrait();
  await openImages();
  await run("$('[name=imageProvider]').click()");
  await until("!!$('.ui-select-option[data-value=openai]')");
  await run("$('.ui-select-option[data-value=openai]').click()");
  await until("!!$('.image-key-editor [name=remove]')");
  await run("$('.image-key-editor [name=remove]').click()");
  await until("!!$('.image-key-editor [name=confirm-remove]')");
  await run("$('.image-key-editor [name=confirm-remove]').click()");
  await until("!!$('#studio-key-input:not(:disabled)')");
  await closeSettings();
  assert.equal(fs.existsSync(join(profile, 'library', 'openai.enc')), false);
  await until("fetch('/api/providers').then(r => r.json()).then(d => !d.providers.some(p => p.keyPresent))", '#generate');
  await setPrompt('一座海边灯塔');
  assert.ok(await dropReference('.prompt-editor'));
  await waitStudio("document.querySelector('#gen-ref-list').dataset.refCount === '1'");
  // Ignore forged history requests sent by the frame itself. The parent owns confirmation.
  await create("window.postMessage({ type: 'studio:history', id: 777, action: 'clear' }, '*')");
  await openImages();
  await run("window.results = []; $('[name=clearHistory]').click()");
  await until("!!$('[name=confirmClearHistory]')");
  assert.equal(await create("document.querySelectorAll('[data-cell-key]').length"), 1);
  await run("$('[name=confirmClearHistory]').click()");
  await until("!document.querySelector('[data-cell-key]')", '#generate');
  await until("!!$('[name=restoreHistory]:not(:disabled)')");
  await run("$('[name=restoreHistory]').click()");
  await waitStudio(singleResult);
  assert.equal(await create("document.querySelector('.gen-cell__img').alt"), description);
  await until("window.results.length === 2");
  assert.deepEqual(await run("window.results.map(r => r.ok)"), [true, true]);
  await until("!!$('[name=defaultImageModel]:not(:disabled)')");
  await run("$('[name=defaultImageModel]').click()");
  await until("document.querySelectorAll('.ui-select-option').length > 2");
  const otherModel = await run("[...document.querySelectorAll('.ui-select-option')].find(item => item.dataset.value.includes('openai')).dataset.value");
  await run("[...document.querySelectorAll('.ui-select-option')].find(item => item.dataset.value.includes('openai')).click()");
  await until("document.querySelector('[data-gen-model][aria-selected=true]').dataset.genModel === " + JSON.stringify(JSON.parse(otherModel)[1]), '#generate');
  assert.equal(await create("document.querySelector('#gen-prompt').value"), '一座海边灯塔');
  assert.equal(await create("document.querySelector('#gen-ref-list').dataset.refCount"), '1');
  // A budget update refreshes provider data but keeps the user's per-draft model.
  await closeSettings();
  await create("document.querySelector('[data-gen-provider=ark]').click()");
  await openImages();
  await until("!!$('#image-limit:not(:disabled)')");
  await run(`const limit = $('#image-limit');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(limit, '13.25');
    limit.dispatchEvent(new Event('input', { bubbles: true }))`);
  await until("!!$('#image-limit').form.querySelector('button:enabled')");
  await create("window.modelBeforeReload = document.querySelector('[data-gen-model]'); void 0");
  await run("$('#image-limit').form.requestSubmit()");
  await until("!window.modelBeforeReload.isConnected", '#generate');
  assert.equal(await create("fetch('/api/session/spend').then(r => r.json()).then(data => data.limitCny)"), 13.25);
  assert.equal(await create("document.querySelector('#gen-submit').textContent.trim()"), '生成');
  assert.equal(await create("document.querySelector('[data-gen-model][aria-selected=true]').dataset.genProvider"), 'ark');
  // Switching the default back to Automatic selects the first available provider.
  await closeSettings();
  await create("document.querySelector('[data-gen-provider=openai]').click()");
  await openImages();
  await until("!!$('[name=defaultImageModel]:not(:disabled)')");
  await run("$('[name=defaultImageModel]').click()");
  await until("!!$('.ui-select-option')");
  await run("$('.ui-select-option').click()");
  await until("document.querySelector('[data-gen-model][aria-selected=true]').dataset.genProvider === 'ark'", '#generate');
  await closeSettings();
  assert.equal(requests.length, 7);
  assert.deepEqual(violations, []);
  assert.deepEqual(errors, []);
  console.log('Image creation passed: local GPT Image 2.5 Flare 1K LOW mock, particles, ratios, cancellation, batches, auto-gallery, drafts and history.');
  app.exit(0);
}
app.whenReady().then(verify).catch((error) => { console.error(error); app.exit(1); });
