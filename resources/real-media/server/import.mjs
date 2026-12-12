// Safina desktop import. The selected project's JS, adapters, keys, caches and
// configuration are never loaded. Parse a JSON assignment and copy only images.
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { PROJECT_ROOT } from './config.mjs';
import { appendImports } from './gallery.mjs';
import { imageDimensions, sniffImageMime } from './util.mjs';

const text = (value, max = 16000) => typeof value === 'string' ? value.slice(0, max) : '';
const extensions = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
const invalid = () => new Error('Invalid REAL MEDIA gallery (works.js)');
async function read(file, limit) {
  const stat = await fs.stat(file);
  if (!stat.isFile() || !stat.size || stat.size > limit) throw invalid();
  return fs.readFile(file);
}
async function inside(root, name) {
  if (!name || /[:\\\0]/.test(name) || name.split('/').includes('..') || path.isAbsolute(name)) throw invalid();
  const file = await fs.realpath(path.join(root, name));
  const rel = path.relative(root, file);
  if (path.isAbsolute(rel) || rel.startsWith('..')) throw invalid();
  return file;
}

async function save(dir, bytes) {
  const ext = extensions[sniffImageMime(bytes)];
  const dims = imageDimensions(bytes);
  if (!ext || !dims?.width || !dims.height || dims.width * dims.height > 128_000_000) throw invalid();
  const hash = createHash('sha256').update(bytes).digest('hex');
  const name = 'media/prompt/' + dir + '/' + hash + '.' + ext;
  const file = path.join(PROJECT_ROOT, name);
  await fs.mkdir(path.dirname(file), { recursive: true });
  const parent = path.relative(await fs.realpath(PROJECT_ROOT), await fs.realpath(path.dirname(file)));
  if (parent.startsWith('..') || path.isAbsolute(parent)) throw invalid();
  const tmp = file + '.' + randomUUID() + '.tmp';
  try {
    await fs.writeFile(tmp, bytes, { flag: 'wx' });
    await fs.rename(tmp, file);
  } finally { await fs.unlink(tmp).catch(() => {}); }
  return { name, ...dims };
}

async function copyShot(root, shot, thumbnail) {
  const file = root ? await inside(root, text(shot.image, 1024)) : shot.image;
  const bytes = await read(file, 128 * 1024 * 1024);
  const image = await save('images', bytes);
  let thumb = image.name;
  try {
    const small = root && shot.thumb
      ? await read(await inside(root, text(shot.thumb, 1024)), 12 * 1024 * 1024)
      : await thumbnail?.(file);
    if (small?.length) thumb = (await save('thumbs', small)).name;
  } catch { /* A missing derivative does not invalidate the original. */ }
  return { image: image.name, width: image.width, height: image.height, thumb };
}

export async function importFiles(kind, files, thumbnail) {
  let root, list;
  if (kind === 'gallery') {
    root = await fs.realpath(files[0]);
    const raw = (await read(await inside(root, 'works.js'), 32 * 1024 * 1024)).toString('utf8');
    const match = /^\s*window\.GALLERY_WORKS\s*=\s*(\[[\s\S]*\])\s*;?\s*$/.exec(raw);
    if (!match) throw invalid();
    list = JSON.parse(match[1]);
  } else if (kind === 'images') {
    list = files.map((image) => ({ image, title: path.parse(image).name }));
  }
  if (!Array.isArray(list) || list.length > 10000) throw invalid();
  const entries = [];
  for (const item of list) {
    try {
      const primary = await copyShot(root, item, thumbnail);
      const shots = [primary];
      for (const shot of Array.isArray(item.shots) ? item.shots.slice(0, 64) : []) {
        if (!shot || shot.image === item.image) continue;
        try { shots.push(await copyShot(root, shot, thumbnail)); } catch { /* optional alternate */ }
      }
      const params = Object.fromEntries(Object.entries(item.params || {}).slice(0, 64)
        .filter(([, v]) => typeof v === 'string' || typeof v === 'number')
        .map(([k, v]) => [text(k, 128), text(String(v))]));
      const source = /^[\w-]{8,64}$/.test(text(item.source?.jobId)) && Number.isInteger(item.source?.index)
        ? { jobId: item.source.jobId, index: item.source.index } : undefined;
      entries.push({
        ...primary, shots, direct: true, params, source,
        title: text(item.title, 500), date: text(item.date, 32),
        tags: Array.isArray(item.tags) ? item.tags.map((t) => text(t, 64)).filter(Boolean) : [],
        prompt: text(item.prompt), negative: text(item.negative),
      });
    } catch (error) {
      if (['ENOSPC', 'EROFS', 'EACCES', 'EPERM'].includes(error.code)) throw error;
      // An unreadable gallery entry must not prevent the remaining imports.
    }
  }
  const imported = await appendImports(entries);
  return { imported, skipped: list.length - imported };
}
