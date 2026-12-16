/**
 * Alibaba Cloud Bailian (阿里云百炼 / DashScope) & Token Plan image adapter.
 *
 * Official API (multimodal-generation/generation):
 *   Pay-as-you-go: POST https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation
 *   Token Plan:    POST https://token-plan.cn-beijing.maas.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation
 *
 * Auth:     Authorization: Bearer <API-Key>
 * Body:     { model, input: { messages: [{ role: 'user', content: [{ image }, ..., { text }] }] },
 *             parameters: { size: '<w>*<h>', n, watermark: false, negative_prompt?, seed? } }
 * Response: { output: { choices: [{ message: { content: [{ image: '<url>' }] } }] }, usage }
 */
import { LIMITS, unitPriceForSize } from '../config.mjs';
import {
  ApiError, decodeBase64, fetchBuffer, fetchJson, imageDimensions, joinUrl,
  mapLimit, parseDataUrl, redact, roundCny, sleep, sniffImageMime,
} from '../util.mjs';

const DOWNLOAD_CONCURRENCY = 4;

function headersFor(apiKey) {
  return {
    Authorization: `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
}

function mapDashScopeError(status, payload, provider, apiKey) {
  const raw = payload?.error && typeof payload.error === 'object' ? payload.error : payload;
  const rawCode = String(raw?.code || payload?.code || '');
  const rawMessage = String(raw?.message || payload?.message || '');
  const haystack = `${rawCode} ${rawMessage}`.toLowerCase();
  const label = provider.label || '阿里云百炼';
  const detail = redact(rawMessage || rawCode || `HTTP ${status}`, [apiKey, provider.envVar]);

  if (/quota|balance|arrear|insufficient|欠费|余额|额度/.test(haystack)) {
    return new ApiError('QUOTA_EXCEEDED', `${label}账户额度不足，请检查余额或套餐额度。`, 402);
  }
  if (status === 401 || status === 403
    || /authenticat|unauthor|invalid.?api.?key|access.?denied|鉴权/.test(haystack)) {
    return new ApiError('AUTH_FAILED', `${label}鉴权失败，请检查环境变量 ${provider.envVar} 是否正确。`, 401);
  }
  if (status === 429 || /rate.?limit|throttl|too.?many.?request/.test(haystack)) {
    return new ApiError('RATE_LIMITED', `${label}请求过于频繁，请稍后再试。`, 429);
  }
  if (/datainspection|sensitive|risk|policy|moderation|blocked|unsafe|审核|违规/.test(haystack)) {
    return new ApiError('CONTENT_BLOCKED', `提示词或生成结果被${label}内容审核拦截，请修改后重试。`, 422);
  }
  if (/timeout|timed.?out|超时/.test(haystack)) {
    return new ApiError('TIMEOUT', `${label}生成超时，请稍后重试。`, 504);
  }
  if (status === 400 || status === 404 || status === 422
    || /invalid.?parameter|bad.?request|not.?found/.test(haystack)) {
    return new ApiError('BAD_REQUEST', `${label}拒绝了本次参数：${detail}`, 400);
  }
  return new ApiError('PROVIDER_ERROR', `${label}返回错误：${detail}`, 502);
}

async function postGeneration(url, body, ctx, provider) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const response = await fetchJson(url, {
      method: 'POST',
      headers: headersFor(ctx.apiKey),
      body,
      timeoutMs: ctx.requestTimeoutMs,
      signal: ctx.signal,
      maxBytes: 48 * 1024 * 1024,
    });
    if (response.status === 429 && attempt === 0) {
      const retryAfter = Math.min(3, Number(response.headers.get('retry-after')) || 1);
      await sleep(Math.max(300, retryAfter * 1000), ctx.signal);
      continue;
    }
    if (response.status < 200 || response.status >= 300) {
      throw mapDashScopeError(response.status, response.json, provider, ctx.apiKey);
    }
    if (response.json?.code && !response.json?.output) {
      throw mapDashScopeError(response.status, response.json, provider, ctx.apiKey);
    }
    return response.json || {};
  }
  throw new ApiError('RATE_LIMITED', `${provider.label || '阿里云百炼'}持续限流，请稍后再试。`, 429);
}

function extractImageRefs(payload) {
  const out = [];
  const choices = payload?.output?.choices;
  if (Array.isArray(choices)) {
    for (const choice of choices) {
      const content = choice?.message?.content;
      if (!Array.isArray(content)) continue;
      for (const item of content) {
        if (typeof item?.image === 'string' && item.image.trim()) {
          out.push(item.image.trim());
        }
      }
    }
  }
  return out;
}

async function resolveImage(imageRef, ctx) {
  if (imageRef.startsWith('data:')) {
    const parsed = parseDataUrl(imageRef);
    if (!parsed) throw new ApiError('PROVIDER_ERROR', '阿里云百炼返回了无法解析的图片数据。', 502);
    const buffer = decodeBase64(parsed.base64);
    const mime = sniffImageMime(buffer) || parsed.mime;
    const dims = imageDimensions(buffer);
    return { buffer, mime, width: dims?.width || null, height: dims?.height || null };
  }
  const downloaded = await fetchBuffer(imageRef, {
    timeoutMs: LIMITS.imageDownloadTimeoutMs,
    signal: ctx.signal,
    maxBytes: LIMITS.maxImageBytes,
  });
  const mime = sniffImageMime(downloaded.buffer) || downloaded.contentType || 'image/png';
  const dims = imageDimensions(downloaded.buffer);
  return {
    buffer: downloaded.buffer,
    mime,
    width: dims?.width || null,
    height: dims?.height || null,
  };
}

export async function generateDashScope({ provider, model, params, ctx }) {
  const endpoint = joinUrl(provider.baseUrl, '/services/aigc/multimodal-generation/generation');
  const content = [];
  const refImages = Array.isArray(params.images) ? params.images : [];
  for (const ref of refImages) {
    if (ref?.buffer) {
      content.push({
        image: `data:${String(ref.mime || 'image/png').toLowerCase()};base64,${ref.buffer.toString('base64')}`,
      });
    }
  }
  content.push({ text: params.prompt });

  const parameters = {
    size: `${params.width}*${params.height}`,
    n: params.count,
    watermark: false,
  };
  if (params.negativePrompt && model.supportsNegative) {
    parameters.negative_prompt = params.negativePrompt;
  }
  if (params.seed !== null && params.seed !== undefined && model.supportsSeed) {
    parameters.seed = params.seed;
  }

  const body = {
    model: model.id,
    input: {
      messages: [
        { role: 'user', content },
      ],
    },
    parameters,
  };

  const payload = await postGeneration(endpoint, body, ctx, provider);
  const refs = extractImageRefs(payload);
  if (refs.length === 0) {
    throw new ApiError('PROVIDER_ERROR', `${provider.label || '阿里云百炼'}未返回图片数据。`, 502);
  }

  const images = await mapLimit(refs, DOWNLOAD_CONCURRENCY, async (ref) => {
    const resolved = await resolveImage(ref, ctx);
    const width = resolved.width || params.width;
    const height = resolved.height || params.height;
    return {
      buffer: resolved.buffer,
      mime: resolved.mime,
      width,
      height,
      revisedPrompt: null,
      seed: params.seed ?? null,
    };
  });

  const unit = unitPriceForSize(provider, model, { width: params.width, height: params.height });
  const costCny = unit === null ? null : roundCny(unit * images.length);
  return {
    images,
    usage: payload.usage || null,
    costCny,
  };
}
