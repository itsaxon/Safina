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
    const openaiEndpoint = 'https://maas-api.antdigital.com/v1/images/generations';
    const editsEndpoint = 'https://maas-api.antdigital.com/v1/images/edits';
    const dashscopeEndpoint = 'https://maas-api.antdigital.com/api/v1/services/aigc/multimodal-generation/generation';
    const modelsEndpoint = 'https://maas-api.antdigital.com/v1/models';
    const resultUrl = 'https://antdigital-result.local/offline.png';
    const resultUrl2 = 'https://antdigital-result.local/offline-2.png';
    const pngBase64 = png.toString('base64');
    const refImage = 'data:image/png;base64,' + pngBase64;
    const calls = [];
    const downloads = [];
    let activePosts = 0;
    let maxActivePosts = 0;
    let rateOnceCalls = 0;

    const usageFor = () => ({
      generated_images: 1,
      total_tokens: 100,
      input_tokens: 40,
      output_tokens: 60,
      input_tokens_details: { image_tokens: 0, text_tokens: 40 },
    });
    const promptOf = (body, isForm) => (isForm
      ? String(body.get('prompt') || '')
      : String(body?.prompt || body?.input?.messages?.[0]?.content?.[0]?.text || ''));

    globalThis.fetch = async (url, init = {}) => {
      const target = String(url);
      if (target === resultUrl || target === resultUrl2) {
        downloads.push(target);
        return new Response(png, { status: 200, headers: { 'content-type': 'image/png' } });
      }
      if (target === modelsEndpoint) {
        assert.equal(init.method, 'GET');
        return Response.json({ object: 'list', data: [] });
      }
      assert.ok(
        target === openaiEndpoint || target === editsEndpoint || target === dashscopeEndpoint,
        'unexpected AntDigital request target: ' + target,
      );
      const isForm = typeof FormData !== 'undefined' && init.body instanceof FormData;
      const body = isForm ? init.body : JSON.parse(init.body);
      const prompt = promptOf(body, isForm);
      calls.push({
        url: target,
        method: init.method,
        authorization: init.headers?.Authorization,
        contentType: init.headers?.['Content-Type'],
        form: isForm ? body : null,
        body: isForm ? null : body,
        prompt,
      });
      if (init.method === 'POST') {
        activePosts += 1;
        maxActivePosts = Math.max(maxActivePosts, activePosts);
      }
      try {
        if (prompt === 'mock-slow') await delay(25);
        if (prompt === 'mock-blocked') {
          return Response.json({
            data: [{ error: { code: '1027', message: 'output image failed content safety check' } }],
            usage: { generated_images: 0, total_tokens: 0 },
          });
        }
        if (prompt === 'mock-quota') {
          return Response.json({ data: [{ error: { code: '1008', message: 'insufficient balance' } }] });
        }
        if (prompt === 'mock-timeout') {
          return Response.json({ data: [{ error: { code: '1001', message: 'request timeout' } }] });
        }
        if (prompt === 'mock-rate-twice') {
          return Response.json({ error: { code: '1002', message: 'rate limit exceeded' } }, {
            status: 429,
            headers: { 'retry-after': '0.001' },
          });
        }
        if (prompt === 'mock-rate-once') {
          rateOnceCalls += 1;
          if (rateOnceCalls === 1) {
            return Response.json({ error: { code: '1002', message: 'rate limit exceeded' } }, {
              status: 429,
              headers: { 'retry-after': '0.001' },
            });
          }
        }
        if (prompt === 'mock-server-error') {
          return Response.json({ error: { message: 'upstream exploded' } }, { status: 500 });
        }
        if (prompt === 'mock-auth-error') {
          return Response.json({
            error: { message: 'Invalid API key ' + providerKey, type: 'authentication_error', code: 'invalid_api_key' },
          }, { status: 401 });
        }
        if (prompt === 'mock-bad-request') {
          return Response.json({
            error: { message: 'invalid size parameter', type: 'invalid_request_error' },
          }, { status: 400 });
        }
        if (target === editsEndpoint) {
          if (prompt === 'mock-edits-url') {
            return Response.json({
              data: [{ url: resultUrl }, { url: resultUrl2 }, { url: resultUrl }],
              usage: { input_tokens: 20, output_tokens: 40, output_image_count: 3 },
            });
          }
          return Response.json({
            data: [{ url: resultUrl }, { b64_json: pngBase64 }, { url: resultUrl2 }],
            usage: { input_tokens: 20, output_tokens: 40, output_image_count: 3 },
          });
        }
        if (target === dashscopeEndpoint) {
          // DashScope reports errors as top-level {request_id, code, message}.
          if (prompt === 'mock-dashscope-blocked') {
            return Response.json({
              request_id: 'offline-request-1',
              code: 'DataInspectionFailed',
              message: 'input content inspection failed',
            }, { status: 400 });
          }
          if (prompt === 'mock-dashscope-infringe') {
            return Response.json({
              request_id: 'offline-request-2',
              code: 'IPInfringementSuspect',
              message: 'output image may infringe intellectual property',
            }, { status: 400 });
          }
          if (prompt === 'mock-dashscope-invalid') {
            return Response.json({
              request_id: 'offline-request-3',
              code: 'InvalidParameter',
              message: 'invalid size parameter',
            }, { status: 400 });
          }
          if (prompt === 'mock-dashscope-data') {
            return Response.json({
              output: { choices: [{ message: { content: [{ image: 'data:image/png;base64,' + pngBase64 }] } }] },
              usage: { image_count: 1, width: 1024, height: 1024 },
            });
          }
          if (prompt === 'mock-dashscope-fallback') {
            return Response.json({
              data: [{ url: resultUrl }],
              usage: { image_count: 1, width: 1024, height: 1024 },
            });
          }
          return Response.json({
            output: { choices: [{ message: { content: [{ image: resultUrl }] } }] },
            usage: { image_count: 1, width: 1344, height: 768 },
          });
        }
        if (body.model === 'ming-image-0.1-design') {
          return Response.json({ data: [{ b64_json: pngBase64 }], usage: usageFor() });
        }
        return Response.json({ data: [{ url: resultUrl }], usage: usageFor() });
      } finally {
        if (init.method === 'POST') activePosts -= 1;
      }
    };

    const studio = await openStudio(root, new Map([['antdigital', providerKey]]));
    const { json, image } = client(studio);
    // This offline worker intentionally runs more than the production 6 jobs
    // per minute; raise the in-process guard so the rate limiter does not mask
    // adapter assertions.
    const { jobLimiter } = await import(pathToFileURL(
      path.join(__dirname, '../resources/real-media/server/limits.mjs'),
    ).href);
    jobLimiter.max = 10000;
    jobLimiter.hits.clear();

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
    assert.equal(antdigital.protocol, 'antdigital-images');
    assert.equal(antdigital.baseUrl, 'https://maas-api.antdigital.com/v1');
    assert.equal(antdigital.editable, false);
    assert.equal(antdigital.keyPresent, true);
    assert.equal('dashscopeBaseUrl' in antdigital, false, 'internal endpoint must not be exposed');

    const { mergedProviders } = await import(pathToFileURL(
      path.join(__dirname, '../resources/real-media/server/config.mjs'),
    ).href);
    const antdigitalConfig = mergedProviders().find(provider => provider.id === 'antdigital');
    assert.equal(antdigitalConfig.dashscopeBaseUrl, 'https://maas-api.antdigital.com/api/v1');
    assert.equal(antdigitalConfig.requestTimeoutMs, 660_000);
    assert.equal(antdigitalConfig.imageDownloadTimeoutMs, 90_000);
    assert.equal(antdigitalConfig.jobTimeoutMs, 1_500_000);
    const { testProvider } = await import(pathToFileURL(
      path.join(__dirname, '../resources/real-media/server/providers.mjs'),
    ).href);
    const probe = await testProvider('antdigital');
    assert.equal(probe.ok, true, 'antdigital-images connectivity probe uses GET /v1/models');
    assert.equal(probe.error, null);

    // Legacy built-ins keep the implicit reference capability.
    const openaiModel = providers.find(provider => provider.id === 'openai').models[0];
    assert.equal(openaiModel.supportsReferences, true);
    assert.equal(openaiModel.requiresReferences, false);
    assert.equal(openaiModel.maxReferences, null);

    const minimaxSizes = [
      ['1K', '1:1', 1024, 1024], ['1K', '16:9', 1360, 768], ['1K', '9:16', 768, 1360], ['1K', '4:3', 1184, 880], ['1K', '3:4', 880, 1184],
      ['2K', '1:1', 2048, 2048], ['2K', '16:9', 2720, 1536], ['2K', '9:16', 1536, 2720], ['2K', '4:3', 2368, 1760], ['2K', '3:4', 1760, 2368],
      ['4K', '1:1', 4096, 4096], ['4K', '16:9', 5472, 3072], ['4K', '9:16', 3072, 5472], ['4K', '4:3', 4736, 3552], ['4K', '3:4', 3552, 4736],
    ];
    const dsSizes = [
      ['1K', '1:1', 1024, 1024], ['1K', '4:3', 1152, 864], ['1K', '3:4', 864, 1152], ['1K', '16:9', 1344, 768], ['1K', '9:16', 768, 1344], ['1K', '3:2', 1248, 832], ['1K', '2:3', 832, 1248],
      ['1.5K', '1:1', 1536, 1536], ['1.5K', '4:3', 1792, 1344], ['1.5K', '3:4', 1344, 1792], ['1.5K', '16:9', 2048, 1152], ['1.5K', '9:16', 1152, 2048], ['1.5K', '3:2', 1872, 1248], ['1.5K', '2:3', 1248, 1872],
      ['2K', '1:1', 2048, 2048], ['2K', '4:3', 2304, 1728], ['2K', '3:4', 1728, 2304], ['2K', '16:9', 2560, 1440], ['2K', '9:16', 1440, 2560], ['2K', '3:2', 2496, 1664], ['2K', '2:3', 1664, 2496],
    ];
    const qwen20Sizes = [
      ['1K', '1:1', 1024, 1024], ['1K', '16:9', 1344, 768], ['1K', '9:16', 768, 1344], ['1K', '4:3', 1184, 864], ['1K', '3:4', 864, 1184],
      ['2K', '1:1', 2048, 2048], ['2K', '16:9', 2688, 1536], ['2K', '9:16', 1536, 2688], ['2K', '4:3', 2368, 1728], ['2K', '3:4', 1728, 2368],
    ];
    const qwenClassicSizes = [
      ['1.5K', '1:1', 1328, 1328], ['1.5K', '16:9', 1664, 928], ['1.5K', '9:16', 928, 1664], ['1.5K', '4:3', 1472, 1104], ['1.5K', '3:4', 1104, 1472],
    ];
    const wan26Sizes = [
      ['1.5K', '1:1', 1280, 1280], ['1.5K', '16:9', 1696, 960], ['1.5K', '9:16', 960, 1696], ['1.5K', '4:3', 1472, 1104], ['1.5K', '3:4', 1104, 1472],
    ];
    const mingLayerSizes = minimaxSizes.slice(0, 10);
    const mingDesignSizes = [['1.5K', '1:1', 1280, 1280]];
    const minimaxCustomSize = {
      step: 1, maxEdge: 8192, minPixels: 655360, maxPixels: 20000000, minRatio: 1 / 3, maxRatio: 3,
    };
    const qwenCustomSize = {
      step: 1, maxEdge: 8192, minPixels: 262144, maxPixels: 4194304, minRatio: 1 / 8, maxRatio: 8,
    };
    const wan27CustomSize = {
      step: 1, maxEdge: 8192, minPixels: 589824, maxPixels: 4194304, minRatio: 1 / 8, maxRatio: 8,
    };

    const expectedModels = [
      {
        id: 'minimax-h3-image-highspeed', label: 'MiniMax H3 Image Highspeed', sizes: minimaxSizes, price: null,
        seed: false, customSize: minimaxCustomSize, references: false, requires: false, maxReferences: 0,
        api: 'openai', responseFormat: 'url', sendN: true,
      },
      {
        id: 'minimax-h3-image', label: 'MiniMax H3 Image', sizes: minimaxSizes, price: null,
        seed: false, customSize: minimaxCustomSize, references: false, requires: false, maxReferences: 0,
        api: 'openai', responseFormat: 'url', sendN: true,
      },
      {
        id: 'qwen-image-3.0-pro', label: 'Qwen-Image 3.0 Pro', sizes: dsSizes, price: 0.50,
        seed: true, customSize: qwenCustomSize, references: false, requires: false, maxReferences: 0,
        api: 'openai', responseFormat: 'url', sendN: true,
      },
      {
        id: 'qwen-image-3.0', label: 'Qwen-Image 3.0', sizes: dsSizes, price: 0.18,
        seed: true, customSize: qwenCustomSize, references: false, requires: false, maxReferences: 0,
        api: 'openai', responseFormat: 'url', sendN: true,
      },
      {
        id: 'ming-image-0.1-design-layer', label: 'Ming-Image 0.1 Design Layer', sizes: mingLayerSizes, price: null,
        seed: false, customSize: null, references: true, requires: true, maxReferences: 1,
        api: 'openai-edits', responseFormat: 'url', sendN: false, sendSize: true, maxCount: 1,
      },
      {
        id: 'qwen-image-2.0-pro', label: 'Qwen-Image 2.0 Pro', sizes: qwen20Sizes, price: 0.50,
        seed: true, customSize: qwenCustomSize, references: false, requires: false, maxReferences: 0,
        api: 'openai', responseFormat: 'url', sendN: true,
      },
      {
        id: 'ming-image-0.1-design', label: 'Ming-Image 0.1 Design', sizes: mingDesignSizes, price: null,
        seed: false, customSize: null, references: false, requires: false, maxReferences: 0,
        api: 'openai', responseFormat: null, sendN: false, sendSize: false,
      },
      {
        id: 'qwen-image-2.0', label: 'Qwen-Image 2.0', sizes: qwen20Sizes, price: 0.20,
        seed: false, customSize: qwenCustomSize, references: false, requires: false, maxReferences: 0,
        api: 'openai', responseFormat: 'url', sendN: true,
      },
      {
        id: 'wan2.6-t2i', label: 'Wan 2.6 T2I', sizes: wan26Sizes, price: 0.016,
        seed: false, customSize: null, references: false, requires: false, maxReferences: 0,
        api: 'openai', responseFormat: 'url', sendN: true,
      },
      {
        id: 'wan2.7-image', label: 'Wan 2.7 Image', sizes: dsSizes, price: 0.20,
        seed: false, customSize: wan27CustomSize, references: false, requires: false, maxReferences: 0,
        api: 'openai', responseFormat: 'url', sendN: true,
      },
      {
        id: 'qwen-image-max', label: 'Qwen-Image Max', sizes: qwenClassicSizes, price: 0.50,
        seed: false, customSize: null, references: false, requires: false, maxReferences: 0,
        api: 'openai', responseFormat: 'url', sendN: true,
      },
      {
        id: 'qwen-image-plus', label: 'Qwen-Image Plus', sizes: qwenClassicSizes, price: 0.20,
        seed: false, customSize: null, references: false, requires: false, maxReferences: 0,
        api: 'openai', responseFormat: 'url', sendN: true,
      },
      {
        id: 'z-image-turbo', label: 'Z-Image Turbo', sizes: dsSizes, price: 0.10,
        seed: false, customSize: null, references: false, requires: false, maxReferences: 0,
        api: 'dashscope', responseFormat: null, sendN: false,
      },
    ];

    assert.equal(antdigital.models.length, 13);
    assert.equal(new Set(antdigital.models.map(model => model.id)).size, 13, 'catalogue must expose 13 unique models');
    assert.deepEqual(antdigital.models.map(model => model.id), expectedModels.map(model => model.id));
    assert.deepEqual(antdigital.models.map(model => model.label), expectedModels.map(model => model.label));
    for (const [index, expected] of expectedModels.entries()) {
      const model = antdigital.models[index];
      const internal = antdigitalConfig.models.find(item => item.id === expected.id);
      assert.ok(internal, expected.id + ' internal config');
      assert.deepEqual(
        model.sizes.map(size => [size.tier, size.ratio, size.width, size.height]),
        expected.sizes,
        expected.id + ' size catalogue',
      );
      assert.equal(model.unitPriceCny, expected.price, expected.id + ' unit price');
      assert.ok(model.sizes.every(size => size.unitPriceCny === expected.price), expected.id + ' per-size price');
      assert.equal(model.priceByQualityCny, null);
      assert.equal(model.priceByQualityUsd, null);
      assert.equal(model.supportsAutoSize, false, expected.id + ' must not expose auto');
      assert.deepEqual(model.customSize, expected.customSize, expected.id + ' customSize');
      assert.equal(model.supportsSeed, expected.seed, expected.id + ' seed');
      assert.equal(model.supportsReferences, expected.references, expected.id + ' supportsReferences');
      assert.equal(model.requiresReferences, expected.requires, expected.id + ' requiresReferences');
      assert.equal(model.maxReferences, expected.maxReferences, expected.id + ' maxReferences');
      assert.equal(model.maxCount, expected.maxCount ?? null, expected.id + ' maxCount');
      assert.equal(model.async, false);
      assert.equal(model.supportsNegative, false);
      assert.deepEqual(model.qualities, []);
      assert.deepEqual(model.outputFormats, []);
      assert.deepEqual(model.backgrounds, []);
      assert.equal(internal.api, expected.api, expected.id + ' api');
      assert.equal(internal.responseFormat, expected.responseFormat, expected.id + ' responseFormat');
      assert.equal(internal.sendN, expected.sendN, expected.id + ' sendN');
      assert.equal(internal.sendSize, expected.sendSize ?? true, expected.id + ' sendSize');
      assert.equal(internal.maxCount, expected.maxCount ?? null, expected.id + ' internal maxCount');
      for (const field of ['api', 'responseFormat', 'sendN', 'sendSize', 'dashscopeBaseUrl']) {
        assert.equal(field in model, false, expected.id + ' must not expose ' + field);
      }
    }

    const start = async (payload) => (await json('/api/generate', {
      providerId: 'antdigital', ...payload,
    }, 202)).jobId;
    const finish = id => poll(() => json('/api/jobs/' + id), job => ['succeeded', 'failed'].includes(job.state));
    const run = async (payload) => finish(await start(payload));
    const reset = () => { calls.length = 0; downloads.length = 0; };

    // 1) OpenAI-compatible generations: URL response, count 2, seed, fixed price,
    //    merged usage, download, history and auto-gallery.
    reset();
    const firstId = await start({
      modelId: 'qwen-image-3.0',
      prompt: ' 窗台上的橘猫 ',
      width: 1344,
      height: 768,
      count: 2,
    });
    const first = await finish(firstId);
    assert.equal(first.state, 'succeeded');
    assert.equal(calls.length, 2, 'count 2 becomes two independent n=1 generation requests');
    assert.equal(downloads.length, 2, 'each generated URL is downloaded before the job finishes');
    for (const call of calls) {
      assert.equal(call.method, 'POST');
      assert.equal(call.url, openaiEndpoint);
      assert.equal(call.authorization, 'Bearer ' + providerKey);
      assert.equal(call.contentType, 'application/json');
      assert.deepEqual(Object.keys(call.body).sort(), ['model', 'n', 'prompt', 'response_format', 'seed', 'size']);
      assert.equal(call.body.model, 'qwen-image-3.0');
      assert.equal(call.body.prompt, '窗台上的橘猫');
      assert.equal(call.body.n, 1);
      assert.equal(call.body.size, '1344x768');
      assert.equal(call.body.response_format, 'url');
    }
    const seeds = calls.map(call => call.body.seed).sort((a, b) => a - b);
    assert.ok(Number.isInteger(seeds[0]) && seeds[0] >= 0 && seeds[1] <= 2147483647);
    assert.equal(seeds[1], (seeds[0] + 1) % 2147483648, 'per-image seeds derive from the server base seed');
    assert.equal(first.costCny, 0.36, '0.18 CNY × 2 returned images');
    assert.deepEqual(first.usage, {
      generated_images: 2,
      total_tokens: 200,
      input_tokens: 80,
      output_tokens: 120,
      input_tokens_details: { image_tokens: 0, text_tokens: 80 },
    });
    assert.equal(first.images.length, 2);
    const archived = await poll(
      () => json('/api/jobs/' + firstId),
      job => job.images.length === 2 && job.images.every(item => item.workId),
    );
    await image(archived.images[0].url, 'image/png', png);
    await image(archived.images[1].url, 'image/png', png);
    const { images: history } = await poll(
      () => json('/api/history'),
      data => data.images.some(item => item.jobId === firstId),
    );
    assert.ok(history.some(item => item.jobId === firstId && item.prompt === '窗台上的橘猫' && item.hadReferences === false));
    await studio.finishArchiveWrites();
    const synced = await json('/api/gallery/synced');
    for (const [index, item] of archived.images.entries()) {
      assert.equal(synced.works[firstId + ':' + index], item.workId);
    }

    // 2) Ming-Image 0.1 Design only sends model/prompt: no n, no size, no
    //    response_format. count still fans out into independent requests and
    //    b64_json results are accepted.
    reset();
    const mingDesign = await run({
      modelId: 'ming-image-0.1-design',
      prompt: '生成一个香蕉',
      width: 1280,
      height: 1280,
      count: 1,
    });
    assert.equal(mingDesign.state, 'succeeded');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, openaiEndpoint);
    assert.equal(calls[0].authorization, 'Bearer ' + providerKey);
    assert.deepEqual(calls[0].body, {
      model: 'ming-image-0.1-design',
      prompt: '生成一个香蕉',
    });
    assert.equal(mingDesign.costCny, null);
    assert.equal(mingDesign.images.length, 1);
    assert.equal(downloads.length, 0, 'b64_json results need no download');
    await image(mingDesign.images[0].url, 'image/png', png);

    reset();
    const mingDesignTwice = await run({
      modelId: 'ming-image-0.1-design',
      prompt: '生成两张香蕉',
      width: 1280,
      height: 1280,
      count: 2,
    });
    assert.equal(mingDesignTwice.state, 'succeeded');
    assert.equal(calls.length, 2, 'count 2 becomes two independent requests');
    for (const call of calls) {
      assert.deepEqual(call.body, { model: 'ming-image-0.1-design', prompt: '生成两张香蕉' });
    }
    assert.equal(mingDesignTwice.images.length, 2);

    // 3) DashScope multimodal for z-image-turbo: URL, data URL and data[] fallback.
    reset();
    const zUrl = await run({
      modelId: 'z-image-turbo',
      prompt: '国风山水',
      width: 1344,
      height: 768,
      count: 1,
    });
    assert.equal(zUrl.state, 'succeeded');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, dashscopeEndpoint);
    assert.equal(calls[0].authorization, 'Bearer ' + providerKey);
    assert.equal(calls[0].contentType, 'application/json');
    assert.deepEqual(calls[0].body, {
      model: 'z-image-turbo',
      input: { messages: [{ role: 'user', content: [{ text: '国风山水' }] }] },
      parameters: { size: '1344*768', prompt_extend: false },
    });
    assert.equal(zUrl.costCny, 0.1, 'z-image with prompt_extend:false is 0.10 CNY');
    assert.equal(zUrl.images.length, 1);
    assert.equal(downloads.length, 1);
    assert.deepEqual(zUrl.usage, { image_count: 1, width: 1344, height: 768 });
    await image(zUrl.images[0].url, 'image/png', png);

    reset();
    const zData = await run({
      modelId: 'z-image-turbo',
      prompt: 'mock-dashscope-data',
      width: 1024,
      height: 1024,
      count: 1,
    });
    assert.equal(zData.state, 'succeeded');
    assert.equal(downloads.length, 0, 'data URL output is decoded locally');
    assert.equal(zData.images.length, 1);
    await image(zData.images[0].url, 'image/png', png);

    reset();
    const zFallback = await run({
      modelId: 'z-image-turbo',
      prompt: 'mock-dashscope-fallback',
      width: 1024,
      height: 1024,
      count: 1,
    });
    assert.equal(zFallback.state, 'succeeded');
    assert.equal(downloads.length, 1, 'data[] fallback URL is downloaded');
    assert.equal(zFallback.images.length, 1);
    await image(zFallback.images[0].url, 'image/png', png);

    // 4) Ming layer: multipart image[], no n, explicit response_format:url and
    //    every returned layer (3 mixed url/b64 items) kept and archived.
    reset();
    const layerId = await start({
      modelId: 'ming-image-0.1-design-layer',
      prompt: '分三层',
      width: 1024,
      height: 1024,
      count: 1,
      images: [refImage],
    });
    const layer = await finish(layerId);
    assert.equal(layer.state, 'succeeded');
    assert.equal(calls.length, 1);
    const layerCall = calls[0];
    assert.equal(layerCall.url, editsEndpoint);
    assert.equal(layerCall.method, 'POST');
    assert.equal(layerCall.authorization, 'Bearer ' + providerKey);
    assert.equal(layerCall.contentType, undefined, 'multipart requests let fetch set the boundary');
    assert.ok(layerCall.form, 'layer requests must use multipart/form-data');
    assert.equal(layerCall.form.get('model'), 'ming-image-0.1-design-layer');
    assert.equal(layerCall.form.get('prompt'), '分三层');
    assert.equal(layerCall.form.get('size'), '1024x1024');
    assert.equal(layerCall.form.get('n'), null);
    assert.equal(layerCall.form.get('response_format'), 'url');
    assert.equal(layerCall.form.get('watermark'), null);
    assert.equal(layerCall.form.get('image'), null, 'the reference field is image[]');
    const uploaded = layerCall.form.get('image[]');
    assert.ok(uploaded && typeof uploaded === 'object', 'image[] must carry the reference file');
    assert.deepEqual(Buffer.from(await uploaded.arrayBuffer()), png);
    assert.equal(layer.costCny, null);
    assert.equal(layer.images.length, 3, 'all returned layer images are kept');
    assert.equal(downloads.length, 2, 'two URL layers are downloaded, the b64 layer is decoded locally');
    assert.deepEqual(layer.usage, { input_tokens: 20, output_tokens: 40, output_image_count: 3 });
    for (const item of layer.images) await image(item.url, 'image/png', png);
    const archivedLayer = await poll(
      () => json('/api/jobs/' + layerId),
      job => job.images.length === 3 && job.images.every(item => item.workId),
    );
    await studio.finishArchiveWrites();
    const layerSynced = await json('/api/gallery/synced');
    for (const [index, item] of archivedLayer.images.entries()) {
      assert.equal(layerSynced.works[layerId + ':' + index], item.workId, 'layer ' + index + ' archived');
    }

    reset();
    const layerUrl = await run({
      modelId: 'ming-image-0.1-design-layer',
      prompt: 'mock-edits-url',
      width: 2048,
      height: 2048,
      count: 1,
      images: [refImage],
    });
    assert.equal(layerUrl.state, 'succeeded');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].form.get('size'), '2048x2048');
    assert.equal(calls[0].form.get('response_format'), 'url');
    assert.equal(layerUrl.images.length, 3);
    assert.equal(downloads.length, 3, 'URL layer results are downloaded');
    for (const item of layerUrl.images) await image(item.url, 'image/png', png);

    // 5) Reference capability rejections happen before any upstream request.
    reset();
    const noReference = await json('/api/generate', {
      providerId: 'antdigital',
      modelId: 'ming-image-0.1-design-layer',
      prompt: '分三层',
      width: 1024,
      height: 1024,
    }, 400);
    assert.equal(noReference.error.code, 'BAD_REQUEST');
    assert.match(noReference.error.message, /需要提供 1 张参考图/);

    const tooManyReferences = await json('/api/generate', {
      providerId: 'antdigital',
      modelId: 'ming-image-0.1-design-layer',
      prompt: '分三层',
      width: 1024,
      height: 1024,
      images: [refImage, refImage],
    }, 400);
    assert.equal(tooManyReferences.error.code, 'BAD_REQUEST');
    assert.match(tooManyReferences.error.message, /最多支持 1 张参考图/);

    const tooManyForLayer = await json('/api/generate', {
      providerId: 'antdigital',
      modelId: 'ming-image-0.1-design-layer',
      prompt: '分三层',
      width: 1024,
      height: 1024,
      count: 2,
      images: [refImage],
    }, 400);
    assert.equal(tooManyForLayer.error.code, 'BAD_REQUEST');
    assert.match(tooManyForLayer.error.message, /count/);

    for (const [modelId, width, height] of [
      ['minimax-h3-image-highspeed', 1024, 1024],
      ['qwen-image-3.0-pro', 1024, 1024],
      ['ming-image-0.1-design', 1280, 1280],
      ['z-image-turbo', 1024, 1024],
    ]) {
      const textOnly = await json('/api/generate', {
        providerId: 'antdigital',
        modelId,
        prompt: '带参考图的文生图',
        width,
        height,
        images: [refImage],
      }, 400);
      assert.equal(textOnly.error.code, 'BAD_REQUEST', modelId);
      assert.match(textOnly.error.message, /仅支持文生图，不支持参考图/, modelId);
    }
    assert.equal(calls.length, 0, 'rejected references must never reach the upstream endpoint');

    // 6) auto is not offered by any AntDigital model.
    reset();
    const auto = await json('/api/generate', {
      providerId: 'antdigital',
      modelId: 'minimax-h3-image',
      prompt: '不提供 auto',
      size: 'auto',
      count: 1,
    }, 400);
    assert.equal(auto.error.code, 'BAD_REQUEST');
    assert.equal(calls.length, 0);

    // 7) Custom size boundaries per family.
    const acceptedCustom = [
      ['qwen-image-3.0-pro', 1500, 1000, 0.50, true],
      ['qwen-image-3.0-pro', 2688, 1536, 0.50, true],
      ['qwen-image-3.0', 512, 512, 0.18, true],
      ['qwen-image-2.0', 2048, 1024, 0.20, false],
      ['wan2.7-image', 768, 768, 0.20, false],
      ['wan2.7-image', 2688, 1536, 0.20, false],
      ['wan2.7-image', 2560, 1440, 0.20, false],
      ['minimax-h3-image', 7104, 2368, null, false],
    ];
    for (const [modelId, width, height, price, sendsSeed] of acceptedCustom) {
      reset();
      const custom = await run({
        modelId,
        prompt: `自定义 ${width}x${height}`,
        width,
        height,
        count: 1,
      });
      assert.equal(custom.state, 'succeeded', `${modelId} custom ${width}x${height}`);
      assert.equal(calls.length, 1);
      assert.equal(calls[0].url, openaiEndpoint);
      assert.equal(calls[0].body.size, `${width}x${height}`);
      assert.equal(calls[0].body.response_format, 'url');
      assert.equal(calls[0].body.seed !== undefined, sendsSeed, `${modelId} seed presence`);
      assert.equal(custom.costCny, price, `${modelId} custom cost`);
    }

    reset();
    const rejectedCustom = [
      ['qwen-image-3.0-pro', 511, 512, 'below minPixels'],
      ['qwen-image-3.0-pro', 2048, 2049, 'above qwen maxPixels'],
      ['wan2.7-image', 767, 768, 'below wan2.7 minPixels'],
      ['minimax-h3-image', 6000, 1500, 'ratio above 3:1'],
      ['minimax-h3-image', 5000, 5000, 'pixels above 20,000,000'],
      ['wan2.6-t2i', 1024, 1024, 'no custom size support'],
      ['ming-image-0.1-design', 512, 512, 'no custom size support'],
      ['z-image-turbo', 512, 512, 'no custom size support'],
    ];
    for (const [modelId, width, height, label] of rejectedCustom) {
      const bad = await json('/api/generate', {
        providerId: 'antdigital',
        modelId,
        prompt: '拒绝 ' + label,
        width,
        height,
        count: 1,
      }, 400);
      assert.equal(bad.error.code, 'BAD_REQUEST', label);
      const ratioRange = modelId === 'minimax-h3-image' ? '1:3–3:1'
        : (modelId.startsWith('qwen-') || modelId === 'wan2.7-image') ? '1:8–8:1' : null;
      if (ratioRange) assert.ok(bad.error.message.includes(ratioRange), label + ' uses the real ratio range');
    }
    assert.equal(calls.length, 0, 'rejected sizes must never reach the upstream endpoint');

    // 8) Error mapping and single 429 retry.
    reset();
    const blocked = await run({ modelId: 'qwen-image-2.0', prompt: 'mock-blocked', width: 1024, height: 1024, count: 1 });
    assert.equal(blocked.state, 'failed');
    assert.equal(blocked.error.code, 'CONTENT_BLOCKED');
    assert.match(blocked.error.message, /审核/);
    assert.equal(downloads.length, 0);

    reset();
    const quota = await run({ modelId: 'qwen-image-plus', prompt: 'mock-quota', width: 1664, height: 928, count: 1 });
    assert.equal(quota.state, 'failed');
    assert.equal(quota.error.code, 'QUOTA_EXCEEDED');

    reset();
    const timedOut = await run({ modelId: 'qwen-image-2.0', prompt: 'mock-timeout', width: 1024, height: 1024, count: 1 });
    assert.equal(timedOut.state, 'failed');
    assert.equal(timedOut.error.code, 'TIMEOUT');

    reset();
    const down = await run({ modelId: 'qwen-image-2.0', prompt: 'mock-server-error', width: 1024, height: 1024, count: 1 });
    assert.equal(down.state, 'failed');
    assert.equal(down.error.code, 'PROVIDER_ERROR');
    assert.equal(calls.length, 1, 'non-429 failures are never retried');

    reset();
    const denied = await run({ modelId: 'qwen-image-2.0', prompt: 'mock-auth-error', width: 1024, height: 1024, count: 1 });
    assert.equal(denied.state, 'failed');
    assert.equal(denied.error.code, 'AUTH_FAILED');
    assert.equal(denied.error.message.includes(providerKey), false, 'error text must not leak the API key');
    assert.equal(calls.length, 1);

    reset();
    const badRequest = await run({ modelId: 'qwen-image-2.0', prompt: 'mock-bad-request', width: 1024, height: 1024, count: 1 });
    assert.equal(badRequest.state, 'failed');
    assert.equal(badRequest.error.code, 'BAD_REQUEST');

    // DashScope-only z-image reports top-level {request_id, code, message}.
    reset();
    const dsBlocked = await run({ modelId: 'z-image-turbo', prompt: 'mock-dashscope-blocked', width: 1024, height: 1024, count: 1 });
    assert.equal(dsBlocked.state, 'failed');
    assert.equal(dsBlocked.error.code, 'CONTENT_BLOCKED');
    assert.equal(calls.length, 1, 'content rejection is not retried');

    reset();
    const dsInfringe = await run({ modelId: 'z-image-turbo', prompt: 'mock-dashscope-infringe', width: 1024, height: 1024, count: 1 });
    assert.equal(dsInfringe.state, 'failed');
    assert.equal(dsInfringe.error.code, 'CONTENT_BLOCKED');

    reset();
    const dsInvalid = await run({ modelId: 'z-image-turbo', prompt: 'mock-dashscope-invalid', width: 1024, height: 1024, count: 1 });
    assert.equal(dsInvalid.state, 'failed');
    assert.equal(dsInvalid.error.code, 'BAD_REQUEST');

    reset();
    rateOnceCalls = 0;
    const retried = await run({ modelId: 'qwen-image-2.0', prompt: 'mock-rate-once', width: 1024, height: 1024, count: 1 });
    assert.equal(retried.state, 'succeeded');
    assert.equal(calls.length, 2, '429 is retried exactly once');
    assert.equal(retried.costCny, 0.2);
    assert.equal(retried.images.length, 1);

    reset();
    const rateTwice = await run({ modelId: 'qwen-image-2.0', prompt: 'mock-rate-twice', width: 1024, height: 1024, count: 1 });
    assert.equal(rateTwice.state, 'failed');
    assert.equal(rateTwice.error.code, 'RATE_LIMITED');
    assert.equal(calls.length, 2, 'a second 429 is not retried again');

    // 9) count requests run independently with concurrency 4.
    reset();
    maxActivePosts = 0;
    const slow = await run({ modelId: 'wan2.6-t2i', prompt: 'mock-slow', width: 1280, height: 1280, count: 5 });
    assert.equal(slow.state, 'succeeded');
    assert.equal(calls.length, 5, 'count 5 becomes five independent requests');
    assert.equal(maxActivePosts, 4, 'generation requests use concurrency 4');
    assert.equal(downloads.length, 5);
    assert.equal(slow.images.length, 5);
    assert.equal(slow.costCny, 0.08, '0.016 CNY × 5 returned images');
    assert.deepEqual(slow.usage, {
      generated_images: 5,
      total_tokens: 500,
      input_tokens: 200,
      output_tokens: 300,
      input_tokens_details: { image_tokens: 0, text_tokens: 200 },
    });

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

  test('antdigital exposes 13 image models across three request shapes with offline mocks', { timeout: 60000 }, async (t) => {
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
