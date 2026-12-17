import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import { MAX_VIDEO_TAKES, type VideoLibrary, type VideoTake } from '../src/shared/video';
import { imageFileExtensions, mediaType, newFile, VideoStorage } from '../src/main/video-storage';

async function fixture(t: TestContext) {
  const root = await fs.mkdtemp(path.join(__dirname, 'video-storage-'));
  const store = new VideoStorage(root);
  t.after(async () => {
    await store.flush();
    assert.equal(path.dirname(root), __dirname);
    await fs.rm(root, { recursive: true, force: true, maxRetries: 3 });
  });
  const source = async (name: string, content: string) => {
    const file = path.join(root, name);
    await fs.writeFile(file, content);
    return file;
  };
  return { store, root, source };
}

function take(overrides: Partial<VideoTake> = {}): VideoTake {
  return {
    id: randomUUID(),
    createdAt: Date.now(),
    status: 'done',
    title: '山谷',
    prompt: '清晨的山谷',
    provider: 'ark',
    ratio: '16:9',
    resolution: '720p',
    duration: 5,
    audio: true,
    elapsedMs: 1234,
    reference: newFile('第一帧', 'png'),
    file: newFile('山谷', 'mp4'),
    ...overrides,
  };
}

function videoAt(store: VideoStorage, id: string, bytes = '0123456789') {
  return fs.mkdir(store.folder, { recursive: true }).then(() => fs.writeFile(store.file(id), bytes));
}

test('storage persists takes in order and rejects malformed libraries', async t => {
  const { store, root } = await fixture(t);
  assert.deepEqual(await store.load(), { takes: [] });

  const data: VideoLibrary = { takes: [
    take(),
    take({ provider: 'wan', resolution: '1080P', audio: false }),
    take({ provider: 'bailian-token-plan', resolution: '720P' }),
  ] };
  const first = store.save(data);
  data.takes[0].title = '山谷的清晨';
  const latest = structuredClone(data);
  const second = store.save(data);
  data.takes[0].title = '未保存的标题';
  assert.deepEqual(await store.load(), latest);
  await Promise.all([first, second, store.flush()]);
  assert.deepEqual(await new VideoStorage(root).load(), latest);
  assert.equal((await fs.readdir(root)).some(name => name.endsWith('.tmp')), false);

  const valid = latest.takes[0];
  const invalid: unknown[] = [
    { takes: 'nope' },
    { takes: [valid, valid] },
    { takes: [{ ...valid, provider: 'unknown' }] },
    { takes: [{ ...valid, ratio: '21:9' }] },
    { takes: [{ ...valid, resolution: '1080P' }] },
    { takes: [{ ...valid, duration: 1 }] },
    { takes: [{ ...valid, duration: 5.5 }] },
    { takes: [{ ...valid, audio: 'yes' }] },
    { takes: [{ ...valid, status: 'failed' }] },
    { takes: [{ ...valid, error: '不应该出现' }] },
    { takes: [{ ...valid, file: { ...valid.file!, kind: 'image' } }] },
    { takes: [{ ...valid, file: { ...valid.file!, id: '../escape.mp4' } }] },
    { takes: [{ ...valid, reference: { ...valid.reference!, kind: 'video' } }] },
    { takes: [{ ...valid, prompt: '长'.repeat(20_001) }] },
    { takes: Array.from({ length: MAX_VIDEO_TAKES + 1 }, () => take()) },
  ];
  for (const bad of invalid) {
    await assert.rejects(async () => store.save(bad as VideoLibrary));
  }
  assert.deepEqual(await store.load(), latest);
  await fs.writeFile(store.index, JSON.stringify({ takes: [{ ...valid, id: 'not-a-uuid' }] }));
  await assert.rejects(store.load(), /视频记录 ID/);
  await fs.writeFile(store.index, '{');
  await assert.rejects(store.load(), /数据异常/);

  const failed = take({ status: 'failed' });
  delete failed.file;
  failed.error = '内容审核未通过';
  await store.save({ takes: [failed, ...latest.takes] });
  assert.equal((await store.load()).takes[0].error, '内容审核未通过');
});

test('libraries from older versions skip removed MiniMax takes without losing the rest', async t => {
  const { store } = await fixture(t);
  const kept = take();
  const removed = { ...take(), provider: 'minimax', resolution: '768P', title: '旧视频' };
  // Even a partially malformed removed-provider record must not invalidate the
  // whole library; the provider is gone, so nothing can be generated from it.
  await fs.mkdir(path.dirname(store.index), { recursive: true });
  await fs.writeFile(store.index, JSON.stringify({ takes: [removed, { provider: 'minimax', id: 'old' }, kept] }));
  assert.deepEqual(await store.load(), { takes: [kept] });
  // Saving only accepts the three current providers.
  await assert.rejects(async () => store.save({ takes: [removed as unknown as VideoTake] }), /视频供应商/);
  await store.save({ takes: [kept] });
  assert.deepEqual((await store.load()).takes.map(item => item.id), [kept.id]);
  // Unknown providers other than the removed MiniMax are still rejected.
  await fs.writeFile(store.index, JSON.stringify({ takes: [{ ...kept, provider: 'unknown' }] }));
  await assert.rejects(store.load(), /视频供应商/);
});

test('first-frame import copies only supported local images', async t => {
  const { store, source, root } = await fixture(t);
  const original = await source('第一帧.JPEG', 'still-bytes');
  const image = await store.importImage(original);
  assert.equal(image.kind, 'image');
  assert.equal(image.name, '第一帧.JPEG');
  assert.equal(path.extname(image.id), '.jpeg');
  assert.equal(mediaType(image.id), 'image/jpeg');
  const target = await store.existing(image.id, 'image');
  assert.equal(path.dirname(target), store.folder);
  assert.equal(await fs.readFile(target, 'utf8'), 'still-bytes');
  assert.ok(imageFileExtensions.includes('webp') && !imageFileExtensions.includes('mp4'));
  await assert.rejects(store.existing(image.id, 'video'), /不匹配/);

  for (const [name, content] of [['clip.mp4', 'video'], ['notes.txt', 'text'], ['frame.gif', 'gif']]) {
    await assert.rejects(store.importImage(await source(name, content)), /首帧/);
  }
  const folder = path.join(root, 'folder.png');
  await fs.mkdir(folder);
  await assert.rejects(store.importImage(folder), /本地图片/);
  await assert.rejects(store.importImage(path.join(root, 'missing.png')));
  assert.deepEqual((await fs.readdir(store.folder)).sort(), [image.id]);
});

test('only valid opaque file IDs and the local media origin can read media', async t => {
  const { store, source } = await fixture(t);
  const image = await store.importImage(await source('frame.png', 'image'));
  const video = newFile('clip', 'mp4');
  await videoAt(store, video.id);
  const base = 'safina-video://library/';
  for (const invalid of [
    '../clip.mp4', '..\\clip.mp4', store.file(video.id), video.id + '/file.mp4',
    '..%2F' + video.id, '-'.repeat(36) + '.mp4', video.id.replace('.mp4', '.html'),
  ]) {
    assert.throws(() => store.file(invalid), /无效/);
  }
  const dir = newFile('fake.mp4', 'mp4');
  await fs.mkdir(store.file(dir.id));
  await assert.rejects(store.existing(dir.id), /不可用/);
  for (const prefix of ['https://library/', 'safina-video://studio/']) {
    assert.equal((await store.response(new Request(prefix + video.id))).status, 403);
  }
  assert.equal((await store.response(new Request(base + video.id, { method: 'POST' }))).status, 403);
  for (const name of ['..%2Fclip.mp4', dir.id, newFile('missing', 'mp4').id]) {
    assert.equal((await store.response(new Request(base + name))).status, 404);
  }
  const still = await store.response(new Request(base + image.id));
  assert.equal(still.status, 200);
  assert.equal(still.headers.get('content-type'), 'image/png');
});

test('video requests stream exact ranges, including suffixes, and reject unsatisfiable seeks', async t => {
  const { store } = await fixture(t);
  const clip = newFile('clip', 'mp4');
  await videoAt(store, clip.id);
  const stream = (range?: string, method = 'GET') => store.response(new Request('safina-video://library/' + clip.id, {
    method, headers: range ? { Range: range } : undefined,
  }));
  const full = await stream();
  assert.equal(full.status, 200);
  assert.equal(full.headers.get('content-type'), 'video/mp4');
  assert.equal(full.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(full.headers.get('accept-ranges'), 'bytes');
  assert.equal(await full.text(), '0123456789');
  for (const [query, content, interval] of [
    ['2-5', '2345', '2-5'], ['6-', '6789', '6-9'], ['-3', '789', '7-9'],
    ['7-100', '789', '7-9'], ['-50', '0123456789', '0-9'], ['0-0', '0', '0-0'],
  ]) {
    const response = await stream('bytes=' + query);
    assert.equal(response.status, 206);
    assert.equal(response.headers.get('content-range'), 'bytes ' + interval + '/10');
    assert.equal(response.headers.get('content-length'), String(content.length));
    assert.equal(await response.text(), content);
  }
  const head = await stream(undefined, 'HEAD');
  assert.equal(head.headers.get('content-length'), '10');
  assert.equal(head.body, null);
  for (const query of ['bytes=10-', 'bytes=3-2', 'bytes=-0', 'bytes=0-1,5-7', 'bad']) {
    const response = await stream(query);
    assert.equal(response.status, 416);
    assert.equal(response.headers.get('content-range'), 'bytes */10');
    assert.equal(response.body, null);
  }
});
