import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import timers from 'node:timers/promises';
import { cancelVideo, startVideo, waitVideo, VideoProviderError, type VideoRequest } from '../src/main/video-providers';
import { defaultVideoProvider, resolutions, videoModels, videoProviderNames, type VideoProvider } from '../src/shared/video';

const fixture = 'offline-placeholder';
const icon = path.resolve('build/icon.png');
const rgb = path.resolve('tests/fixtures/inspiration.png');
const signal = new AbortController().signal;
const request = (provider: VideoProvider): VideoRequest => ({
  provider, model: videoModels[provider].id, prompt: 'Test', ratio: '16:9', duration: 5, references: [],
});
const json = (body: object, status = 200) => new Response(JSON.stringify(body), { status });
const arkUrl = 'https://ark-content-generation-cn-beijing.tos-cn-beijing.volces.com/result.mp4';
const tokenPlanBase = 'https://token-plan.cn-beijing.maas.aliyuncs.com/api/v1';
const tokenPlanCreate = tokenPlanBase + '/services/aigc/video-generation/video-synthesis';
const ready = (url = arkUrl) => json({ status: 'succeeded', content: { video_url: url } });
const readyDashscope = (url: string) => json({ output: { task_status: 'SUCCEEDED', video_url: url } });

// Every request, including CDN downloads, stays inside this process.
function mockHttp(t: TestContext, ...responses: Response[]) {
  const calls: { url: string; init: RequestInit }[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const response = responses.shift();
    if (!response) throw Error('Offline network failure ' + fixture);
    return response;
  });
  return calls;
}

async function output(t: TestContext) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'safina-video-offline-'));
  t.after(async () => {
    assert.equal(path.dirname(root), path.resolve(os.tmpdir()));
    await fs.rm(root, { recursive: true, force: true });
  });
  return path.join(root, 'out.mp4');
}

// Container structure only. No encoded media and no external service.
function box(type: string) {
  const data = Buffer.alloc(16);
  data.writeUInt32BE(data.length);
  data.write(type, 4);
  return data;
}
const container = Buffer.concat(['ftyp', 'mdat', 'moov'].map(box));
const video = (bytes = container, length = bytes.length) => new Response(Uint8Array.from(bytes), {
  headers: { 'Content-Type': 'video/mp4', 'Content-Length': String(length) },
});

test('the video studio exposes only Volcengine Ark, Bailian and Bailian Token Plan', () => {
  assert.deepEqual(Object.keys(videoModels), ['ark', 'wan', 'bailian-token-plan']);
  assert.deepEqual(Object.keys(videoProviderNames), ['ark', 'wan', 'bailian-token-plan']);
  assert.equal(videoModels.ark.env, 'ARK_API_KEY');
  assert.equal(videoModels.wan.env, 'DASHSCOPE_API_KEY');
  assert.equal(videoModels['bailian-token-plan'].env, 'QWEN_TOKEN_PLAN_INDIVIDUAL_CN_API_KEY');
  assert.equal(videoModels.wan.id, 'happywan');
  assert.equal(videoModels['bailian-token-plan'].id, 'happywan');
  assert.deepEqual(resolutions['bailian-token-plan'], ['720P', '480P', '1080P']);
  assert.equal(videoProviderNames['bailian-token-plan'].zh, '阿里云百炼 Token Plan');
  assert.equal(videoProviderNames.wan.zh, '阿里云百炼');
  assert.equal((videoModels as Record<string, unknown>).minimax, undefined);
});

test('resolutions use provider-specific spelling before submission', async t => {
  const calls = mockHttp(t, json({ id: 'a' }), json({ output: { task_id: 'b' } }), json({ output: { task_id: 'c' } }));
  for (const [provider, resolution] of [['ark', '1080p'], ['wan', '1080P'], ['bailian-token-plan', '1080P']] as const) {
    await startVideo({ ...request(provider), resolution }, fixture, signal);
    const body = JSON.parse(String(calls.at(-1)!.init.body));
    assert.equal(body.parameters?.resolution ?? body.resolution, resolution);
  }
  await assert.rejects(startVideo({ ...request('wan'), resolution: '2K' }, fixture, signal), /分辨率/);
  await assert.rejects(startVideo({ ...request('bailian-token-plan'), resolution: '1080p' }, fixture, signal), /分辨率/);
  assert.equal(calls.length, 3);
});

test('text requests use the documented models, service routes, audio and ratios', async t => {
  const calls = mockHttp(t, json({ id: 'ark-1' }), json({ output: { task_id: 'wan-1' } }), json({ output: { task_id: 'tp-1' } }));
  const workspace = process.env.DASHSCOPE_WORKSPACE_ID;
  process.env.DASHSCOPE_WORKSPACE_ID = 'ws-offline';
  t.after(() => {
    if (workspace === undefined) delete process.env.DASHSCOPE_WORKSPACE_ID;
    else process.env.DASHSCOPE_WORKSPACE_ID = workspace;
  });
  for (const provider of ['ark', 'wan', 'bailian-token-plan'] as const) {
    assert.equal(await startVideo({ ...request(provider), audio: false }, fixture, signal),
      provider === 'bailian-token-plan' ? 'tp-1' : provider + '-1');
  }
  assert.deepEqual(calls.map(c => c.url), [
    'https://ark.cn-beijing.volces.com/api/v3/contents/generations/tasks',
    'https://ws-offline.cn-beijing.maas.aliyuncs.com/api/v1/services/aigc/video-generation/video-synthesis',
    tokenPlanCreate,
  ]);
  for (const { init } of calls) {
    assert.equal(init.method, 'POST');
    assert.equal(init.redirect, 'error');
    assert.equal(new Headers(init.headers).get('Authorization'), 'Bearer ' + fixture);
  }
  assert.equal(new Headers(calls[1].init.headers).get('X-DashScope-Async'), 'enable');
  assert.equal(new Headers(calls[2].init.headers).get('X-DashScope-Async'), 'enable');
  const content = [{ type: 'text', text: 'Test' }];
  const dashscopeBody = (resolution: string) => ({
    model: 'happywan', input: { prompt: 'Test' },
    parameters: { reference_task_type: 'auto', duration: 5, resolution, ratio: '16:9', audio: false },
  });
  assert.deepEqual(calls.map(c => JSON.parse(String(c.init.body))), [
    { model: 'doubao-seedance-2-0-260128', content, duration: 5, resolution: '720p', ratio: '16:9', generate_audio: false },
    dashscopeBody('720P'),
    dashscopeBody('720P'),
  ]);
});

test('image inputs are embedded locally and distinct frame and reference roles survive', async t => {
  const calls = mockHttp(t, json({ id: 'a' }), json({ output: { task_id: 'b' } }), json({ output: { task_id: 'c' } }));
  await startVideo({ ...request('ark'), mode: 'reference', references: [icon, icon] }, fixture, signal);
  await startVideo({ ...request('wan'), mode: 'first', references: [rgb] }, fixture, signal);
  await startVideo({ ...request('bailian-token-plan'), mode: 'frames', references: [rgb, rgb] }, fixture, signal);
  for (const { init } of calls) {
    assert.match(String(init.body), /data:image\/png;base64,iVBOR/);
    assert.doesNotMatch(String(init.body), /icon\.png|inspiration\.png/);
  }
  const [ark, wan, tokenPlan] = calls.map(c => JSON.parse(String(c.init.body)));
  const roles = (x: { role: string }) => x.role;
  assert.deepEqual(ark.content.slice(1).map(roles), ['reference_image', 'reference_image']);
  assert.equal(wan.input.media[0].type, 'first_frame');
  assert.deepEqual(tokenPlan.input.media.map((m: { type: string }) => m.type), ['first_frame', 'last_frame']);
  assert.equal(tokenPlan.parameters.ratio, '16:9');
  assert.equal(tokenPlan.parameters.audio, true);
  assert.equal(tokenPlan.parameters.resolution, '720P');
});

test('invalid combinations, unavailable references and unsafe IDs fail before HTTP', async t => {
  const calls = mockHttp(t);
  const ark = request('ark');
  for (const input of [
    { ...ark, mode: 'first' as const }, { ...ark, mode: 'frames' as const, references: [icon] },
    { ...ark, duration: 16 }, { ...ark, model: 'unavailable' }, { ...ark, references: Array(10).fill(icon) },
    { ...ark, references: ['https://example.invalid/image.png'] }, { ...request('wan'), references: [icon] },
    { ...request('bailian-token-plan'), references: [icon] },
    { ...request('bailian-token-plan'), model: 'MiniMax-H3' },
  ]) await assert.rejects(startVideo(input, fixture, signal), VideoProviderError);
  await assert.rejects(startVideo(ark, fixture, AbortSignal.abort()), { name: 'AbortError' });
  await assert.rejects(waitVideo(ark, fixture, '../task', '', signal, () => {}), /ID/);
  assert.equal(calls.length, 0);
});

test('billable creation is never retried, and raw server and connection errors never escape', async t => {
  const calls = mockHttp(t, json({ error: { code: 'Unauthorized', message: fixture } }, 401));
  await assert.rejects(startVideo(request('ark'), fixture, signal), /密钥/);
  await assert.rejects(startVideo(request('ark'), fixture, signal), error =>
    error instanceof VideoProviderError && !error.retryable && !error.message.includes(fixture));
  assert.equal(calls.length, 2);
});

test('resume retries only status reads, tracks phases and downloads without credentials', async t => {
  const target = await output(t);
  const calls = mockHttp(t, json({}, 429), json({ status: 'queued' }), json({ status: 'running' }), ready(), video());
  t.mock.method(timers, 'setTimeout', async () => {});
  const phases: number[] = [];
  await waitVideo({ ...request('ark'), references: ['missing'] }, fixture, 'task-1', target, signal, n => phases.push(n));
  assert.deepEqual(phases, [5, 35, 85, 99, 100]);
  assert.equal(calls.length, 5);
  assert(calls.slice(0, 4).every(c => c.init.method === 'GET' && c.url.endsWith('/tasks/task-1')));
  const cdn = calls[4];
  assert.equal(cdn.url, arkUrl);
  assert.equal(cdn.init.credentials, 'omit');
  assert.equal(cdn.init.redirect, 'error');
  assert(!new Headers(cdn.init.headers).has('Authorization'));
  assert.deepEqual(await fs.readFile(target), container);
  assert.deepEqual(await fs.readdir(path.dirname(target)), ['out.mp4']);
});

test('Bailian and Token Plan read their nested completion payloads without overwriting an existing file', async t => {
  const target = await output(t);
  const calls = mockHttp(t,
    readyDashscope('https://dashscope-result-bj.oss-cn-beijing.aliyuncs.com/result.mp4'),
    video(), readyDashscope('https://dashscope-result-bj.oss-cn-beijing.aliyuncs.com/result-2.mp4'),
    video(Buffer.concat([container, box('free')])));
  await waitVideo(request('wan'), fixture, 'a', target, signal, () => {});
  await assert.rejects(waitVideo(request('bailian-token-plan'), fixture, 'b', target, signal, () => {}), /保存/);
  assert.match(calls[0].url, /\/api\/v1\/tasks\/a$/);
  assert.equal(calls[2].url, tokenPlanBase + '/tasks/b');
  assert.equal(calls[3].url, 'https://dashscope-result-bj.oss-cn-beijing.aliyuncs.com/result-2.mp4');
  assert.equal(new Headers(calls[2].init.headers).get('Authorization'), 'Bearer ' + fixture);
  assert.deepEqual(await fs.readFile(target), container);
  assert.deepEqual(await fs.readdir(path.dirname(target)), ['out.mp4']);
});

test('unsafe URLs, mismatched jobs, failed tasks and invalid video bodies leave no files', async t => {
  const target = await output(t);
  const calls = mockHttp(t,
    ready('http://cdn.volces.com/a'), ready('https://volces.com.invalid/a'), ready('https://127.0.0.1/a'),
    json({ status: 'succeeded', id: 'other' }), json({ status: 'failed', error: { code: 'ContentFilter', message: fixture } }),
    ready(), video(container.subarray(0, -1)), ready(), video(container, container.length + 1),
    ready(), video(container, 1e9), ready(), new Response('<html>'), ready(), video(box('ftyp')));
  for (let i = 0; i < 10; i++) {
    await assert.rejects(waitVideo(request('ark'), fixture, 'a', target, signal, () => {}), error =>
      error instanceof VideoProviderError && !error.message.includes(fixture));
  }
  assert.equal(calls.length, 15);
  assert.deepEqual(await fs.readdir(path.dirname(target)), []);
});

test('interrupting a stream removes partial files and never calls remote DELETE', async t => {
  const target = await output(t);
  const controller = new AbortController();
  let cancelled = false;
  const stream = new ReadableStream({
    start(c) { c.enqueue(box('ftyp')); },
    cancel() { cancelled = true; },
  });
  const calls = mockHttp(t, ready(), new Response(stream, { headers: { 'Content-Length': '48' } }));
  await assert.rejects(waitVideo(request('ark'), fixture, 'a', target, controller.signal, percent => {
    if (percent > 85) controller.abort();
  }), { name: 'AbortError' });
  assert.equal(cancelled, true);
  assert.equal(calls.length, 2);
  assert.deepEqual(await fs.readdir(path.dirname(target)), []);
});

test('poll deadline is recoverable and cannot start a new task', async t => {
  const calls = mockHttp(t);
  t.mock.method(AbortSignal, 'timeout', () => AbortSignal.abort());
  await assert.rejects(waitVideo(request('ark'), fixture, 'a', '', signal, () => {}), error =>
    error instanceof VideoProviderError && error.retryable && /超时/.test(error.message));
  assert.equal(calls.length, 0);
});

test('explicit cancellation only affects queued jobs and uses the provider operation', async t => {
  const calls = mockHttp(t,
    json({ status: 'running' }), ready(), json({ status: 'queued' }), new Response(null, { status: 204 }),
    json({ output: { task_status: 'PENDING' } }), json({}),
    json({ output: { task_status: 'PENDING' } }), json({}));
  assert.equal(await cancelVideo(request('ark'), fixture, 'a'), false);
  assert.equal(await cancelVideo(request('ark'), fixture, 'b'), false);
  assert.equal(await cancelVideo(request('ark'), fixture, 'c'), true);
  assert.equal(await cancelVideo(request('wan'), fixture, 'd'), true);
  assert.equal(await cancelVideo(request('bailian-token-plan'), fixture, 'e'), true);
  assert.equal(calls[3].init.method, 'DELETE');
  assert.equal(calls[3].url, 'https://ark.cn-beijing.volces.com/api/v3/contents/generations/tasks/c');
  assert.equal(calls[5].init.method, 'POST');
  assert.match(calls[5].url, /\/api\/v1\/tasks\/d\/cancel$/);
  assert.equal(calls[7].init.method, 'POST');
  assert.equal(calls[7].url, tokenPlanBase + '/tasks/e/cancel');
  assert.equal(new Headers(calls[7].init.headers).get('Authorization'), 'Bearer ' + fixture);
});

test('video default follows provider order unless a remembered provider is configured', () => {
  assert.equal(defaultVideoProvider(['ark', 'wan', 'bailian-token-plan']), 'ark');
  assert.equal(defaultVideoProvider(['wan', 'bailian-token-plan']), 'wan');
  assert.equal(defaultVideoProvider(['ark', 'wan'], 'wan'), 'wan');
  assert.equal(defaultVideoProvider(['ark', 'wan'], 'bailian-token-plan'), 'ark');
  assert.equal(defaultVideoProvider([], 'wan'), undefined);
});
