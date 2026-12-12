const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { openStudio } = require('../resources/real-media/desktop.cjs');

// Storage-only regression. Never submit generation requests, even to a mock.
test('local gallery recovers archived originals once and retains manual entries', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'safina-gallery-'));
  t.after(async () => {
    assert.equal(path.dirname(root), path.resolve(os.tmpdir()));
    await fs.rm(root, { recursive: true, force: true });
  });
  const network = t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected network request'));
  const png = await fs.readFile(path.join(__dirname, '../build/icon.png'));
  const dir = path.join(root, 'generated', '2026-12-10');
  await fs.mkdir(dir, { recursive: true });
  const archive = async (jobId, index, extra = {}, buffer = png) => {
    const stem = jobId + '-' + index;
    const meta = {
      jobId, index, count: 2, createdAt: Date.UTC(2026, 11, 10, 8),
      providerId: 'openai', modelId: 'gpt-image-2.5-flare', modelLabel: 'GPT Image 2.5 Flare',
      tier: '1K', quality: 'low', prompt: '图标 **原文**', negative: '水印',
      mime: 'image/png', bytes: buffer.length, filename: stem + '.png', ...extra,
    };
    await fs.writeFile(path.join(dir, stem + '.png'), buffer);
    await fs.writeFile(path.join(dir, stem + '.json'), JSON.stringify(meta));
  };
  const id = 'archived-fixture';
  await archive(id, 0);
  await archive(id, 1);
  await archive('older-fixture', 0, { count: undefined });
  await archive('unsafe-sidecar', 0, { filename: '../../works.js' });
  await archive('bad-original', 0, {}, Buffer.from('not a png'));

  const studio = await openStudio(root);
  const read = async (route, body) => {
    const response = await studio.request(new Request('safina-media://studio/' + route,
      body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}));
    assert.equal(response.status, 200, route);
    return response;
  };
  const json = async (route, body) => (await read(route, body)).json();
  const gallery = async () => {
    const script = await (await read('works.js')).text();
    const prefix = 'window.GALLERY_WORKS = JSON.parse(';
    assert.ok(script.startsWith(prefix));
    return JSON.parse(JSON.parse(script.slice(prefix.length, -2)));
  };
  const thumb = 'data:image/webp;base64,UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA';
  const manual = index => json('api/gallery/sync', { jobId: id, index, thumbs: { md: thumb, sm: thumb } });
  const saved = await manual(0);
  assert.equal(saved.created, true);

  // A failed index commit must not replace works.js, leave partial files or
  // turn a previously completed result into a failed poll.
  const backup = path.join(root, 'works.js.bak');
  await fs.unlink(backup);
  await fs.mkdir(backup);
  const originals = path.join(root, 'media', 'prompt', 'images');
  const before = await fs.readdir(originals);
  const warn = t.mock.method(console, 'warn', () => {});
  const partial = await json('api/jobs/' + id);
  assert.equal(partial.state, 'succeeded');
  assert.equal(partial.images[0].workId, saved.work.id);
  assert.equal(partial.images[1].workId, undefined);
  assert.deepEqual(Buffer.from(await (await read(partial.images[1].url.slice(1))).arrayBuffer()), png);
  assert.deepEqual(await fs.readdir(originals), before);
  assert.ok(warn.mock.callCount() > 0);
  warn.mock.restore();
  await fs.rmdir(backup);

  const [works, index, job] = await Promise.all([gallery(), json('api/gallery/synced'), json('api/jobs/' + id)]);
  assert.equal(works.length, 3);
  assert.equal(index.total, 3);
  assert.equal(index.works[id + ':0'], saved.work.id);
  assert.ok(index.works['older-fixture:0']);
  assert.deepEqual(job.images.map(image => image.workId), [saved.work.id, index.works[id + ':1']]);
  const auto = works.find(work => work.id === index.works[id + ':1']);
  assert.equal(auto.prompt, '图标 **原文**');
  assert.equal(auto.negative, '水印');
  assert.equal(auto.params.Model, 'GPT Image 2.5 Flare');
  assert.equal(auto.width, png.readUInt32BE(16));
  assert.equal(auto.height, png.readUInt32BE(20));
  assert.equal(auto.thumb, auto.image);
  assert.equal((await manual(1)).created, false);
  assert.deepEqual(await gallery(), works);
  assert.equal((await fs.readdir(originals)).length, 3);

  // Exercise the same writer used for fresh archive completions. Colliding
  // writes share the ID, and a missing thumbnail must never lose the original.
  const { addArchivedWorks, setThumbnailer } = await import('../resources/real-media/server/gallery.mjs');
  const { findStoredImage } = await import('../resources/real-media/server/output-store.mjs');
  await archive('extra-fixture', 0, { count: 1 });
  const record = await findStoredImage('extra-fixture', 0, { metadataOnly: true });
  setThumbnailer(async () => { throw new Error('thumbnail unavailable'); });
  const results = await Promise.all([addArchivedWorks([record]), addArchivedWorks([record])]);
  assert.equal(results[0].get('extra-fixture:0'), results[1].get('extra-fixture:0'));
  assert.equal((await gallery()).length, 4);
  await archive('thumbnail-fixture', 0, { count: 1 });
  const withThumb = await findStoredImage('thumbnail-fixture', 0, { metadataOnly: true });
  setThumbnailer(async () => png);
  const write = addArchivedWorks([withThumb]);
  await studio.finishArchiveWrites();
  const afterFlush = await gallery();
  await write;
  assert.equal(afterFlush.length, 5);
  const last = afterFlush.at(-1);
  assert.notEqual(last.thumb, last.image);
  assert.deepEqual(Buffer.from(await (await read(last.thumb)).arrayBuffer()), png);
  const imported = await studio.importFiles('gallery', [root]);
  assert.deepEqual(imported, { imported: 0, skipped: 5 });
  const history = await json('api/history');
  assert.ok(history.images.every(image => !('path' in image) && !('filename' in image)));
  await fs.unlink(path.join(dir, id + '-1.png'));
  assert.deepEqual(Buffer.from(await (await read(auto.image)).arrayBuffer()), png);
  assert.equal(network.mock.callCount(), 0);
});
