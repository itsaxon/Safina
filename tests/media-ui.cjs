// Electron smoke test of the shipped private protocol, UI and library importer.
const { app, BrowserWindow, clipboard, ClipboardItem, dialog, ipcMain, nativeImage, shell } = require('electron');
const { resolve, join } = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { registerMediaScheme, registerMedia } = require(resolve(process.env.SAFINA_TEST_MAIN || 'dist/main', 'media.js'));
const out = resolve('.test-build/ui');
fs.mkdirSync(out, { recursive: true });
const profile = fs.mkdtempSync(join(out, 'studio-'));
app.setPath('userData', profile);
app.disableHardwareAcceleration();
registerMediaScheme();
let clipboardWrites = 0;
ipcMain.handle('pi:clipboard:write-image', async (_event, buffer) => {
  const image = nativeImage.createFromBuffer(Buffer.from(new Uint8Array(buffer)));
  if (image.isEmpty()) return false;
  clipboardWrites++;
  try {
    await clipboard.write([
      new ClipboardItem({ 'image/png': new Blob([new Uint8Array(image.toPNG())], { type: 'image/png' }) }),
    ]);
  } catch (error) {
    // Headless macOS CI runners may not have a writable pasteboard. The bridge
    // invocation and image decoding are still verified there.
    if (!process.env.CI) throw error;
  }
  return true;
});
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
  for (const name of ['ARK_API_KEY', 'OPEN_AI_API_KEY', 'OPENAI_API_KEY', 'ANT_MAAS_API_KEY']) delete process.env[name];
  const fixture = resolve('tests/fixtures/inspiration.png');
  const collage = nativeImage.createFromPath(fixture);
  assert.deepEqual(collage.getSize(), { width: 1254, height: 1254 });
  const lighthouse = collage.crop({ x: 0, y: 0, width: 627, height: 627 }).toPNG();
  const portrait = collage.crop({ x: 788, y: 628, width: 351, height: 624 }).toPNG();
  // Hold only upstream requests. The renderer, job queue, cancellation,
  // history and sync still use the production protocol and Ark adapter.
  const requests = [];
  const layerRequests = [];
  globalThis.fetch = async (url, init) => {
    if (String(url) === 'https://maas-api.antdigital.com/v1/images/edits') {
      assert.equal(init.headers.Authorization, 'Bearer safina-antdigital-key');
      assert.ok(init.body instanceof FormData, 'the layer model sends multipart edits data');
      const imageParts = init.body.getAll('image[]');
      layerRequests.push({
        model: init.body.get('model'),
        prompt: init.body.get('prompt'),
        size: init.body.get('size'),
        images: imageParts.length,
        bodyImage: imageParts[0] instanceof Blob,
      });
      // One Design Layer request returns several layer images in data[].
      return Response.json({
        data: [
          { b64_json: lighthouse.toString('base64') },
          { b64_json: portrait.toString('base64') },
        ],
      });
    }
    assert.match(String(url), /^https:\/\/ark\.cn-beijing\.volces\.com\/api\/v3\/images\/generations$/);
    assert.equal(init.headers.Authorization, 'Bearer safina-synthetic-key');
    const { prompt, size } = JSON.parse(init.body);
    const { signal } = init;
    const png = await new Promise((finish, reject) => {
      signal.throwIfAborted();
      requests.push({ prompt, size, finish, signal });
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
    return Response.json({ data: [{ b64_json: png.toString('base64') }] });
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
  page.on('console-message', (event) => { if (event.level === 'error') { errors.push(event.message); console.error(event.message); } });
  const run = (source) => page.executeJavaScript(source);
  const sub = (hash, source) => {
    const frame = page.mainFrame.frames.find((f) => hash === '#' ? !f.url.endsWith('#generate') : f.url.includes(hash));
    return frame ? frame.executeJavaScript(source) : false;
  };
  const until = async (condition, hash) => {
    for (let n = 0; n < 125; n++) {
      if (await (hash ? sub(hash, 'Boolean(' + condition + ')') : run('Boolean(' + condition + ')'))) return;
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
  await run("window.$ = s => document.querySelector(s); window.setInput = (selector, value) => { const input = $(selector); input.focus(); Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value').set.call(input, value); input.dispatchEvent(new Event('input', { bubbles: true })); }; void 0");
  await until("!!$('.side-nav-row[data-page=media]')");
  const openImages = async () => {
    await run("$('.side-foot-settings').click()");
    await until("!!$('#st-tab-images')");
    await run("$('#st-tab-images').click()");
    await until("!!$('[name=defaultImageModel]') && !!$('.mp-pane[data-media-kind=image]') && !!$('.mp-card[data-provider=ark]') && !!$('.mp-card[data-provider=openai]')");
  };
  const closeSettings = async () => {
    await run("$('.st-close').click()");
    await until("!$('.st-close')");
  };
  await run("$('.side-nav-row[data-page=media]').click()");
  await until("$('.media-studio iframe') && !$('.media-center')");
  assert.equal(await run("!!$('.tb-return')"), false);
  assert.equal(await run("!!$('.titlebar')"), false);
  assert.ok(await run("$('.media-selector button[aria-pressed=true]').textContent.includes('创作台')"));
  await run("$('.side-rail-toggle').click()");
  await until("$('.app.rail-collapsed') && !$('.side-wrap') && $('.media-header .tb-left-chrome .tb-new-chat')");
  assert.equal(await run("document.querySelectorAll('.media-header .tb-left-chrome .icon-btn').length"), 2);
  assert.equal(await run("getComputedStyle($('.media-header')).paddingLeft"), '20px');
  const mediaChromeCenters = await run(`(() => {
    const centerY = selector => {
      const rect = document.querySelector(selector).getBoundingClientRect();
      return Math.round(rect.top + rect.height / 2);
    };
    return [
      '.media-header .tb-left-chrome .side-rail-toggle',
      '.media-header .tb-left-chrome .tb-new-chat',
      '.media-header .media-selector button',
    ].map(centerY);
  })()`);
  assert.deepEqual(mediaChromeCenters, [23, 23, 23],
    'Media header controls share the sidebar top bar line with the window controls');
  const macMediaInset = await run(`(() => {
    const app = $('.app');
    app.classList.add('platform-mac');
    const left = getComputedStyle($('.media-header')).paddingLeft;
    app.classList.remove('platform-mac');
    return left;
  })()`);
  assert.equal(macMediaInset, '91px');
  await run("$('.media-header .tb-left-chrome .side-rail-toggle').click()");
  await until("!$('.app.rail-collapsed') && $('.side-wrap') && !$('.media-header .tb-left-chrome')");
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
  const checkLayout = async () => {
    const ui = await create(`(() => {
      const rect = selector => document.querySelector(selector).getBoundingClientRect();
      const center = rect('.gen-center'), composer = rect('#gen-composer');
      const card = rect('.prompt-editor');
      const modelCard = document.querySelector('#gen-model-chip').closest('.bench-card').getBoundingClientRect();
      const footer = rect('.bench-footer');
      const reachable = selector => {
        const box = rect(selector);
        const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        return box.top >= 0 && box.bottom <= innerHeight + 1 && box.left >= 0 && box.right <= innerWidth + 1
          && !!top?.closest(selector);
      };
      return {
        sideBySide: center.width > 0 && center.right <= composer.left + 1,
        fillsWorkspace: center.width + composer.width > .75 * innerWidth
          && Math.min(center.height, composer.height) > .84 * innerHeight,
        noOverflow: document.documentElement.scrollWidth <= innerWidth
          && document.querySelector('.workspace').scrollWidth <= document.querySelector('.workspace').clientWidth,
        alignedColumn: Math.abs(card.left - modelCard.left) <= 1 && Math.abs(card.right - modelCard.right) <= 1
          && Math.abs(footer.left - composer.left) <= 1 && Math.abs(footer.right - composer.right) <= 1,
        prompt: reachable('#gen-prompt'),
        submit: reachable('#gen-submit'),
      };
    })()`);
    if (!Object.values(ui).every(Boolean)) {
      console.error(await create(`[innerWidth, innerHeight, ...['.workspace','.gen-center','#gen-composer','#gen-submit','.prompt-editor'].map(selector => {
        const el = document.querySelector(selector);
        const { x, y, width, height } = el.getBoundingClientRect();
        return { selector, x, y, width, height, scrollHeight: el.scrollHeight };
      })]`));
    }
    assert.deepEqual(ui, { sideBySide: true, fillsWorkspace: true, noOverflow: true, alignedColumn: true, prompt: true, submit: true });
  };
  const emptyStage = `!!document.querySelector('.gen-canvas:not(.has-content) #gen-empty')?.offsetHeight
    && !document.querySelector('#gen-sheet .gen-cell')`;
  await waitStudio(emptyStage + " && document.querySelector('#gen-model-chip').dataset.providers === 'ready' && !document.querySelector('#gen-film-empty').hidden");
  assert.equal(await create("document.querySelector('#gen-meta').hidden"), true);
  const filmColumn = `(() => {
    const film = document.querySelector('#gen-film');
    const center = document.querySelector('.gen-center');
    return {
      visible: !film.hidden && film.offsetHeight > 0 && film.getBoundingClientRect().right < center.getBoundingClientRect().left,
      empty: !document.querySelector('#gen-film-empty').hidden
        && document.querySelector('#gen-film-empty').textContent.trim().length > 0
        && document.querySelectorAll('#gen-film .film-thumb').length === 0,
    };
  })()`;
  assert.deepEqual(await create(filmColumn), { visible: true, empty: true });
  await checkLayout();
  assert.ok(await create(`(() => {
    const top = selector => document.querySelector(selector).getBoundingClientRect().top;
    const canvas = document.querySelector('#gen-empty').getBoundingClientRect().top;
    return !document.querySelector('.center-bar').offsetHeight
      && Math.abs(canvas - top('#gen-film')) <= 1
      && Math.abs(canvas - top('#gen-composer')) <= 1;
  })()`), 'empty canvas aligns to the top of the side columns');
  assert.ok(await create(`(() => {
    const head = document.querySelector('.prompt-head');
    const field = document.querySelector('#gen-prompt');
    const headRect = head.getBoundingClientRect();
    const fieldRect = field.getBoundingClientRect();
    const fieldStyle = getComputedStyle(field);
    const textLeft = fieldRect.left + parseFloat(fieldStyle.borderLeftWidth) + parseFloat(fieldStyle.paddingLeft);
    return Math.abs(textLeft - headRect.left) <= 1
      && parseFloat(getComputedStyle(head).borderBottomWidth) > 0;
  })()`), 'prompt text aligns with the prompt heading under a divider');
  assert.equal(await create("document.documentElement.dataset.theme"), 'dark');
  assert.equal(await create("document.querySelector('link[rel=stylesheet]').getAttribute('href')"), 'creator.css');
  assert.equal(await create("fetch('/styles.css').then(r => r.status)"), 404);
  assert.equal(await create("document.querySelector('#gen-submit').disabled"), true);
  assert.ok(await create(`document.fonts.load('500 14px "Inter Variable"').then(faces => faces.length > 0)`));
  assert.equal(await create("fetch('/inspiration.png').then(r => r.status)"), 404);
  assert.equal(await create("fetch('antdigital-logo.svg').then(r => r.status === 200 && r.headers.get('content-type') === 'image/svg+xml')"), true);
  assert.equal(await create("!!document.querySelector('#ideas,#idea-view,#toggle-ideas,#gen-search,#history-title,#gen-more,#gen-total,#gen-no-match')"), false);
  assert.equal(await run("!!$('.studio-key-dialog,.studio-keys')"), false);
  assert.equal(await create("!!document.querySelector('#gen-settings-open,#gen-drawer,#gen-keystate,.gen-led')"), false);
  // Whole prompt card focuses the textarea, and the negative prompt card is available.
  assert.ok(await create(`(() => {
    const card = document.querySelector('.prompt-editor');
    card.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    return document.activeElement === document.querySelector('#gen-prompt');
  })()`));
  await click('#gen-negative-card summary');
  await waitStudio("!document.querySelector('#gen-negative-hint').hidden && document.querySelector('#gen-negative-wrap').hidden");
  assert.deepEqual(await create(`(() => {
    const summary = getComputedStyle(document.querySelector('#gen-negative-card summary'));
    const card = getComputedStyle(document.querySelector('#gen-negative-card'));
    return [summary.borderTopWidth, summary.boxShadow, summary.outlineStyle, card.borderTopWidth];
  })()`), ['0px', 'none', 'none', '1px'],
  'The open negative prompt card keeps a single disclosure frame');
  await click('#gen-negative-card summary');
  await click('#gen-advanced-toggle summary');
  await waitStudio("document.querySelector('#gen-advanced-toggle').open");
  assert.deepEqual(await create(`(() => {
    const summary = getComputedStyle(document.querySelector('#gen-advanced-toggle summary'));
    const card = getComputedStyle(document.querySelector('#gen-advanced-toggle'));
    return [summary.borderTopWidth, summary.boxShadow, summary.outlineStyle, card.borderTopWidth];
  })()`), ['0px', 'none', 'none', '1px'],
  'The open advanced settings card keeps a single disclosure frame');
  await click('#gen-advanced-toggle summary');
  await waitStudio("!document.querySelector('#gen-advanced-toggle').open");
  await snap('studio');
  assert.equal(await create("document.querySelector('#gen-empty').tagName"), 'DIV');
  assert.equal(await create("!!document.querySelector('#gen-empty svg, #gen-empty span')"), false);
  assert.equal(await create("!!document.querySelector('#gen-ref-dock') && !!document.querySelector('#gen-ref-input') && !!document.querySelector('#gen-actions [data-canvas-act=ref]') && !!document.querySelector('#gen-lb-use-ref')"), true);
  await setPrompt('一座海边灯塔');
  // No provider has a credential: the model entry is unavailable, the menu
  // offers nothing to select and submitting is disabled.
  assert.equal(await create("document.querySelector('#gen-model-chip').dataset.unconfigured"), 'true');
  assert.equal(await create("document.querySelector('#gen-model-chip').getAttribute('aria-disabled')"), 'true');
  assert.equal(await create("document.querySelector('#gen-model-current').textContent"), '未配置');
  assert.equal(await create("document.querySelector('#gen-model-logo').hidden"), true);
  assert.equal(await create("document.querySelector('#gen-submit').disabled"), true);
  await click('#gen-model-chip summary');
  await sleep(100);
  assert.equal(await create("document.querySelector('#gen-model-chip').open"), false);
  assert.equal(await create("document.querySelectorAll('#gen-model-menu [data-gen-model]').length"), 0);
  assert.ok(await create("!document.querySelector('#notice').hidden && document.querySelector('#notice').textContent.includes('配置')"));
  // The keyboard shortcut goes through the same guard rather than creating a
  // failed request for an unconfigured model.
  await create("document.querySelector('#gen-prompt').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', metaKey: true, ctrlKey: true, bubbles: true, cancelable: true }))");
  await sleep(80);
  assert.equal(await create("document.querySelectorAll('#gen-sheet .gen-cell').length"), 0);
  assert.equal(requests.length, 0);
  // The model settings entry stays usable while the model chip is unavailable
  // and opens the image model settings page.
  assert.equal(await create("!!document.querySelector('#gen-model-settings')"), true);
  await click('#gen-model-settings');
  await until("!!$('.modal-settings') && $('#st-tab-images')?.getAttribute('aria-selected') === 'true' && !!$('.mp-pane[data-media-kind=image]')");
  await closeSettings();
  await until("!$('.modal-settings')");

  // Settings starts with nothing configured: the default model reads 未配置,
  // like video, and a preferred default never appears configured without a key.
  await openImages();
  assert.equal(await run("document.querySelectorAll('.mp-configured .mp-card').length"), 0);
  assert.ok(await run("!!$('.mp-builtin-grid .mp-card[data-provider=ark]') && !!$('.mp-builtin-grid .mp-card[data-provider=openai]') && !$('.mp-badge--default')"));
  assert.deepEqual(await run("[...document.querySelectorAll('.mp-builtin-grid .mp-card')].map(card => card.dataset.provider)"),
    ['ark', 'bailian', 'bailian-token-plan', 'openai', 'antdigital']);
  assert.equal(await run("$('.mp-builtin-grid .mp-card[data-provider=antdigital] .mp-card-name')?.textContent"), '蚂蚁科技');
  assert.equal(await run("$('.mp-builtin-grid .mp-card[data-provider=antdigital] .mp-brand-logo')?.dataset.logo"), 'antdigital');
  await until("$('.mp-builtin-grid .mp-card[data-provider=antdigital] .mp-brand-logo img')?.naturalWidth > 0");
  assert.equal(await run("$('[name=defaultImageModel]').disabled"), true);
  assert.equal(await run("$('[name=defaultImageModel]').textContent.trim()"), '未配置');
  assert.ok(await run("document.querySelectorAll('.mp-card .mp-card-name').length === document.querySelectorAll('.mp-card').length && !document.querySelector('.mp-card .mp-badge--muted')"),
    'image and video provider cards show only the provider name and no model count');
  // Configure Volcengine Ark from the built-in grid.
  await run("$('.mp-builtin-grid .mp-card[data-provider=ark] .mp-edit-btn').click()");
  await until("!!$('.model-provider-modal') && !!$('#studio-key-input:not(:disabled)') && $('.mp-static-value')?.textContent.includes('火山方舟')");
  assert.equal(await run("!!$('.mp-model-note--list .mp-model-item') || !!$('.mp-models-head')"), false, 'provider settings do not show model details');
  await snap('image-settings-dialog');
  await run("setInput('#studio-key-input', 'safina-synthetic-key'); $('.image-key-editor button[type=submit]').click()");
  await until("!$('.model-provider-modal') && !!$('.mp-configured .mp-card[data-provider=ark] .mp-badge--default')");
  assert.ok(await run("$('[name=defaultImageModel]').value.includes('ark')"),
    'the first configured provider supplies the default model without an explicit preference');
  await snap('image-settings');
  // The default dropdown only lists the newly configured provider.
  await run("$('[name=defaultImageModel]').click()");
  await until("document.querySelectorAll('.ui-select-option').length > 1");
  assert.ok(await run("[...document.querySelectorAll('.ui-select-option')].every(item => item.dataset.value.includes('ark'))"));
  assert.equal(await run("[...document.querySelectorAll('.ui-select-option')].some(item => item.textContent.trim() === '自动')"), false,
    'the default dropdown names concrete models instead of an Automatic row');
  await run("$('.ui-select-option').click()");
  await until("!$('.ui-select-option')");
  await closeSettings();
  await until("document.querySelector('#gen-model-chip').dataset.unconfigured === 'false' && document.querySelector('#gen-model-logo').getAttribute('src') === 'ark-logo.svg'", '#generate');
  // With a configured model the settings entry deep-links to that provider.
  await click('#gen-model-settings');
  await until("!!$('.model-provider-modal') && !!$('#studio-key-input:not(:disabled)') && $('.mp-static-value')?.textContent.includes('火山方舟')");
  await closeSettings();
  await until("!$('.modal-settings')");
  // Configure OpenAI too so both providers can be exercised.
  await openImages();
  await run("$('.mp-builtin-grid .mp-card[data-provider=openai] .mp-edit-btn').click()");
  await until("!!$('.model-provider-modal') && !!$('#studio-key-input:not(:disabled)') && $('.mp-static-value')?.textContent.includes('OpenAI')");
  await run("setInput('#studio-key-input', 'safina-openai-key'); $('.image-key-editor button[type=submit]').click()");
  await until("!$('.model-provider-modal') && !!$('.mp-configured .mp-card[data-provider=openai] .mp-badge--enabled')");
  assert.ok(await run("$('[name=defaultImageModel]').value.includes('ark') && !!$('.mp-configured .mp-card[data-provider=ark] .mp-badge--default')"),
    'with multiple configured providers the first provider keeps the automatic default');
  // Pick an Ark model as the saved default; the badge sits on a configured card.
  await run("$('[name=defaultImageModel]').click()");
  await until("document.querySelectorAll('.ui-select-option').length > 2");
  await run("[...document.querySelectorAll('.ui-select-option')].find(item => item.dataset.value.includes('ark')).click()");
  await until("document.querySelector('[name=defaultImageModel]').value.includes('ark') && !!$('.mp-configured .mp-card[data-provider=ark] .mp-badge--default')");
  await closeSettings();
  await until("document.querySelector('#gen-model-chip').dataset.unconfigured === 'false' && document.querySelector('#gen-model-logo').getAttribute('src') === 'ark-logo.svg' && document.querySelector('#gen-model-logo').naturalWidth > 0 && !document.querySelector('#gen-model-logo').hidden && getComputedStyle(document.querySelector('#gen-model-icon')).display === 'none'", '#generate');
  await click('#gen-model-chip summary');
  await until("document.querySelector('#gen-model-menu').clientHeight > 0", '#generate');
  assert.notEqual(await create("getComputedStyle(document.querySelector('#gen-model-chip summary')).boxShadow"), 'none',
    'Picker dropdowns keep their open-state ring');
  assert.ok(await create("document.querySelector('#gen-model-menu').offsetWidth < 330"));
  await until("document.querySelectorAll('#gen-model-menu .gen-model__logo').length === 2 && [...document.querySelectorAll('#gen-model-menu .gen-model__logo')].every(img => img.naturalWidth > 0)", '#generate');
  assert.deepEqual(await create("[...document.querySelectorAll('#gen-model-menu .gen-model__logo')].map(img => img.getAttribute('src'))"),
    ['ark-logo.svg', 'openai-logo.svg']);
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
  await create("document.querySelector('[data-gen-provider=openai]').click()");
  await until("document.querySelector('#gen-model-logo').getAttribute('src') === 'openai-logo.svg' && document.querySelector('#gen-model-logo').naturalWidth > 0 && !document.querySelector('#gen-model-logo').hidden", '#generate');
  assert.equal(requests.length, 0);
  await create("document.querySelector('[data-gen-provider=ark]').click(); document.querySelector('#gen-new').click()");
  await until("document.querySelector('#gen-model-logo').getAttribute('src') === 'ark-logo.svg'", '#generate');
  assert.equal(await create("document.querySelector('#gen-prompt').value"), '');
  assert.ok(await create("document.querySelector('#gen-submit').disabled"));
  await click('#gen-ratio > button[data-ratio="1:1"]:enabled');
  await waitStudio("!!document.querySelector('#gen-ratio > button[data-ratio=\"1:1\"][aria-pressed=true]')");
  await click('#gen-count-seg [data-count-choice="2"]');
  assert.equal(await create("document.querySelector('#gen-count').value"), '2');
  await click('#gen-count-seg [data-count-choice="1"]');
  assert.equal(await create("document.querySelector('#gen-count').value"), '1');
  win.setContentSize(880, 580);
  await waitStudio("innerHeight < 580 && innerWidth < 880");
  await snap('image-narrow-empty');
  await checkLayout();
  await click('#gen-tier [data-tier="2K"]');
  await waitStudio("document.querySelector('#gen-tier [data-tier=\"2K\"]').getAttribute('aria-pressed') === 'true'");
  assert.equal(await create("document.querySelector('#gen-tier [data-tier=\"2K\"]').textContent"), '2K');
  assert.ok(await create("document.querySelector('#gen-bar-size').textContent.includes('×')"));
  await click('#gen-tier [data-tier="1K"]');
  await waitStudio("document.querySelector('#gen-tier [data-tier=\"1K\"]').getAttribute('aria-pressed') === 'true'");
  win.setContentSize(1270, 830);
  await waitStudio("innerHeight > 580 && innerWidth > 880");
  const chooseTheme = async (name) => {
    await run("$('.side-foot-settings').click()");
    await until("document.querySelectorAll('.st-nav-item').length > 1");
    await run("$('#st-tab-general').click()");
    await until("!!$('[name=themeMode]')");
    await run("$('[name=themeMode]').click()");
    await until("!!$('.ui-select-option[data-value=" + name + "]')");
    await run("$('.ui-select-option[data-value=" + name + "]').click()");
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
  // The creation frame never receives secrets; the stored key stays in the
  // host profile and only reaches the media process.
  await setPrompt('一座海边灯塔');
  assert.equal(await create("document.querySelector('#gen-prompt').value"), '一座海边灯塔');
  await until("document.querySelector('#gen-model-chip').dataset.unconfigured === 'false'", '#generate');
  await until("fetch('/api/providers').then(r => r.json()).then(d => d.providers.some(p => p.id === 'ark' && p.keyPresent))", '#generate');
  const enc = fs.readFileSync(join(profile, 'library', 'ark.enc'));
  assert.equal(enc.includes('safina-synthetic-key'), false);
  assert.equal(await sub('#generate', "fetch('/ark.enc').then(r => r.status)"), 404);
  await create("window.emptyCenterWidth = document.querySelector('.gen-center').getBoundingClientRect().width");
  const submit = async (prompt, expectedRequests, jobs = 1) => {
    await setPrompt(prompt);
    await click('#gen-submit:enabled');
    await waitStudio(`document.querySelectorAll('.gen-canvas.has-content .gen-cell[data-state=running] .gen-cancel:enabled[data-job-cancel]').length === ${jobs}`);
    assert.equal(requests.length, expectedRequests);
    assert.equal(requests.at(-1).prompt, prompt);
    assert.equal(await create("document.querySelectorAll('#gen-sheet .gen-cell').length"), jobs);
    assert.equal(await create("document.querySelector('#gen-empty').offsetHeight"), 0);
  };
  // Cancel an in-flight request. The server must abort the upstream request
  // and the initial canvas must become available again.
  await submit('日落时的海面', 1);
  await click('.gen-cancel:enabled');
  await waitStudio(emptyStage);
  assert.ok(requests[0].signal.aborted);

  // Two overlapping requests share a batch, even if the later one finishes
  // first. One pending cell represents a job, then splits into its results.
  await click('#gen-count-seg [data-count-choice="2"]');
  await submit('山间小屋和草甸', 3);
  await click('#gen-count-seg [data-count-choice="1"]');
  await submit('一座海边灯塔', 4, 2);
  requests[3].finish(lighthouse);
  await waitStudio(`document.querySelector('.gen-cell[data-state=running]')
    && document.querySelector('img.gen-cell__img')?.naturalWidth > 0`);
  requests[1].finish(collage.crop({ x: 0, y: 627, width: 627, height: 627 }).toPNG());
  requests[2].finish(collage.crop({ x: 627, y: 0, width: 627, height: 627 }).toPNG());
  await waitStudio("document.querySelectorAll('#gen-film .film-thumb').length === 3");
  const filmSource = `document.querySelector('#gen-film-empty').hidden
    && document.querySelector('#gen-film').offsetHeight > 0
    && Math.abs(document.querySelector('.gen-center').getBoundingClientRect().width - window.emptyCenterWidth) <= 1`;
  await waitStudio(filmSource);
  const batchAlts = [];
  for (let i = 0; i < 3; i++) {
    await create(`document.querySelectorAll('#gen-film .film-thumb')[${i}].click()`);
    await waitStudio("document.querySelector('#gen-sheet[data-count=\"1\"] img.gen-cell__img')?.naturalWidth > 0");
    batchAlts.push(await create("document.querySelector('img.gen-cell__img').alt"));
  }
  assert.deepEqual(batchAlts.sort(), ['一座海边灯塔', '山间小屋和草甸', '山间小屋和草甸'].sort());
  await waitStudio("document.querySelector('#notice').hidden");
  await snap('image-batch');

  // A fresh request after completion shows the new result on the canvas while
  // the earlier results stay reachable in the filmstrip history, and it
  // survives a host theme change mid-flight.
  await click('#gen-ratio > button[data-ratio="9:16"]:enabled');
  assert.ok(await create(`document.querySelector('#gen-ratio [aria-pressed=true]').dataset.ratio === '9:16'`));
  const description = '斜照的晨光穿过绿叶，在橄榄绿背景上投下光影。一瓶浅绿色玻璃香水与一枝白色小苍兰，浅色石台，竖幅静物摄影。';
  await submit(description, 5);
  const [w, h] = requests[4].size.split('x').map(Number);
  assert.ok(Math.abs(w / h - 9 / 16) < .01, requests[4].size);
  const motion = '.gen-cell__running > .gen-motion[aria-hidden=true]';
  const checkMotion = async () => {
    await checkLayout();
    assert.ok(await create(`(() => {
      const stage = document.querySelector('.gen-stage');
      const layer = document.querySelector('${motion}');
      return layer.offsetWidth > .88 * stage.clientWidth && layer.offsetHeight > .88 * stage.clientHeight
        && document.querySelector('.gen-job-controls .gen-cell__status').textContent.trim().length > 0
        && !!document.querySelector('.gen-job-controls .gen-cell__elapsed').offsetHeight;
    })()`));
    // Both pseudo-elements animate opacity in both motion modes; only the
    // specular layer animates transform in no-preference mode.
    const prop = 'opacity';
    for (const part of ['::before', '::after']) {
      const value = `getComputedStyle(document.querySelector('${motion}'), '${part}').${prop}`;
      const first = await create(value);
      await waitStudio(value + ' !== ' + JSON.stringify(first));
    }
  };
  await checkMotion();
  await snap('animation-dark');
  await chooseTheme('light', 1);
  await checkMotion();
  await snap('animation-light');
  assert.equal(requests.length, 5);
  requests[4].finish(portrait);
  const singleResult = `document.querySelector('#gen-sheet[data-count="1"] .gen-cell[data-state=done] img.gen-cell__img')?.naturalWidth > 0`;
  await waitStudio(singleResult);
  const checkPortrait = async () => {
    await checkLayout();
    assert.ok(await create(`(() => {
      const canvas = document.querySelector('.gen-canvas').getBoundingClientRect();
      const image = document.querySelector('img.gen-cell__img');
      const box = image.getBoundingClientRect();
      const backdrop = document.querySelector('.gen-cell__backdrop');
      return !document.querySelector('.gen-motion') && image.alt === ${JSON.stringify(description)}
        && image.naturalWidth / image.naturalHeight === 9 / 16 && getComputedStyle(image).objectFit === 'contain'
        && box.height > .84 * canvas.height && box.width >= .88 * Math.min(canvas.width, canvas.height * 9 / 16)
        && box.top >= canvas.top - 1 && box.bottom <= canvas.bottom + 1
        && getComputedStyle(backdrop).display === 'none';
    })()`), 'The single 9:16 result should fit completely in the canvas');
  };
  await checkPortrait();
  assert.deepEqual(await create("[...document.querySelectorAll('#gen-actions [data-canvas-act]')].map(b => b.dataset.canvasAct)"),
    ['ref', 'copy-prompt', 'download']);
  assert.ok(await create(`document.querySelector('#gen-view-tools').hidden === false
    && document.querySelector('#gen-meta').hidden === false
    && document.querySelector('#gen-zoom-level').textContent === '100%'
    && document.querySelector('#gen-bar-model').textContent.length > 0
    && document.querySelector('#gen-bar-ratio').textContent === '9:16'
    && document.querySelector('#gen-bar-size').textContent.includes('px')
    && document.querySelector('#gen-bar-time').textContent.includes('s')
    && document.querySelectorAll('#gen-batch .batch-thumb').length === 1
    && document.querySelector('#gen-batch .batch-thumb').getAttribute('aria-pressed') === 'true'
    && document.querySelector('#gen-film .film-thumb .ratio-tag')?.textContent === '9:16'`));
  await click('#gen-zoom-in');
  assert.ok(await create(`document.querySelector('#gen-zoom-level').textContent === '125%'
    && document.querySelector('.gen-canvas').style.getPropertyValue('--zoom') === '1.25'`));
  await waitStudio("getComputedStyle(document.querySelector('.gen-cell__img')).transform.includes('1.25')");
  await click('#gen-zoom-fit');
  assert.ok(await create("document.querySelector('#gen-zoom-level').textContent === '100%'"));
  await snap('generated');
  // Right-click the finished image and copy it through the custom context menu.
  await create("document.querySelector('img.gen-cell__img').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 420, clientY: 320 }))");
  await waitStudio("!!document.querySelector('.gen-ctxmenu')");
  await snap('image-ctxmenu');
  try { clipboard.clear(); } catch { /* no writable pasteboard in CI */ }
  clipboardWrites = 0;
  await create("document.querySelector('.gen-ctxmenu__item').click()");
  // The toast can be overwritten by a late cancellation notice from an earlier
  // job, so wait for the bridge call (and on real desktops, the clipboard).
  let copied = false;
  for (let i = 0; i < 120 && !copied; i++) {
    copied = clipboardWrites > 0 && (Boolean(process.env.CI) || await clipboard.has('image/png'));
    if (!copied) await sleep(50);
  }
  assert.ok(copied, process.env.CI
    ? 'Right-click copy must reach the desktop clipboard bridge'
    : 'Right-click copy must place the image on the OS clipboard');
  await waitStudio("!document.querySelector('.gen-ctxmenu')");
  win.setContentSize(880, 580);
  await waitStudio("innerHeight < 580 && innerWidth < 880");
  await checkPortrait();
  await snap('image-narrow');
  win.setContentSize(1270, 830);
  await waitStudio("innerHeight > 580 && innerWidth > 880");
  await chooseTheme('dark', 2);
  await checkPortrait();
  await snap('generated-dark');

  // Keep the last result in view while preparing a long OpenAI draft.
  win.setContentSize(2048, 1112);
  await waitStudio("innerWidth > 1600 && innerHeight > 940");
  assert.deepEqual(win.getContentSize(), [2048, 1112]);
  await click('[data-gen-provider=openai]');
  await setPrompt(widePrompt);
  await checkPortrait();
  assert.ok(await create(`(() => {
    const prompt = document.querySelector('#gen-prompt');
    return prompt.value.length === 935 && /auto|scroll/.test(getComputedStyle(prompt).overflowY)
      && document.querySelector('#gen-submit:enabled') !== null;
  })()`), 'Long prompts should stay inside the editor and leave the submit button enabled');
  assert.deepEqual(await create(`[...document.querySelectorAll('#gen-ratio button:enabled')].filter(button => {
    const box = button.getBoundingClientRect();
    return box.top >= 0 && box.bottom <= innerHeight && box.left >= 0 && box.right <= innerWidth
      && document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) === button;
  }).map(button => button.dataset.ratio)`), ['auto', '9:16', '2:3', '3:4', '1:1', '4:3', '3:2', '16:9', 'custom']);
  await snap('image-wide');
  await click('[data-gen-provider=ark]');
  await setPrompt(description);
  win.setContentSize(1270, 830);
  await waitStudio("innerHeight < 830 && innerWidth < 1270");
  await checkPortrait();
  await sub('#generate', "document.querySelector('[data-cell-key]').click()");
  await until("document.querySelector('#gen-lb-image').naturalWidth > 0", '#generate');
  assert.equal(await create("document.querySelector('#gen-lb-use-ref').hidden"), false, 'legacy providers keep the viewer reference action');
  await snap('image-result');
  await create("document.querySelector('#gen-lb-delete').click()");
  await until("!document.querySelector('#gen-confirm').hidden", '#generate');
  assert.ok(await create("document.querySelector('#gen-confirm-title').textContent.includes('删除')"));
  await create("document.querySelector('#gen-confirm-cancel').click(); document.querySelector('#gen-lb-close').click()");
  await openImages();
  await run("$('.mp-configured .mp-card[data-provider=ark] .mp-edit-btn').click()");
  await until("!!$('.model-provider-modal') && !!$('.image-key-editor [name=remove]')");
  await run("$('.image-key-editor [name=remove]').click()");
  await until("!!$('.image-key-editor [name=confirm-remove]')");
  await run("$('.image-key-editor [name=confirm-remove]').click()");
  await until("!$('.model-provider-modal') && !$('.mp-configured .mp-card[data-provider=ark]') && !!$('.mp-builtin-grid .mp-card[data-provider=ark]')");
  // The saved default was Ark, but without its key that is only a preference:
  // the effective default becomes the first configured provider's first model.
  assert.ok(await run("!!$('.mp-configured .mp-card[data-provider=openai] .mp-badge--default') && !$('.mp-builtin-grid .mp-card[data-provider=ark] .mp-badge--default') && $('[name=defaultImageModel]').value.includes('openai')"));
  await closeSettings();
  assert.equal(fs.existsSync(join(profile, 'library', 'ark.enc')), false);
  await until("fetch('/api/providers').then(r => r.json()).then(d => !d.providers.some(p => p.id === 'ark' && p.keyPresent))", '#generate');
  // The studio falls back to the remaining configured provider.
  await until("document.querySelector('#gen-model-chip').dataset.unconfigured === 'false' && document.querySelector('[data-gen-model][aria-selected=true]')?.dataset.genProvider === 'openai'", '#generate');
  // Restore the Ark key: the still-saved default (Ark) becomes effective again.
  await openImages();
  await run("$('.mp-builtin-grid .mp-card[data-provider=ark] .mp-edit-btn').click()");
  await until("!!$('.model-provider-modal') && !!$('#studio-key-input:not(:disabled)')");
  await run("setInput('#studio-key-input', 'safina-synthetic-key'); $('.image-key-editor button[type=submit]').click()");
  await until("!$('.model-provider-modal') && !!$('.mp-configured .mp-card[data-provider=ark] .mp-badge--default')");
  assert.ok(await run("$('[name=defaultImageModel]').value.includes('ark')"));
  await closeSettings();
  await until("document.querySelector('#gen-model-chip').dataset.unconfigured === 'false' && document.querySelector('[data-gen-model][aria-selected=true]')?.dataset.genProvider === 'ark'", '#generate');
  await run("$('.media-selector button:last-child').click()");
  // The backend archives every completed image. All four finished results are
  // already in the library before any manual import.
  await until("document.querySelectorAll('#grid .card__open').length === 4", '#prompt');
  await until("document.querySelector('#grid img')?.naturalWidth > 0", '#prompt');
  await snap('gallery-auto');
  // The import UI is gone; drive the same IPC the toolbar used, then let the
  // generation frame's sync notification remount the library.
  assert.equal(await run("window.pi.importMedia('gallery').then(r => r.imported)"), 1);
  await sub('#generate', "parent.postMessage({ type: 'studio:sync' }, '*')");
  await until("document.querySelectorAll('#grid .card__open').length === 5", '#prompt');
  await until("document.querySelector('#grid img')?.naturalWidth > 0", '#prompt');
  await snap('gallery');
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
  await sub('#prompt', "[...document.querySelectorAll('#grid .card')].find(card => card.textContent.includes('Safina')).querySelector('.card__open').click()");
  await until("document.querySelector('#viewer').getAttribute('aria-hidden') === 'false' && document.querySelector('#v-img').naturalWidth > 0", '#');
  await snap('gallery-viewer');
  await sub('#', "document.querySelector('#v-favorite').click(); document.querySelector('#v-zoom-in').click()");
  await until("document.querySelector('#v-reset').textContent.includes('125%')", '#');
  const viewer = page.mainFrame.frames.find(f => !f.url.endsWith('#generate'));
  assert.equal(await viewer.executeJavaScript("!!document.querySelector('#v-reference')"), false);
  await viewer.executeJavaScript("document.querySelector('#v-gen').click()");
  await until("document.querySelector('#gen-prompt').value.includes('海边灯塔')", '#generate');
  await run("$('.media-selector button:last-child').click()");
  await viewer.executeJavaScript("document.querySelector('#v-attach').click()");
  await until("!!$('.home .attach-item')");
  await run("$('.side-nav-row[data-page=media]').click(); $('.media-selector button:first-child').click()");
  assert.equal(await sub('#generate', "document.querySelector('#gen-prompt').value"), '一座海边灯塔');
  assert.equal(await run("window.pi.importMedia('gallery').then(r => r.imported)"), 0);
  await run("$('.media-selector button:first-child').click()");
  await sub('#generate', "document.querySelector('[data-cell-key]').click()");
  await until("document.querySelector('#gen-lb-sync:not(:disabled)') !== null", '#generate');
  assert.ok(await create("document.querySelector('#gen-lb-sync').textContent.includes('已在图库')"));
  await sub('#generate', "document.querySelector('#gen-lb-sync').click()");
  // The work is already archived: the button jumps to its gallery viewer
  // instead of creating a duplicate entry.
  await until("document.querySelector('#viewer').getAttribute('aria-hidden') === 'false'", '#');
  // Adding the next image remounts the library frame back at the grid.
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [fixture] });
  assert.equal(await run("window.pi.importMedia('images').then(r => r.imported)"), 1);
  await sub('#generate', "parent.postMessage({ type: 'studio:sync' }, '*')");
  await until("document.querySelectorAll('#grid .card__open').length === 6", '#prompt');
  await sub('#prompt', "document.querySelector('#favorites').click()");
  await until("document.querySelectorAll('#grid .card__open').length === 1", '#prompt');
  await run("$('.media-selector button:first-child').click()");
  await openImages();
  assert.equal(await run("!!$('[name=clearHistory]') || !!$('[name=restoreHistory]') || !!$('[data-setting=history]')"), false,
    'generation history controls are gone from image settings');
  await until("!!$('[name=defaultImageModel]:not(:disabled)')");
  await run("$('[name=defaultImageModel]').click()");
  await until("document.querySelectorAll('.ui-select-option').length > 2");
  const otherModel = await run("[...document.querySelectorAll('.ui-select-option')].find(item => item.dataset.value.includes('openai')).dataset.value");
  await run("[...document.querySelectorAll('.ui-select-option')].find(item => item.dataset.value.includes('openai')).click()");
  await until("document.querySelector('[data-gen-model][aria-selected=true]').dataset.genModel === " + JSON.stringify(JSON.parse(otherModel)[1]), '#generate');
  assert.equal(await create("document.querySelector('#gen-prompt').value"), '一座海边灯塔');
  // A budget update refreshes provider data but keeps the user's per-draft model.
  await closeSettings();
  await create("document.querySelector('[data-gen-provider=ark]').click()");
  await openImages();
  await run("$('.mp-configured .mp-card[data-provider=openai] .mp-edit-btn').click()");
  await until("!!$('.model-provider-modal') && !!$('#openai-balance:not(:disabled)')");
  await run(`const limit = $('#openai-balance');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(limit, '13.25');
    limit.dispatchEvent(new Event('input', { bubbles: true }))`);
  await until("!!$('#openai-balance').closest('.mp-field').querySelector('button:enabled')");
  await create("window.modelBeforeReload = document.querySelector('[data-gen-model]'); void 0");
  await run("$('#openai-balance').closest('.mp-field').querySelector('button:enabled').click()");
  await until("!window.modelBeforeReload.isConnected", '#generate');
  assert.equal(await create("document.querySelector('[data-gen-model][aria-selected=true]').dataset.genProvider"), 'ark');
  // Picking the first option selects the first provider's first model.
  await closeSettings();
  await create("document.querySelector('[data-gen-provider=openai]').click()");
  await openImages();
  await until("!!$('[name=defaultImageModel]:not(:disabled)')");
  await run("$('[name=defaultImageModel]').click()");
  await until("!!$('.ui-select-option')");
  await run("$('.ui-select-option').click()");
  await until("document.querySelector('[data-gen-model][aria-selected=true]').dataset.genProvider === 'ark'", '#generate');
  await closeSettings();
  assert.equal(requests.length, 5);
  assert.deepEqual(errors, []);

  // Multi-select gallery deletion with selection bar, confirm dialog and layout updates.
  await run("$('.media-selector button:last-child').click()");
  await until("document.querySelector('#grid').getBoundingClientRect().width > 0", '#prompt');
  await sub('#prompt', "document.querySelector('#reset').click()");
  await until("document.querySelectorAll('#grid .card__open').length === 6", '#prompt');
  await sub('#prompt', "document.querySelector('#select').click()");
  await until("!document.querySelector('#select-bar').hidden && document.querySelector('#toolbar .search').hidden", '#prompt');
  assert.equal(await sub('#prompt', "document.querySelectorAll('#grid.is-selecting .card').length"), 6);
  await sub('#prompt', "document.querySelector('#grid .card__open').click()");
  await until("!document.querySelector('#select-delete').disabled && document.querySelector('#select-count').textContent.includes('1')", '#prompt');
  await sub('#prompt', "document.querySelector('#grid .card__open').click()");
  await until("document.querySelector('#select-delete').disabled && document.querySelector('#select-count').textContent.includes('0')", '#prompt');
  await sub('#prompt', "document.querySelector('#select-all').click()");
  await until("document.querySelectorAll('#grid .card.is-selected').length === 6", '#prompt');
  await sub('#prompt', "document.querySelector('#select-all').click()");
  await until("document.querySelectorAll('#grid .card.is-selected').length === 0", '#prompt');
  await sub('#prompt', "(() => { const cards = [...document.querySelectorAll('#grid .card__open')]; cards[0].click(); cards[1].click(); })()");
  await until("document.querySelectorAll('#grid .card.is-selected').length === 2", '#prompt');
  assert.equal(await sub('#prompt', "document.querySelector('#viewer').open"), false);
  await sub('#prompt', "document.querySelector('#select-delete').click()");
  await until("document.querySelector('#delete-dialog').open", '#prompt');
  assert.ok((await sub('#prompt', "document.querySelector('#delete-title').textContent")).includes('2'));
  await snap('gallery-select');
  await sub('#prompt', "document.querySelector('#delete-cancel').click()");
  await until("!document.querySelector('#delete-dialog').open", '#prompt');
  assert.equal(await sub('#prompt', "document.querySelectorAll('#grid .card.is-selected').length"), 2);
  await chooseTheme('light', 1);
  await sub('#prompt', "document.querySelector('#select-delete').click()");
  await until("document.querySelector('#delete-dialog').open", '#prompt');
  await snap('gallery-select-light');
  await sub('#prompt', "document.querySelector('#delete-cancel').click()");
  await until("!document.querySelector('#delete-dialog').open", '#prompt');
  win.setContentSize(880, 580);
  await until("innerWidth < 800 && innerHeight < 600", '#prompt');
  await snap('gallery-select-narrow');
  win.setContentSize(1270, 830);
  await until("innerWidth > 900 && innerHeight > 650", '#prompt');
  await sub('#prompt', "document.querySelector('#select-delete').click()");
  await until("document.querySelector('#delete-dialog').open", '#prompt');
  await sub('#prompt', "document.querySelector('#delete-confirm').click()");
  await until("document.querySelectorAll('#grid .card').length === 4 && document.querySelector('#select-bar').hidden", '#prompt');
  assert.equal(await sub('#generate', "fetch('/api/gallery/synced').then(r => r.json()).then(d => d.total)"), 4);

  // Right-click context menu: show in folder & single delete.
  const revealedPaths = [];
  shell.showItemInFolder = (fullPath) => { revealedPaths.push(fullPath); };
  await sub('#prompt', `(() => {
    const card = document.querySelector('#grid .card');
    const r = card.getBoundingClientRect();
    card.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 20, clientY: r.top + 20 }));
  })()`);
  await until("!document.querySelector('#card-menu').hidden", '#prompt');
  assert.ok((await sub('#prompt', "document.querySelector('#card-menu [data-action=reveal]').textContent")).includes('在文件夹中展示'));
  assert.ok((await sub('#prompt', "document.querySelector('#card-menu [data-action=delete]').textContent")).includes('删除'));
  await sub('#prompt', "document.querySelector('#card-menu [data-action=reveal]').click()");
  await until("document.querySelector('#card-menu').hidden", '#prompt');
  for (let n = 0; n < 40 && revealedPaths.length === 0; n++) await sleep(50);
  assert.equal(revealedPaths.length, 1);
  assert.ok(revealedPaths[0].startsWith(join(profile, 'library')));
  assert.ok(fs.existsSync(revealedPaths[0]));

  await sub('#prompt', `(() => {
    const card = document.querySelector('#grid .card');
    const r = card.getBoundingClientRect();
    card.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 20, clientY: r.top + 20 }));
  })()`);
  await until("!document.querySelector('#card-menu').hidden", '#prompt');
  await sub('#prompt', "document.querySelector('#card-menu [data-action=delete]').click()");
  await until("document.querySelector('#delete-dialog').open", '#prompt');
  assert.ok((await sub('#prompt', "document.querySelector('#delete-title').textContent")).includes('删除这张图片'));
  await sub('#prompt', "document.querySelector('#delete-confirm').click()");
  await until("document.querySelectorAll('#grid .card').length === 3", '#prompt');

  // Removing every remaining work switches the gallery back to its empty state.
  await sub('#prompt', "document.querySelector('#select').click()");
  await until("!document.querySelector('#select-bar').hidden", '#prompt');
  await sub('#prompt', "document.querySelector('#select-all').click()");
  await until("document.querySelectorAll('#grid .card.is-selected').length === 3", '#prompt');
  await sub('#prompt', "document.querySelector('#select-delete').click()");
  await until("document.querySelector('#delete-dialog').open", '#prompt');
  await sub('#prompt', "document.querySelector('#delete-confirm').click()");
  await until("document.querySelectorAll('#grid .card').length === 0", '#prompt');
  await until("!!document.querySelector('.media-center h2') && document.querySelector('.media-center h2').textContent.includes('我的图库')");

  // Ant Technology is configurable through the same card and shows the Ant
  // Group mark plus its English provider name in the studio picker.
  await run("$('.media-selector button:first-child').click()");
  await until("document.querySelector('#gen-model-chip')?.dataset.unconfigured === 'false'", '#generate');
  // The earlier viewer jump left the generation lightbox open behind the
  // gallery and settings views; close it before exercising the composer.
  await create("document.querySelector('#gen-lb-close')?.click(); void 0");
  await waitStudio("document.querySelector('#gen-lightbox').getAttribute('aria-hidden') === 'true'");
  await openImages();
  await run("$('.mp-builtin-grid .mp-card[data-provider=antdigital] .mp-edit-btn').click()");
  await until("!!$('.model-provider-modal') && !!$('#studio-key-input:not(:disabled)') && $('.mp-static-value')?.textContent.includes('蚂蚁科技')");
  assert.equal(await run("$('#studio-key-input').getAttribute('placeholder')"), '输入 ANT_MAAS_API_KEY');
  await run("setInput('#studio-key-input', 'safina-antdigital-key'); $('.image-key-editor button[type=submit]').click()");
  await until("!$('.model-provider-modal') && !!$('.mp-configured .mp-card[data-provider=antdigital] .mp-badge--enabled')");
  await closeSettings();
  await until("fetch('/api/providers').then(r => r.json()).then(d => d.providers.some(p => p.id === 'antdigital' && p.keyPresent))", '#generate');
  await click('#gen-model-chip summary');
  await waitStudio("document.querySelector('#gen-model-menu').clientHeight > 0 && document.querySelectorAll('#gen-model-menu .gen-model__logo').length === 3");
  assert.deepEqual(await create("[...document.querySelectorAll('#gen-model-menu .gen-model__logo')].map(img => img.getAttribute('src'))"),
    ['ark-logo.svg', 'openai-logo.svg', 'antdigital-logo.svg']);
  await waitStudio("[...document.querySelectorAll('#gen-model-menu .gen-model__logo')].find(img => img.getAttribute('src') === 'antdigital-logo.svg')?.naturalWidth > 0");
  const antGroup = "[...document.querySelectorAll('#gen-model-menu .gen-model__group')].find(group => group.querySelector('img')?.getAttribute('src') === 'antdigital-logo.svg')";
  assert.deepEqual(await create("[...document.querySelectorAll('#gen-model-menu .gen-model__group')].map(group => group.textContent.trim())"),
    ['火山方舟', 'OpenAI', '蚂蚁科技'], 'the picker keeps three provider groups');
  const antModels = [
    ['minimax-h3-image-highspeed', 'MiniMax H3 Image Highspeed'],
    ['minimax-h3-image', 'MiniMax H3 Image'],
    ['qwen-image-3.0-pro', 'Qwen-Image 3.0 Pro'],
    ['qwen-image-3.0', 'Qwen-Image 3.0'],
    ['ming-image-0.1-design-layer', 'Ming-Image 0.1 Design Layer'],
    ['qwen-image-2.0-pro', 'Qwen-Image 2.0 Pro'],
    ['ming-image-0.1-design', 'Ming-Image 0.1 Design'],
    ['qwen-image-2.0', 'Qwen-Image 2.0'],
    ['wan2.6-t2i', 'Wan 2.6 T2I'],
    ['wan2.7-image', 'Wan 2.7 Image'],
    ['qwen-image-max', 'Qwen-Image Max'],
    ['qwen-image-plus', 'Qwen-Image Plus'],
    ['z-image-turbo', 'Z-Image Turbo'],
  ];
  assert.deepEqual(await create("[...document.querySelectorAll('#gen-model-menu [data-gen-provider=antdigital]')].map(button => [button.dataset.genModel, button.textContent.trim()])"),
    antModels, 'the Ant Technology picker lists all 13 models in catalogue order');
  assert.equal(new Set(antModels.map(([id]) => id)).size, 13, 'no duplicate Ant Technology model ids');
  const menuBox = await create("(() => { const menu = document.querySelector('#gen-model-menu'); const box = menu.getBoundingClientRect(); return { top: box.top, bottom: box.bottom, height: box.height, scrollHeight: menu.scrollHeight, viewport: innerHeight }; })()");
  assert.ok(menuBox.top >= 0 && menuBox.bottom <= menuBox.viewport + 1, 'the 13-model picker stays inside the viewport: ' + JSON.stringify(menuBox));
  assert.ok(menuBox.scrollHeight > menuBox.height, 'the long picker scrolls');
  await snap('image-model-menu-antdigital');
  assert.ok((await create(antGroup + "?.textContent")).includes('蚂蚁科技'));
  await create("window.REAL_MEDIA_I18N.set('en')");
  await waitStudio(antGroup + "?.textContent.includes('Ant Technology')");
  assert.deepEqual(await create("[...document.querySelectorAll('#gen-model-menu .gen-model__group')].map(group => group.textContent.trim())"),
    ['Volcengine Ark', 'OpenAI', 'Ant Technology']);
  assert.ok(await create("[...document.querySelectorAll('#gen-model-menu [data-gen-provider=antdigital]')].every(button => button.getAttribute('aria-label')?.startsWith('Ant Technology · '))"));
  await create("window.REAL_MEDIA_I18N.set('zh')");
  await waitStudio(antGroup + "?.textContent.includes('蚂蚁科技')");

  // Reference capabilities follow the selected model. Text-to-image models
  // hide every reference entry point and refuse drops, pastes and quoted
  // images; the Ming design-layer model requires exactly one reference.
  const refPanel = `(() => {
    const bar = document.querySelector('#gen-ref-bar');
    const add = document.querySelector('#gen-ref-add');
    const count = document.querySelector('#gen-ref-count');
    const hint = document.querySelector('#gen-ref-hint');
    const input = document.querySelector('#gen-ref-input');
    const canvasRef = document.querySelector('#gen-actions [data-canvas-act=ref]');
    return {
      barVisible: !!bar && !bar.hidden && bar.offsetHeight > 0,
      addVisible: !!add && !add.hidden && add.offsetHeight > 0,
      addDisabled: !!add && add.disabled,
      countVisible: !!count && !count.hidden && count.offsetHeight > 0,
      count: count ? count.textContent.trim() : '',
      hintVisible: !!hint && !hint.hidden && hint.offsetHeight > 0,
      hint: hint && !hint.hidden ? hint.textContent.trim() : '',
      inputDisabled: !!input && input.disabled,
      items: document.querySelectorAll('#gen-ref-list .ref-item').length,
      canvasRefHidden: !!canvasRef && canvasRef.hidden,
    };
  })()`;
  const selectModel = async (id, label) => {
    if (!(await create("document.querySelector('#gen-model-chip').open"))) await click('#gen-model-chip summary');
    await waitStudio("document.querySelector('#gen-model-menu').clientHeight > 0");
    await create("document.querySelector('#gen-model-menu [data-gen-model=" + JSON.stringify(id) + "]').click()");
    await waitStudio("document.querySelector('#gen-model-current').textContent === " + JSON.stringify(label));
  };
  const countButtons = `[...document.querySelectorAll('#gen-count-seg [data-count-choice]')].map(btn => ({ n: Number(btn.dataset.countChoice), disabled: btn.disabled }))`;
  const allCounts = [1, 2, 3, 4, 5, 6].map(n => ({ n, disabled: false }));
  await create("document.querySelector('#gen-model-menu [data-gen-model=\"minimax-h3-image-highspeed\"]').click()");
  await waitStudio("document.querySelector('#gen-model-current').textContent === 'MiniMax H3 Image Highspeed'");
  assert.deepEqual(await create(countButtons), allCounts, 'text-to-image models keep the full 1–6 count range');
  await create("document.querySelector('#gen-count-seg [data-count-choice=\"5\"]').click()");
  assert.equal(await create("document.querySelector('#gen-count').value"), '5');
  let refs = await create(refPanel);
  assert.equal(refs.barVisible, false, 'a text-to-image model hides the reference bar');
  assert.equal(refs.addVisible, false);
  assert.equal(refs.countVisible, false);
  assert.equal(refs.hintVisible, false);
  assert.equal(refs.inputDisabled, true);
  assert.equal(refs.items, 0);
  assert.equal(refs.canvasRefHidden, true, 'a text-to-image model hides the canvas reference action');

  await create(`window.__safinaRefFile = () => {
    const canvas = document.createElement('canvas');
    canvas.width = 32; canvas.height = 32;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#4a90e2'; ctx.fillRect(0, 0, 32, 32);
    const binary = atob(canvas.toDataURL('image/png').split(',')[1]);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new File([bytes], 'reference.png', { type: 'image/png' });
  }; void 0`);
  await create(`(() => {
    const transfer = new DataTransfer();
    transfer.items.add(window.__safinaRefFile());
    const dock = document.querySelector('#gen-ref-dock');
    for (const type of ['dragover', 'drop']) {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'dataTransfer', { value: transfer });
      dock.dispatchEvent(event);
    }
    const paste = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(paste, 'clipboardData', { value: transfer });
    document.querySelector('#gen-prompt').dispatchEvent(paste);
    return true;
  })()`);
  await sleep(120);
  assert.equal(await create("document.querySelectorAll('#gen-ref-list .ref-item').length"), 0, 'drop and paste cannot add hidden references');
  assert.equal(await create("document.querySelector('#gen-ref-dock').classList.contains('is-dragover')"), false);
  assert.equal(await create("document.querySelector('#gen-lb-use-ref').hidden"), true, 'a text-to-image model hides the viewer reference action');
  await create("document.querySelector('#gen-lb-use-ref').click()");
  await create("document.querySelector('#gen-actions [data-canvas-act=ref]').click()");
  await sleep(120);
  assert.equal(await create("document.querySelectorAll('#gen-ref-list .ref-item').length"), 0, 'quoted references are ignored for text-to-image models');

  await selectModel('ming-image-0.1-design-layer', 'Ming-Image 0.1 Design Layer');
  refs = await create(refPanel);
  assert.equal(refs.barVisible, true, 'the Ming layer model keeps the reference entry');
  assert.equal(refs.addVisible, true);
  assert.equal(refs.addDisabled, false);
  assert.equal(refs.countVisible, true);
  assert.equal(refs.count, '0/1', 'the reference limit follows model.maxReferences');
  assert.equal(refs.hintVisible, true);
  assert.equal(refs.hint, '需要 1 张参考图');
  assert.equal(refs.inputDisabled, false);
  assert.equal(refs.items, 0);
  assert.equal(refs.canvasRefHidden, false);
  assert.deepEqual(await create(countButtons), [1, 2, 3, 4, 5, 6].map(n => ({ n, disabled: n > 1 })),
    'the layer model only allows a single prompt request');
  assert.equal(await create("document.querySelector('#gen-count').value"), '1', 'switching to the layer model clamps a larger count to 1');
  await snap('image-layer-ref');
  win.setContentSize(880, 580);
  await waitStudio("innerHeight < 580 && innerWidth < 880");
  await snap('image-layer-ref-narrow');
  await chooseTheme('dark', 1);
  await snap('image-layer-ref-dark');
  win.setContentSize(1270, 830);
  await waitStudio("innerHeight > 580 && innerWidth > 880");
  await setPrompt('把这张设计稿拆成可编辑图层');
  assert.equal(await create("document.querySelector('#gen-submit').disabled"), true, 'requiring a reference keeps submit locked until one is added');
  await create("document.querySelector('#gen-composer').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))");
  await waitStudio("!document.querySelector('#notice').hidden && document.querySelector('#notice').textContent.includes('需要 1 张参考图')");
  assert.equal(requests.length, 5);
  assert.equal(await create("document.querySelector('#gen-lb-use-ref').hidden"), false, 'the viewer reference action follows the selected model');

  await create(`(() => {
    const transfer = new DataTransfer();
    transfer.items.add(window.__safinaRefFile());
    const input = document.querySelector('#gen-ref-input');
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  await waitStudio("document.querySelectorAll('#gen-ref-list .ref-item').length === 1 && document.querySelector('#gen-ref-count').textContent.trim() === '1/1'");
  refs = await create(refPanel);
  assert.equal(refs.addDisabled, true, 'the reference limit disables the upload button');
  assert.equal(refs.count, '1/1');
  assert.equal(refs.items, 1);
  assert.equal(await create("document.querySelector('#gen-submit').disabled"), false, 'one reference unlocks submit');
  await create(`(() => {
    const transfer = new DataTransfer();
    transfer.items.add(window.__safinaRefFile());
    transfer.items.add(window.__safinaRefFile());
    const event = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'dataTransfer', { value: transfer });
    document.querySelector('#gen-ref-dock').dispatchEvent(event);
    return true;
  })()`);
  await waitStudio("!document.querySelector('#notice').hidden && document.querySelector('#notice').textContent.includes('最多支持 1 张参考图')");
  assert.equal(await create("document.querySelectorAll('#gen-ref-list .ref-item').length"), 1, 'a second reference is rejected');

  await selectModel('qwen-image-3.0-pro', 'Qwen-Image 3.0 Pro');
  refs = await create(refPanel);
  assert.equal(refs.barVisible, false);
  assert.equal(refs.items, 0, 'switching to a text-to-image model clears hidden references');
  assert.equal(refs.inputDisabled, true);
  assert.equal(refs.canvasRefHidden, true);
  assert.equal(await create("document.querySelector('#gen-submit').disabled"), false, 'the text-to-image model submits without references');
  assert.deepEqual(await create(countButtons), allCounts, 'other Ant Technology models still offer 1–6');
  await create("document.querySelector('#gen-count-seg [data-count-choice=\"4\"]').click()");
  assert.equal(await create("document.querySelector('#gen-count').value"), '4');
  await selectModel('ming-image-0.1-design', 'Ming-Image 0.1 Design');
  assert.deepEqual(await create("[...document.querySelectorAll('#gen-ratio [data-ratio]')].map(btn => btn.dataset.ratio)"),
    ['1:1'], 'Ming-Image 0.1 Design exposes only its single size');
  assert.deepEqual(await create("[...document.querySelectorAll('#gen-tier [data-tier]')].filter(btn => !btn.hidden && !btn.disabled).map(btn => btn.dataset.tier)"),
    ['1.5K']);
  await selectModel('ming-image-0.1-design-layer', 'Ming-Image 0.1 Design Layer');
  refs = await create(refPanel);
  assert.equal(refs.count, '0/1');
  assert.equal(refs.items, 0);
  assert.equal(refs.hint, '需要 1 张参考图');
  assert.equal(refs.addDisabled, false);
  assert.equal(await create("document.querySelector('#gen-submit').disabled"), true);
  assert.equal(await create("document.querySelector('#gen-count').value"), '1', 'returning to the layer model clamps the count again');
  assert.deepEqual(await create(countButtons), [1, 2, 3, 4, 5, 6].map(n => ({ n, disabled: n > 1 })));

  // A single layer request returns several layer images. The UI keeps every
  // image from the job and lets the batch strip switch between the layers.
  await create(`(() => {
    const transfer = new DataTransfer();
    transfer.items.add(window.__safinaRefFile());
    const input = document.querySelector('#gen-ref-input');
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  await waitStudio("document.querySelectorAll('#gen-ref-list .ref-item').length === 1 && document.querySelector('#gen-ref-count').textContent.trim() === '1/1'");
  assert.equal(await create("document.querySelector('#gen-submit').disabled"), false);
  await create("document.querySelector('#gen-submit').click()");
  await waitStudio("document.querySelectorAll('#gen-batch .batch-thumb').length === 2 && document.querySelectorAll('#gen-sheet [data-cell-key]').length === 1 && document.querySelector('#gen-sheet img.gen-cell__img')?.naturalWidth === 627");
  assert.equal(layerRequests.length, 1, 'the layer model sends one request capped at count 1');
  assert.equal(layerRequests[0].model, 'ming-image-0.1-design-layer');
  assert.equal(layerRequests[0].prompt, '把这张设计稿拆成可编辑图层');
  assert.equal(layerRequests[0].images, 1, 'the layer request carries exactly one reference image');
  assert.equal(layerRequests[0].bodyImage, true);
  assert.match(layerRequests[0].size, /^\d+x\d+$/);
  await create("document.querySelectorAll('#gen-batch .batch-thumb')[1].click()");
  await waitStudio("document.querySelector('#gen-sheet img.gen-cell__img')?.naturalWidth === 351");
  assert.match(await create("document.querySelector('#gen-bar-size').textContent"), /351 × 624/);
  assert.deepEqual(errors, []);
  console.log('Image creation passed: canvas, motion, cancellation, batch isolation, portrait scaling, protocol isolation, auto-gallery, history and multi-select deletion.');
  app.exit(0);
}
app.whenReady().then(verify).catch((error) => { console.error(error); app.exit(1); });
