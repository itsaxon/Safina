// Exercise the real settings renderer with the chat fixture in an isolated Electron partition.
const { app, BrowserWindow, ipcMain } = require('electron');
const assert = require('node:assert/strict');
const http = require('node:http');
const { mkdirSync, writeFileSync, mkdtempSync, readFileSync, existsSync } = require('node:fs');
const { join, resolve } = require('node:path');

const output = resolve('.test-build', 'ui');
const renderer = resolve(process.env.SAFINA_TEST_RENDERER || 'dist/renderer', 'index.html');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(output, { recursive: true });
app.disableHardwareAcceleration();
const profile = mkdtempSync(join(output, 'preferences-'));
app.setPath('userData', profile);
const root = resolve(process.env.SAFINA_TEST_MAIN || 'dist/main');
const { registerTextCredentials, piEnvironment } = require(join(root, 'text-credentials.js'));
const { registerMediaScheme, registerMedia } = require(join(root, 'media.js'));
registerMediaScheme();

// Keep provider keys from the real Windows user environment out of this
// temporary credential-vault test and its piEnvironment assertions.
for (const key of [
  'OPENAI_API_KEY', 'ARK_API_KEY', 'DEEPSEEK_API_KEY', 'ANTHROPIC_API_KEY',
  'QWEN_TOKEN_PLAN_INDIVIDUAL_CN_API_KEY', 'DASHSCOPE_API_KEY', 'BAILIAN_TOKEN_PLAN_API_KEY',
  'ANT_MAAS_API_KEY',
]) process.env[key] = '';

async function verify() {
  let resets = 0;
  const agent = join(profile, 'agent');
  process.env.PI_CODING_AGENT_DIR = agent;
  process.env.PI_CODING_AGENT_SESSION_DIR = join(agent, 'sessions');
  const store = require(join(root, 'session-store.js'));
  assert.equal(store.resolveAgentDir(), agent);
  await store.updatePiConfigFile({ defaultProvider: 'openai', defaultModel: 'alpha', defaultThinkingLevel: 'high' });
  ipcMain.handle('pref:config', () => store.readPiConfigSnapshot());
  ipcMain.handle('pref:update', (_, patch) => store.updatePiConfigFile(patch));
  const folder = join(profile, 'keys');
  const providerCatalog = [
    { id: 'openai', name: 'OpenAI', envVars: ['OPENAI_API_KEY'], oauth: true, modelCount: 3 },
    { id: 'deepseek', name: 'DeepSeek', envVars: ['DEEPSEEK_API_KEY'], oauth: false, modelCount: 2 },
    { id: 'anthropic', name: 'Anthropic', envVars: ['ANTHROPIC_API_KEY'], oauth: true, modelCount: 2 },
    { id: 'qwen-token-plan-individual-cn', name: 'Qwen Token Plan Individual CN', envVars: ['QWEN_TOKEN_PLAN_INDIVIDUAL_CN_API_KEY'], oauth: false, modelCount: 1 },
    { id: 'amazon-bedrock', name: 'Amazon Bedrock', envVars: [], oauth: false, modelCount: 4 },
  ];
  const tokenPlanModels = [
    ['deepseek-v4-flash-0731', 'DeepSeek V4 Flash 0731'],
    ['deepseek-v4-pro', 'DeepSeek V4 Pro'],
    ['deepseek-v4-pro-0813', 'DeepSeek V4 Pro 0813'],
    ['deepseek-v4.1-flash', 'DeepSeek V4.1 Flash'],
    ['deepseek-v4.1-flash-1214', 'DeepSeek V4.1 Flash 1214'],
    ['deepseek-v4.1-flash-1017', 'DeepSeek V4.1 Flash 1017'],
    ['glm-5.2', 'GLM 5.2'], ['glm-5.3', 'GLM 5.3'], ['glm-5.4', 'GLM 5.4'],
    ['qwen3.6-flash', 'Qwen3.6 Flash'], ['qwen3.7-max', 'Qwen3.7 Max'], ['qwen3.7-plus', 'Qwen3.7 Plus'],
    ['qwen3.8-flash', 'Qwen3.8 Flash'], ['qwen3.8-max', 'Qwen3.8 Max'], ['qwen4-max', 'Qwen4 Max'],
  ].map(([id, name]) => ({ provider: 'qwen-token-plan-individual-cn', id, name, contextWindow: 1000000, thinkingLevels: ['low', 'high', 'max'] }));
  const sortedTokenPlanModels = [
    'deepseek-v4.1-flash-1214', 'deepseek-v4.1-flash-1017', 'deepseek-v4.1-flash',
    'deepseek-v4-pro', 'deepseek-v4-pro-0813', 'deepseek-v4-flash-0731',
    'glm-5.4', 'glm-5.3', 'glm-5.2',
    'qwen4-max', 'qwen3.8-max', 'qwen3.8-flash', 'qwen3.7-max', 'qwen3.7-plus', 'qwen3.6-flash',
  ];
  const tokenPlanLabel = new Map(tokenPlanModels.map((model) => [model.id, model.name]));
  await registerTextCredentials(folder, async () => { resets++; }, { catalog: providerCatalog });
  registerMedia(resolve('resources/real-media'), join(profile, 'images'));
  const window = new BrowserWindow({
    show: false, width: 1320, height: 860, useContentSize: true, frame: false,
    webPreferences: {
      partition: 'preferences', preload: join(__dirname, 'ui-preload.cjs'),
      additionalArguments: ['--dark-test', '--settings-fixture'], offscreen: true, backgroundThrottling: false,
    },
  });
  const page = window.webContents;
  const modelFetches = [];
  const modelServer = http.createServer((request, response) => {
    if (request.method === 'GET' && request.url === '/v1/models' && request.headers.authorization === 'Bearer custom-secret') {
      modelFetches.push(request.headers.authorization);
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ data: [
        { id: 'remote-alpha', name: 'Remote Alpha', context_length: 64000, top_provider: { max_completion_tokens: 4096 },
          supported_parameters: ['reasoning'], architecture: { input_modalities: ['text', 'image'] } },
        { id: 'remote-beta' },
      ] }));
    } else {
      response.writeHead(401, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ error: 'unauthorized' }));
    }
  });
  await new Promise((resolve) => modelServer.listen(0, '127.0.0.1', resolve));
  const modelBaseUrl = 'http://127.0.0.1:' + modelServer.address().port + '/v1';
  const errors = [];
  page.on('console-message', (event) => { if (event.level === 'error') errors.push(event.message); });
  const run = (source) => page.executeJavaScript(source);
  const until = async (condition) => {
    for (let i = 0; i < 120; i++) {
      if (await run('Boolean(' + condition + ')')) return;
      await wait(30);
    }
    throw Error(condition + '\n' + await run(`JSON.stringify({
      theme: document.documentElement.dataset.theme,
      appearance: localStorage.getItem('safina:appearance'),
      focus: document.activeElement.tagName,
      hex: $('.st-hex input[type=text]')?.value,
      width: innerWidth, height: innerHeight,
    })`) + '\n' + await run('document.body.innerText') + '\n' + errors.join('\n'));
  };
  const snap = async (name) => {
    await wait(240);
    page.invalidate();
    await wait(100);
    writeFileSync(join(output, name + '.png'), (await page.capturePage()).toPNG());
  };
  const load = async () => {
    await window.loadFile(renderer);
    await run(`
      window.$ = (selector) => document.querySelector(selector);
      window.all = (selector) => [...document.querySelectorAll(selector)];
      window.press = (key) => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {
        key, bubbles: true, cancelable: true,
      }));
      window.setInput = (selector, value) => {
        const input = $(selector);
        input.focus();
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value').set.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      };
      window.variable = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
      window.colored = (selector, key) => getComputedStyle($(selector))[key];
      void 0;
    `);
    // Projects start collapsed, so only the standalone chats are in the DOM.
    await until("all('.thread').length >= 3 && !!$('.home .send-btn')");
  };
  const settings = async () => {
    await run("$('.side-foot-settings').click()");
    await until("!!$('.modal-settings') && $('.main').inert && $('.side-wrap').inert");
    await run("$('#st-tab-general').click()");
    await until("!!$('.st-preset-trigger')");
  };
  const headingGap = async () => run(`(() => {
    const pane = $('.st-pane'); const title = pane?.querySelector('.st-title');
    const next = pane?.querySelector('.mp-section-head .st-group-title') ?? pane?.querySelector('.st-row-title');
    if (!title || !next) return null;
    return next.getBoundingClientRect().top - title.getBoundingClientRect().bottom;
  })()`);
  const checkLayout = async () => {
    const dimensions = await run(`(() => {
      const pane = $('.modal-settings').getBoundingClientRect();
      return { pane: [pane.x, pane.y, pane.width, pane.height], target: [0,0,innerWidth,innerHeight],
        overflow: ['.st-scroll', '.st-nav-list'].map((selector) => $(selector).scrollWidth - $(selector).clientWidth),
        back: $('.st-close').getBoundingClientRect().left };
    })()`);
    // At fractional Windows scaling, innerHeight is rounded and DOMRects use CSS subpixels.
    assert.deepEqual(dimensions.pane.map(Math.round), dimensions.target);
    assert.deepEqual(dimensions.overflow, [0, 0]);
    assert.ok(dimensions.back >= 0);
  };

  try {
    await load();
    // Disabled buttons use the same reduced-opacity treatment on home and chat.
    assert.equal(await run("$('.home .send-btn').disabled"), true);
    assert.equal(await run("getComputedStyle($('.home .send-btn')).opacity"), '0.28');
    await run("setInput('.home textarea', '主题预览')");
    await until("!$('.home .send-btn').disabled && getComputedStyle($('.home .send-btn')).opacity === '1'");
    await wait(150);
    const original = await run("colored('.home .send-btn', 'backgroundColor')");
    await settings();
    await checkLayout();
    assert.ok(Math.abs((await headingGap()) - 26) < 0.05,
      'the General heading-to-section gap matches the text model heading gap');
    assert.equal(await run("document.documentElement.dataset.uiFont"), 'system', 'the default interface font is system');
    const headerAlignment = await run(`(() => {
      const app = $('.app');
      const centerY = (selector) => {
        const rect = $(selector).getBoundingClientRect();
        return Math.round(rect.top + rect.height / 2);
      };
      const read = () => ({
        back: centerY('.st-close'),
        toolbar: centerY('.side-rail-toggle'),
        rowHeight: Math.round($('.st-nav-top').getBoundingClientRect().height),
      });
      const win = read();
      app.classList.add('platform-mac');
      const mac = read();
      app.classList.add('is-fullscreen');
      const fullscreen = read();
      app.classList.remove('platform-mac', 'is-fullscreen');
      return { win, mac, fullscreen };
    })()`);
    assert.equal(headerAlignment.mac.back, headerAlignment.mac.toolbar,
      'The macOS settings Back button shares the traffic-light toolbar center line: '
        + JSON.stringify(headerAlignment));
    assert.deepEqual(headerAlignment.mac, { back: 23, toolbar: 23, rowHeight: 44 });
    assert.deepEqual(headerAlignment.win, { back: 32, toolbar: 23, rowHeight: 54 },
      'Windows keeps its original settings header geometry');
    assert.deepEqual(headerAlignment.fullscreen, { back: 32, toolbar: 23, rowHeight: 54 });
    const settingsSearch = await run(`(() => {
      const box = $('.st-search');
      const input = box.querySelector('input');
      return {
        radius: getComputedStyle(box).borderRadius,
        placeholder: input.getAttribute('placeholder'),
        hints: box.querySelectorAll('kbd').length,
        icons: box.querySelectorAll('svg').length,
        tabs: all('.st-nav-item').map(item => item.id),
      };
    })()`);
    assert.equal(settingsSearch.radius, '10px', 'Settings search shares the 10px input radius');
    assert.equal(settingsSearch.placeholder, '搜索设置');
    assert.equal(settingsSearch.hints, 0, 'The search box no longer shows a shortcut hint');
    assert.equal(settingsSearch.icons, 0, 'The search box keeps text input only');
    assert.deepEqual(settingsSearch.tabs, [
      'st-tab-general', 'st-tab-models', 'st-tab-images', 'st-tab-videos',
    ]);
    assert.equal(await run("all('.st-nav-heading').length"), 0, 'settings navigation is flat without group headings');
    assert.equal(await run("['shortcuts', 'instructions', 'packages', 'workspaces', 'runtime'].every(id => !$('#st-tab-' + id))"), true);
    // Opening Settings from the sidebar preserves the last active tab.
    await run("$('.st-close').click()");
    await until("!$('.modal-settings') && !$('.main').inert && !$('.side-wrap').inert");
    await run("$('.side-foot-settings').click()");
    await until("!!$('.modal-settings')");
    await wait(200);
    assert.equal(await run("$('.st-nav-item.active')?.id"), 'st-tab-general');
    await run("$('#st-tab-general').click()");
    await until("!!$('[name=runningSubmit]')");
    assert.deepEqual(await run("all('.st-pane [data-setting]').map(el => el.dataset.setting)"), ['mode', 'preset', 'language', 'running'],
      'General holds appearance basics and the reply-time send behavior');
    assert.equal(await run("all('.st-pane .st-group-title').length"), 0);
    assert.equal(await run("getComputedStyle($('.st-general-card')).borderTopWidth"), '0px',
      'the stray divider above the only General row is gone');
    assert.equal(await run("!!$('[name=editor]') || !!$('[data-setting=prewarm]') || !!$('[data-setting=notify]') || !!$('[data-setting=send]')"), false);
    assert.equal(await run("!!$('.st-window select, .st-window datalist')"), false);
    assert.equal(await run("$('[name=runningSubmit]').value"), 'follow-up');
    await snap('settings-general');
    await run("$('[name=runningSubmit]').focus(); press('ArrowDown')");
    await until("all('.ui-select-pop [role=option]').length === 2");
    assert.deepEqual(await run("all('.ui-select-pop [role=option]').map(option => option.textContent.trim())"), ['排队', '直接发送']);
    await run("press('End')");
    await until("$('.ui-select-option[data-active=true]')?.dataset.value === 'steer'");
    await run("press('Enter')");
    await until("!$('.ui-select-pop') && $('[name=runningSubmit]').value === 'steer'");
    await until("JSON.parse(localStorage.getItem('safina:prefs-v2')).runningSubmit === 'steer'");

    assert.equal(await run("!!$('.st-instructions-area') || !!$('#st-tab-instructions')"), false);
    await run("$('#st-tab-models').click()");
    await until("$('[name=defaultThinking]')?.value === 'high'");
    await until("!!$('.mp-configured .mp-card[data-provider=openai] .mp-badge--default')");
    assert.ok(Math.abs((await headingGap()) - 26) < 0.05, 'text model heading gap is 26px');
    const reads = await run("fixture.state().modelReads");
    await run("$('[name=defaultModel]').click()");
    await until("all('.mp-provider').length === 2 && fixture.state().modelReads > " + reads);
    await run("$('.mp-provider[data-provider=qwen]').click()");
    await until("$('.mp-option')?.dataset.value === 'qwen/beta'");
    await snap('settings-models');
    await run("$('.mp-option').click()");
    await until("$('[name=defaultModel]').value === 'qwen/beta' && !$('[name=defaultThinking]').disabled");
    assert.equal(await run("pi.readPiConfig().then(config => config.defaultThinkingLevel)"), 'low');
    await run("$('[name=defaultThinking]').click()");
    await until("!!$('.ui-select-option[data-value=low]')");
    assert.equal(await run("all('.ui-select-option').some(option => option.dataset.value === '')"), false,
      'the settings dropdown has no generic Default effort option');
    assert.equal(await run("!!$('.ui-select-option[data-value=high]')"), false);
    await run("$('.ui-select-option[data-value=low]').click()");
    await until("$('[name=defaultThinking]').value === 'low'");
    // Use the real encrypted IPC in a temporary profile, with no pi process or external API.
    await until("!!$('.mp-configured .mp-card[data-provider=openai]') && !!$('.mp-add-btn')");
    const listed = await run(`(() => ({
      configured: all('.mp-configured .mp-card').map(card => card.dataset.provider),
      configuredHeading: $('.mp-pane .mp-section-head .st-group-title')?.textContent,
      addLabel: $('.mp-add-btn')?.textContent.trim(),
      hasSearch: !!$('.mp-pane .mp-search'),
      hasLead: !!$('.mp-pane .mp-lead'),
      hasRefresh: !!$('.st-refresh'),
      hasBuiltinGrid: !!$('.mp-pane .mp-builtin-grid') || !!$('.mp-pane .mp-section-head--builtin'),
      hasOldRows: ['retry', 'steer', 'follow'].some(id => !!$('[data-setting=' + id + ']')),
      groupTitles: all('.st-pane .st-group-title').map(el => el.textContent),
    }))()`);
    assert.ok(listed.configured.includes('openai'), JSON.stringify(listed));
    assert.equal(listed.configuredHeading, `已配置 (${listed.configured.length})`);
    assert.equal(listed.addLabel, '添加供应商');
    assert.equal(listed.hasSearch, false, 'text model settings have no provider search');
    assert.equal(listed.hasLead, false);
    assert.equal(listed.hasRefresh, false);
    assert.equal(listed.hasBuiltinGrid, false);
    assert.equal(listed.hasOldRows, false);
    assert.equal(listed.groupTitles.includes('上下文'), false, 'the auto-compaction group is gone');
    assert.equal(listed.groupTitles.includes('上下文与可靠性'), false);
    assert.equal(listed.groupTitles.includes('新对话'), false, 'the New chats heading is gone');
    assert.equal(await run("!!$('.mp-pane .mp-search')"), false, 'text model settings have no provider search');
    await run("$('.st-scroll').scrollTop=0");
    await snap('settings-text');
    const readCount = await run("fixture.state().modelReads");
    const previous = process.env.DEEPSEEK_API_KEY;
    const token = 'offline-safina-test-key';
    await run("$('.mp-add-btn').click()");
    await until("!!$('.model-provider-modal') && !!$('.mp-tab[data-tab=builtin]')");
    assert.equal(/\\bpi\\b/i.test(await run("$('.model-provider-modal').innerText")), false, 'the add provider dialog has no pi copy');
    assert.equal(await run("!!$('.model-provider-modal .mp-desc')"), false, 'the add provider dialog has no explanatory paragraphs');
    await run("$('.mp-tab[data-tab=builtin]').click()");
    await until("!!$('[name=textProvider]')");
    await run("$('[name=textProvider]').click()");
    await until("!!$('.ui-select-option[data-value=deepseek]')");
    const providerOptions = await run(`all('.ui-select-option').map(option => ({
      label: option.querySelector('.ui-select-label')?.textContent.trim() ?? '',
      logo: !!option.querySelector('.mp-brand-logo'),
      detail: !!option.querySelector('.ui-select-detail'),
      title: option.getAttribute('title') ?? '',
    }))`);
    assert.equal(providerOptions.length, 5);
    assert.ok(providerOptions.every(option => option.logo && option.label && !option.detail && option.title === option.label),
      'every built-in provider option shows a logo and no environment variable name');
    assert.equal((await run("$('.ui-select-pop').innerText")).includes('_API_KEY'), false);
    await snap('settings-provider-options');
    await run("$('.ui-select-option[data-value=deepseek]').click()");
    await until("!$('.ui-select-pop') && $('[name=textProvider]').value === 'deepseek' && !!$('#text-key-input:not(:disabled)')");
    assert.equal(await run("!!$('[name=textProvider] .mp-brand-logo')"), true, 'the selected provider keeps its logo');
    assert.equal((await run("$('[name=textProvider]').innerText")).includes('_API_KEY'), false);
    assert.equal((await run("$('#text-key-input').placeholder")).includes('_API_KEY'), false);
    assert.ok((await run("$('#text-key-input').closest('.mp-field').querySelector('.mp-hint').textContent")).includes('留空则使用环境变量 DEEPSEEK_API_KEY。'),
      'the API key hint names the environment variable to use when left empty');
    assert.equal((await run("$('.model-provider-modal').innerText")).includes('个内置模型'), false, 'the model count is gone from the add provider dialog');
    assert.equal(await run("all('.model-provider-modal .mp-label').some(el => el.textContent.trim() === '模型')"), false,
      'the model heading is gone from the add provider dialog');
    await snap('settings-provider-dialog');
    await run("setInput('#text-key-input','   '); $('.mp-save-btn').click()");
    await until("$('.st-toast')?.getAttribute('role') === 'alert'");
    assert.equal(resets, 0);
    await run("setInput('#text-key-input','offline-safina-test-key'); $('.mp-save-btn').click()");
    await until("!$('.model-provider-modal') && fixture.state().modelReads > " + readCount);
    await until("!!$('.mp-configured .mp-card[data-provider=deepseek] .mp-badge--enabled')?.textContent.includes('已启用')");
    assert.equal(resets, 1);
    assert.equal(await run("pi.textKeys().then(data => data.providers.deepseek)"), 'stored');
    assert.equal(readFileSync(join(folder, 'deepseek.enc')).includes(token), false);
    assert.equal(await run("pi.textKeys().then(data=>JSON.stringify(data).includes('offline-safina-test-key'))"), false);
    assert.equal(process.env.DEEPSEEK_API_KEY === previous, true);
    assert.equal(piEnvironment({}).DEEPSEEK_API_KEY, token);
    await run("$('.mp-configured .mp-card[data-provider=deepseek] .mp-edit-btn').click()");
    await until("!!$('.model-provider-modal') && !!$('.text-key-editor [name=remove]')");
    assert.equal(await run("!!$('.text-key-editor [name=syncTokenPlanModels]')"), false, 'only Token Plan providers get a refresh button');
    await run("$('.text-key-editor [name=remove]').click()");
    await until("!!$('.text-key-editor [name=confirm-remove]')");
    await run("$('.text-key-editor [name=confirm-remove]').focus(); press('Escape')");
    await until("!!$('#text-key-input') && !$('.text-key-editor [name=confirm-remove]')");
    assert.equal(resets, 1);
    await run("$('.text-key-editor [name=remove]').click()");
    await until("!!$('.text-key-editor [name=confirm-remove]')");
    const readCount2 = await run("fixture.state().modelReads");
    await run("$('.text-key-editor [name=confirm-remove]').click()");
    await until("!$('.model-provider-modal') && fixture.state().modelReads > " + readCount2);
    await until("!$('.mp-configured .mp-card[data-provider=deepseek]')");
    assert.equal(resets, 2);
    assert.equal(existsSync(join(folder, 'deepseek.enc')), false);
    assert.equal(piEnvironment({}).DEEPSEEK_API_KEY, undefined);

    // Qwen Token Plan sync lives inside the configured provider's dialog, not
    // as a global refresh button beside the text-model search.
    await run("$('.mp-add-btn').click()");
    await until("!!$('.model-provider-modal') && !!$('.mp-tab[data-tab=builtin]')");
    await run("$('.mp-tab[data-tab=builtin]').click()");
    await until("!!$('[name=textProvider]')");
    const dialogBox = await run("(() => { const box = $('.model-provider-modal').getBoundingClientRect(); return [box.left, box.width]; })()");
    assert.ok(Math.abs(dialogBox[1] - 600) < 0.5, 'the add-provider dialog matches the compact 600px provider dialog');
    await run("$('[name=textProvider]').click()");
    await until("!!$('.ui-select-option[data-value=qwen-token-plan-individual-cn]')");
    await run("$('.ui-select-option[data-value=qwen-token-plan-individual-cn]').click()");
    await until("!$('.ui-select-pop') && $('[name=textProvider]').value === 'qwen-token-plan-individual-cn' && !!$('#text-key-input:not(:disabled)')");
    assert.deepEqual(await run("(() => { const box = $('.model-provider-modal').getBoundingClientRect(); return [box.left, box.width]; })()"), dialogBox,
      'choosing a provider must not resize or shift the add-provider dialog');
    assert.equal(await run("!!$('[name=syncTokenPlanModels]')"), false, 'sync is hidden before the token plan key is configured');
    assert.equal(await run("!!$('.mp-token-manager')"), false, 'the model manager is hidden until the token plan key is configured');
    assert.equal(await run("!!$('.mp-token-fields')"), false, 'the add dialog uses the compact single-column provider form');
    assert.equal(await run("!!$('.mp-field-stack')"), true);
    assert.ok(await run("$('.mp-field-stack > .mp-field').getBoundingClientRect().width - $('[name=textProvider]').getBoundingClientRect().width") < 1,
      'the empty action gutter is removed before a key is configured');
    await snap('settings-token-plan-add');
    const currentSettingsModels = await run("pi.listGlobalModels().then(result => result.models)");
    await run("fixture.setSettingsModels(" + JSON.stringify([...currentSettingsModels, ...tokenPlanModels]) + ")");
    await run("setInput('#text-key-input','qwen-token-plan-test-key'); $('.mp-save-btn').click()");
    await until("!$('.model-provider-modal') && !!$('.mp-configured .mp-card[data-provider=qwen-token-plan-individual-cn] .mp-badge--enabled')");
    assert.equal(await run("$('[name=defaultModel]').value"), 'qwen/beta',
      'adding another provider keeps the existing default');
    assert.equal(await run("$('[name=defaultThinking]').value"), 'low');
    await run("$('[name=defaultModel]').click()");
    await until("!!$('.mp-provider[data-provider=qwen-token-plan-individual-cn]')");
    await run("$('.mp-provider[data-provider=qwen-token-plan-individual-cn]').click()");
    await until("$('.mp-option')?.dataset.value === 'qwen-token-plan-individual-cn/deepseek-v4.1-flash-1214'");
    await run("$('.mp-option').click()");
    await until("$('[name=defaultModel]').value === 'qwen-token-plan-individual-cn/deepseek-v4.1-flash-1214' && !!$('.mp-configured .mp-card[data-provider=qwen-token-plan-individual-cn] .mp-badge--default')");
    await run("$('.mp-configured .mp-card[data-provider=qwen-token-plan-individual-cn] .mp-edit-btn').click()");
    await until("!!$('.model-provider-modal') && !!$('[name=syncTokenPlanModels]')");
    await until("$('.mp-token-manager') && all('.mp-token-chip').length === 15");
    assert.deepEqual(await run("all('.mp-token-group--front .mp-token-chip-name').map(el => el.textContent)"), sortedTokenPlanModels.map((id) => tokenPlanLabel.get(id)));
    assert.equal(await run("$('.mp-token-group--front .mp-token-count').textContent"), '15');
    assert.equal(await run("$('.mp-token-group--back .mp-token-count').textContent"), '0');
    assert.equal(await run("all('.mp-token-manager [role=tablist], .mp-token-manager [data-filter]').length"), 0, 'the category filters are gone');
    assert.equal(await run("!$('.mp-token-manager').innerText.includes('仅留旗舰') && $('[name=tokenOnlyLatest]').textContent.includes('仅留最新')"), true);
    await run("setInput('[name=tokenModelSearch]', 'qwen3')");
    await until("all('.mp-token-group--front .mp-token-chip').length === 5 && all('.mp-token-group--back .mp-token-chip').length === 0");
    await run("setInput('[name=tokenModelSearch]', '')");
    await until("all('.mp-token-group--front .mp-token-chip').length === 15");
    await run(`$('.mp-token-group--front .mp-token-chip[data-token-model="deepseek-v4.1-flash-1214"]').click()`);
    await until("all('.mp-token-group--front .mp-token-chip').length === 14 && all('.mp-token-group--back .mp-token-chip').length === 1");
    await until("JSON.parse(localStorage.getItem('safina:prefs-v2')).hiddenModels.includes('qwen-token-plan-individual-cn/deepseek-v4.1-flash-1214')");
    await until("$('[name=defaultModel]').value === 'qwen-token-plan-individual-cn/deepseek-v4.1-flash-1017' && $('[name=defaultThinking]').value === 'high'");
    await snap('settings-token-plan-hidden');
    await run("$('[name=defaultModel]').click()");
    await until("!!$('.mp-popover')");
    assert.equal(await run("all('.mp-option').some(option => option.dataset.value === 'qwen-token-plan-individual-cn/deepseek-v4.1-flash-1214')"), false,
      'hidden models are not offered in the default model picker');
    await run("$('[name=defaultModel]').click()");
    await until("!$('.mp-popover')");
    await run("$('.home .mp-trigger').click()");
    await until("!!$('.mp-popover')");
    assert.equal(await run("all('.mp-option').some(option => option.dataset.value === 'qwen-token-plan-individual-cn/deepseek-v4.1-flash-1214')"), false,
      'hidden models disappear from the chat model picker');
    await run("$('.home .mp-trigger').click()");
    await until("!$('.mp-popover')");
    await run("$('.mp-token-group--back .mp-token-chip').click()");
    await until("all('.mp-token-group--front .mp-token-chip').length === 15 && all('.mp-token-group--back .mp-token-chip').length === 0");
    await run(`$('.mp-token-group--front .mp-token-chip[data-token-model="deepseek-v4.1-flash-1214"]').click()`);
    await until("all('.mp-token-group--back .mp-token-chip').length === 1");
    await run("$('[name=tokenShowAll]').click()");
    await until("all('.mp-token-group--front .mp-token-chip').length === 15 && all('.mp-token-group--back .mp-token-chip').length === 0");
    assert.equal(await run("$('[name=tokenOnlyLatest]').getAttribute('aria-pressed')"), 'false');
    const quietButtonColor = await run("getComputedStyle($('[name=tokenOnlyLatest]')).backgroundColor");
    await run("$('[name=tokenOnlyLatest]').click()");
    await until("all('.mp-token-group--front .mp-token-chip').length === 3 && all('.mp-token-group--back .mp-token-chip').length === 12");
    assert.deepEqual(await run("all('.mp-token-group--front .mp-token-chip-name').map(el => el.textContent)"), ['DeepSeek V4.1 Flash 1214', 'GLM 5.4', 'Qwen4 Max']);
    assert.equal(await run("$('[name=tokenOnlyLatest]').getAttribute('aria-pressed')"), 'true');
    assert.notEqual(await run("getComputedStyle($('[name=tokenOnlyLatest]')).backgroundColor"), quietButtonColor,
      'Only latest shows a pressed style after it is clicked');
    await until("$('[name=defaultModel]').value === 'qwen-token-plan-individual-cn/deepseek-v4.1-flash-1214' && $('[name=defaultThinking]').value === 'high'");
    await run("$('[name=tokenShowAll]').click()");
    await until("all('.mp-token-group--front .mp-token-chip').length === 15");
    assert.equal(await run("$('[name=tokenOnlyLatest]').getAttribute('aria-pressed')"), 'false');
    assert.equal(await run("$('.text-key-editor').innerText.includes('密钥已保存在系统加密存储中')"), false,
      'the stored-key helper sentence is gone');
    assert.equal(await run("!$('.text-key-editor .mp-foot-note') && !$('.text-key-editor').innerText.includes('已在本机保存')"), true,
      'the Saved locally footer note is gone');
    assert.equal(await run("!!$('.text-key-editor .mp-provider-row [name=syncTokenPlanModels]')"), true,
      'the Token Plan refresh button sits in the provider field row');
    const fieldWidths = await run("['.text-key-editor .mp-static-value', '#text-key-input'].map(selector => $(selector).getBoundingClientRect().width)");
    assert.ok(Math.abs(fieldWidths[0] - fieldWidths[1]) < 0.5, 'provider and API-key boxes are equally wide: ' + fieldWidths);
    const fieldButtons = await run(`['.text-key-editor .mp-provider-row [name=syncTokenPlanModels]', '.text-key-editor .mp-key-row [name=remove]'].map(selector => {
      const el = $(selector); const s = getComputedStyle(el); const r = el.getBoundingClientRect();
      return { width: r.width, height: r.height, radius: s.borderRadius, fontSize: s.fontSize, fontWeight: s.fontWeight, color: s.color, background: s.backgroundColor, borderColor: s.borderColor };
    })`);
    assert.deepEqual(fieldButtons[0], fieldButtons[1], 'refresh and remove buttons share the same styling');
    await snap('settings-token-plan');
    await run("$('[name=syncTokenPlanModels]').click()");
    await until("fixture.state().tokenPlanSyncs === 1");
    await until("$('.st-toast')?.textContent.includes('已同步最新模型列表')");
    await run("$('.model-provider-modal').focus()");
    await run("press('Escape')");
    await until("!$('.model-provider-modal')");

    // Register a pi-compatible custom provider with an encrypted key and temporary extension.
    await run("$('.mp-add-btn').click()");
    await until("!!$('.model-provider-modal') && !!$('[name=textProvider]') && $('.mp-tab[data-tab=builtin]')?.getAttribute('aria-selected') === 'true'");
    assert.equal(await run("!!$('#custom-provider-id')"), false, 'add provider opens on the built-in tab');
    assert.equal(/\\bpi\\b/i.test(await run("$('.model-provider-modal').innerText")), false, 'the custom provider dialog has no pi copy');
    assert.equal(await run("!!$('.model-provider-modal .mp-desc')"), false, 'the custom provider dialog has no explanatory paragraphs');
    await run("$('.mp-tab[data-tab=builtin]').click()");
    await until("!!$('[name=textProvider]')");
    await run("$('[name=textProvider]').click()");
    await until("!!$('.ui-select-option[data-value=deepseek]') && !!$('.ui-select-option[data-value=openai]')");
    await run("press('Escape')");
    await until("!$('.ui-select-pop')");
    await run("$('.mp-tab[data-tab=custom]').click()");
    await until("!!$('#custom-provider-id') && $('#custom-provider-id').placeholder === '以小写字母开头的ID'");
    assert.equal(await run("$('#custom-provider-id').value"), '', 'the Provider ID starts empty');
    assert.equal(await run("$('.model-provider-modal').classList.contains('is-custom')"), true,
      'the custom tab widens the dialog for its split layout');
    assert.equal(await run("!!$('.mp-custom-config') && !!$('.mp-custom-models') && !!$('[name=customModelSearch]') && !!$('[name=addCustomModel]')"), true);
    assert.equal(await run("!document.querySelector('.mp-id-inline')"), true, 'the provider ID is a regular field, not an inline chip');
    assert.equal(await run("all('.mp-custom-model').length"), 0, 'new custom providers start without a model row');
    assert.equal(await run("$('.mp-selected-count').textContent.trim()"), '已选 0 / 0');
    await run("$('[name=addCustomModel]').click()");
    await until("all('.mp-custom-model').length === 1 && !!$('#custom-model-id-0')");
    await run("setInput('#custom-provider-id','local-gateway'); setInput('#custom-provider-name','本地网关'); setInput('#custom-base-url'," + JSON.stringify(modelBaseUrl) + "); setInput('#custom-provider-key','custom-secret'); setInput('#custom-model-id-0','local-chat'); setInput('#custom-model-name-0','Local Chat')");
    assert.equal(await run("$('#custom-provider-key').type"), 'password');
    await run("$('.mp-key-toggle').click()");
    await until("$('#custom-provider-key').type === 'text'");
    await run("$('.mp-key-toggle').click()");
    await until("$('#custom-provider-key').type === 'password'");

    await run("$('[name=fetchCustomModels]').click()");
    await until("all('.mp-custom-model').length === 3 && $('.st-toast')?.textContent.includes('已获取 2 个模型')");
    assert.equal(modelFetches.length, 1);
    assert.equal(modelFetches[0], 'Bearer custom-secret');
    assert.equal(await run("$('.mp-selected-count').textContent.trim()"), '已选 3 / 3');
    assert.deepEqual(await run("all('.mp-custom-model-id').map(el => el.textContent)"), ['local-chat', 'remote-alpha', 'remote-beta']);
    assert.equal(await run(`all('.mp-custom-model')[1].querySelector('[aria-label="支持思考"]').getAttribute('aria-pressed')`), 'true');
    assert.equal(await run(`all('.mp-custom-model')[1].querySelector('[aria-label="图片输入"]').getAttribute('aria-pressed')`), 'true');

    await run("setInput('[name=customModelSearch]', 'remote')");
    await until("all('.mp-custom-model').length === 2");
    await run("setInput('[name=customModelSearch]', '')");
    await until("all('.mp-custom-model').length === 3");
    await run("all('.mp-custom-model')[1].querySelector('.switch-input').click()");
    await until("$('.mp-selected-count').textContent.trim() === '已选 2 / 3' && $('.mp-foot-note').textContent.includes('已启用 2 个模型')");
    await run("all('.mp-custom-model')[1].querySelector('.switch-input').click()");
    await until("$('.mp-selected-count').textContent.trim() === '已选 3 / 3'");
    await run(`all('.mp-custom-model')[0].querySelector('[aria-label="编辑模型参数"]').click()`);
    await until("!!$('#custom-model-id-0') && $('#custom-model-id-0').value === 'local-chat' && $('#custom-model-name-0').value === 'Local Chat'");
    await snap('settings-custom-dialog');
    const readCount3 = await run("fixture.state().modelReads");
    await run("$('.mp-save-btn').click()");
    await until("!$('.model-provider-modal') && !!$('.mp-configured .mp-card[data-provider=local-gateway]') && fixture.state().modelReads > " + readCount3);
    assert.ok(await run("!!$('.mp-configured .mp-card[data-provider=local-gateway] .mp-brand-logo--fallback') && !!$('.mp-configured .mp-card[data-provider=local-gateway] .mp-badge--enabled')"));
    const custom = await run("pi.textProviders().then(c => c.providers.find(p => p.id === 'local-gateway'))");
    assert.equal(custom.kind, 'custom');
    assert.equal(custom.name, '本地网关');
    assert.equal(custom.custom.baseUrl, modelBaseUrl);
    assert.equal(custom.custom.models.length, 3);
    assert.equal(custom.custom.models[0].id, 'local-chat');
    assert.equal(custom.custom.models[1].id, 'remote-alpha');
    assert.equal(custom.custom.models[1].contextWindow, 64000);
    assert.equal(custom.custom.models[1].maxTokens, 4096);
    assert.equal(custom.custom.models[1].reasoning, true);
    assert.deepEqual(custom.custom.models[1].input, ['text', 'image']);
    assert.equal(custom.custom.models[2].id, 'remote-beta');
    assert.equal(custom.custom.models[0].enabled, true);
    assert.equal(custom.keyState, 'stored');
    assert.equal(custom.envVars[0], 'SAFINA_CUSTOM_LOCAL_GATEWAY_API_KEY');
    assert.equal(piEnvironment({})[custom.envVars[0]], 'custom-secret');
    assert.equal(resets, 4);
    assert.ok(existsSync(join(folder, 'local-gateway.enc')));
    assert.equal(readFileSync(join(folder, 'local-gateway.enc')).includes('custom-secret'), false);
    const customConfig = readFileSync(join(folder, 'custom-providers.json'), 'utf8');
    assert.ok(customConfig.includes('local-gateway') && !customConfig.includes('custom-secret'));
    const extensionFile = join(folder, 'custom-providers.extension.cjs');
    assert.ok(existsSync(extensionFile));
    const extensionSource = readFileSync(extensionFile, 'utf8');
    assert.ok(extensionSource.includes('registerProvider') && extensionSource.includes('SAFINA_CUSTOM_LOCAL_GATEWAY_API_KEY'));
    assert.equal(extensionSource.includes('custom-secret'), false);
    await run("$('.mp-configured .mp-card[data-provider=local-gateway] .mp-edit-btn').click()");
    await until("!!$('.model-provider-modal') && !!$('[name=delete-provider]') && all('.mp-custom-model').length === 3");
    await run("$('[name=delete-provider]').click()");
    await until("!!$('[name=confirm-delete]')");
    const readCount4 = await run("fixture.state().modelReads");
    await run("$('[name=confirm-delete]').click()");
    await until("!$('.model-provider-modal') && !$('.mp-configured .mp-card[data-provider=local-gateway]') && fixture.state().modelReads > " + readCount4);
    assert.equal(resets, 5);
    assert.equal(existsSync(join(folder, 'local-gateway.enc')), false);
    assert.equal(existsSync(extensionFile), false);
    assert.deepEqual(JSON.parse(readFileSync(join(folder, 'custom-providers.json'), 'utf8')), []);
    assert.equal(piEnvironment({})[custom.envVars[0]], undefined);
    await run("$('#st-tab-images').click()");
    await until("!!$('[name=defaultImageModel]') && !!$('.mp-pane[data-media-kind=image]') && !!$('.mp-builtin-grid .mp-card[data-provider=ark]') && !!$('.mp-builtin-grid .mp-card[data-provider=openai]')");
    assert.ok(Math.abs((await headingGap()) - 26) < 0.05, 'image model heading gap matches text models');
    assert.equal(await run("getComputedStyle($('[data-setting=image-model]').closest('.st-card')).borderTopWidth"), '0px',
      'image default model has no stray rule below the provider grid');
    assert.deepEqual(await run("all('.mp-builtin-grid .mp-card').map(card => card.dataset.provider)"), ['ark', 'bailian', 'bailian-token-plan', 'openai', 'antdigital'],
      'image providers keep 阿里云百炼 second and append 蚂蚁科技 after OpenAI');
    assert.equal(await run("!!$('.mp-configured .mp-card')"), false);
    assert.equal(await run("!!$('.mp-configured .mp-empty')"), false, 'no placeholder text under an empty configured list');
    assert.equal(await run("all('.st-pane .st-group-title').some(el => el.textContent.trim() === '图像创作')"), false, 'the Image creation heading is gone');
    assert.ok(await run("!!$('.mp-card[data-provider=ark] .mp-brand-logo img') && !!$('.mp-card[data-provider=openai] .mp-brand-logo.mp-brand-logo--mask')"));
    assert.equal(await run("$('.mp-card[data-provider=antdigital] .mp-card-name')?.textContent"), '蚂蚁科技');
    assert.equal(await run("$('.mp-card[data-provider=antdigital] .mp-brand-logo')?.dataset.logo"), 'antdigital');
    await until("$('.mp-card[data-provider=antdigital] .mp-brand-logo img')?.naturalWidth > 0");
    assert.equal(await run("$('[name=defaultImageModel]').disabled"), true);
    assert.equal(await run("$('[name=defaultImageModel]').textContent.trim()"), '未配置');
    assert.ok(await run("all('.mp-card .mp-card-name').length === all('.mp-card').length && !$('.mp-card .mp-badge--muted')"),
      'image and video provider cards show only the provider name and no model count');
    assert.equal(await run("!!$('.mp-pane .mp-search')"), false, 'image model settings have no provider search');
    assert.equal(await run("all('.mp-card').length"), 5);
    assert.equal(await run("!!$('#openai-balance')"), false, 'the OpenAI balance lives in the provider dialog');
    await run("$('.mp-builtin-grid .mp-card[data-provider=antdigital] .mp-edit-btn').click()");
    await until("!!$('.model-provider-modal') && !!$('#studio-key-input:not(:disabled)') && $('.mp-static-value')?.textContent.includes('蚂蚁科技')");
    assert.equal(await run("$('#studio-key-input').getAttribute('placeholder')"), '输入 ANT_MAAS_API_KEY');
    await run("press('Escape')");
    await until("!$('.model-provider-modal')");
    await run("$('.mp-builtin-grid .mp-card[data-provider=openai] .mp-edit-btn').click()");
    await until("!!$('.model-provider-modal') && !!$('#studio-key-input:not(:disabled)') && $('.mp-static-value')?.textContent.includes('OpenAI')");
    await until("!!$('.mp-static-value .mp-brand-logo.mp-brand-logo--mask')");
    assert.equal(await run("!!$('.mp-model-note--list .mp-model-item') || !!$('.mp-models-head')"), false, 'provider settings do not show model details');
    assert.equal(await run("!!$('#openai-balance')"), false, 'the balance field is hidden until OpenAI is configured');
    await snap('settings-image-provider-dialog');
    await run("setInput('#studio-key-input','   '); $('.mp-save-btn').click()");
    await until("$('.st-toast')?.getAttribute('role') === 'alert'");
    assert.equal(existsSync(join(profile, 'images', 'openai.enc')), false);
    await run("setInput('#studio-key-input','offline-image-key'); $('.mp-save-btn').click()");
    await until("!$('.model-provider-modal') && !!$('.mp-configured .mp-card[data-provider=openai] .mp-badge--default')?.textContent.includes('默认')");
    assert.ok(await run("$('[name=defaultImageModel]').value.includes('openai')"),
      'a single configured provider supplies the default without an explicit preference');
    assert.ok(existsSync(join(profile, 'images', 'openai.enc')));
    assert.equal(readFileSync(join(profile, 'images', 'openai.enc')).includes('offline-image-key'), false);
    await run("$('.mp-configured .mp-card[data-provider=openai] .mp-edit-btn').click()");
    await until("!!$('.model-provider-modal') && !!$('#openai-balance:not(:disabled)')");
    await snap('settings-image-balance');
    await run("setInput('#openai-balance','35.75')");
    await until("!!$('#openai-balance').closest('.mp-field').querySelector('button:enabled')");
    await run("$('#openai-balance').closest('.mp-field').querySelector('button:enabled').click()");
    await until("!$('#openai-balance').closest('.mp-field').querySelector('button:enabled')");
    assert.equal(await run("pi.mediaSettings().then(s => s.spend.openaiBalanceUsd)"), 35.75);
    await run("setInput('#openai-balance','-1')");
    await until("!!$('#balance-note[role=alert]') && !!$('#openai-balance').closest('.mp-field').querySelector('button:disabled')");
    await run("press('Escape')");
    await until("$('#openai-balance')?.value === '35.75' && !$('#balance-note') && !!$('.model-provider-modal')");
    await run("press('Escape')");
    await until("!$('.model-provider-modal')");
    await until("$('[name=defaultImageModel]').value.includes('openai') && !!$('.mp-configured .mp-card[data-provider=openai] .mp-badge--default')");
    await run("$('[name=defaultImageModel]').click()");
    await until("all('.ui-select-option').length > 2");
    const weights = await run("all('.ui-select-option').map(item => getComputedStyle(item).fontWeight)");
    assert.equal(new Set(weights).size, 1);
    const model = await run("$('.ui-select-option:nth-child(2)').dataset.value");
    await run("$('.ui-select-option:nth-child(2)').click()");
    await until("$('[name=defaultImageModel]').value === " + JSON.stringify(model) + " && !!$('.mp-configured .mp-card[data-provider=openai] .mp-badge--default')");
    await run("$('.mp-configured .mp-card[data-provider=openai] .mp-edit-btn').click()");
    await until("!!$('.model-provider-modal') && !!$('.image-key-editor [name=remove]')");
    await run("$('.image-key-editor [name=remove]').click()");
    await until("!!$('.image-key-editor [name=confirm-remove]')");
    await run("$('.image-key-editor [name=confirm-remove]').click()");
    await until("!$('.model-provider-modal') && !!$('.mp-builtin-grid .mp-card[data-provider=openai]')");
    assert.equal(existsSync(join(profile, 'images', 'openai.enc')), false);
    await run("$('#st-tab-general').click()");
    await until("!$('#openai-balance')");
    await run("$('#st-tab-images').click()");
    await until("!!$('.mp-pane[data-media-kind=image]') && !!$('.mp-builtin-grid .mp-card[data-provider=openai]')");
    assert.equal(await run("!!$('#openai-balance')"), false, 'the balance stays hidden while OpenAI is unconfigured');
    assert.equal(await run("pi.mediaSettings().then(s => s.spend.openaiBalanceUsd)"), 35.75);
    assert.equal(await run("$('[name=defaultImageModel]').value"), '',
      'A default model pointing at a removed key is shown as unconfigured');
    await snap('settings-images');
    assert.equal(await run("!!$('#st-tab-instructions') || !!$('.st-instructions-area')"), false);

    await run("$('#st-tab-general').click()");
    await until("!!$('.st-preset-trigger')");
    const storedPrefs = "JSON.parse(localStorage.getItem('safina:prefs-v2'))";
    await run("$('.st-preset-trigger').scrollIntoView({block:'center'})");
    await run("$('.st-preset-trigger').click()");
    await until("!!$('.ui-select-pop')");
    await snap('settings-themes');
    await run("$('.ui-select-pop [data-value=grove]').click()");
    await until("document.documentElement.dataset.preset === 'grove' && !$('.ui-select-pop')");
    await snap('settings');
    assert.notEqual(await run("colored('.home .send-btn', 'backgroundColor')"), original);
    const groveAccent = await run("variable('--cta-bg')");
    await run("$('[name=themeMode]').click()");
    await until("!!$('.ui-select-option[data-value=light]')");
    assert.deepEqual(await run("[...document.querySelectorAll('.ui-select-option')].map(option => option.dataset.value)"), ['system', 'light', 'dark']);
    await run("$('.ui-select-option[data-value=light]').click()");
    await until("document.documentElement.dataset.theme === 'light' && !$('.ui-select-pop')");
    assert.notEqual(await run("variable('--cta-bg')"), groveAccent);
    window.setContentSize(880, 580);
    await until('Math.abs(innerWidth - 880) <= 3 && Math.abs(innerHeight - 580) <= 3');
    await checkLayout();
    await snap('settings-narrow');
    await run("$('#st-tab-models').click()");
    await until("!!$('.mp-configured .mp-card[data-provider=qwen-token-plan-individual-cn] .mp-edit-btn')");
    await run("$('.mp-configured .mp-card[data-provider=qwen-token-plan-individual-cn] .mp-edit-btn').click()");
    await until("!!$('.model-provider-modal') && $('.mp-token-manager') && all('.mp-token-chip').length === 15");
    assert.ok(await run(`(() => {
      const box = $('.model-provider-modal').getBoundingClientRect();
      return box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight;
    })()`), 'the Token Plan model manager fits the narrow light window');
    await snap('settings-token-plan-light-narrow');
    await run("$('.model-provider-modal').focus(); press('Escape')");
    await until("!$('.model-provider-modal')");
    await run("$('#st-tab-general').click()");
    await until("!!$('.st-preset-trigger')");
    await run("$('.st-preset-trigger').scrollIntoView({block:'end'}); $('.st-preset-trigger').click()");
    await until("!!$('.ui-select-pop')");
    assert.ok(await run(`(() => {
      const menu = $('.ui-select-pop').getBoundingClientRect();
      return menu.left >= 0 && menu.top >= 0 && menu.right <= innerWidth && menu.bottom <= innerHeight;
    })()`));
    await run("press('Escape')");
    await until("!$('.ui-select-pop')");
    await run("$('[name=themeMode]').click()");
    await until("!!$('.ui-select-option[data-value=dark]')");
    await run("$('.ui-select-option[data-value=dark]').click()");
    await until("document.documentElement.dataset.theme === 'dark' && !$('.ui-select-pop')");
    await run("$('.st-close').click()");
    await until("!$('.modal-settings') && !$('.main').inert && !$('.side-wrap').inert");

    await load();
    assert.equal(await run('document.documentElement.dataset.preset'), 'grove');
    assert.equal(await run("variable('--cta-bg')"), groveAccent);
    assert.equal(await run(storedPrefs + ".runningSubmit"), 'steer');
    await settings();
    assert.ok(Math.abs((await headingGap()) - 26) < 0.05, 'the General heading gap stays matched in the narrow layout');
    await run("document.dispatchEvent(new KeyboardEvent('keydown',{key:'f',ctrlKey:true,bubbles:true,cancelable:true}))");
    await until("document.activeElement === $('.st-search input')");
    await run("setInput('.st-search input', '默认 模型')");
    await until("all('.st-nav-item').length === 3 && !!$('[data-setting=model][data-match]')");
    await snap('settings-search');
    await run("press('ArrowDown'); press('ArrowDown')");
    await until("!!$('[data-setting=image-model][data-match]')");
    assert.equal(await run("$('[name=defaultImageModel]').value"), '');
    assert.equal(await run("!!$('[data-setting=history]')"), false, 'local data is no longer in image settings');
    await run("setInput('.st-search input', '自动压缩')");
    await until("!!$('.st-no-results')");
    await run("press('Escape')");
    await until("all('.st-nav-item').length === 4 && !$('.st-no-results')");
    await run("$('#st-tab-models').click()");
    await until("$('[name=defaultModel]')?.value === 'qwen-token-plan-individual-cn/deepseek-v4.1-flash-1214' && $('[name=defaultThinking]')?.value === 'high'");
    await run("$('#st-tab-general').click()");
    await until("!!$('[name=themeMode]')");
    await run("$('[name=themeMode]').click()");
    await until("!!$('.ui-select-option[data-value=light]')");
    await run("$('.ui-select-option[data-value=light]').click()");
    await until("document.documentElement.dataset.theme === 'light' && !$('.ui-select-pop')");
    await run("$('#st-tab-models').click()");
    await until("$('[name=defaultModel]')?.value === 'qwen-token-plan-individual-cn/deepseek-v4.1-flash-1214'");
    await run("$('.st-scroll').scrollTop = 0");
    await checkLayout();
    await snap('settings-text-light-narrow');
    await run("$('.mp-add-btn').click()");
    await until("!!$('.model-provider-modal') && !!$('[name=textProvider]')");
    await run("$('.mp-tab[data-tab=custom]').click()");
    await until("!!$('#custom-provider-id')");
    assert.ok(await run(`(() => {
      const box = $('.model-provider-modal').getBoundingClientRect();
      return box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight;
    })()`), 'the split custom dialog fits the narrow light window');
    await snap('settings-custom-dialog-light-narrow');
    await run("press('Escape')");
    await until("!$('.model-provider-modal')");
    await run("setInput('.st-search input', 'api密钥')");
    await until("all('.st-nav-item').length === 3 && !!$('[data-setting=key][data-match]')");
    await run("press('Enter')");
    await until("document.activeElement === $('.mp-add-btn')");
    await run("$('.mp-add-btn').click()");
    await until("!!$('.model-provider-modal') && !!$('[name=textProvider]') && $('.mp-tab[data-tab=builtin]')?.getAttribute('aria-selected') === 'true'");
    await snap('settings-provider-dialog-light-narrow');
    await run("press('Escape')");
    await until("!$('.model-provider-modal')");
    await run("setInput('.st-search input', '')");
    await until("all('.st-nav-item').length === 4");
    await run("$('#st-tab-images').click()");
    await until("!!$('.mp-pane[data-media-kind=image]') && !!$('.mp-card[data-provider=ark]') && !!$('.mp-card[data-provider=openai]') && !!$('[name=defaultImageModel]')");
    await run("$('.st-scroll').scrollTop = 0");
    await checkLayout();
    await snap('settings-images-light-narrow');
    await run("$('.mp-card[data-provider=openai] .mp-edit-btn').click()");
    await until("!!$('.model-provider-modal') && !!$('#studio-key-input:not(:disabled)') && $('.mp-static-value')?.textContent.includes('OpenAI')");
    await snap('settings-image-dialog-light-narrow');
    await run("press('Escape')");
    await until("!$('.model-provider-modal')");
    await run("$('#st-tab-videos').click()");
    await until("!!$('.mp-pane[data-media-kind=video]') && !!$('.mp-card[data-provider=bailian-token-plan]') && all('.mp-card').length === 3 && !!$('[name=defaultVideoModel]')");
    assert.ok(Math.abs((await headingGap()) - 26) < 0.05, 'video model heading gap matches text models');
    assert.equal(await run("getComputedStyle($('[data-setting=video-model]').closest('.st-card')).borderTopWidth"), '0px',
      'video default model has no stray rule below the provider grid');
    assert.equal(await run("all('.st-pane .st-group-title').some(el => el.textContent.trim() === '视频创作')"), false, 'the Video creation heading is gone');
    assert.deepEqual(await run("all('.mp-card').map(card => card.dataset.provider).sort()"),
      ['ark', 'bailian-token-plan', 'wan']);
    assert.equal(await run("$('.mp-configured .mp-card[data-provider=ark] .mp-badge--default')?.textContent"), '默认');
    assert.equal(await run("$('.mp-configured .mp-card[data-provider=wan] .mp-badge--enabled')?.textContent.trim()"), '已启用');
    await checkLayout();
    await snap('settings-videos-light-narrow');
    assert.equal(await run("!!$('[name=bailianWorkspace]')"), false, 'the workspace field is not outside the video provider dialog');
    await run("$('.mp-configured .mp-card[data-provider=wan] .mp-edit-btn').click()");
    await until("!!$('.model-provider-modal') && !!$('#video-key-input') && !!$('[name=bailianWorkspace]')");
    assert.equal(await run("$('.model-provider-modal').innerText.includes('按量付费')"), false);
    await snap('settings-video-workspace');
    await run("setInput('[name=bailianWorkspace]', 'llm-safina-test')");
    await run("$('[name=bailianWorkspace]').closest('.mp-field').querySelector('button').click()");
    await until("$('.st-toast')?.textContent.includes('已保存百炼业务空间')");
    await until("!$('[name=bailianWorkspace]').disabled");
    assert.equal(await run("pi.video.workspace().then(state => state.stored)"), 'llm-safina-test');
    await run("press('Escape')");
    await until("!$('.model-provider-modal')");
    assert.equal(await run("!!$('[name=bailianWorkspace]')"), false, 'the workspace field stays inside the video provider dialog');
    await run("$('.mp-builtin-grid .mp-card[data-provider=bailian-token-plan] .mp-edit-btn').click()");
    await until("!!$('.model-provider-modal') && !!$('#video-key-input:not(:disabled)') && $('.mp-static-value')?.textContent.includes('阿里云百炼 Token Plan')");
    await snap('settings-video-dialog-light-narrow');
    await run("press('Escape')");
    await until("!$('.model-provider-modal')");
    await run("$('#st-tab-general').click()");
    await until("!!$('[name=themeMode]')");
    await run("$('[name=themeMode]').click()");
    await until("!!$('.ui-select-option[data-value=dark]')");
    await run("$('.ui-select-option[data-value=dark]').click()");
    await until("document.documentElement.dataset.theme === 'dark' && !$('.ui-select-pop')");
    await run("$('#st-tab-models').click()");
    await until("$('[name=defaultModel]')?.value === 'qwen-token-plan-individual-cn/deepseek-v4.1-flash-1214'");
    await run("setInput('.st-search input', '本地运行时')");
    await until("!!$('.st-no-results')");
    await run("press('Escape')");
    await until("!$('.st-no-results') && all('.st-nav-item').length === 4");
    await run("setInput('.st-search input', 'no such preference')");
    await until("!!$('.st-no-results')");
    await run("press('Escape')");
    await until("!$('.st-no-results') && all('.st-nav-item').length === 4");
    await run("press('Escape')");
    await until("!$('.modal-settings') && !$('.main').inert");
    await run("document.dispatchEvent(new KeyboardEvent('keydown',{key:',',code:'Comma',ctrlKey:true,bubbles:true,cancelable:true}))");
    await until("!!$('.modal-settings') && document.activeElement === $('.st-search input')");
    assert.equal(await run("$('.st-search input').getAttribute('placeholder')"), '搜索设置');
    assert.equal(await run("all('.st-search kbd, .st-search svg').length"), 0);
    await run("$('#st-tab-general').click()");
    await until("!!$('[name=language]')");
    await run("$('[name=language]').click()");
    await until("!!$('.ui-select-option[data-value=en]')");
    assert.deepEqual(await run("[...document.querySelectorAll('.ui-select-option')].map(option => option.dataset.value)"), ['zh', 'en']);
    await run("$('.ui-select-option[data-value=en]').click()");
    await until("$('.st-search input').getAttribute('aria-label') === 'Search settings'");
    assert.equal(await run("$('.st-search input').getAttribute('placeholder')"), 'Search settings');
    assert.equal(await run("all('.st-search kbd, .st-search svg').length"), 0);
    await run("setInput('.st-search input', 'send while replying')");
    await until("!!$('[data-setting=running][data-match]')");
    await checkLayout();
    await run("press('Escape')");
    await until("all('.st-nav-item').length === 4");
    await run("$('#st-tab-images').click()");
    await until("!!$('.mp-builtin-grid .mp-card[data-provider=antdigital]')");
    assert.equal(await run("$('.mp-builtin-grid .mp-card[data-provider=antdigital] .mp-card-name')?.textContent"), 'Ant Technology');
    assert.equal(await run("$('.mp-builtin-grid .mp-card[data-provider=antdigital] .mp-brand-logo')?.dataset.logo"), 'antdigital');
    await run("press('Escape')");
    await until("!$('.modal-settings') && !$('.main').inert");

    // With no saved default, opening text model settings selects the first
    // model of the first provider instead of leaving the default empty.
    await run("pi.updatePiConfig({ defaultProvider: '', defaultModel: '', defaultThinkingLevel: '' })");
    await run("$('.side-foot-settings').click()");
    await until("!!$('.modal-settings')");
    await run("$('#st-tab-models').click()");
    await until("$('[name=defaultModel]')?.value === 'openai/alpha' && $('[name=defaultThinking]')?.value === 'high' && !!$('.mp-configured .mp-card[data-provider=openai] .mp-badge--default')");
    await run("$('.st-close').click()");
    await until("!$('.modal-settings') && !$('.main').inert");

    // With no available models, the default model cannot be opened and has no icon.
    await run("$('.side-foot-settings').click()");
    await until("!!$('.modal-settings')");
    await run("$('#st-tab-models').click()");
    await until("!!$('[name=defaultModel]') && !$('[name=defaultModel]').disabled && !!$('[name=defaultModel] .mp-logo')");
    await run("fixture.setSettingsModels([])");
    await run("$('[name=defaultModel]').click()");
    await until("$('[name=defaultModel]')?.disabled && !$('[name=defaultModel] .mp-logo')");
    await run("$('.st-close').click()");
    await until("!$('.modal-settings') && !$('.main').inert");
    assert.deepEqual(errors, []);
    assert.deepEqual(await run('fixture.state().actions'), []);
  } finally {
    window.destroy();
    await new Promise((resolve) => modelServer.close(() => resolve()));
  }
}

app.whenReady().then(verify).then(() => {
  console.log('Settings, palettes, search and restart persistence passed');
  app.exit(0);
}).catch((error) => { console.error(error); app.exit(1); });
