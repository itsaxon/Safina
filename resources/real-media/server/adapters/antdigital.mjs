/**
 * AntDigital MaaS image adapter (protocol: "antdigital-images"), covering the
 * 13 image-generation models in the public AntDigital DTMaaS catalogue
 * (verified 2026-12-19 against the public catalogue and upstream API docs).
 *
 * Three documented request shapes:
 *   1. OpenAI-compatible generations (11 models):
 *      POST {baseUrl}/images/generations, JSON:
 *      { model, prompt, n: 1, size: "WxH", response_format?: "url", seed? }
 *      Ming-Image 0.1 Design omits `n`, `size` and `response_format`; the other
 *      generation models ask for `response_format:"url"`. Both data[].url and
 *      data[].b64_json (or a data URL) are accepted when parsing results.
 *   2. DashScope multimodal (z-image-turbo):
 *      POST {dashscopeBaseUrl}/services/aigc/multimodal-generation/generation
 *      { model, input: { messages: [{ role: "user", content: [{ text }] }] },
 *        parameters: { size: "W*H", prompt_extend: false } }
 *      Images live in output.choices[].message.content[].image; data[] is a
 *      fallback. No `n`; prompt_extend:false selects the 0.10 CNY/image tier.
 *   3. OpenAI-compatible edits (Ming-Image 0.1 Design Layer):
 *      POST {baseUrl}/images/edits, multipart/form-data with model, prompt,
 *      image[] (one reference required), size and response_format:"url". No
 *      `n`. One request may return multiple layer images in data[] (the
 *      catalogue caps count at 1 and the adapter keeps every returned layer).
 *
 * `count` is always independent n=1-style requests (concurrency 4). Only HTTP
 * 429 is retried, once. Text-to-image models never use /images/edits: the
 * request shape is chosen by model.api, not by the presence of references.
 * Result URLs are downloaded immediately using provider.imageDownloadTimeoutMs
 * so the server owns the image bytes.
 */
import { LIMITS } from '../config.mjs';
import {
  ApiError, decodeBase64, fetchBuffer, fetchJson, imageDimensions, joinUrl,
  mapLimit, parseDataUrl, redact, roundCny, seedForIndex, sleep, sniffImageMime,
} from '../util.mjs';

const REQUEST_CONCURRENCY = 4;
const DASHSCOPE_PATH = '/services/aigc/multimodal-generation/generation';

// AntDigital / MiniMax business error codes (contract-spec §Response/errors).
const QUOTA_CODES = ['1008', '2053', '2056', '2067', '2068'];
const RATE_CODES = ['1002'];
const CONTENT_CODES = ['1026', '1027'];
const TIMEOUT_CODES = ['1001'];

function providerName(provider) {
  return provider?.label || '蚂蚁科技';
}

function hasErrorCode(rawCode, haystack, codes) {
  const code = String(rawCode ?? '').trim();
  return codes.some((candidate) => code === candidate
    || new RegExp(`(?:^|\\D)${candidate}(?:\\D|$)`).test(haystack));
}

/**
 * Maps AntDigital gateway errors (OpenAI-style error{message,type,code} plus
 * trace_id/request_id), DashScope {code,message} errors and per-item
 * data[].error objects. Quota, content-safety and timeout codes win over the
 * generic HTTP status buckets so a 422/400 carrying 1026/1027/1008 is reported
 * accurately.
 */
function mapAntdigitalError(status, payload, provider, apiKey) {
  const name = providerName(provider);
  let raw = payload && typeof payload === 'object' ? payload : {};
  if (raw.error && typeof raw.error === 'object') raw = raw.error;
  else if (typeof raw.error === 'string') raw = { message: raw.error };
  const rawCode = raw.code ?? raw.type ?? raw.error_code ?? payload?.code ?? payload?.type ?? '';
  const rawMessage = String(raw.message ?? raw.msg ?? payload?.message ?? payload?.msg ?? '');
  const haystack = `${String(rawCode)} ${rawMessage}`.toLowerCase();
  const detail = redact(rawMessage || String(rawCode) || `HTTP ${status}`, [apiKey, provider.envVar]);

  if (hasErrorCode(rawCode, haystack, QUOTA_CODES)
    || /quota|balance|arrear|insufficient|欠费|余额|额度/.test(haystack)) {
    return new ApiError('QUOTA_EXCEEDED', `${name} 额度不足，请检查账户余额或套餐。`, 402);
  }
  if (status === 401 || status === 403
    || /invalid.?api.?key|unauthor|authenticat|access.?denied|鉴权/.test(haystack)) {
    return new ApiError('AUTH_FAILED', `${name} 鉴权失败，请检查环境变量 ${provider.envVar}。`, 401);
  }
  if (status === 429 || hasErrorCode(rawCode, haystack, RATE_CODES)
    || /rate.?limit|throttl|too.?many.?request/.test(haystack)) {
    return new ApiError('RATE_LIMITED', `${name} 请求过于频繁，请稍后再试。`, 429);
  }
  if (hasErrorCode(rawCode, haystack, CONTENT_CODES)
    || /moderation|content.?safety|safety|sensitive|policy|blocked|unsafe|datainspection|infringement|审核|违规/.test(haystack)) {
    return new ApiError('CONTENT_BLOCKED', `提示词或生成结果被 ${name} 内容审核拦截，请修改后重试。`, 422);
  }
  if (hasErrorCode(rawCode, haystack, TIMEOUT_CODES)
    || /timeout|timed.?out|超时/.test(haystack)) {
    return new ApiError('TIMEOUT', `${name} 生成超时，请稍后重试。`, 504);
  }
  if (status === 400 || status === 404 || status === 422
    || /invalid|bad.?request|not.?found|unsupported|参数/.test(haystack)) {
    return new ApiError('BAD_REQUEST', `${name} 拒绝了本次参数：${detail}`, 400);
  }
  return new ApiError('PROVIDER_ERROR', `${name} 返回错误：${detail}`, 502);
}

function mergeUsageValue(current, next) {
  if (typeof current === 'number' && typeof next === 'number') return current + next;
  if (current && next && typeof current === 'object' && typeof next === 'object'
    && !Array.isArray(current) && !Array.isArray(next)) {
    const merged = { ...current };
    for (const [key, value] of Object.entries(next)) {
      merged[key] = Object.prototype.hasOwnProperty.call(merged, key)
        ? mergeUsageValue(merged[key], value)
        : value;
    }
    return merged;
  }
  return current !== undefined && current !== null ? current : next;
}

/** Sums numeric usage counters (including nested token-detail objects). */
function mergeUsage(usages) {
  let merged = null;
  for (const usage of usages) {
    if (!usage || typeof usage !== 'object') continue;
    merged = merged === null ? { ...usage } : mergeUsageValue(merged, usage);
  }
  return merged;
}

async function postGeneration(endpoint, body, ctx, provider, { form = false, dashscope = false } = {}) {
  const headers = {
    Authorization: `Bearer ${ctx.apiKey}`,
    Accept: 'application/json',
  };
  if (!form) headers['Content-Type'] = 'application/json';
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const response = await fetchJson(endpoint, {
      method: 'POST',
      headers,
      body,
      timeoutMs: ctx.requestTimeoutMs,
      signal: ctx.signal,
      maxBytes: 48 * 1024 * 1024,
    });
    // A 429 does not start a paid generation; retry it once. Any other
    // failure (including a timeout after the upstream may still finish and
    // bill) is never retried automatically.
    if (response.status === 429 && attempt === 0) {
      const retryAfter = Math.min(3, Number(response.headers.get('retry-after')) || 1);
      await sleep(Math.max(300, retryAfter * 1000), ctx.signal);
      continue;
    }
    if (response.status < 200 || response.status >= 300) {
      throw mapAntdigitalError(response.status, response.json, provider, ctx.apiKey);
    }
    const payload = response.json || {};
    if (payload.error) {
      throw mapAntdigitalError(response.status, payload, provider, ctx.apiKey);
    }
    // DashScope reports business errors as a top-level {code, message} object
    // without output/data instead of an OpenAI `error` object.
    if (dashscope && payload.code && !payload.output && !Array.isArray(payload.data)) {
      throw mapAntdigitalError(response.status, payload, provider, ctx.apiKey);
    }
    return payload;
  }
  throw new ApiError('RATE_LIMITED', `${providerName(provider)} 持续限流，请稍后再试。`, 429);
}

function extForMime(mime) {
  if (mime === 'image/jpeg') return 'jpg';
  if (mime === 'image/webp') return 'webp';
  return 'png';
}

function fallbackMimeFor(model) {
  // Ming layer output is always PNG; other upstream models default to JPEG.
  return model.api === 'openai-edits' ? 'image/png' : 'image/jpeg';
}

function dataImageRefs(payload) {
  const refs = [];
  const errors = [];
  const data = Array.isArray(payload?.data) ? payload.data : [];
  for (const item of data) {
    if (item?.error) {
      errors.push(typeof item.error === 'object' ? item.error : { message: String(item.error) });
      continue;
    }
    if (typeof item?.url === 'string' && item.url.trim()) refs.push(item.url.trim());
    else if (typeof item?.b64_json === 'string' && item.b64_json) refs.push(item.b64_json);
    else if (typeof item?.image === 'string' && item.image) refs.push(item.image);
  }
  return { refs, errors };
}

function extractImageRefs(payload, model) {
  if (model.api === 'dashscope') {
    const refs = [];
    const choices = payload?.output?.choices;
    if (Array.isArray(choices)) {
      for (const choice of choices) {
        const content = choice?.message?.content;
        if (!Array.isArray(content)) continue;
        for (const item of content) {
          if (typeof item?.image === 'string' && item.image.trim()) refs.push(item.image.trim());
        }
      }
    }
    if (refs.length) return { refs, errors: [] };
  }
  return dataImageRefs(payload);
}

async function resolveImageRef(ref, { model, width, height, ctx, provider }) {
  const name = providerName(provider);
  let buffer = null;
  let mime = null;
  if (ref.startsWith('data:')) {
    const parsed = parseDataUrl(ref);
    if (!parsed) throw new ApiError('PROVIDER_ERROR', `${name} 返回了无法解析的图片数据。`, 502);
    buffer = parsed.buffer;
    mime = parsed.mime;
  } else if (/^https?:\/\//i.test(ref)) {
    const timeoutMs = Number.isFinite(provider.imageDownloadTimeoutMs)
      ? provider.imageDownloadTimeoutMs
      : LIMITS.imageDownloadTimeoutMs;
    const downloaded = await fetchBuffer(ref, {
      timeoutMs,
      signal: ctx.signal,
      maxBytes: LIMITS.maxImageBytes,
    });
    buffer = downloaded.buffer;
    mime = downloaded.contentType || null;
  } else {
    buffer = decodeBase64(ref);
  }
  if (!buffer) throw new ApiError('PROVIDER_ERROR', `${name} 返回的图片无法解析。`, 502);
  mime = sniffImageMime(buffer) || mime || fallbackMimeFor(model);
  const dims = imageDimensions(buffer) || { width: width || 1024, height: height || 1024 };
  return { buffer, mime, width: dims.width, height: dims.height };
}

function buildOpenAiBody(model, params, callSeed) {
  const body = { model: model.id, prompt: params.prompt };
  if (model.sendN !== false) body.n = 1;
  // Ming-Image 0.1 Design rejects explicit sizes on AntDigital; it always uses
  // the platform default (the catalogue keeps 1280×1280 as its only cell).
  if (model.sendSize !== false) body.size = `${params.width}x${params.height}`;
  if (model.responseFormat) body.response_format = model.responseFormat;
  if (model.supportsSeed && callSeed !== null) body.seed = callSeed;
  // Never send prompt_extend, negative_prompt, watermark or stream: none of
  // them are part of this catalogue contract.
  return body;
}

function buildDashScopeBody(model, params) {
  return {
    model: model.id,
    input: {
      messages: [
        { role: 'user', content: [{ text: params.prompt }] },
      ],
    },
    parameters: {
      size: `${params.width}*${params.height}`,
      // AntDigital's z-image example disables prompt enhancement; that is the
      // 0.10 CNY/image price tier.
      prompt_extend: false,
    },
  };
}

function buildEditsForm(model, params, refImage) {
  const form = new FormData();
  form.append('model', model.id);
  form.append('prompt', params.prompt);
  const mime = refImage?.mime || 'image/png';
  form.append('image[]', new Blob([refImage.buffer], { type: mime }), `ref-1.${extForMime(mime)}`);
  form.append('size', `${params.width}x${params.height}`);
  // The edits endpoint accepts response_format (url or b64_json); ask for url so
  // a 2–9 layer PNG response does not balloon into one giant JSON payload.
  if (model.responseFormat) form.append('response_format', model.responseFormat);
  // The edits endpoint documents no n or watermark field.
  return form;
}

export async function generateAntdigital({ provider, model, params, ctx }) {
  const { width, height, count } = params;
  const name = providerName(provider);
  const api = model.api || 'openai';
  const refImages = Array.isArray(params.images) ? params.images : [];
  if (api === 'openai-edits' && !refImages.length) {
    throw new ApiError('BAD_REQUEST', `${name} 需要 1 张参考图。`, 400);
  }
  const indices = Array.from({ length: count }, (_, index) => index);
  let completed = 0;

  const batches = await mapLimit(indices, REQUEST_CONCURRENCY, async (_item, index) => {
    ctx.throwIfCancelled();
    const callSeed = seedForIndex(params.seed, index);
    let payload;
    if (api === 'dashscope') {
      const endpoint = joinUrl(provider.dashscopeBaseUrl, DASHSCOPE_PATH);
      payload = await postGeneration(
        endpoint,
        buildDashScopeBody(model, params),
        ctx,
        provider,
        { dashscope: true },
      );
    } else if (api === 'openai-edits') {
      const endpoint = joinUrl(provider.baseUrl, '/images/edits');
      payload = await postGeneration(
        endpoint,
        buildEditsForm(model, params, refImages[0]),
        ctx,
        provider,
        { form: true },
      );
    } else {
      const endpoint = joinUrl(provider.baseUrl, '/images/generations');
      payload = await postGeneration(
        endpoint,
        buildOpenAiBody(model, params, callSeed),
        ctx,
        provider,
      );
    }

    const { refs, errors } = extractImageRefs(payload, model);
    if (refs.length === 0) {
      if (errors.length) throw mapAntdigitalError(200, errors[0], provider, ctx.apiKey);
      throw new ApiError('PROVIDER_ERROR', `${name} 没有返回图片数据。`, 502);
    }
    const images = await mapLimit(refs, REQUEST_CONCURRENCY, (ref) => resolveImageRef(ref, {
      model, width, height, ctx, provider,
    }));
    completed += 1;
    ctx.setProgress(0.15 + (0.7 * completed) / count);
    return { images, usage: payload.usage || null };
  });

  const allImages = batches.flatMap((batch) => batch.images);
  // Layer decomposition returns several layers for one request; keep them all.
  // Every other model returns one image per request, capped at `count`.
  const images = api === 'openai-edits' ? allImages : allImages.slice(0, count);
  const costCny = typeof model.unitPriceCny === 'number'
    ? roundCny(model.unitPriceCny * images.length)
    : null;
  return {
    images,
    usage: mergeUsage(batches.map((batch) => batch.usage)),
    costCny,
  };
}
