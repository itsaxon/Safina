/**
 * Disk persistence for generated originals.
 *
 * A job's images live in process memory only, so a server restart used to lose
 * every original (and gallery sync then failed with "原图已过期"). As soon as a
 * job succeeds, jobs.mjs calls persistJobImages() without awaiting it: the
 * bytes are copied verbatim to
 *
 *   <image-studio/generated>/<YYYY-MM-DD>/<jobId>-<index>.<ext>
 *   …/<jobId>-<index>.json
 *
 * The sidecar JSON carries the prompt, dimensions, model and provider so
 * the local history, original downloads and gallery sync survive a restart.
 * Writes are one-shot (skip when the pair already exists) and atomic
 * (tmp file + rename). Failures only ever produce a warning in jobs.mjs.
 */
import { existsSync, mkdirSync, promises as fsp } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { basename, dirname, join } from 'node:path';
import { LIMITS, PROJECT_ROOT } from './config.mjs';
import { mapLimit, sniffImageMime } from './util.mjs';

const EXT_BY_MIME = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const JOB_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{7,63}$/;
const DATE_DIR_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Safina keeps each profile's render archive separate. */
export function outputRoot() {
  return join(PROJECT_ROOT, 'generated');
}

export function outputDateDir(now = new Date()) {
  const pad = (value) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function imageExtension(mime, buffer) {
  return EXT_BY_MIME[mime] || EXT_BY_MIME[sniffImageMime(buffer)] || 'bin';
}

async function writeAtomic(target, data) {
  const dir = dirname(target);
  await fsp.mkdir(dir, { recursive: true });
  const tmp = join(
    dir,
    `.${basename(target)}.tmp-${process.pid}-${Date.now()}-${randomBytes(4).toString('hex')}`,
  );
  try {
    await fsp.writeFile(tmp, data, { flag: 'wx' });
    await fsp.rename(tmp, target);
  } catch (err) {
    try { await fsp.unlink(tmp); } catch (_) { /* already gone */ }
    throw err;
  }
}

function buildMeta(job, index, image, filename) {
  const params = job.params || {};
  return {
    jobId: String(job.id),
    index,
    prompt: typeof params.prompt === 'string' ? params.prompt : '',
    negative: typeof params.negative === 'string' ? params.negative : null,
    providerId: String(job.providerId || ''),
    providerLabel: String(job.providerLabel || ''),
    modelId: String(job.modelId || ''),
    modelLabel: String(job.modelLabel || ''),
    width: Number(image.width) || Number(params.width) || 0,
    height: Number(image.height) || Number(params.height) || 0,
    ratio: String(job.ratio || ''),
    tier: String(job.tier || ''),
    quality: params.quality || null,
    hadReferences: Number(params.refCount) > 0,
    count: job.images.length,
    elapsedMs: job.startedAt && job.finishedAt ? Math.max(0, job.finishedAt - job.startedAt) : 0,
    totalCostCny: job.costCny ?? null,
    mime: String(image.mime || ''),
    bytes: image.buffer.length,
    createdAt: Number(job.finishedAt) || Date.now(),
    filename,
  };
}

/**
 * Copies every image of a succeeded job to disk, one pair (original + JSON) per
 * index. Existing pairs are skipped. Return the same validated record shape
 * used by recovery so the library can reuse the original without a rescan.
 */
export async function persistJobImages(job) {
  const images = Array.isArray(job && job.images) ? job.images : [];
  if (!job || !JOB_ID_RE.test(String(job.id || '')) || !images.length) return [];
  const dir = join(outputRoot(), outputDateDir());
  const records = [];
  for (const [index, image] of images.entries()) {
    if (!image || !Buffer.isBuffer(image.buffer) || !image.buffer.length) continue;
    const mime = image.mime || sniffImageMime(image.buffer) || '';
    const ext = imageExtension(mime, image.buffer);
    const filename = `${job.id}-${index}.${ext}`;
    const imagePath = join(dir, filename);
    const metaPath = join(dir, `${job.id}-${index}.json`);
    const hasImage = existsSync(imagePath);
    if (hasImage && existsSync(metaPath)) {
      const existing = await readStoredMeta(dir, job.id, index);
      if (existing) records.push(existing);
      continue;
    }
    if (!hasImage) await writeAtomic(imagePath, image.buffer);
    const meta = buildMeta(job, index, { ...image, mime }, filename);
    await writeAtomic(metaPath, `${JSON.stringify(meta, null, 2)}\n`);
    records.push({ meta, path: imagePath });
  }
  return records;
}

async function outputDirectories() {
  const root = outputRoot();
  let entries;
  try {
    entries = await fsp.readdir(root, { withFileTypes: true });
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
  return entries
    .filter((entry) => entry.isDirectory() && DATE_DIR_RE.test(entry.name))
    .map((entry) => join(root, entry.name))
    .sort()
    .reverse();
}

// Derive both paths from the expected identity. A stale, partial or malformed
// sidecar must never redirect a download to another file or break the archive.
async function readStoredMeta(dir, jobId, index) {
  if (!JOB_ID_RE.test(jobId) || !Number.isInteger(index) || index < 0 || index >= LIMITS.maxImages) return null;
  const stem = `${jobId}-${index}`;
  const jsonPath = join(dir, `${stem}.json`);
  try {
    const jsonStat = await fsp.lstat(jsonPath);
    if (!jsonStat.isFile() || jsonStat.size > LIMITS.bodyBytes) return null;
    const meta = JSON.parse(await fsp.readFile(jsonPath, 'utf8'));
    if (meta?.jobId !== jobId || meta.index !== index) return null;
    if (typeof meta.mime !== 'string' || !Object.hasOwn(EXT_BY_MIME, meta.mime)) return null;
    const filename = `${stem}.${EXT_BY_MIME[meta.mime]}`;
    if (meta.filename && meta.filename !== filename) return null;
    const path = join(dir, filename);
    const stat = await fsp.lstat(path);
    if (!stat.isFile() || !stat.size || stat.size !== meta.bytes) return null;
    return { meta, path };
  } catch {
    return null;
  }
}

/** The image bytes are only needed for an actual download or gallery sync. */
export async function findStoredImage(jobId, index, { metadataOnly = false } = {}) {
  if (!JOB_ID_RE.test(jobId)) return null;
  for (const dir of await outputDirectories()) {
    const record = await readStoredMeta(dir, jobId, index);
    if (!record) continue;
    const buffer = metadataOnly ? null : await fsp.readFile(record.path);
    return { ...record, buffer, mime: record.meta.mime };
  }
  return null;
}

// Old sidecars do not record the batch size. They can still be recovered one
// image at a time, but cannot reliably prove a pending job finished in full.
export async function findStoredJob(jobId) {
  if (!JOB_ID_RE.test(jobId)) return null;
  for (const dir of await outputDirectories()) {
    const first = await readStoredMeta(dir, jobId, 0);
    const count = first?.meta.count;
    if (!Number.isInteger(count) || count < 1 || count > LIMITS.maxImages) continue;
    const images = [first.meta];
    for (let index = 1; index < count; index += 1) {
      const record = await readStoredMeta(dir, jobId, index);
      if (record?.meta.count !== count) break;
      images.push(record.meta);
    }
    if (images.length === count) return images;
  }
  return null;
}

/** Internal only. Each filename is derived and verified by readStoredMeta. */
export async function listStoredRecords() {
  const records = new Map();
  for (const dir of await outputDirectories()) {
    const names = (await fsp.readdir(dir)).filter((name) => name.endsWith('.json'));
    const batch = await mapLimit(names, 8, (name) => {
      const match = /^(.+)-(\d+)\.json$/.exec(name);
      return match ? readStoredMeta(dir, match[1], Number(match[2])) : null;
    });
    for (const record of batch) {
      if (!record) continue;
      const { meta } = record;
      const key = `${meta.jobId}:${meta.index}`;
      if (records.has(key)) continue;
      records.set(key, record);
    }
  }
  return [...records.values()];
}

/** Explicit recovery only. Never send filenames, paths or arbitrary sidecar fields. */
export async function listStoredImages() {
  const records = await listStoredRecords();
  const counts = new Map();
  for (const { meta } of records) {
    counts.set(meta.jobId, Math.max(counts.get(meta.jobId) || 0, meta.index + 1));
  }
  return records.map(({ meta }) => {
    const count = Number.isInteger(meta.count) && meta.count > 0 && meta.count <= LIMITS.maxImages
      ? meta.count : counts.get(meta.jobId);
    return {
      jobId: meta.jobId, index: meta.index, createdAt: meta.createdAt,
      prompt: meta.prompt, negative: meta.negative,
      providerId: meta.providerId, providerLabel: meta.providerLabel || '',
      modelId: meta.modelId, modelLabel: meta.modelLabel,
      width: meta.width, height: meta.height, ratio: meta.ratio, tier: meta.tier,
      mime: meta.mime, bytes: meta.bytes, count, quality: meta.quality || null,
      hadReferences: typeof meta.hadReferences === 'boolean' ? meta.hadReferences : null,
      elapsedMs: meta.elapsedMs || 0,
      costCny: Number.isFinite(meta.totalCostCny) ? meta.totalCostCny / count : null,
    };
  }).sort((a, b) => b.createdAt - a.createdAt || a.jobId.localeCompare(b.jobId) || a.index - b.index);
}

export async function deleteStoredImage(jobId, index) {
  if (!JOB_ID_RE.test(String(jobId || '')) || !Number.isInteger(index) || index < 0) return false;
  const dirs = await outputDirectories();
  let removed = false;
  for (const dir of dirs) {
    const metaPath = join(dir, `${jobId}-${index}.json`);
    const record = await readStoredMeta(dir, jobId, index);
    if (record && record.path) {
      try { await fsp.unlink(record.path); removed = true; } catch (_) { /* already gone */ }
    }
    try { await fsp.unlink(metaPath); removed = true; } catch (_) { /* already gone */ }
  }
  return removed;
}

/** Exposed for tests/tools; not used by the HTTP routes. */
export function ensureOutputDir() {
  mkdirSync(outputRoot(), { recursive: true });
  return outputRoot();
}
