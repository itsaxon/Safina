import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import { extensions, mediaType, newFile, VideoStorage } from '../src/main/video-storage';
import type { Library } from '../src/shared/video';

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

test('storage persists independent snapshots in order and rejects malformed library data', async t => {
  const { store, root, source } = await fixture(t);
  assert.deepEqual(await store.load(), { projects: [], files: [] });
  const files = await store.import([await source('山谷.png', 'frame')], 'image');
  const data: Library = { files, projects: [{
    id: 'series', title: '山谷', style: '水彩', language: '中文', ratio: '16:9', updated: 10,
    assets: [{ id: 'forest', name: '树林', kind: 'scene', prompt: '晨雾', image: files[0].id, versions: [files[0].id] }],
    episodes: [{ id: 'pilot', title: '第一集', script: '一声鸟鸣。', source: '清晨', history: [], shots: [] }],
  }] };
  const first = store.save(data);
  data.projects[0].title = '山谷的清晨';
  const latest = structuredClone(data);
  const second = store.save(data);
  data.projects[0].title = '未保存的标题';
  assert.deepEqual(await store.load(), latest);
  await Promise.all([first, second, store.flush()]);
  assert.deepEqual(await new VideoStorage(root).load(), latest);
  assert.equal((await fs.readdir(root)).some(name => name.endsWith('.tmp')), false);

  await assert.rejects(async () => store.save({ ...data, files: [{ ...files[0], kind: 'audio' }] }), /数据异常/);
  await assert.rejects(async () => store.save({ files, projects: [{ ...data.projects[0], episodes: [] }] }), /数据异常/);
  assert.deepEqual(await store.load(), latest);
  await fs.writeFile(store.index, JSON.stringify({ projects: [], files: [{ ...files[0], id: '../山谷.png' }] }));
  await assert.rejects(store.load(), /无效的素材/);
  await fs.writeFile(store.index, '{');
  await assert.rejects(store.load(), SyntaxError);
});

test('imports preserve Unicode names and bytes, normalize extensions and roll back failed batches', async t => {
  const { store, source, root } = await fixture(t);
  const originals = await Promise.all([
    source('第 1 帧.JPEG', 'still'), source('镜头.WebM', 'movie'), source('对白.MP3', 'audio'),
  ]);
  const files = await store.import(originals, 'all');
  assert.deepEqual(files.map(file => file.kind), ['image', 'video', 'audio']);
  assert.deepEqual(files.map(file => file.name), originals.map(file => path.basename(file)));
  assert.deepEqual(files.map(file => mediaType(file.id)), ['image/jpeg', 'video/webm', 'audio/mpeg']);
  assert.ok(extensions('image').includes('webp') && !extensions('image').includes('mp4'));
  for (const [i, file] of files.entries()) {
    const target = await store.existing(file.id, file.kind);
    assert.equal(path.dirname(target), store.folder);
    assert.deepEqual(await fs.readFile(target), await fs.readFile(originals[i]));
  }
  await assert.rejects(store.import(originals, 'image'), /格式不匹配/);
  await assert.rejects(store.import([originals[0], await source('readme.txt', 'text')], 'all'), /无效的素材/);
  const folder = path.join(root, 'folder.png');
  await fs.mkdir(folder);
  await assert.rejects(store.import([folder], 'image'), /本地文件/);
  assert.deepEqual((await fs.readdir(store.folder)).sort(), files.map(file => file.id).sort());
});

test('only valid opaque file IDs and the local media origin can read the library', async t => {
  const { store, source } = await fixture(t);
  const [video] = await store.import([await source('clip.mp4', '01234')], 'video');
  const base = 'safina-video://library/';
  for (const invalid of [
    '../clip.mp4', '..\\clip.mp4', store.file(video.id), video.id + '/file.mp4',
    '..%2F' + video.id, '-'.repeat(36) + '.mp4', video.id.replace('.mp4', '.html'),
  ]) {
    assert.throws(() => store.file(invalid), /无效/);
  }
  await assert.rejects(store.existing(video.id, 'audio'), /不匹配/);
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
});

test('video requests stream exact ranges, including suffixes, and reject unsatisfiable seeks', async t => {
  const { store, source } = await fixture(t);
  const [clip] = await store.import([await source('clip.mp4', '0123456789')], 'video');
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
