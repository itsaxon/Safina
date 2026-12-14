import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import timers from 'node:timers/promises';
import { makeStill } from '../src/main/video-images';
import { newFile, VideoStorage } from '../src/main/video-storage';

// No upstream adapters or real keys. The only catalogue entry is Flare 1K LOW.
const model = 'gpt-image-2.5-flare';
const size = { ratio: '9:16', tier: '1K', width: 864, height: 1536 };
const job = { kind: 'image' as const, prompt: '雨后安静的街道', ratio: '9:16' as const, references: [] as string[] };
const pixel = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const route = '/api/jobs/local-job';
const image = route + '/images/0';
const cancel = route + '/cancel';
const providers = (keyPresent = true) => ({
  defaultProvider: 'openai', defaultModel: model,
  providers: [{ id: 'openai', keyPresent, models: [{ id: model, sizes: [size], qualities: ['low'] }] }],
});

async function fixture(t: TestContext) {
  const root = await fs.mkdtemp(path.join(__dirname, 'video-images-'));
  t.after(async () => {
    assert.equal(path.dirname(root), __dirname);
    await fs.rm(root, { recursive: true, force: true, maxRetries: 3 });
  });
  const storage = new VideoStorage(root);
  await storage.ready();
  t.mock.method(globalThis, 'fetch', () => assert.fail('No network calls allowed'));
  t.mock.method(timers, 'setTimeout', async (_ms: number, _value: unknown, options?: { signal?: AbortSignal }) => {
    options?.signal?.throwIfAborted();
  });
  return storage;
}

function studio(storage: VideoStorage, intercept?: (pathname: string, stop: () => void) => Response | undefined) {
  const controller = new AbortController();
  const calls: string[] = [];
  const progress: number[] = [];
  const references: string[] = [];
  const request = async (req: Request) => {
    const { pathname } = new URL(req.url);
    assert.equal(req.url, 'safine-media://studio' + pathname);
    assert.equal(req.headers.get('authorization'), null);
    assert.equal(req.method, pathname === '/api/generate' || pathname === cancel ? 'POST' : 'GET');
    calls.push(pathname);
    if (pathname === '/api/generate') {
      const payload = await req.json() as Record<string, unknown>;
      assert.deepEqual(payload, {
        providerId: 'openai', modelId: model, width: 864, height: 1536, count: 1,
        prompt: job.prompt, quality: 'low', images: payload.images,
      });
      assert.ok(Array.isArray(payload.images));
      references.push(...payload.images);
    }
    const override = intercept?.(pathname, () => controller.abort());
    if (override) return override;
    switch (pathname) {
      case '/api/providers': return Response.json(providers());
      case '/api/generate': return Response.json({ jobId: 'local-job' }, { status: 202 });
      case route: return Response.json({ state: 'succeeded', images: [{ url: image }] });
      case image: return new Response(Buffer.from(pixel, 'base64'), { headers: { 'content-type': 'image/png; charset=binary' } });
      case cancel: return Response.json({ ok: true });
      default: return assert.fail('Unexpected private route: ' + pathname);
    }
  };
  return {
    calls, progress, references, controller,
    run: (patch: Partial<Parameters<typeof makeStill>[0]> = {}) =>
      makeStill({ ...job, ...patch }, storage, request, controller.signal, n => progress.push(n)),
  };
}

test('image step submits local references, reports progress and saves a private copy', async t => {
  const storage = await fixture(t);
  const reference = newFile('参考图', 'png');
  await fs.writeFile(storage.file(reference.id), pixel, 'base64');
  const states = ['queued', 'running'];
  const mock = studio(storage, path => {
    if (path === route && states.length) return Response.json({ state: states.shift() });
  });
  const file = await mock.run({ references: [reference.id] });
  assert.deepEqual(mock.calls, ['/api/providers', '/api/generate', route, route, route, image]);
  assert.deepEqual(mock.references, ['data:image/png;base64,' + pixel]);
  assert.ok(mock.progress.length === 2 && mock.progress[1] > mock.progress[0]);
  assert.equal(file.kind, 'image');
  assert.equal(file.name, job.prompt);
  assert.notEqual(file.id, reference.id);
  assert.equal(await fs.readFile(await storage.existing(file.id, 'image'), 'base64'), pixel);
});

test('automatic image selection uses the first configured provider and honors an explicit choice', async t => {
  const storage = await fixture(t);
  const automatic = studio(storage, p => p === '/api/providers'
    ? Response.json({ providers: providers().providers }) : undefined);
  assert.equal((await automatic.run()).kind, 'image');
  const stale = studio(storage, p => p === '/api/providers'
    ? Response.json({ ...providers(), defaultModel: 'removed' }) : undefined);
  await assert.rejects(stale.run(), /默认图像模型/);
  assert.deepEqual(stale.calls, ['/api/providers']);
});

test('invalid settings, unsupported aspect and invalid references never enqueue', async t => {
  const storage = await fixture(t);
  const noKey = studio(storage, path => path === '/api/providers' ? Response.json(providers(false)) : undefined);
  await assert.rejects(noKey.run(), /密钥/);
  assert.deepEqual(noKey.calls, ['/api/providers']);
  const mock = studio(storage);
  const large = newFile('oversize', 'png');
  await fs.writeFile(storage.file(large.id), '');
  await fs.truncate(storage.file(large.id), 16 * 1024 * 1024 + 1);
  await assert.rejects(mock.run({ prompt: '  ' }), /提示词/);
  await assert.rejects(mock.run({ ratio: '1:1' }), /画幅/);
  await assert.rejects(mock.run({ references: Array(5).fill(large.id) }), /4 张/);
  await assert.rejects(mock.run({ references: ['../local.png'] }), /无效/);
  await assert.rejects(mock.run({ references: [newFile('music', 'mp3').id] }), /格式不匹配/);
  await assert.rejects(mock.run({ references: [large.id] }), /16 MB/);
  assert.ok(mock.calls.every(path => path === '/api/providers'));
});

test('spending cap and queue failures surface without any retry or saved file', async t => {
  const storage = await fixture(t);
  for (const [code, status] of [['SPEND_LIMIT', 402], ['RATE_LIMITED', 429]] as const) {
    const mock = studio(storage, path => {
      if (path === '/api/generate') return Response.json({ error: { code, message: code } }, { status });
    });
    await assert.rejects(mock.run(), { message: code });
    assert.deepEqual(mock.calls, ['/api/providers', '/api/generate']);
  }
  const failed = studio(storage, path => {
    if (path === route) return Response.json({ state: 'failed', error: { message: '模型未返回结果' } });
  });
  await assert.rejects(failed.run(), /模型未返回结果/);
  assert.ok(!failed.calls.includes(image));
  assert.deepEqual(await fs.readdir(storage.folder), []);
});

test('cancellation before submission, during polling and during image transfer never leaves a file', async t => {
  const storage = await fixture(t);
  const early = studio(storage);
  early.controller.abort();
  await assert.rejects(early.run(), { name: 'AbortError' });
  assert.deepEqual(early.calls, []);
  for (const boundary of ['/api/providers', '/api/generate', route, image, 'bytes']) {
    const mock = studio(storage, (path, stop) => {
      if (path === boundary) stop();
      if (boundary === 'bytes' && path === image) {
        const res = new Response(Buffer.from(pixel, 'base64'), { headers: { 'content-type': 'image/png' } });
        const read = res.arrayBuffer.bind(res);
        res.arrayBuffer = async () => { const data = await read(); stop(); return data; };
        return res;
      }
    });
    await assert.rejects(mock.run(), { name: 'AbortError' }, boundary);
    if (boundary === '/api/providers') assert.deepEqual(mock.calls, ['/api/providers']);
    else assert.equal(mock.calls.at(-1), cancel);
    if (boundary === route) assert.ok(!mock.calls.includes(image));
    assert.deepEqual(await fs.readdir(storage.folder), []);
  }
});

test('malformed job responses, missing images and invalid downloads fail promptly', async t => {
  const storage = await fixture(t);
  const cases: [string, Response, RegExp][] = [
    ['/api/generate', Response.json({}), /任务编号/],
    [route, Response.json({ state: 'succeeded', images: [] }), /未返回图片/],
    [route, Response.json({ state: 'invalid' }), /任务状态/],
    [image, new Response('not an image', { headers: { 'content-type': 'text/html' } }), /图片格式/],
    [image, new Response('{"error":"upstream"}', { headers: { 'content-type': 'image/png' } }), /图片格式/],
    [image, new Response(null, { headers: { 'content-type': 'image/png' } }), /空图片/],
  ];
  for (const [target, response, error] of cases) {
    const mock = studio(storage, path => path === target ? response : undefined);
    await assert.rejects(mock.run(), error);
    assert.ok(mock.calls.filter(path => path === route).length <= 1);
    assert.deepEqual(await fs.readdir(storage.folder), []);
  }
});
