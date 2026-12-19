const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { setTimeout: delay } = require('node:timers/promises');
const { Worker, workerData } = require('node:worker_threads');
const { openStudio } = require('../resources/real-media/desktop.cjs');

// Solid 256x256 grayscale PNG and a 1x1 WebP thumbnail. No external assets.
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAQAAAAEAAQAAAAB0CZXLAAAAH0lEQVR4nO3BAQ0AAADCoPdPbQ43oAAAAAAAAAAAvg0hAAAB8Wch7gAAAABJRU5ErkJggg==', 'base64');
const webp = Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA', 'base64');
const thumb = 'data:image/webp;base64,' + webp.toString('base64');
const key = 'offline-media-fixture-only';
const baseUrl = 'http://127.0.0.1:1/v1';
const params = { providerId: 'fixture', modelId: 'solid', width: 256, height: 256, prompt: '纯黑色背景' };

function client(studio) {
  const request = (route, options) => studio.request(new Request('safina-media://studio' + route, options));
  const json = async (route, body, status = 200) => {
    const response = await request(route, body === undefined ? {} : {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const raw = await response.text();
    assert.equal(raw.includes(key), false, 'a renderer payload contained the provider credential');
    assert.equal(response.status, status, route + ' ' + raw.slice(0, 180));
    return JSON.parse(raw);
  };
  const image = async (route, mime, expected) => {
    const response = await request(route);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), mime);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), expected);
  };
  return { request, json, image };
}

async function poll(query, ready) {
  const deadline = Date.now() + 5000;
  for (;;) {
    const result = await query();
    if (ready(result)) return result;
    assert.ok(Date.now() < deadline, 'timed out waiting for the media job or its archived image');
    await delay(15);
  }
}

// A new JS realm has no cached jobs. Recovery must use only the persisted files.
async function checkRecovery({ root, jobId }) {
  globalThis.fetch = () => { throw new Error('Unexpected network request during recovery'); };
  const { json, image } = client(await openStudio(root));
  const prefs = await json('/api/providers');
  assert.equal(prefs.defaultProvider, params.providerId);
  assert.equal(prefs.defaultModel, params.modelId);
  assert.equal(prefs.spend.openaiBalanceUsd, 35.75);
  const job = await json('/api/jobs/' + jobId);
  assert.equal(job.state, 'succeeded');
  await image(job.images[0].url, 'image/png', png);
  const { images } = await json('/api/history');
  assert.ok(images.some(item => item.jobId === jobId && item.prompt === params.prompt));
  const body = { jobId, index: 0, thumbs: { md: thumb, sm: thumb } };
  const results = await Promise.all([json('/api/gallery/sync', body), json('/api/gallery/sync', body)]);
  assert.deepEqual(results.map(result => result.created), [false, false]);
  assert.equal(results[0].work.id, results[1].work.id);
  const { work } = results[0];
  assert.equal(work.prompt, params.prompt);
  assert.equal(work.width, 256);
  assert.equal(work.height, 256);
  await image('/' + work.image, 'image/png', png);
  // The headless backend has no nativeImage decoder. The original remains viewable.
  await image('/' + work.thumb, 'image/png', png);
  const synced = await json('/api/gallery/synced');
  assert.equal(synced.total, 1);
  assert.equal(synced.works[jobId + ':0'], work.id);
}

if (workerData?.mediaRecovery) {
  checkRecovery(workerData.mediaRecovery).catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
} else if (workerData?.bailianCheck) {
  (async () => {
    const { root } = workerData.bailianCheck;
    const calls = [];
    globalThis.fetch = async (url, init = {}) => {
      const target = String(url);
      if (target === 'https://dashscope-result.local/out.png') {
        return new Response(png, { status: 200, headers: { 'content-type': 'image/png' } });
      }
      calls.push({
        url: target,
        auth: init.headers?.Authorization || init.headers?.authorization,
        body: JSON.parse(init.body),
      });
      return new Response(JSON.stringify({
        output: {
          choices: [{ message: { content: [{ image: 'https://dashscope-result.local/out.png' }] } }],
        },
        usage: { image_count: 1, width: 1024, height: 1024 },
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    };

    const keys = new Map([
      ['bailian', 'sk-bailian-payg-test'],
      ['bailian-token-plan', 'sk-sp-token-plan-test'],
    ]);
    const studio = await openStudio(root, keys);
    const { json, image } = client(studio);

    const { providers } = await json('/api/providers');
    assert.deepEqual(providers.map(provider => provider.id), ['ark', 'bailian', 'bailian-token-plan', 'openai', 'antdigital'],
      'provider order matches the settings cards so the first configured provider supplies the default');
    const payg = providers.find(p => p.id === 'bailian');
    const tokenPlan = providers.find(p => p.id === 'bailian-token-plan');
    assert.ok(payg && payg.keyPresent && payg.protocol === 'dashscope-multimodal-images');
    assert.ok(tokenPlan && tokenPlan.keyPresent && tokenPlan.protocol === 'dashscope-multimodal-images');
    assert.ok(payg.models.some(m => m.id === 'qwen-image-3.0-pro'));
    assert.ok(tokenPlan.models.some(m => m.id === 'qwen-image-3.0-pro'));

    const runAndCheck = async (providerId, modelId, expectedUrl, expectedAuth) => {
      const created = await json('/api/generate', {
        providerId,
        modelId,
        width: 1024,
        height: 1024,
        prompt: '赛博朋克小猫',
        images: ['data:image/png;base64,' + png.toString('base64')],
      }, 202);
      const job = await poll(() => json('/api/jobs/' + created.jobId), item => item.state === 'succeeded' || item.state === 'failed');
      assert.equal(job.state, 'succeeded');
      const call = calls.at(-1);
      assert.equal(call.url, expectedUrl);
      assert.equal(call.auth, expectedAuth);
      assert.equal(call.body.model, modelId);
      assert.equal(call.body.parameters.size, '1024*1024');
      assert.equal(call.body.parameters.watermark, false);
      assert.equal(call.body.input.messages[0].content.length, 2);
      assert.ok(call.body.input.messages[0].content[0].image.startsWith('data:image/png;base64,'));
      assert.equal(call.body.input.messages[0].content[1].text, '赛博朋克小猫');
      await image(job.images[0].url, 'image/png', png);
    };

    await runAndCheck(
      'bailian',
      'qwen-image-3.0-pro',
      'https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation',
      'Bearer sk-bailian-payg-test',
    );
    await runAndCheck(
      'bailian-token-plan',
      'qwen-image-3.0-pro',
      'https://token-plan.cn-beijing.maas.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation',
      'Bearer sk-sp-token-plan-test',
    );
    await studio.finishArchiveWrites();
  })().catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
} else if (workerData?.antdigitalCheck) {
  (async () => {
    const { root } = workerData.antdigitalCheck;
    const { pathToFileURL } = require('node:url');
    const providerKey = 'sk-ant-maas-offline-fixture';
    const endpoint = 'https://maas-api.antdigital.com/v1/images/generations';
    const resultUrl = 'https://antdigital-result.local/offline.png';
    const calls = [];
    const downloads = [];
    globalThis.fetch = async (url, init = {}) => {
      const target = String(url);
      if (target === resultUrl) {
        downloads.push(target);
        return new Response(png, { status: 200, headers: { 'content-type': 'image/png' } });
      }
      assert.equal(target, endpoint, 'antdigital must only call its OpenAI-compatible images endpoint');
      calls.push({
        url: target,
        method: init.method,
        authorization: init.headers?.Authorization,
        contentType: init.headers?.['Content-Type'],
        body: JSON.parse(init.body),
      });
      return Response.json({
        data: [{ url: resultUrl, revised_prompt: 'offline mock revised prompt' }],
        usage: { generated_images: 1, total_tokens: 128, input_tokens: 48, output_tokens: 80 },
      });
    };

    const studio = await openStudio(root, new Map([['antdigital', providerKey]]));
    const { json, image } = client(studio);

    const rawProviders = await (await studio.request(new Request('safina-media://studio/api/providers'))).text();
    assert.equal(rawProviders.includes(providerKey), false, 'provider discovery must not expose the credential');
    const { providers } = JSON.parse(rawProviders);
    assert.deepEqual(
      providers.map(provider => provider.id),
      ['ark', 'bailian', 'bailian-token-plan', 'openai', 'antdigital'],
      'antdigital is appended last and existing built-ins keep their order',
    );
    const antdigital = providers.find(provider => provider.id === 'antdigital');
    assert.ok(antdigital, 'antdigital must be built in');
    assert.equal(antdigital.label, '蚂蚁科技');
    assert.equal(antdigital.billing, 'metered');
    assert.equal(antdigital.envVar, 'ANT_MAAS_API_KEY');
    assert.equal(antdigital.protocol, 'openai-images');
    assert.equal(antdigital.baseUrl, 'https://maas-api.antdigital.com/v1');
    assert.equal(antdigital.editable, false);
    assert.equal(antdigital.keyPresent, true);
    assert.deepEqual(antdigital.models.map(model => model.id), ['minimax-h3-image', 'minimax-h3-image-highspeed']);
    assert.deepEqual(antdigital.models.map(model => model.label), ['MiniMax H3 Image', 'MiniMax H3 Image Highspeed']);
    const { mergedProviders } = await import(pathToFileURL(
      path.join(__dirname, '../resources/real-media/server/config.mjs'),
    ).href);
    const antdigitalConfig = mergedProviders().find(provider => provider.id === 'antdigital');
    assert.equal(antdigitalConfig.responseFormat, 'url');
    assert.equal(antdigitalConfig.requestTimeoutMs, 660_000);
    assert.equal(antdigitalConfig.imageDownloadTimeoutMs, 90_000);
    assert.equal(antdigitalConfig.jobTimeoutMs, 1_500_000);

    const expectedSizes = [
      ['1K', '1:1', 1024, 1024], ['1K', '16:9', 1360, 768], ['1K', '9:16', 768, 1360], ['1K', '4:3', 1184, 880], ['1K', '3:4', 880, 1184],
      ['2K', '1:1', 2048, 2048], ['2K', '16:9', 2720, 1536], ['2K', '9:16', 1536, 2720], ['2K', '4:3', 2368, 1760], ['2K', '3:4', 1760, 2368],
      ['4K', '1:1', 4096, 4096], ['4K', '16:9', 5472, 3072], ['4K', '9:16', 3072, 5472], ['4K', '4:3', 4736, 3552], ['4K', '3:4', 3552, 4736],
    ];
    for (const model of antdigital.models) {
      assert.deepEqual(
        model.sizes.map(size => [size.tier, size.ratio, size.width, size.height]),
        expectedSizes,
        model.id + ' size catalogue',
      );
      assert.ok(model.sizes.every(size => size.unitPriceCny === null), model.id + ' must not estimate a token-billed price');
      assert.equal(model.unitPriceCny, null);
      assert.equal(model.priceByQualityCny, null);
      assert.equal(model.priceByQualityUsd, null);
      assert.equal(model.supportsAutoSize, false);
      assert.deepEqual(model.customSize, {
        step: 1,
        maxEdge: 8192,
        minPixels: 655360,
        maxPixels: 20000000,
        minRatio: 1 / 3,
        maxRatio: 3,
      });
      assert.equal(model.supportsNegative, false);
      assert.equal(model.supportsSeed, false);
      assert.equal(model.async, false);
      assert.deepEqual(model.qualities, []);
      assert.deepEqual(model.outputFormats, []);
      assert.deepEqual(model.backgrounds, []);
    }

    const start = async (payload) => (await json('/api/generate', {
      providerId: 'antdigital', ...payload,
    }, 202)).jobId;
    const finish = id => poll(() => json('/api/jobs/' + id), job => ['succeeded', 'failed'].includes(job.state));

    // Both models only send model/prompt/n/size/response_format: the shared
    // OpenAI adapter runs count as independent n=1 URL requests and downloads
    // each result before the job finishes.
    const firstId = await start({
      modelId: 'minimax-h3-image',
      prompt: ' 窗台上的橘猫 ',
      width: 2720,
      height: 1536,
      count: 2,
    });
    const first = await finish(firstId);
    assert.equal(first.state, 'succeeded');
    assert.equal(calls.length, 2, 'count 2 must become two independent upstream requests');
    assert.equal(downloads.length, 2, 'each generated image URL must be downloaded');
    for (const call of calls) {
      assert.equal(call.method, 'POST');
      assert.equal(call.url, endpoint);
      assert.equal(call.authorization, 'Bearer ' + providerKey);
      assert.equal(call.contentType, 'application/json');
      assert.deepEqual(call.body, {
        model: 'minimax-h3-image',
        prompt: '窗台上的橘猫',
        n: 1,
        size: '2720x1536',
        response_format: 'url',
      });
    }
    assert.equal(first.costCny, null);
    assert.deepEqual(first.usage, {
      generated_images: 2, total_tokens: 256, input_tokens: 96, output_tokens: 160,
    });
    assert.equal(first.images.length, 2);
    const archived = await poll(
      () => json('/api/jobs/' + firstId),
      job => job.images.length === 2 && job.images.every(item => item.workId),
    );
    await image(archived.images[0].url, 'image/png', png);
    await image(archived.images[1].url, 'image/png', png);
    const { images } = await poll(
      () => json('/api/history'),
      data => data.images.some(item => item.jobId === firstId),
    );
    assert.ok(images.some(item => item.jobId === firstId && item.prompt === '窗台上的橘猫' && item.hadReferences === false));
    await studio.finishArchiveWrites();
    const synced = await json('/api/gallery/synced');
    for (const [index, item] of archived.images.entries()) {
      assert.equal(synced.works[firstId + ':' + index], item.workId);
    }

    calls.length = 0;
    downloads.length = 0;
    const secondId = await start({
      modelId: 'minimax-h3-image-highspeed',
      prompt: '雨夜霓虹街道',
      width: 5472,
      height: 3072,
      count: 1,
    });
    const second = await finish(secondId);
    assert.equal(second.state, 'succeeded');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].authorization, 'Bearer ' + providerKey);
    assert.deepEqual(calls[0].body, {
      model: 'minimax-h3-image-highspeed',
      prompt: '雨夜霓虹街道',
      n: 1,
      size: '5472x3072',
      response_format: 'url',
    });
    assert.equal(downloads.length, 1);
    await image(second.images[0].url, 'image/png', png);

    calls.length = 0;
    downloads.length = 0;
    const smallId = await start({
      modelId: 'minimax-h3-image',
      prompt: '平台默认 1K 尺寸',
      width: 1360,
      height: 768,
      count: 1,
    });
    assert.equal((await finish(smallId)).state, 'succeeded');
    assert.equal(calls[0].body.size, '1360x768');

    calls.length = 0;
    downloads.length = 0;
    const customId = await start({
      modelId: 'minimax-h3-image',
      prompt: '自定义 7K 宽幅尺寸',
      width: 7104,
      height: 2368,
      count: 1,
    });
    const custom = await finish(customId);
    assert.equal(custom.state, 'succeeded');
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].body, {
      model: 'minimax-h3-image',
      prompt: '自定义 7K 宽幅尺寸',
      n: 1,
      size: '7104x2368',
      response_format: 'url',
    });

    calls.length = 0;
    downloads.length = 0;
    const auto = await json('/api/generate', {
      providerId: 'antdigital',
      modelId: 'minimax-h3-image',
      prompt: '不提供 auto',
      size: 'auto',
      count: 1,
    }, 400);
    assert.equal(auto.error.code, 'BAD_REQUEST', 'AntDigital auto is not exposed as a request mode');
    for (const [width, height, label] of [
      [6000, 1500, 'ratio above 3:1'],
      [5000, 5000, 'pixels above 20,000,000'],
      [700, 700, 'pixels below 655,360'],
      [7900, 2500, 'ratio above 3:1 at 7K edge'],
    ]) {
      const bad = await json('/api/generate', {
        providerId: 'antdigital',
        modelId: 'minimax-h3-image',
        prompt: '拒绝 ' + label,
        width,
        height,
        count: 1,
      }, 400);
      assert.equal(bad.error.code, 'BAD_REQUEST', label);
    }
    const tooMany = await json('/api/generate', {
      providerId: 'antdigital',
      modelId: 'minimax-h3-image',
      prompt: '超过张数上限',
      width: 1024,
      height: 1024,
      count: 7,
    }, 400);
    assert.equal(tooMany.error.code, 'BAD_REQUEST');
    assert.equal(calls.length, 0, 'rejected parameters must never reach the upstream endpoint');

    await studio.finishArchiveWrites();
  })().catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
} else {
  test('desktop media provider, generation and local library', { timeout: 20000 }, async (t) => {
    const tmp = os.tmpdir();
    const root = await fs.mkdtemp(path.join(tmp, 'safina-media-'));
    const env = process.env;
    // Isolate the registry before it loads any provider, including built-ins.
    process.env = { SAFINA_MEDIA_FIXTURE: key };
    t.after(async () => {
      process.env = env;
      assert.equal(path.dirname(root), path.resolve(tmp));
      await fs.rm(root, { recursive: true, force: true });
    });
    const calls = [];
    t.mock.method(globalThis, 'fetch', async (url, options) => {
      const edit = options.body instanceof FormData;
      const body = edit ? Object.fromEntries(options.body) : JSON.parse(options.body);
      calls.push({ url, body, authorization: options.headers.Authorization });
      if (body.prompt === 'denied') {
        return Response.json({ error: { message: 'Denied ' + key } }, { status: 401 });
      }
      if (body.prompt === 'slow') {
        return new Promise((_, reject) => {
          options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true });
        });
      }
      return Response.json({ data: [{ b64_json: png.toString('base64') }] });
    });
    const provider = {
      id: params.providerId, protocol: 'openai-images', baseUrl, envVar: 'SAFINA_MEDIA_FIXTURE',
      models: [{ id: params.modelId, sizes: [{ ratio: '1:1', tier: 'test', width: 256, height: 256 }] }],
    };
    await fs.writeFile(path.join(root, 'providers.local.json'), JSON.stringify({ providers: [provider] }));
    const studio = await openStudio(root);
    const { request, json, image } = client(studio);
    const start = async (extra = {}) => (await json('/api/generate', { ...params, ...extra }, 202)).jobId;
    const finish = id => poll(() => json('/api/jobs/' + id), job => ['succeeded', 'failed'].includes(job.state));

    await t.test('only the desktop bridge can set a valid image model and durable OpenAI USD balance', async () => {
      const pref = { defaultProvider: params.providerId, defaultModel: params.modelId };
      assert.throws(() => studio.settings({ ...pref, defaultModel: 'unknown' }));
      assert.throws(() => studio.settings({ ...pref, secret: 'not a preference' }));
      assert.throws(() => studio.settings({ ...pref, openaiBalanceUsd: 1 }));
      for (const openaiBalanceUsd of [NaN, Infinity, -1, 1000001, '50']) {
        assert.throws(() => studio.settings({ openaiBalanceUsd }));
      }
      assert.equal(studio.settings(pref).defaultModel, params.modelId);
      assert.equal(studio.settings({defaultModel:'', defaultProvider:''}).defaultModel, undefined);
      studio.settings(pref);
      const result = studio.settings({ openaiBalanceUsd: 35.75 });
      assert.equal(result.defaultModel, params.modelId);
      assert.equal(result.spend.openaiBalanceUsd, 35.75);
      assert.equal(result.providers.some(p => 'envVar' in p || 'baseUrl' in p), false);
      const blocked = await request('/api/session/spend', {method:'POST', body:'{"limitCny":10000}'});
      assert.equal(blocked.status, 403);
      assert.equal((await json('/api/providers')).spend.openaiBalanceUsd, 35.75);
    });

    await t.test('provider discovery and invalid input never send a request', async () => {
      const config = await json('/api/providers');
      assert.equal(config.providers.find(item => item.id === provider.id).keyPresent, true);
      assert.equal((await json('/api/generate', { ...params, width: 300 }, 400)).error.code, 'BAD_REQUEST');
      assert.equal((await json('/api/generate', { ...params, images: ['invalid'] }, 400)).error.code, 'BAD_REQUEST');
      delete process.env.SAFINA_MEDIA_FIXTURE;
      try {
        assert.equal((await json('/api/generate', params, 400)).error.code, 'KEY_MISSING');
      } finally {
        process.env.SAFINA_MEDIA_FIXTURE = key;
      }
      assert.equal(calls.length, 0);
    });

    await t.test('generated PNG is downloadable and recoverable after an isolated restart', async () => {
      const jobId = await start();
      const job = await finish(jobId);
      assert.equal(job.state, 'succeeded');
      assert.equal(job.images.length, 1);
      assert.equal(calls[0].url, baseUrl + '/images/generations');
      assert.equal(calls[0].body.size, '256x256');
      assert.equal(calls[0].body.response_format, 'b64_json');
      assert.equal(calls[0].body.prompt, params.prompt);
      assert.equal(calls[0].authorization, 'Bearer ' + key);
      await image(job.images[0].url, 'image/png', png);
      const head = await request(job.images[0].url, { method: 'HEAD' });
      assert.equal(head.status, 200);
      assert.equal(Number(head.headers.get('content-length')), png.length);
      assert.equal(head.body, null);
      const history = await poll(() => json('/api/history'), data => data.images.length === 1);
      assert.equal(history.images[0].jobId, jobId);
      assert.equal(history.images[0].hadReferences, false);
      assert.ok(!('filename' in history.images[0]));
      const worker = new Worker(__filename, { env: {}, workerData: { mediaRecovery: { root, jobId } } });
      const exit = await new Promise((resolve, reject) => {
        worker.once('error', reject);
        worker.once('exit', resolve);
      });
      assert.equal(exit, 0);
      const gallery = await json('/api/gallery/synced');
      assert.equal(gallery.total, 1);
      assert.equal(gallery.works[jobId + ':0'], job.images[0].workId);
    });

    await t.test('reference bytes use the edits endpoint and are marked in local history', async () => {
      const id = await start({ images: ['data:image/png;base64,' + png.toString('base64')] });
      assert.equal((await finish(id)).state, 'succeeded');
      const call = calls.at(-1);
      assert.equal(call.url, baseUrl + '/images/edits');
      assert.deepEqual(Buffer.from(await call.body.image.arrayBuffer()), png);
      const { images } = await poll(() => json('/api/history'), data => data.images.some(i => i.jobId === id));
      assert.equal(images.find(i => i.jobId === id).hadReferences, true);
    });

    await t.test('openai gpt-image-2.6 forwards complexity, outputFormat, background, moderation, auto size and inputFidelity', async () => {
      const { pathToFileURL } = require('node:url');
      const { generateOpenAi } = await import(pathToFileURL(path.join(__dirname, '../resources/real-media/server/adapters/openai.mjs')));
      const sent = [];
      const prevFetch = global.fetch;
      global.fetch = async (url, init = {}) => {
        const isForm = typeof FormData !== 'undefined' && init.body instanceof FormData;
        const body = isForm ? Object.fromEntries(init.body.entries()) : JSON.parse(String(init.body || '{}'));
        sent.push({ url: String(url), body });
        return new Response(JSON.stringify({ data: [{ b64_json: png.toString('base64') }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      };
      try {
        const provider = { id: 'openai', label: 'OpenAI', baseUrl, envVar: 'OPENAI_API_KEY', protocol: 'openai-images' };
        const model = { id: 'gpt-image-2.6-sunburst', label: 'GPT Image 2.6 Sunburst', sizes: [] };
        const ctx = { apiKey: 'test-key', signal: new AbortController().signal, requestTimeoutMs: 5000, setProgress() {}, throwIfCancelled() {} };

        await generateOpenAi({
          provider,
          model,
          params: {
            prompt: 'a sunlit studio',
            size: 'auto',
            width: null,
            height: null,
            count: 1,
            quality: 'xhigh',
            complexity: 'high',
            outputFormat: 'webp',
            background: 'transparent',
            moderation: 'auto',
            inputFidelity: 'high',
            images: [],
            seed: null,
          },
          ctx,
        });
        assert.equal(sent[0].url, baseUrl + '/images/generations');
        assert.equal(sent[0].body.size, 'auto');
        assert.equal(sent[0].body.quality, 'xhigh');
        assert.equal(sent[0].body.complexity, 'high');
        assert.equal(sent[0].body.output_format, 'webp');
        assert.equal(sent[0].body.background, 'transparent');
        assert.equal(sent[0].body.moderation, 'auto');
        assert.equal(sent[0].body.input_fidelity, undefined);

        await generateOpenAi({
          provider,
          model,
          params: {
            prompt: 'edit lighting',
            size: null,
            width: 1024,
            height: 1024,
            count: 1,
            quality: 'high',
            complexity: 'default',
            outputFormat: 'jpeg',
            background: 'opaque',
            moderation: 'low',
            inputFidelity: 'high',
            images: [{ buffer: png, mime: 'image/png' }],
            seed: null,
          },
          ctx,
        });
        assert.equal(sent[1].url, baseUrl + '/images/edits');
        assert.equal(sent[1].body.size, '1024x1024');
        assert.equal(sent[1].body.complexity, undefined);
        assert.equal(sent[1].body.output_format, 'jpeg');
        assert.equal(sent[1].body.background, 'opaque');
        assert.equal(sent[1].body.moderation, 'low');
        assert.equal(sent[1].body.input_fidelity, 'high');
      } finally {
        global.fetch = prevFetch;
      }

      const bad = await json('/api/generate', {
        providerId: 'openai',
        modelId: 'gpt-image-2.6-sunburst',
        prompt: 'invalid combo',
        size: 'auto',
        background: 'transparent',
        outputFormat: 'jpeg',
      }, 400);
      assert.equal(bad.error.code, 'BAD_REQUEST');

      const badCustom = await json('/api/generate', {
        providerId: 'openai',
        modelId: 'gpt-image-2.6-sunburst',
        prompt: 'not multiple of 16',
        width: 1000,
        height: 1000,
      }, 400);
      assert.equal(badCustom.error.code, 'BAD_REQUEST');

      // Valid custom size (1280x720: both multiples of 16, ratio 16:9, 921600 px) passes size validation
      // and reaches the key check (KEY_MISSING when OPENAI_API_KEY is unset in this isolated test).
      const validCustom = await json('/api/generate', {
        providerId: 'openai',
        modelId: 'gpt-image-2.6-sunburst',
        prompt: 'valid custom size',
        width: 1280,
        height: 720,
      }, 400);
      assert.equal(validCustom.error.code, 'KEY_MISSING');
    });

    await t.test('provider rejection and cancellation preserve previous history', async () => {
      const failed = await finish(await start({ prompt: 'denied' }));
      assert.equal(failed.error.code, 'AUTH_FAILED');
      const id = await start({ prompt: 'slow' });
      await json('/api/jobs/' + id + '/cancel', {});
      const stopped = await finish(id);
      assert.equal(stopped.state, 'failed');
      assert.deepEqual(stopped.error, { code: 'BAD_REQUEST', message: '任务已取消' });
      assert.equal(stopped.images.length, 0);
      assert.equal((await json('/api/history')).images.length, 2);
    });

    await t.test('a late cancel acknowledges the request but preserves the actual terminal result', async () => {
      for (const prompt of ['finished before cancel', 'denied']) {
        const id = await start({ prompt });
        const before = await finish(id);
        assert.equal(before.state, prompt === 'denied' ? 'failed' : 'succeeded');
        assert.deepEqual(await json('/api/jobs/' + id + '/cancel', {}), { ok: true });
        const after = await json('/api/jobs/' + id);
        assert.equal(after.state, before.state);
        assert.deepEqual(after.error, before.error);
        assert.deepEqual(after.images, before.images);
        if (after.state === 'succeeded') await image(after.images[0].url, 'image/png', png);
      }
      await studio.finishArchiveWrites();
    });
  });

  test('bailian pay-as-you-go and token-plan image providers use dashscope multimodal protocol', async (t) => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'safina-media-bailian-'));
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    const exit = await new Promise((resolve, reject) => {
      new Worker(__filename, { workerData: { bailianCheck: { root } } })
        .on('error', reject)
        .on('exit', resolve);
    });
    assert.equal(exit, 0);
  });

  test('antdigital MiniMax H3 image models use OpenAI-compatible generations with offline mocks', { timeout: 30000 }, async (t) => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'safina-media-antdigital-'));
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    const exit = await new Promise((resolve, reject) => {
      new Worker(__filename, { workerData: { antdigitalCheck: { root } } })
        .on('error', reject)
        .on('exit', resolve);
    });
    assert.equal(exit, 0);
  });
}
