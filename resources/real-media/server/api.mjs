/**
 * HTTP API for the local generation proxy. Frozen routes:
 *
 *   GET  /api/providers
 *   POST /api/providers/reload
 *   POST /api/providers/test        {providerId}
 *   GET  /api/providers/config
 *   POST /api/providers/config      {providers:[...]}
 *   POST /api/generate              202 {jobId}
 *   GET  /api/history               explicit local recovery (loopback only)
 *   GET  /api/jobs/:id
 *   GET  /api/jobs/:id/images/:index
 *   POST /api/jobs/:id/cancel
 *   GET  /api/session/spend
 *   POST /api/session/spend         {limitCny}
 *   POST /api/gallery/sync           {jobId,index,thumbs:{md,sm}}
 *   POST /api/gallery/delete         {ids:[workId,...]}
 *   GET  /api/gallery/synced
 *
 * All errors use {error:{code,message}}.
 */
import { randomInt } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import {
  LIMITS, apiKeyFor, estimateCost, keyPresent, resolveProviderModel,
} from './config.mjs';
import {
  apiLimiter, getSpend, jobLimiter, setSpendLimit,
} from './limits.mjs';
import {
  cancelJob, enqueueJob, getJob, getJobImageMeta, getJobSyncMeta,
} from './jobs.mjs';
import { findStoredImage, listStoredImages } from './output-store.mjs';
import {
  getProviderConfigPayload, listProvidersPayload, reloadProvidersPayload,
  saveProviderConfigPayload, testProvider,
} from './providers.mjs';
import {
  GALLERY_SYNC_BODY_BYTES, deleteGalleryWorks, getSyncedWorks, syncGalleryWork,
} from './gallery.mjs';
import {
  ApiError, imageDownloadDisposition, json, parseDataUrl, readJsonBody, sendError, sniffImageMime,
} from './util.mjs';

function clientIp(req) {
  return String(req.socket?.remoteAddress || 'unknown').replace(/^::ffff:/, '');
}

// Unlike individual job URLs, this endpoint enumerates every local prompt.
// Require a loopback connection and local Host even if LAN serving is enabled.
function requireLocalHistory(req, ip) {
  const { host, origin, 'sec-fetch-site': site } = req.headers;
  if ((ip !== '127.0.0.1' && ip !== '::1')
    || !/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/i.test(host)
    || (site && site !== 'same-origin' && site !== 'none')
    || (origin && origin !== `http://${host}` && origin !== `https://${host}`)) {
    throw new ApiError('BAD_REQUEST', '仅允许在本机恢复生成记录', 403);
  }
}

function requireMethod(req, allowed) {
  if (!allowed.includes(req.method)) {
    throw new ApiError(
      'BAD_REQUEST',
      `方法不允许；该接口只接受 ${allowed.join(' / ')}`,
      405,
      { Allow: allowed.join(', ') },
    );
  }
}

function requiredString(value, label, maxLength) {
  if (typeof value !== 'string') {
    throw new ApiError('BAD_REQUEST', `${label} 必须是字符串`, 400);
  }
  const text = value.trim();
  if (!text) throw new ApiError('BAD_REQUEST', `${label} 不能为空`, 400);
  if (text.length > maxLength) {
    throw new ApiError('BAD_REQUEST', `${label} 不能超过 ${maxLength} 个字符`, 400);
  }
  return text;
}

function integerInRange(value, label, min, max) {
  const n = typeof value === 'string' && /^[0-9]+$/.test(value.trim())
    ? Number(value.trim())
    : value;
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new ApiError('BAD_REQUEST', `${label} 必须是 ${min}–${max} 的整数`, 400);
  }
  return n;
}

const ALLOWED_REF_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);

function parseReferenceImages(raw) {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    throw new ApiError('BAD_REQUEST', 'images 必须是图片数组', 400);
  }
  if (raw.length > LIMITS.maxRefImages) {
    throw new ApiError('BAD_REQUEST', `参考图最多上传 ${LIMITS.maxRefImages} 张`, 400);
  }
  const images = [];
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    if (typeof item !== 'string' || !item.startsWith('data:image/')) {
      throw new ApiError('BAD_REQUEST', `第 ${i + 1} 张参考图必须是合法的 image dataURL`, 400);
    }
    const parsed = parseDataUrl(item);
    if (!parsed || !parsed.buffer.length) {
      throw new ApiError('BAD_REQUEST', `第 ${i + 1} 张参考图内容无法解析`, 400);
    }
    if (parsed.buffer.length > LIMITS.maxRefImageBytes) {
      const mb = Math.round(LIMITS.maxRefImageBytes / (1024 * 1024));
      throw new ApiError('BAD_REQUEST', `第 ${i + 1} 张参考图超过 ${mb} MB 上限`, 400);
    }
    const mime = sniffImageMime(parsed.buffer);
    if (!mime || !ALLOWED_REF_MIMES.has(mime)) {
      throw new ApiError('BAD_REQUEST', `第 ${i + 1} 张参考图格式不受支持，仅支持 PNG / JPEG / WebP`, 400);
    }
    images.push({ buffer: parsed.buffer, mime });
  }
  return images;
}

function parseEnumOption(raw, fieldName, allowed, fallback, modelLabel, optionLabel) {
  if (!Array.isArray(allowed) || !allowed.length) return null;
  if (raw !== undefined && raw !== null && raw !== '') {
    const requested = requiredString(raw, fieldName, 32).toLowerCase();
    if (!allowed.includes(requested)) {
      throw new ApiError(
        'BAD_REQUEST',
        `${modelLabel} 不支持${optionLabel} ${requested}；可选：${allowed.join(' / ')}`,
        400,
      );
    }
    return requested;
  }
  return fallback || allowed[0];
}

/** Human-readable ratio range for the custom-size validation message. */
function customRatioLabel(custom) {
  const low = Number(custom?.minRatio);
  const high = Number(custom?.maxRatio);
  if (!Number.isFinite(low) || !Number.isFinite(high) || low <= 0 || high <= 0) return '允许范围';
  const simple = (value) => Math.abs(value - Math.round(value)) < 1e-6;
  const lowReciprocal = 1 / low;
  if (simple(high) && simple(lowReciprocal) && Math.abs(low * high - 1) < 1e-6) {
    const left = low < 1 ? `1:${Math.round(lowReciprocal)}` : `${Math.round(low)}:1`;
    const right = high > 1 ? `${Math.round(high)}:1` : `1:${Math.round(1 / high)}`;
    return `${left}–${right}`;
  }
  return `${low}–${high}`;
}

async function handleGenerate(req, res, ip) {
  const body = await readJsonBody(req, LIMITS.generateBodyBytes);
  const providerId = requiredString(body.providerId, 'providerId', 64);
  const modelId = requiredString(body.modelId, 'modelId', 120);
  const { provider, model } = resolveProviderModel(providerId, modelId);

  const prompt = requiredString(body.prompt, 'prompt', LIMITS.maxPromptChars);
  let negative = null;
  if (model.supportsNegative && body.negative !== undefined && body.negative !== null && body.negative !== '') {
    negative = requiredString(body.negative, 'negative', LIMITS.maxNegativeChars);
  }
  const autoSize = model.supportsAutoSize
    && typeof body.size === 'string'
    && body.size.trim().toLowerCase() === 'auto';
  const width = autoSize ? null : integerInRange(body.width, 'width', LIMITS.minSide, LIMITS.maxSide);
  const height = autoSize ? null : integerInRange(body.height, 'height', LIMITS.minSide, LIMITS.maxSide);
  // Some models cannot fan out (Ming layer returns 2–9 layers for one reference,
  // so one request already produces the whole layer set).
  const countLimit = Number.isInteger(model.maxCount) && model.maxCount > 0
    ? Math.min(LIMITS.maxImages, model.maxCount)
    : LIMITS.maxImages;
  const count = body.count === undefined
    ? 1
    : integerInRange(body.count, 'count', 1, countLimit);
  const refImages = parseReferenceImages(body.images);

  const quality = parseEnumOption(body.quality, 'quality', model.qualities, model.defaultQuality, model.label, '质量档位');
  const complexity = parseEnumOption(body.complexity, 'complexity', model.complexities, model.defaultComplexity, model.label, '复杂度');
  const outputFormat = parseEnumOption(body.outputFormat, 'outputFormat', model.outputFormats, model.defaultOutputFormat, model.label, '输出格式');
  const background = parseEnumOption(body.background, 'background', model.backgrounds, model.defaultBackground, model.label, '背景');
  const moderation = parseEnumOption(body.moderation, 'moderation', model.moderations, model.defaultModeration, model.label, '审核级别');
  const inputFidelity = parseEnumOption(body.inputFidelity, 'inputFidelity', model.inputFidelities, model.defaultInputFidelity, model.label, '参考保真度');

  if (background === 'transparent' && outputFormat === 'jpeg') {
    throw new ApiError(
      'BAD_REQUEST',
      '透明背景仅支持 PNG 或 WebP 输出格式，不支持 JPEG。',
      400,
    );
  }

  if (!autoSize && model.sizes.length && !model.sizes.some((s) => s.width === width && s.height === height)) {
    const custom = model.customSize;
    if (custom) {
      const pixels = width * height;
      const ratio = width / height;
      const validCustom = width % custom.step === 0
        && height % custom.step === 0
        && width <= custom.maxEdge
        && height <= custom.maxEdge
        && pixels >= custom.minPixels
        && pixels <= custom.maxPixels
        && ratio >= custom.minRatio - 1e-6
        && ratio <= custom.maxRatio + 1e-6;
      if (!validCustom) {
        const stepRule = custom.step === 1 ? '宽高需为正整数' : `宽高需为 ${custom.step} 的倍数`;
        throw new ApiError(
          'BAD_REQUEST',
          `${model.label} 自定义尺寸 ${width}×${height} 不符合规则：${stepRule}、单边不超过 ${custom.maxEdge}、比例在 ${customRatioLabel(custom)} 之间、总像素在 ${custom.minPixels}–${custom.maxPixels} 之间。`,
          400,
        );
      }
    } else {
      const examples = model.sizes.slice(0, 4)
        .map((s) => `${s.width}×${s.height}`)
        .join('、');
      throw new ApiError(
        'BAD_REQUEST',
        `${model.label} 不支持 ${width}×${height}；可用尺寸如 ${examples} 等，请从模型尺寸列表中选择。`,
        400,
      );
    }
  }

  // Reference-image capability is declared by the model catalogue. Models that
  // predate these fields keep the legacy behaviour: references allowed (up to
  // the global limit) and none required. AntDigital text-to-image models set
  // supportsReferences:false and must never reach the upstream edits endpoint;
  // Ming-Image 0.1 Design Layer requires exactly one reference image.
  const supportsReferences = model.supportsReferences !== false;
  const requiresReferences = model.requiresReferences === true;
  const maxReferences = Number.isInteger(model.maxReferences)
    ? model.maxReferences
    : LIMITS.maxRefImages;
  if (!supportsReferences && refImages.length > 0) {
    throw new ApiError('BAD_REQUEST', `${model.label} 仅支持文生图，不支持参考图。`, 400);
  }
  if (requiresReferences && refImages.length === 0) {
    const needed = Number.isInteger(model.maxReferences) && model.maxReferences > 0
      ? ` ${model.maxReferences} 张`
      : '';
    throw new ApiError('BAD_REQUEST', `${model.label} 需要提供${needed}参考图，请上传后再生成。`, 400);
  }
  if (refImages.length > maxReferences) {
    throw new ApiError('BAD_REQUEST', `${model.label} 最多支持 ${maxReferences} 张参考图。`, 400);
  }

  // Seed is intentionally not accepted from the client anymore. When the
  // model supports it, generate a fresh random base seed server-side; the
  // adapters derive seed+index for multi-image requests. Ark (supportsSeed
  // false) gets no seed at all.
  const seed = model.supportsSeed ? randomInt(0, 2147483648) : null;

  // No watermark request parameter or model capability bit: the Ark adapter
  // forces watermark:false and custom OpenAI providers omit it.

  // Parameter validation intentionally precedes key/rate checks so every
  // malformed field is reported as BAD_REQUEST with its field name.
  if (!keyPresent(provider)) {
    throw new ApiError(
      'KEY_MISSING',
      `未检测到环境变量 ${provider.envVar}；请先设置该变量并重启服务进程。`,
      400,
    );
  }

  const rate = jobLimiter.take(ip);
  if (!rate.ok) {
    throw new ApiError(
      'RATE_LIMITED',
      `生成请求过于频繁，请 ${rate.retryAfterSec} 秒后再试。`,
      429,
      { 'Retry-After': String(rate.retryAfterSec) },
    );
  }

  const params = {
    prompt,
    negative: model.supportsNegative ? negative : null,
    size: autoSize ? 'auto' : null,
    width,
    height,
    count,
    quality,
    complexity,
    outputFormat,
    background,
    moderation,
    inputFidelity,
    images: refImages,
    seed: model.supportsSeed ? seed : null,
  };
  const estimatedCost = estimateCost(provider, model, width, height, count, quality);
  const apiKey = apiKeyFor(provider);
  const jobId = enqueueJob({
    provider,
    model,
    params,
    estimatedCost,
    apiKey,
  });
  json(res, 202, { jobId }, { Location: `/api/jobs/${jobId}` });
}

async function route(req, res, path, ip) {
  if (path === '/api/providers') {
    requireMethod(req, ['GET']);
    json(res, 200, listProvidersPayload());
    return;
  }
  if (path === '/api/providers/reload') {
    requireMethod(req, ['POST']);
    json(res, 200, reloadProvidersPayload());
    return;
  }
  if (path === '/api/providers/test') {
    requireMethod(req, ['POST']);
    const body = await readJsonBody(req, LIMITS.bodyBytes);
    const providerId = requiredString(body.providerId, 'providerId', 64);
    json(res, 200, await testProvider(providerId));
    return;
  }
  if (path === '/api/providers/config') {
    if (req.method === 'GET') {
      json(res, 200, getProviderConfigPayload());
      return;
    }
    requireMethod(req, ['POST']);
    const body = await readJsonBody(req, LIMITS.bodyBytes);
    json(res, 200, saveProviderConfigPayload(body));
    return;
  }
  if (path === '/api/generate') {
    requireMethod(req, ['POST']);
    await handleGenerate(req, res, ip);
    return;
  }
  if (path === '/api/history') {
    requireMethod(req, ['GET']);
    requireLocalHistory(req, ip);
    json(res, 200, { images: await listStoredImages() }, { 'Cross-Origin-Resource-Policy': 'same-origin' });
    return;
  }
  if (path === '/api/gallery/sync') {
    requireMethod(req, ['POST']);
    const body = await readJsonBody(req, GALLERY_SYNC_BODY_BYTES);
    json(res, 200, await syncGalleryWork(body, getJobSyncMeta));
    return;
  }
  if (path === '/api/gallery/delete') {
    requireMethod(req, ['POST']);
    const body = await readJsonBody(req, LIMITS.bodyBytes);
    json(res, 200, await deleteGalleryWorks(body));
    return;
  }
  if (path === '/api/gallery/synced') {
    requireMethod(req, ['GET']);
    json(res, 200, await getSyncedWorks());
    return;
  }
  if (path === '/api/session/spend') {
    if (req.method === 'GET') {
      json(res, 200, getSpend());
      return;
    }
    requireMethod(req, ['POST']);
    const body = await readJsonBody(req, LIMITS.bodyBytes);
    if (body.limitCny === undefined || body.limitCny === null) {
      throw new ApiError('BAD_REQUEST', '缺少 limitCny', 400);
    }
    json(res, 200, setSpendLimit(body.limitCny));
    return;
  }

  const imageMatch = /^\/api\/jobs\/([^/]+)\/images\/(\d+)$/.exec(path);
  if (imageMatch) {
    requireMethod(req, ['GET', 'HEAD']);
    const [, jobId, rawIndex] = imageMatch;
    const index = Number(rawIndex);
    let imageMeta = getJobImageMeta(jobId, index);
    if (!imageMeta) {
      const stored = await findStoredImage(jobId, index, { metadataOnly: true });
      if (stored) {
        const { providerId, modelId, mime, bytes } = stored.meta;
        imageMeta = { providerId, modelId, index, image: { mime, bytes, path: stored.path } };
      }
    }
    if (!imageMeta) throw new ApiError('BAD_REQUEST', '图片不存在或任务已过期', 404);
    const { image } = imageMeta;
    res.writeHead(200, {
      'Content-Type': image.mime,
      'Content-Length': image.buffer?.length ?? image.bytes,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': imageDownloadDisposition(
        imageMeta.providerId,
        imageMeta.modelId,
        imageMeta.index,
        image.mime,
      ),
    });
    if (req.method === 'HEAD') res.end();
    else if (image.buffer) res.end(image.buffer);
    else {
      // Browsing a large restored archive must not buffer every original.
      await pipeline(createReadStream(image.path), res).catch(() => res.destroy());
    }
    return;
  }

  const cancelMatch = /^\/api\/jobs\/([^/]+)\/cancel$/.exec(path);
  if (cancelMatch) {
    requireMethod(req, ['POST']);
    cancelJob(cancelMatch[1]);
    json(res, 200, { ok: true });
    return;
  }

  const jobMatch = /^\/api\/jobs\/([^/]+)$/.exec(path);
  if (jobMatch) {
    requireMethod(req, ['GET']);
    const job = await getJob(jobMatch[1]);
    if (!job) throw new ApiError('BAD_REQUEST', '任务不存在或已过期', 404);
    json(res, 200, job);
    return;
  }

  throw new ApiError('BAD_REQUEST', '接口不存在', 404);
}

/**
 * Returns true when the request belongs to /api/* (the caller must not fall
 * through to the static file server). Never throws: errors become JSON.
 */
export async function handleApi(req, res) {
  let path;
  try {
    path = new URL(req.url, 'http://localhost').pathname.replace(/\/+$/, '') || '/';
  } catch {
    json(res, 400, { error: { code: 'BAD_REQUEST', message: '请求地址不合法' } });
    return true;
  }
  if (path !== '/api' && !path.startsWith('/api/')) return false;

  try {
    const ip = clientIp(req);
    const limit = apiLimiter.take(ip);
    if (!limit.ok) {
      throw new ApiError(
        'RATE_LIMITED',
        `请求过于频繁，请 ${limit.retryAfterSec} 秒后再试。`,
        429,
        { 'Retry-After': String(limit.retryAfterSec) },
      );
    }
    await route(req, res, path, ip);
  } catch (err) {
    if (!(err instanceof ApiError)) {
      // Deliberately no error message/stack: it could contain upstream text.
      console.error('[api] unexpected server error');
    }
    sendError(res, err);
  }
  return true;
}
