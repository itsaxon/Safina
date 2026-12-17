/**
 * Local PROMPT-gallery writer for GENERATE results.
 *
 * Auto-save and archive recovery reuse the original file. Manual sync still
 * accepts the browser's WebP thumbnails. All three paths use the same
 * (jobId, index) identity and atomically replace the works.js assignment.
 *
 * All syncs run through one in-process promise chain so concurrent requests
 * cannot read the same "highest id" or overwrite each other's works.js.
 */
import { randomBytes } from 'node:crypto';
import {
  constants, copyFileSync, mkdirSync, promises as fs, readFileSync, renameSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { basename, dirname, isAbsolute, join, relative } from 'node:path';
import { LIMITS, PROJECT_ROOT } from './config.mjs';
import { deleteStoredImage, findStoredImage, listStoredRecords, outputDateDir } from './output-store.mjs';
import {
  ApiError, imageDimensions, parseDataUrl, sniffImageMime,
} from './util.mjs';

const WORKS_PATH = join(PROJECT_ROOT, 'works.js');
const WORKS_BACKUP_PATH = `${WORKS_PATH}.bak`;
const DELETED_PATH = join(PROJECT_ROOT, 'gallery-deleted.json');
const IMAGES_DIR = join(PROJECT_ROOT, 'media', 'prompt', 'images');
const THUMBS_DIR = join(PROJECT_ROOT, 'media', 'prompt', 'thumbs');
const THUMBS_SM_DIR = join(THUMBS_DIR, 'sm');
const GALLERY_FILE_RE = /^media\/prompt\/(?:images|thumbs(?:\/sm)?)\/[\w-]+\.(?:png|jpe?g|webp)$/i;
const MAX_DELETE_IDS = 10000;

// Safina desktop: imports and generation share one atomic write queue.
function readGallery() {
  return parseWorks(readWorksText());
}

function sourceKey(source) {
  return source?.jobId ? `${source.jobId}:${Number(source.index) || 0}` : '';
}

function sourceIndex(works) {
  const ids = new Map();
  for (const work of works) {
    const key = sourceKey(work?.source);
    if (key) ids.set(key, String(work.id));
  }
  return ids;
}

function saveGallery(works, crlf = false) {
  try {
    copyFileSync(WORKS_PATH, WORKS_BACKUP_PATH);
  } catch {
    throw syncFailed('无法备份 works.js，请检查文件权限');
  }
  const text = 'window.GALLERY_WORKS = ' + JSON.stringify(works, null, 2) + ';\n';
  writeFileAtomic(WORKS_PATH, crlf ? text.replace(/\n/g, '\r\n') : text);
}

export function appendImports(entries) {
  return serialized(() => {
    const works = readGallery();
    const existing = new Set(works.map((work) => work?.image));
    const sources = sourceIndex(works);
    const next = Number(nextWorkId(works));
    let count = 0;
    for (const entry of entries) {
      const key = sourceKey(entry.source);
      if (existing.has(entry.image) || sources.has(key)) continue;
      existing.add(entry.image);
      const id = String(next + count++);
      if (key) sources.set(key, id);
      works.push({ ...entry, id });
    }
    if (count) saveGallery(works);
    return count;
  });
}

export const GALLERY_SYNC_BODY_BYTES = 8 * 1024 * 1024;

const THUMB_DATAURL_PREFIX = 'data:image/webp;base64,';
const THUMB_DATAURL_MAX = 6 * 1024 * 1024;
const THUMB_BYTES_MAX = 4 * 1024 * 1024;
const JOB_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{7,63}$/;
const EXT_BY_MIME = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

function validSourceKey(key) {
  if (typeof key !== 'string') return false;
  const separator = key.lastIndexOf(':');
  if (separator <= 0) return false;
  const index = key.slice(separator + 1);
  return JOB_ID_RE.test(key.slice(0, separator)) && /^\d+$/.test(index) && Number(index) < LIMITS.maxImages;
}

// Removed works that came from the local generation archive. Without this list
// the next startup would silently re-import them from generated/.
function readDeleted() {
  try {
    const parsed = JSON.parse(readFileSync(DELETED_PATH, 'utf8'));
    const list = Array.isArray(parsed) ? parsed : parsed?.keys;
    return new Set(Array.isArray(list) ? list.filter(validSourceKey) : []);
  } catch {
    return new Set();
  }
}

function writeDeleted(keys) {
  if (!keys.size) {
    try { unlinkSync(DELETED_PATH); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    return;
  }
  writeFileAtomic(DELETED_PATH, JSON.stringify({ version: 1, keys: [...keys].sort() }, null, 2) + '\n');
}

// Prompt formatting used by the gallery sync so a synced work reads like a
// hand-formatted one: known labels in a fixed order, one blank line between
// sections, duplicate labels merged, body text untouched. Label-less prompts
// (e.g. English academic prose) only get whitespace tidying. Pure function,
// no browser code.
const PROMPT_ORDER = ['场景', '人物', '妆容', '表情', '身材', '腹部', '皮肤', '姿态', '服装', '面料质感', '光线', '构图', '相机参数', '画面质感'];
const PROMPT_ALIAS = { 环境: '场景' };
const PROMPT_LABELS = Array.from(new Set([...PROMPT_ORDER, ...Object.keys(PROMPT_ALIAS)]))
  .sort((a, b) => b.length - a.length);
const PROMPT_LABEL_RE = new RegExp(`(?<![\\u4e00-\\u9fffA-Za-z0-9])(${PROMPT_LABELS.map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})[：:]`, 'g');

function normalizePromptText(value) {
  return String(value || '')
    .replace(/\r\n?/g, '\n')
    .replace(/^\uFEFF/, '')
    .replace(/^\s{0,3}#{1,6}\s*/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/```[a-zA-Z0-9_-]*\n?/g, '')
    .replace(/(\*\*|__|~~|`)/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function formatPromptForStorage(raw) {
  const text = normalizePromptText(raw);
  if (!text) return '';
  const matches = Array.from(text.matchAll(PROMPT_LABEL_RE));
  if (!matches.length) return text;
  const prefix = text.slice(0, matches[0].index).trim();
  const found = new Map();
  matches.forEach((match, index) => {
    const label = PROMPT_ALIAS[match[1]] || match[1];
    const end = index + 1 < matches.length ? matches[index + 1].index : text.length;
    const content = text.slice(match.index + match[0].length, end).replace(/\s+/g, ' ').trim();
    if (!content) return;
    found.set(label, found.has(label) ? `${found.get(label)} ${content}` : content);
  });
  const body = PROMPT_ORDER.filter((label) => found.has(label))
    .map((label) => `${label}：${found.get(label)}`);
  if (prefix) body.unshift(prefix);
  return body.join('\n\n');
}

let syncChain = Promise.resolve();

/** Runs one sync at a time; a rejected sync does not break the chain. */
function serialized(task) {
  const run = syncChain.then(() => task(), () => task());
  syncChain = run.then(() => undefined, () => undefined);
  return run;
}

function badRequest(message) {
  return new ApiError('BAD_REQUEST', message, 400);
}

function syncFailed(message) {
  return new ApiError('SYNC_FAILED', message, 500);
}

function readWorksText() {
  try {
    return readFileSync(WORKS_PATH, 'utf8');
  } catch (_) {
    throw syncFailed('无法读取 works.js，请检查文件权限');
  }
}

function parseWorks(text) {
  const start = text.indexOf('[');
  const end = text.lastIndexOf(']');
  if (start < 0 || end <= start) throw syncFailed('works.js 格式不正确，找不到作品数组');
  let works;
  try {
    works = JSON.parse(text.slice(start, end + 1));
  } catch (_) {
    throw syncFailed('works.js 不是合法的 JSON 数组');
  }
  if (!Array.isArray(works)) throw syncFailed('works.js 的作品列表不是数组');
  return works;
}

function writeFileAtomic(target, data) {
  const dir = dirname(target);
  mkdirSync(dir, { recursive: true });
  const tmp = join(
    dir,
    `.${basename(target)}.tmp-${process.pid}-${Date.now()}-${randomBytes(4).toString('hex')}`,
  );
  try {
    writeFileSync(tmp, data, { flag: 'wx' });
    renameSync(tmp, target);
  } catch (err) {
    try { unlinkSync(tmp); } catch (_) { /* already gone */ }
    throw err;
  }
}

function removeFiles(paths) {
  for (const path of paths) {
    try { unlinkSync(path); } catch (_) { /* already gone */ }
  }
}

function nextWorkId(works) {
  let max = 0;
  for (const work of works) {
    const raw = String(work && work.id != null ? work.id : '');
    if (!/^[0-9]+$/.test(raw)) continue;
    const value = Number(raw);
    if (Number.isSafeInteger(value) && value > max) max = value;
  }
  return String(max + 1);
}

function validateThumb(value, label) {
  if (typeof value !== 'string' || !value.startsWith(THUMB_DATAURL_PREFIX)) {
    throw badRequest(`${label} 必须是 ${THUMB_DATAURL_PREFIX} 开头的 WebP dataURL`);
  }
  if (value.length > THUMB_DATAURL_MAX) {
    throw badRequest(`${label} 超过大小上限`);
  }
  const parsed = parseDataUrl(value);
  if (!parsed || parsed.mime !== 'image/webp') {
    throw badRequest(`${label} 不是合法的 WebP dataURL`);
  }
  if (!parsed.buffer.length) throw badRequest(`${label} 是空的`);
  if (parsed.buffer.length > THUMB_BYTES_MAX) {
    throw badRequest(`${label} 超过大小上限`);
  }
  // The prefix is only a claim: confirm the decoded bytes really are WebP.
  if (sniffImageMime(parsed.buffer) !== 'image/webp') {
    throw badRequest(`${label} 的内容不是 WebP`);
  }
  return parsed.buffer;
}

function validateRequest(body) {
  const jobId = typeof body.jobId === 'string' ? body.jobId.trim() : '';
  if (!JOB_ID_RE.test(jobId)) {
    throw badRequest('jobId 不合法');
  }
  const index = body.index;
  if (!Number.isInteger(index) || index < 0 || index >= LIMITS.maxImages) {
    throw badRequest(`index 必须是 0–${LIMITS.maxImages - 1} 的整数`);
  }
  const thumbs = body.thumbs;
  if (!thumbs || typeof thumbs !== 'object' || Array.isArray(thumbs)) {
    throw badRequest('thumbs 必须包含 md 与 sm 两个 dataURL');
  }
  return {
    jobId,
    index,
    thumbs: {
      md: validateThumb(thumbs.md, 'thumbs.md'),
      sm: validateThumb(thumbs.sm, 'thumbs.sm'),
    },
  };
}

function buildWork(workId, job, index, paths) {
  const image = job.image;
  // The in-memory job only carries bytes; a disk-restored job also carries the
  // dimensions saved with it. Prefer those, then fall back to reading the PNG/JPEG/WebP header.
  const metaWidth = Number(job.width);
  const metaHeight = Number(job.height);
  const dimensions = Number.isInteger(metaWidth) && metaWidth > 0
    && Number.isInteger(metaHeight) && metaHeight > 0
    ? { width: metaWidth, height: metaHeight }
    : imageDimensions(image.buffer);
  if (!dimensions || !dimensions.width || !dimensions.height) {
    throw syncFailed('无法从原图字节读取宽高');
  }
  const ext = EXT_BY_MIME[image.mime] || EXT_BY_MIME[sniffImageMime(image.buffer)];
  if (!ext) throw syncFailed('原图格式不受支持，只能保存 JPEG / PNG / WebP');
  const px = `${dimensions.width} × ${dimensions.height}`;
  const model = String(job.modelLabel || job.modelId || '');
  const elapsedMs = Number(job.elapsedMs) > 0
    ? Number(job.elapsedMs)
    : (job.startedAt && job.finishedAt ? Math.max(0, Number(job.finishedAt) - Number(job.startedAt)) : 0);
  const count = Math.max(1, Number(job.count) || 1);
  const unitCost = job.costCny != null && Number.isFinite(Number(job.costCny))
    ? Number(job.costCny)
    : (job.totalCostCny != null && Number.isFinite(Number(job.totalCostCny))
      ? Number(job.totalCostCny) / count
      : null);
  const params = { Model: model };
  if (elapsedMs > 0) params.Time = `${(elapsedMs / 1000).toFixed(1)}s`;
  if (unitCost != null && unitCost >= 0) params.Cost = `¥${unitCost.toFixed(2)}`;
  const date = new Date(Number(job.createdAt) || Date.now());
  const validDate = Number.isFinite(date.getTime()) ? date : new Date();
  const pad2 = (n) => String(n).padStart(2, '0');
  params.Created = `${validDate.getFullYear()}-${pad2(validDate.getMonth() + 1)}-${pad2(validDate.getDate())} ${pad2(validDate.getHours())}:${pad2(validDate.getMinutes())}:${pad2(validDate.getSeconds())}`;
  const imagePath = `media/prompt/images/${basename(paths.image)}`;
  const thumbPath = paths.thumb ? `media/prompt/thumbs/${basename(paths.thumb)}` : imagePath;
  return {
    id: workId,
    title: `Work ${workId}`,
    image: imagePath,
    thumb: thumbPath,
    width: dimensions.width,
    height: dimensions.height,
    prompt: typeof job.prompt === 'string' ? job.prompt : '',
    negative: typeof job.negative === 'string' ? job.negative : '',
    tags: [],
    date: outputDateDir(validDate),
    params,
    avif: false,
    shots: [{
      image: imagePath,
      thumb: thumbPath,
      width: dimensions.width,
      height: dimensions.height,
      px,
    }],
    px,
    // Not rendered by the gallery; used for idempotency and provenance.
    source: { jobId: job.jobId, index },
  };
}

let thumbnailer;
let recovery;

export function setThumbnailer(create) {
  thumbnailer = create;
}

export function finishGalleryWrites() {
  return Promise.allSettled([recovery, syncChain]);
}

async function checkLocal(file) {
  const rel = relative(await fs.realpath(PROJECT_ROOT), await fs.realpath(file));
  if (rel.startsWith('..') || isAbsolute(rel)) throw syncFailed('图库文件不在本地存储目录内');
}

// Do not decode every full-size original during recovery. Confirm its signature
// and intrinsic dimensions before copying or handing it to the thumbnailer.
async function originalHeader(record) {
  await checkLocal(record.path);
  const file = await fs.open(record.path, 'r');
  try {
    const header = Buffer.alloc(Math.min(record.meta.bytes, 128 * 1024));
    const { bytesRead } = await file.read(header, 0, header.length, 0);
    const buffer = header.subarray(0, bytesRead);
    if (sniffImageMime(buffer) !== record.meta.mime) return null;
    const dimensions = imageDimensions(buffer);
    if (dimensions && (!dimensions.width || !dimensions.height || dimensions.width * dimensions.height > 128_000_000)) return null;
    // JPEG metadata can extend past the header window.
    if (!dimensions && !(record.meta.mime === 'image/jpeg' && bytesRead < record.meta.bytes)) return null;
    return { buffer, mime: record.meta.mime, ...dimensions };
  } finally {
    await file.close();
  }
}

async function addOriginal(record, id, created) {
  const { meta } = record;
  const image = await originalHeader(record);
  if (!image) return null;
  const stem = `gen-${id}-${meta.index}-${randomBytes(4).toString('hex')}`;
  const paths = { image: join(IMAGES_DIR, `${stem}.${EXT_BY_MIME[image.mime]}`) };
  // Independent directory entries preserve both copies on deletion without
  // doubling disk space. Some removable/network drives do not support links.
  try {
    await fs.link(record.path, paths.image);
  } catch (error) {
    if (!['EXDEV', 'EPERM', 'ENOTSUP', 'ENOSYS', 'EOPNOTSUPP', 'EMLINK', 'EINVAL'].includes(error.code)) throw error;
    await fs.copyFile(record.path, paths.image, constants.COPYFILE_EXCL);
  }
  created.push(paths.image);
  if (thumbnailer) {
    try {
      const png = await thumbnailer(paths.image);
      if (png?.length) {
        await fs.mkdir(THUMBS_DIR, { recursive: true });
        await checkLocal(THUMBS_DIR);
        const path = join(THUMBS_DIR, stem + '.png');
        writeFileAtomic(path, png);
        created.push(path);
        paths.thumb = path;
      }
    } catch { /* The gallery can show the original when no thumbnail is available. */ }
  }
  return buildWork(id, {
    ...meta, width: image.width || meta.width, height: image.height || meta.height, image,
  }, meta.index, paths);
}

// Share the writer lock with desktop imports and explicit WebP syncs. IDs are
// checked inside the lock, including when a live job races the initial scan.
export function addArchivedWorks(records) {
  return serialized(async () => {
    const works = readGallery();
    const ids = sourceIndex(works);
    const deleted = readDeleted();
    const created = [];
    let next = Number(nextWorkId(works));
    try {
      for (const record of records) {
        const key = sourceKey(record.meta);
        if (!validSourceKey(key) || ids.has(key) || deleted.has(key)) continue;
        if (!created.length) {
          await fs.mkdir(IMAGES_DIR, { recursive: true });
          await checkLocal(IMAGES_DIR);
        }
        const start = created.length;
        try {
          const work = await addOriginal(record, String(next), created);
          if (!work) continue;
          ids.set(key, work.id);
          works.push(work);
          next += 1;
        } catch (error) {
          removeFiles(created.splice(start));
          if (!['ENOENT', 'EACCES', 'EBUSY', 'EPERM'].includes(error.code) && !(error instanceof ApiError)) throw error;
          console.warn('[gallery] 跳过不可用的原图', key);
        }
      }
      if (created.length) saveGallery(works);
      return ids;
    } catch (error) {
      removeFiles(created);
      throw error;
    }
  }).catch(error => {
    // Retry registration on the next gallery read after a transient write failure.
    recovery = undefined;
    throw error;
  });
}

/** Backfill pre-auto-save archives once per process, on first gallery access. */
export async function loadGallery() {
  recovery ??= listStoredRecords().then(async records => {
    if (!records.length) return;
    const ids = sourceIndex(readGallery());
    const deleted = readDeleted();
    const missing = records.filter(record => {
      const key = sourceKey(record.meta);
      return validSourceKey(key) && !ids.has(key) && !deleted.has(key);
    });
    missing.sort((a, b) => a.meta.createdAt - b.meta.createdAt || a.meta.index - b.meta.index);
    // Yield the writer lock between batches so a long first-run migration
    // cannot hold up new jobs until every old thumbnail has been decoded.
    const batchSize = 32;
    for (let i = 0; i < missing.length; i += batchSize) {
      await addArchivedWorks(missing.slice(i, i + batchSize));
    }
  }).catch(error => {
    recovery = undefined;
    console.warn('[gallery] 补录失败，保留已有图库', error.code);
  });
  await recovery;
  return readGallery();
}

/**
 * POST /api/gallery/sync
 * body: { jobId, index, thumbs: { md: dataURL, sm: dataURL } }
 */
export function syncGalleryWork(body, getJobSyncMeta) {
  const input = validateRequest(body);
  return serialized(async () => {
    const text = readWorksText();
    const works = parseWorks(text);
    const deleted = readDeleted();

    // Idempotency is checked before touching the job: a synced work stays
    // addressable even after its in-memory original has expired.
    const key = sourceKey(input);
    const existing = works.find(work => sourceKey(work?.source) === key);
    if (existing) {
      if (deleted.delete(key)) {
        try { writeDeleted(deleted); } catch { /* stale tombstone is harmless */ }
      }
      return { work: existing, created: false, total: works.length };
    }

    const job = getJobSyncMeta?.(input.jobId, input.index);
    if (job && job.state !== 'succeeded') {
      throw new ApiError('JOB_NOT_READY', '任务尚未完成，无法同步', 409);
    }
    // A restart wipes the in-memory job store, but the original was persisted
    // on success. Fall back to that copy, keeping the exact same work flow:
    // the prompt/dimensions/model all come from the sidecar JSON.
    let source = job;
    if (!source) {
      const stored = await findStoredImage(input.jobId, input.index);
      if (!stored) {
        throw new ApiError('JOB_NOT_FOUND', '任务或图片不存在，可能已过期', 404);
      }
      source = { ...stored.meta, image: { buffer: stored.buffer, mime: stored.mime } };
    }

    const workId = nextWorkId(works);
    const stem = `gen-${workId}-${input.index}`;
    const imageExt = EXT_BY_MIME[source.image.mime]
      || EXT_BY_MIME[sniffImageMime(source.image.buffer)]
      || 'bin';
    const paths = {
      image: join(IMAGES_DIR, `${stem}.${imageExt}`),
      thumb: join(THUMBS_DIR, `${stem}.webp`),
      sm: join(THUMBS_SM_DIR, `${stem}.webp`),
    };
    const work = buildWork(workId, {
      ...source, jobId: input.jobId, prompt: formatPromptForStorage(source.prompt),
    }, input.index, paths);

    const created = [];
    try {
      // Original bytes, untouched: no re-encode, no resize.
      writeFileAtomic(paths.image, source.image.buffer);
      created.push(paths.image);
      writeFileAtomic(paths.thumb, input.thumbs.md);
      created.push(paths.thumb);
      writeFileAtomic(paths.sm, input.thumbs.sm);
      created.push(paths.sm);

      works.push(work);
      saveGallery(works, text.includes('\r\n'));
      if (deleted.delete(key)) {
        try { writeDeleted(deleted); } catch { /* the work is present; keep the tombstone for later cleanup */ }
      }
    } catch (err) {
      // A failed works.js write must not leave orphaned image files behind.
      removeFiles(created);
      if (err instanceof ApiError) throw err;
      throw syncFailed('同步作品失败，请检查磁盘权限');
    }

    return { work, created: true, total: works.length };
  });
}

function parseDeleteIds(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw badRequest('请求内容不合法');
  }
  const raw = body.ids;
  if (!Array.isArray(raw) || !raw.length || raw.length > MAX_DELETE_IDS) {
    throw badRequest('请选择要删除的作品');
  }
  const ids = new Set();
  for (const value of raw) {
    if (typeof value !== 'string' || !/^[0-9]{1,16}$/.test(value)) {
      throw badRequest('作品 ID 不合法');
    }
    ids.add(value);
  }
  return ids;
}

function workFiles(work) {
  const files = new Set();
  const add = (value) => {
    if (typeof value !== 'string') return;
    const file = value.replace(/^\/+/, '');
    if (GALLERY_FILE_RE.test(file)) files.add(file);
  };
  const addShot = (value) => {
    if (!value || typeof value !== 'object') return;
    add(value.image); add(value.file); add(value.thumb);
  };
  if (!work || typeof work !== 'object') return files;
  add(work.image); add(work.thumb); addShot(work.ref);
  if (Array.isArray(work.shots)) work.shots.forEach(addShot);
  return files;
}

/** POST /api/gallery/delete { ids: [workId, ...] } */
export function deleteGalleryWorks(body) {
  const ids = parseDeleteIds(body);
  return serialized(async () => {
    const text = readWorksText();
    const works = parseWorks(text);
    const removed = [];
    const remaining = [];
    for (const work of works) {
      if (ids.has(String(work?.id))) removed.push(work);
      else remaining.push(work);
    }
    if (!removed.length) return { removed: 0, total: works.length };

    const keep = new Set();
    for (const work of remaining) for (const file of workFiles(work)) keep.add(file);
    const drop = new Set();
    for (const work of removed) {
      for (const file of workFiles(work)) if (!keep.has(file)) drop.add(file);
    }
    // Synced works also write a small thumbnail that is derived from the md one.
    for (const file of [...drop]) {
      const match = /^media\/prompt\/thumbs\/([\w-]+)\.[^.]+$/.exec(file);
      if (!match) continue;
      const small = `media/prompt/thumbs/sm/${match[1]}.webp`;
      if (!keep.has(small)) drop.add(small);
    }

    const deleted = readDeleted();
    let markDeleted = false;
    const removedSourceKeys = [];
    const removedSources = [];
    for (const work of removed) {
      const key = sourceKey(work?.source);
      if (validSourceKey(key)) {
        removedSourceKeys.push(key);
        removedSources.push({ jobId: String(work.source.jobId), index: Number(work.source.index) });
        if (!deleted.has(key)) {
          deleted.add(key);
          markDeleted = true;
        }
      }
    }

    try {
      saveGallery(remaining, text.includes('\r\n'));
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw syncFailed('删除作品失败，请检查磁盘权限');
    }
    if (markDeleted) {
      try { writeDeleted(deleted); } catch { console.warn('[gallery] 无法记录已删除的原作'); }
    }

    let rootReal;
    try { rootReal = await fs.realpath(PROJECT_ROOT); } catch { rootReal = PROJECT_ROOT; }
    for (const file of drop) {
      const target = join(PROJECT_ROOT, ...file.split('/'));
      const relativePath = relative(PROJECT_ROOT, target);
      if (!relativePath || relativePath.startsWith('..') || isAbsolute(relativePath)) continue;
      try {
        const dirReal = await fs.realpath(dirname(target));
        const relDir = relative(rootReal, dirReal);
        if (relDir.startsWith('..') || isAbsolute(relDir)) continue;
        await fs.unlink(target);
      } catch (error) {
        if (error.code !== 'ENOENT') console.warn('[gallery] 无法删除作品文件', error.code);
      }
    }
    for (const src of removedSources) {
      try { await deleteStoredImage(src.jobId, src.index); } catch (_) { /* non-fatal */ }
    }
    return { removed: removed.length, total: remaining.length, removedSourceKeys };
  });
}

/** GET /api/gallery/synced → { works: { "jobId:index": workId }, total } */
export async function getSyncedWorks() {
  const works = await loadGallery();
  return {
    works: Object.fromEntries(sourceIndex(works)),
    total: works.length,
    deletedKeys: [...readDeleted()],
  };
}
