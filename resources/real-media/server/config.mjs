/**
 * Provider registry + providers.local.json (non-secret configuration only).
 *
 * Frozen contract: GET /api/providers exposes {id,label,billing,envVar,
 * keyPresent,protocol,baseUrl,editable,models,spend}. The trusted desktop process
 * resolves credentials from the system key store or provider environment.
 *
 * Verified upstream facts and dates live in the adapter headers under
 * server/adapters/*.mjs. This file only encodes the model/size catalogue.
 */
import {
  existsSync, readFileSync, renameSync, writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { getStoragePath } from './storage.mjs';
import { ApiError, roundCny } from './util.mjs';

// Safina desktop keeps mutable data outside its signed/packaged program files.
export const PROJECT_ROOT = getStoragePath();
export const CONFIG_PATH = join(PROJECT_ROOT, 'providers.local.json');

export const LIMITS = {
  bodyBytes: 256 * 1024,
  maxRefImages: 10,
  maxRefImageBytes: 10 * 1024 * 1024,
  // Each 3 bytes of a reference become 4 in JSON. Leave the usual request
  // allowance for prompts, settings, data URL prefixes and escaping.
  get generateBodyBytes() {
    return this.bodyBytes + this.maxRefImages * 4 * Math.ceil(this.maxRefImageBytes / 3);
  },
  // Request cap only; some upstream models apply stricter limits/truncation.
  maxPromptChars: 10000,
  maxNegativeChars: 1000,
  maxImages: 6,
  minSide: 256,
  maxSide: 8192,
  requestTimeoutMs: 240000,
  imageDownloadTimeoutMs: 30000,
  jobTimeoutMs: 5 * 60 * 1000,
  pollStartMs: 1500,
  pollMaxMs: 4000,
  testTimeoutMs: 15000,
  maxConcurrentJobs: 6,
  maxQueuedJobs: 20,
  rateJobMax: 6,
  rateJobWindowMs: 60 * 1000,
  rateApiMax: 600,
  rateApiWindowMs: 60 * 1000,
  jobTtlMs: 30 * 60 * 1000,
  maxJobs: 80,
  maxImageBytes: 256 * 1024 * 1024,
  defaultSpendLimitCny: 200,
};

export const PROTOCOLS = ['ark-images', 'dashscope-multimodal-images', 'openai-images', 'antdigital-images'];
export const BILLINGS = ['metered', 'custom'];
const ENV_NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const ID_RE = /^[a-z0-9][a-z0-9_-]{1,31}$/;
const SECRET_FIELD_RE = /^(api[-_]?key|key|keys|secret|secrets|secret[-_]?key|access[-_]?key|token|tokens|access[-_]?token|auth[-_]?token|authorization|password|credential|bearer)$/i;
const SECRET_VALUE_RE = /^(sk-[A-Za-z0-9._-]{8,}|ark-[A-Za-z0-9._-]{16,}|ak-[A-Za-z0-9._-]{16,}|Bearer\s+\S+)$/;

// ---------------------------------------------------------------------------
// Size catalogue. Ark numbers are copied from the official size tables.
// ---------------------------------------------------------------------------

const ARK_50_SIZES = {
  '1K': [['9:16', 800, 1424], ['2:3', 832, 1248], ['3:4', 864, 1152], ['1:1', 1024, 1024], ['4:3', 1152, 864], ['3:2', 1248, 832], ['16:9', 1424, 800]],
  '1.5K': [['9:16', 1152, 2048], ['2:3', 1248, 1872], ['3:4', 1344, 1792], ['1:1', 1536, 1536], ['4:3', 1792, 1344], ['3:2', 1872, 1248], ['16:9', 2048, 1152]],
  '2K': [['9:16', 1584, 2816], ['2:3', 1664, 2496], ['3:4', 1776, 2368], ['1:1', 2048, 2048], ['4:3', 2368, 1776], ['3:2', 2496, 1664], ['16:9', 2816, 1584]],
};

const ARK_40_SIZES = {
  '1K': [['9:16', 720, 1280], ['2:3', 832, 1248], ['3:4', 864, 1152], ['1:1', 1024, 1024], ['4:3', 1152, 864], ['3:2', 1248, 832], ['16:9', 1280, 720]],
  '2K': [['9:16', 1600, 2848], ['2:3', 1664, 2496], ['3:4', 1728, 2304], ['1:1', 2048, 2048], ['4:3', 2304, 1728], ['3:2', 2496, 1664], ['16:9', 2848, 1600]],
  '4K': [['9:16', 3040, 5504], ['2:3', 3328, 4992], ['3:4', 3520, 4704], ['1:1', 4096, 4096], ['4:3', 4704, 3520], ['3:2', 4992, 3328], ['16:9', 5504, 3040]],
};

// OpenAI GPT Image 2 / 2.5 / 2.6 sizing rules (verified 2026-12-10):
// both sides divisible by 16, ratio within 1:3..3:1, total pixels 655,360..8,294,400,
// max edge 3,840. Standard presets (1024x1024, 1024x1536, 1536x1024) + arbitrary 16px multiples.
const OPENAI_GPT_IMAGE_SIZES = {
  '1K': [
    ['9:16', 864, 1536],
    ['2:3', 1024, 1536],
    ['3:4', 864, 1152],
    ['1:1', 1024, 1024],
    ['4:3', 1152, 864],
    ['3:2', 1536, 1024],
    ['16:9', 1536, 864],
  ],
  '1.5K': [
    ['9:16', 1152, 2048],
    ['2:3', 1280, 1920],
    ['3:4', 1344, 1792],
    ['1:1', 1536, 1536],
    ['4:3', 1792, 1344],
    ['3:2', 1920, 1280],
    ['16:9', 2048, 1152],
  ],
  '2K': [
    ['9:16', 1440, 2560],
    ['2:3', 1536, 2304],
    ['3:4', 1728, 2304],
    ['1:1', 2048, 2048],
    ['4:3', 2304, 1728],
    ['3:2', 2304, 1536],
    ['16:9', 2560, 1440],
  ],
  '4K': [
    ['9:16', 2160, 3840],
    ['2:3', 2304, 3456],
    ['3:4', 2400, 3200],
    ['1:1', 2880, 2880],
    ['4:3', 3200, 2400],
    ['3:2', 3456, 2304],
    ['16:9', 3840, 2160],
  ],
};

const DASHSCOPE_IMAGE_SIZES = {
  '1K': [
    ['9:16', 768, 1344],
    ['2:3', 832, 1248],
    ['3:4', 864, 1152],
    ['1:1', 1024, 1024],
    ['4:3', 1152, 864],
    ['3:2', 1248, 832],
    ['16:9', 1344, 768],
  ],
  '1.5K': [
    ['9:16', 1152, 2048],
    ['2:3', 1248, 1872],
    ['3:4', 1344, 1792],
    ['1:1', 1536, 1536],
    ['4:3', 1792, 1344],
    ['3:2', 1872, 1248],
    ['16:9', 2048, 1152],
  ],
  '2K': [
    ['9:16', 1440, 2560],
    ['2:3', 1664, 2496],
    ['3:4', 1728, 2304],
    ['1:1', 2048, 2048],
    ['4:3', 2304, 1728],
    ['3:2', 2496, 1664],
    ['16:9', 2560, 1440],
  ],
};

// AntDigital MaaS image catalogue (13 models, verified 2026-12-19 from the
// public model catalogue and upstream size tables). MINIMAX rows are reused by
// Ming layer for the 1K/2K subset; Ming Design only keeps its 1280×1280 default.
// `size:"auto"` is deliberately not offered: AntDigital only documents fixed
// sizes, and upstream auto uses a 4K area rather than the 1K default.
const ANTDIGITAL_MINIMAX_SIZES = {
  '1K': [['1:1', 1024, 1024], ['16:9', 1360, 768], ['9:16', 768, 1360], ['4:3', 1184, 880], ['3:4', 880, 1184]],
  '2K': [['1:1', 2048, 2048], ['16:9', 2720, 1536], ['9:16', 1536, 2720], ['4:3', 2368, 1760], ['3:4', 1760, 2368]],
  '4K': [['1:1', 4096, 4096], ['16:9', 5472, 3072], ['9:16', 3072, 5472], ['4:3', 4736, 3552], ['3:4', 3552, 4736]],
};

const ANTDIGITAL_MING_LAYER_SIZES = {
  '1K': ANTDIGITAL_MINIMAX_SIZES['1K'],
  '2K': ANTDIGITAL_MINIMAX_SIZES['2K'],
};

// Ming-Image 0.1 Design does not accept an explicit size on AntDigital (its
// English description rejects explicit sizes and the examples omit it). Keep
// the platform default 1280×1280 as the only selectable cell and omit `size`
// from the request body.
const ANTDIGITAL_MING_DESIGN_SIZES = {
  '1.5K': [['1:1', 1280, 1280]],
};

// DashScope multimodal table (Qwen 3.0/pro, wan2.7-image, z-image-turbo). The
// upstream table has the same cells with 9:16 first; 1:1 leads here so it is
// the default selection.
const ANTDIGITAL_DS_SIZES = {
  '1K': [['1:1', 1024, 1024], ['4:3', 1152, 864], ['3:4', 864, 1152], ['16:9', 1344, 768], ['9:16', 768, 1344], ['3:2', 1248, 832], ['2:3', 832, 1248]],
  '1.5K': [['1:1', 1536, 1536], ['4:3', 1792, 1344], ['3:4', 1344, 1792], ['16:9', 2048, 1152], ['9:16', 1152, 2048], ['3:2', 1872, 1248], ['2:3', 1248, 1872]],
  '2K': [['1:1', 2048, 2048], ['4:3', 2304, 1728], ['3:4', 1728, 2304], ['16:9', 2560, 1440], ['9:16', 1440, 2560], ['3:2', 2496, 1664], ['2:3', 1664, 2496]],
};

const ANTDIGITAL_QWEN20_SIZES = {
  '1K': [['1:1', 1024, 1024], ['16:9', 1344, 768], ['9:16', 768, 1344], ['4:3', 1184, 864], ['3:4', 864, 1184]],
  '2K': [['1:1', 2048, 2048], ['16:9', 2688, 1536], ['9:16', 1536, 2688], ['4:3', 2368, 1728], ['3:4', 1728, 2368]],
};

const ANTDIGITAL_QWEN_CLASSIC_SIZES = {
  '1.5K': [['1:1', 1328, 1328], ['16:9', 1664, 928], ['9:16', 928, 1664], ['4:3', 1472, 1104], ['3:4', 1104, 1472]],
};

const ANTDIGITAL_WAN26_SIZES = {
  '1.5K': [['1:1', 1280, 1280], ['16:9', 1696, 960], ['9:16', 960, 1696], ['4:3', 1472, 1104], ['3:4', 1104, 1472]],
};

const ANTDIGITAL_MINIMAX_CUSTOM_SIZE = {
  step: 1,
  maxEdge: 8192,
  minPixels: 655_360,
  maxPixels: 20_000_000,
  minRatio: 1 / 3,
  maxRatio: 3,
};

const ANTDIGITAL_QWEN_CUSTOM_SIZE = {
  step: 1,
  // 2048² is the pixel-area ceiling upstream, not an edge cap: its own 2K
  // presets are wider than 2048 (2688×1536, 2560×1440, 2368×1728, …). Keep the
  // generic Safina edge cap; area, ratio and minSide bound the real maximum.
  maxEdge: 8192,
  minPixels: 262_144,
  maxPixels: 4_194_304,
  minRatio: 1 / 8,
  maxRatio: 8,
};

const ANTDIGITAL_WAN27_CUSTOM_SIZE = {
  step: 1,
  maxEdge: 8192,
  minPixels: 589_824,
  maxPixels: 4_194_304,
  minRatio: 1 / 8,
  maxRatio: 8,
};

function sizes(table) {
  const out = [];
  for (const [tier, rows] of Object.entries(table)) {
    for (const [ratio, width, height] of rows) out.push({ ratio, tier, width, height });
  }
  return out;
}

// Mirrors the client's compact custom-provider fallback. A custom model that
// omits `sizes` is accepted and gets these five 1K cells instead of accepting
// arbitrary dimensions (or silently failing later).
const FALLBACK_1K_SIZES = sizes({
  '1K': [
    ['1:1', 1024, 1024],
    ['4:3', 1152, 864],
    ['3:4', 864, 1152],
    ['16:9', 1360, 765],
    ['9:16', 765, 1360],
  ],
});

function model(id, label, sizesList, {
  async = false,
  supportsNegative = false,
  supportsSeed = false,
  supportsAutoSize = false,
  supportsReferences = true,
  requiresReferences = false,
  maxReferences = null,
  api = null,
  responseFormat = null,
  sendN = true,
  sendSize = true,
  maxCount = null,
  customSize = null,
  unitPriceCny = null,
  qualities = [],
  defaultQuality = null,
  complexities = [],
  defaultComplexity = null,
  outputFormats = [],
  defaultOutputFormat = null,
  backgrounds = [],
  defaultBackground = null,
  moderations = [],
  defaultModeration = null,
  inputFidelities = [],
  defaultInputFidelity = null,
} = {}) {
  return {
    id, label, async, supportsNegative, supportsSeed, supportsAutoSize,
    supportsReferences, requiresReferences, maxReferences,
    // Internal AntDigital routing: request shape, response_format, whether an
    // OpenAI generation request includes n/size, and an optional per-model
    // image-count ceiling. Never exposed by publicProviders().
    api, responseFormat, sendN, sendSize, maxCount,
    customSize,
    sizes: sizesList, unitPriceCny, qualities, defaultQuality,
    complexities, defaultComplexity, outputFormats, defaultOutputFormat,
    backgrounds, defaultBackground, moderations, defaultModeration,
    inputFidelities, defaultInputFidelity,
  };
}

const GPT_IMAGE_25_QUALITIES = ['max', 'xhigh', 'high', 'medium', 'low', 'auto'];
const GPT_IMAGE_20_QUALITIES = ['high', 'medium', 'low', 'auto'];
const GPT_IMAGE_26_COMPLEXITIES = ['default', 'low', 'medium', 'high'];
const GPT_IMAGE_OUTPUT_FORMATS = ['png', 'jpeg', 'webp'];
const GPT_IMAGE_BACKGROUNDS = ['auto', 'transparent', 'opaque'];
const GPT_IMAGE_MODERATIONS = ['auto', 'low'];
const GPT_IMAGE_INPUT_FIDELITIES = ['default', 'low', 'high'];

const GPT_IMAGE_COMMON_OPTIONS = {
  supportsAutoSize: true,
  customSize: {
    step: 16,
    maxEdge: 3840,
    minPixels: 655_360,
    maxPixels: 8_294_400,
    minRatio: 1 / 3,
    maxRatio: 3,
  },
  outputFormats: GPT_IMAGE_OUTPUT_FORMATS,
  defaultOutputFormat: 'jpeg',
  backgrounds: GPT_IMAGE_BACKGROUNDS,
  defaultBackground: 'auto',
  moderations: GPT_IMAGE_MODERATIONS,
  defaultModeration: 'low',
  inputFidelities: GPT_IMAGE_INPUT_FIDELITIES,
  defaultInputFidelity: 'default',
};

// Unit prices are the default (2K) reference published by Ark on 2026-12-03.
// GET /api/providers also exposes sizes[].unitPriceCny derived by
// unitPriceForSize(); estimateCost() and every adapter use that same function.
// The job's actual costCny is recalculated from the generated pixel count.
function builtinProviders() {
  return [
    // Owner decision (2026-12-04): no watermark toggle anywhere. The built-in
    // Ark provider forces watermark:false in its adapter; providers[].models no
    // longer expose a watermark capability bit. Ark defaults true, hence the
    // explicit false.
    {
      id: 'ark',
      label: '火山方舟',
      billing: 'metered',
      envVar: 'ARK_API_KEY',
      protocol: 'ark-images',
      baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
      editable: false,
      models: [
        model('doubao-seedream-5-0-pro-260628', 'Seedream 5.0 Pro', sizes(ARK_50_SIZES), {
          unitPriceCny: 0.60,
        }),
        model('doubao-seedream-5-0-flash-260915', 'Seedream 5.0 Flash', sizes(ARK_50_SIZES), {
          unitPriceCny: 0.12,
        }),
        model('doubao-seedream-5-5-261028', 'Seedream 5.5', sizes(ARK_50_SIZES), {
          unitPriceCny: 0.23,
        }),
        model('doubao-seedream-4-0-260415', 'Seedream 4.0', sizes(ARK_40_SIZES), {
          unitPriceCny: 0.20,
        }),
      ],
    },
    {
      id: 'bailian',
      label: '阿里云百炼',
      billing: 'metered',
      envVar: 'DASHSCOPE_API_KEY',
      protocol: 'dashscope-multimodal-images',
      baseUrl: 'https://dashscope.aliyuncs.com/api/v1',
      editable: false,
      models: [
        model('qwen-image-3.0-pro', 'Qwen-Image 3.0 Pro', sizes(DASHSCOPE_IMAGE_SIZES), {
          supportsNegative: true,
          supportsSeed: true,
        }),
        model('qwen-image-3.0', 'Qwen-Image 3.0', sizes(DASHSCOPE_IMAGE_SIZES), {
          supportsNegative: true,
          supportsSeed: true,
        }),
        model('wan2.7-image-pro', 'Wan 2.7 Image Pro', sizes(DASHSCOPE_IMAGE_SIZES), {
          supportsNegative: true,
          supportsSeed: true,
        }),
        model('wan2.7-image', 'Wan 2.7 Image', sizes(DASHSCOPE_IMAGE_SIZES), {
          supportsNegative: true,
          supportsSeed: true,
        }),
        model('z-image-turbo', 'Z-Image Turbo', sizes(DASHSCOPE_IMAGE_SIZES), {
          supportsNegative: true,
          supportsSeed: true,
        }),
      ],
    },
    {
      id: 'bailian-token-plan',
      label: '阿里云百炼 Token Plan',
      billing: 'metered',
      envVar: 'QWEN_TOKEN_PLAN_INDIVIDUAL_CN_API_KEY',
      protocol: 'dashscope-multimodal-images',
      baseUrl: 'https://token-plan.cn-beijing.maas.aliyuncs.com/api/v1',
      editable: false,
      models: [
        model('qwen-image-3.0-pro', 'Qwen-Image 3.0 Pro', sizes(DASHSCOPE_IMAGE_SIZES), {
          supportsNegative: true,
          supportsSeed: true,
        }),
        model('qwen-image-3.0', 'Qwen-Image 3.0', sizes(DASHSCOPE_IMAGE_SIZES), {
          supportsNegative: true,
          supportsSeed: true,
        }),
        model('wan2.7-image-pro', 'Wan 2.7 Image Pro', sizes(DASHSCOPE_IMAGE_SIZES), {
          supportsNegative: true,
          supportsSeed: true,
        }),
        model('wan2.7-image', 'Wan 2.7 Image', sizes(DASHSCOPE_IMAGE_SIZES), {
          supportsNegative: true,
          supportsSeed: true,
        }),
      ],
    },
    {
      id: 'openai',
      label: 'OpenAI',
      billing: 'metered',
      envVar: 'OPENAI_API_KEY',
      protocol: 'openai-images',
      baseUrl: 'https://api.openai.com/v1',
      editable: false,
      models: [
        model('gpt-image-2.6-sunburst', 'GPT Image 2.6 Sunburst', sizes(OPENAI_GPT_IMAGE_SIZES), {
          ...GPT_IMAGE_COMMON_OPTIONS,
          qualities: GPT_IMAGE_25_QUALITIES,
          defaultQuality: 'high',
          complexities: GPT_IMAGE_26_COMPLEXITIES,
          defaultComplexity: 'default',
        }),
        model('gpt-image-2.6-flare', 'GPT Image 2.6 Flare', sizes(OPENAI_GPT_IMAGE_SIZES), {
          ...GPT_IMAGE_COMMON_OPTIONS,
          qualities: GPT_IMAGE_25_QUALITIES,
          defaultQuality: 'high',
          complexities: GPT_IMAGE_26_COMPLEXITIES,
          defaultComplexity: 'default',
        }),
        model('gpt-image-2.5-sunburst', 'GPT Image 2.5 Sunburst', sizes(OPENAI_GPT_IMAGE_SIZES), {
          ...GPT_IMAGE_COMMON_OPTIONS,
          qualities: GPT_IMAGE_25_QUALITIES,
          defaultQuality: 'high',
        }),
        model('gpt-image-2.5-flare', 'GPT Image 2.5 Flare', sizes(OPENAI_GPT_IMAGE_SIZES), {
          ...GPT_IMAGE_COMMON_OPTIONS,
          qualities: GPT_IMAGE_25_QUALITIES,
          defaultQuality: 'high',
        }),
        model('gpt-image-2', 'GPT Image 2', sizes(OPENAI_GPT_IMAGE_SIZES), {
          ...GPT_IMAGE_COMMON_OPTIONS,
          qualities: GPT_IMAGE_20_QUALITIES,
          defaultQuality: 'high',
        }),
      ],
    },
    // AntDigital MaaS exposes 13 image generation models through three request
    // shapes: OpenAI-compatible generations JSON, a DashScope multimodal JSON
    // endpoint (z-image-turbo) and an OpenAI-compatible edits multipart endpoint
    // (Ming-Image 0.1 Design Layer, one reference image, multiple output
    // layers). Its dedicated adapter owns all three; text-to-image models never
    // route to /images/edits.
    // Per-image CNY prices come from the public AntDigital price table. MiniMax
    // and Ming are token-billed, so they keep unitPriceCny null (no estimate).
    // z-image is quoted at the prompt_extend:false tier (0.10 CNY/image).
    {
      id: 'antdigital',
      label: '蚂蚁科技',
      billing: 'metered',
      envVar: 'ANT_MAAS_API_KEY',
      protocol: 'antdigital-images',
      baseUrl: 'https://maas-api.antdigital.com/v1',
      dashscopeBaseUrl: 'https://maas-api.antdigital.com/api/v1',
      editable: false,
      // The upstream examples allow up to 600 seconds per request (660 s
      // client timeout). A six-image job can run in two waves and URL downloads
      // may be large; keep the generic limits for every other provider and
      // give AntDigital enough room to finish without a timeout that could
      // still be billed upstream.
      requestTimeoutMs: 660_000,
      imageDownloadTimeoutMs: 90_000,
      jobTimeoutMs: 1_500_000,
      models: [
        model('minimax-h3-image-highspeed', 'MiniMax H3 Image Highspeed', sizes(ANTDIGITAL_MINIMAX_SIZES), {
          api: 'openai',
          responseFormat: 'url',
          supportsReferences: false,
          maxReferences: 0,
          customSize: ANTDIGITAL_MINIMAX_CUSTOM_SIZE,
        }),
        model('minimax-h3-image', 'MiniMax H3 Image', sizes(ANTDIGITAL_MINIMAX_SIZES), {
          api: 'openai',
          responseFormat: 'url',
          supportsReferences: false,
          maxReferences: 0,
          customSize: ANTDIGITAL_MINIMAX_CUSTOM_SIZE,
        }),
        model('qwen-image-3.0-pro', 'Qwen-Image 3.0 Pro', sizes(ANTDIGITAL_DS_SIZES), {
          api: 'openai',
          responseFormat: 'url',
          supportsSeed: true,
          supportsReferences: false,
          maxReferences: 0,
          customSize: ANTDIGITAL_QWEN_CUSTOM_SIZE,
          unitPriceCny: 0.50,
        }),
        model('qwen-image-3.0', 'Qwen-Image 3.0', sizes(ANTDIGITAL_DS_SIZES), {
          api: 'openai',
          responseFormat: 'url',
          supportsSeed: true,
          supportsReferences: false,
          maxReferences: 0,
          customSize: ANTDIGITAL_QWEN_CUSTOM_SIZE,
          unitPriceCny: 0.18,
        }),
        model('ming-image-0.1-design-layer', 'Ming-Image 0.1 Design Layer', sizes(ANTDIGITAL_MING_LAYER_SIZES), {
          api: 'openai-edits',
          responseFormat: 'url',
          sendN: false,
          supportsReferences: true,
          requiresReferences: true,
          maxReferences: 1,
          maxCount: 1,
        }),
        model('qwen-image-2.0-pro', 'Qwen-Image 2.0 Pro', sizes(ANTDIGITAL_QWEN20_SIZES), {
          api: 'openai',
          responseFormat: 'url',
          supportsSeed: true,
          supportsReferences: false,
          maxReferences: 0,
          customSize: ANTDIGITAL_QWEN_CUSTOM_SIZE,
          unitPriceCny: 0.50,
        }),
        model('ming-image-0.1-design', 'Ming-Image 0.1 Design', sizes(ANTDIGITAL_MING_DESIGN_SIZES), {
          api: 'openai',
          sendN: false,
          sendSize: false,
          supportsReferences: false,
          maxReferences: 0,
        }),
        model('qwen-image-2.0', 'Qwen-Image 2.0', sizes(ANTDIGITAL_QWEN20_SIZES), {
          api: 'openai',
          responseFormat: 'url',
          supportsReferences: false,
          maxReferences: 0,
          customSize: ANTDIGITAL_QWEN_CUSTOM_SIZE,
          unitPriceCny: 0.20,
        }),
        model('wan2.6-t2i', 'Wan 2.6 T2I', sizes(ANTDIGITAL_WAN26_SIZES), {
          api: 'openai',
          responseFormat: 'url',
          supportsReferences: false,
          maxReferences: 0,
          unitPriceCny: 0.016,
        }),
        model('wan2.7-image', 'Wan 2.7 Image', sizes(ANTDIGITAL_DS_SIZES), {
          api: 'openai',
          responseFormat: 'url',
          supportsReferences: false,
          maxReferences: 0,
          customSize: ANTDIGITAL_WAN27_CUSTOM_SIZE,
          unitPriceCny: 0.20,
        }),
        model('qwen-image-max', 'Qwen-Image Max', sizes(ANTDIGITAL_QWEN_CLASSIC_SIZES), {
          api: 'openai',
          responseFormat: 'url',
          supportsReferences: false,
          maxReferences: 0,
          unitPriceCny: 0.50,
        }),
        model('qwen-image-plus', 'Qwen-Image Plus', sizes(ANTDIGITAL_QWEN_CLASSIC_SIZES), {
          api: 'openai',
          responseFormat: 'url',
          supportsReferences: false,
          maxReferences: 0,
          unitPriceCny: 0.20,
        }),
        model('z-image-turbo', 'Z-Image Turbo', sizes(ANTDIGITAL_DS_SIZES), {
          api: 'dashscope',
          sendN: false,
          supportsReferences: false,
          maxReferences: 0,
          // AntDigital's z-image example sets prompt_extend:false, which is the
          // 0.10 CNY/image tier (prompt_extend:true would be 0.20).
          unitPriceCny: 0.10,
        }),
      ],
    },
  ];
}

// ---------------------------------------------------------------------------
// Validation / normalisation
// ---------------------------------------------------------------------------

function assertNoSecretFields(value, path = 'provider') {
  if (!value || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    value.forEach((item, i) => assertNoSecretFields(item, `${path}[${i}]`));
    return;
  }
  for (const [key, child] of Object.entries(value)) {
    if (SECRET_FIELD_RE.test(key)) {
      throw new ApiError('BAD_REQUEST', `${path} 不能包含密钥字段 “${key}”；密钥只能放在环境变量中`, 400);
    }
    if (typeof child === 'string' && SECRET_VALUE_RE.test(child.trim())) {
      throw new ApiError('BAD_REQUEST', `${path}.${key} 看起来像密钥；配置文件只允许非密钥字段`, 400);
    }
    assertNoSecretFields(child, `${path}.${key}`);
  }
}

function asBoolean(value, fallback = false) {
  return typeof value === 'boolean' ? value : fallback;
}

function normalizeBaseUrl(value) {
  let text = String(value || '').trim().replace(/\/+$/, '');
  if (!text) throw new ApiError('BAD_REQUEST', 'baseUrl 不能为空', 400);
  let parsed;
  try { parsed = new URL(text); } catch {
    throw new ApiError('BAD_REQUEST', 'baseUrl 必须是合法的 http(s) 地址', 400);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ApiError('BAD_REQUEST', 'baseUrl 只支持 http/https', 400);
  }
  if (parsed.username || parsed.password) {
    throw new ApiError('BAD_REQUEST', 'baseUrl 不能包含账号或密钥', 400);
  }
  if (parsed.search || parsed.hash) {
    throw new ApiError('BAD_REQUEST', 'baseUrl 不能包含查询参数或锚点', 400);
  }
  return text;
}

function normalizeSize(raw, strict, context = '模型尺寸项') {
  const ratio = String(raw?.ratio || '').trim();
  const tier = String(raw?.tier || '').trim();
  const width = Number(raw?.width);
  const height = Number(raw?.height);
  if (!/^\d{1,2}:\d{1,2}$/.test(ratio)
    || !tier || tier.length > 8
    || !Number.isInteger(width) || !Number.isInteger(height)
    || width < 64 || height < 64 || width > 16384 || height > 16384) {
    if (strict) {
      throw new ApiError(
        'BAD_REQUEST',
        `${context} 不合法（需要 ratio/tier/width/height，可选 unitPriceCny）`,
        400,
      );
    }
    return null;
  }
  const hasPrice = Object.prototype.hasOwnProperty.call(raw || {}, 'unitPriceCny');
  let unitPriceCny;
  if (hasPrice) {
    if (raw.unitPriceCny === null) {
      unitPriceCny = null;
    } else {
      const rawPrice = raw.unitPriceCny;
      const n = typeof rawPrice === 'number'
        ? rawPrice
        : (typeof rawPrice === 'string' && rawPrice.trim() !== '' ? Number(rawPrice) : NaN);
      if (!Number.isFinite(n) || n < 0 || n > 100000) {
        if (strict) {
          throw new ApiError(
            'BAD_REQUEST',
            `${context} 的 unitPriceCny 必须是 0–100000 的数字或 null`,
            400,
          );
        }
        return null;
      }
      unitPriceCny = roundCny(n);
    }
  }
  return {
    ratio, tier, width, height,
    ...(hasPrice ? { unitPriceCny } : {}),
  };
}

function normalizeModel(raw, strict) {
  const id = String(raw?.id || '').trim();
  if (!id || id.length > 120 || /[\s]/.test(id)) {
    if (strict) throw new ApiError('BAD_REQUEST', '模型 id 不合法', 400);
    return null;
  }
  const sizesRaw = Array.isArray(raw?.sizes) ? raw.sizes : [];
  const sizesList = [];
  sizesRaw.slice(0, 120).forEach((item, index) => {
    const size = normalizeSize(item, strict, `模型 ${id} 的尺寸 #${index + 1}`);
    if (size) sizesList.push(size);
  });
  // Accepted fallback: a model without a usable size list gets the same five
  // 1K cells the client uses for the compact custom-model form.
  const finalSizes = sizesList.length
    ? sizesList
    : FALLBACK_1K_SIZES.map((size) => ({ ...size }));
  const price = raw?.unitPriceCny;
  let unitPriceCny = null;
  if (price !== null && price !== undefined) {
    const n = typeof price === 'number'
      ? price
      : (typeof price === 'string' && price.trim() !== '' ? Number(price) : NaN);
    if (!Number.isFinite(n) || n < 0 || n > 100000) {
      if (strict) throw new ApiError('BAD_REQUEST', `模型 ${id} 的 unitPriceCny 不合法（需要 0–100000 的数字或 null）`, 400);
    } else {
      unitPriceCny = roundCny(n);
    }
  }
  return {
    id,
    label: String(raw?.label || id).trim().slice(0, 80) || id,
    async: asBoolean(raw?.async, false),
    supportsNegative: asBoolean(raw?.supportsNegative, false),
    supportsSeed: asBoolean(raw?.supportsSeed, false),
    sizes: finalSizes,
    unitPriceCny,
  };
}

function normalizeProvider(raw, { strict = false, builtin = false } = {}) {
  try {
    assertNoSecretFields(raw);
    const id = String(raw?.id || '').trim();
    if (!ID_RE.test(id)) {
      throw new ApiError('BAD_REQUEST', 'provider id 必须是 2–32 位小写字母、数字、- 或 _', 400);
    }
    const protocol = String(raw?.protocol || '').trim();
    if (!PROTOCOLS.includes(protocol)) {
      throw new ApiError('BAD_REQUEST', `不支持的 protocol：${protocol || '(空)'}`, 400);
    }
    const billing = String(raw?.billing || 'custom').trim();
    if (!BILLINGS.includes(billing)) {
      throw new ApiError('BAD_REQUEST', `不支持的 billing：${billing}`, 400);
    }
    const envVar = String(raw?.envVar || '').trim();
    if (!ENV_NAME_RE.test(envVar)) {
      throw new ApiError('BAD_REQUEST', 'envVar 必须是合法的环境变量名', 400);
    }
    const modelsRaw = Array.isArray(raw?.models) ? raw.models : [];
    if (modelsRaw.length < 1 || modelsRaw.length > 20) {
      throw new ApiError('BAD_REQUEST', 'providers[].models 需要 1–20 项', 400);
    }
    const models = modelsRaw.map((item) => normalizeModel(item, true));
    let createPath = null;
    if (raw?.createPath !== undefined && raw?.createPath !== null) {
      const candidate = String(raw.createPath).trim();
      if (!/^\/[A-Za-z0-9/_-]+$/.test(candidate)) {
        throw new ApiError('BAD_REQUEST', 'createPath 必须是以 / 开头的安全路径', 400);
      }
      createPath = candidate.replace(/\/{2,}/g, '/');
    }
    return {
      id,
      label: String(raw?.label || id).trim().slice(0, 80) || id,
      billing,
      envVar,
      protocol,
      baseUrl: normalizeBaseUrl(raw?.baseUrl),
      editable: typeof raw?.editable === 'boolean' ? raw.editable : (builtin ? false : true),
      ...(createPath ? { createPath } : {}),
      models,
    };
  } catch (err) {
    if (strict) throw err;
    return null;
  }
}

// ---------------------------------------------------------------------------
// File loading / merging
// ---------------------------------------------------------------------------

let fileEntries = [];
let fileError = null;

export function reloadConfigFile() {
  fileEntries = [];
  fileError = null;
  try {
    if (!existsSync(CONFIG_PATH)) return;
    const text = readFileSync(CONFIG_PATH, 'utf8');
    const parsed = JSON.parse(text);
    const list = Array.isArray(parsed) ? parsed : parsed?.providers;
    if (!Array.isArray(list)) {
      fileError = 'providers.local.json 缺少 providers 数组';
      return;
    }
    for (const raw of list) {
      const entry = normalizeProvider(raw, { strict: false });
      if (entry) fileEntries.push(entry);
      else fileError = 'providers.local.json 中有无效条目，已跳过';
    }
  } catch {
    // Never echo file contents: a misconfigured file may contain a secret.
    fileError = 'providers.local.json 无法解析，已忽略';
  }
}

export function configFileStatus() {
  return { error: fileError };
}

export function mergedProviders() {
  const merged = new Map();
  for (const builtin of builtinProviders()) merged.set(builtin.id, builtin);
  for (const entry of fileEntries) {
    const existing = merged.get(entry.id);
    if (existing) {
      merged.set(entry.id, {
        ...existing,
        label: entry.label,
        billing: entry.billing,
        envVar: entry.envVar,
        protocol: entry.protocol,
        baseUrl: entry.baseUrl,
        ...(entry.createPath ? { createPath: entry.createPath } : {}),
        models: entry.models,
        editable: false,
      });
    } else {
      merged.set(entry.id, entry);
    }
  }
  return [...merged.values()];
}

export function getFileEntries() {
  return fileEntries.map((entry) => ({
    id: entry.id,
    label: entry.label,
    billing: entry.billing,
    envVar: entry.envVar,
    protocol: entry.protocol,
    baseUrl: entry.baseUrl,
    ...(entry.createPath ? { createPath: entry.createPath } : {}),
    editable: entry.editable,
    models: entry.models,
  }));
}

export function saveFileEntries(providersRaw) {
  if (!Array.isArray(providersRaw) || providersRaw.length > 20) {
    throw new ApiError('BAD_REQUEST', 'body.providers 必须是 0–20 项的数组', 400);
  }
  const normalized = [];
  const seen = new Set();
  for (const [index, raw] of providersRaw.entries()) {
    let entry;
    try {
      entry = normalizeProvider(raw, { strict: true });
    } catch (err) {
      if (err instanceof ApiError) {
        throw new ApiError('BAD_REQUEST', `providers[${index}]: ${err.message}`, 400);
      }
      throw err;
    }
    if (seen.has(entry.id)) {
      throw new ApiError('BAD_REQUEST', `providers 中 id 重复：${entry.id}`, 400);
    }
    seen.add(entry.id);
    normalized.push(entry);
  }
  const payload = { providers: normalized };
  const tmp = `${CONFIG_PATH}.tmp-${process.pid}`;
  try {
    writeFileSync(tmp, `${JSON.stringify(payload, null, 2)}\n`, { mode: 0o600 });
    renameSync(tmp, CONFIG_PATH);
  } catch {
    throw new ApiError('BAD_REQUEST', '无法写入 providers.local.json（请检查目录权限）', 500);
  }
  reloadConfigFile();
  return getFileEntries();
}

// ---------------------------------------------------------------------------
// Runtime lookups
// ---------------------------------------------------------------------------

// Load once at import time; POST /reload and POST /config refresh it.
reloadConfigFile();

// Keys stored by Safina are scoped to the original first-party endpoints.
let desktopKeys;
export function setDesktopKeys(keys) { desktopKeys = keys; }

export function keyPresent(provider) { return !!apiKeyFor(provider); }

export function apiKeyFor(provider) {
  const saved = desktopKeys?.get(provider.id);
  if (saved && !fileEntries.some((entry) => entry.id === provider.id)) return saved;
  return process.env[provider.envVar]?.trim() || '';
}

export function resolveProviderModel(providerId, modelId) {
  const provider = mergedProviders().find((p) => p.id === providerId);
  if (!provider) throw new ApiError('BAD_REQUEST', `未知提供商：${providerId || '(空)'}`, 400);
  const model = provider.models.find((m) => m.id === modelId);
  if (!model) throw new ApiError('BAD_REQUEST', `提供商 ${provider.id} 没有模型：${modelId || '(空)'}`, 400);
  return { provider, model };
}

/** Contract-shaped provider list; keyPresent is a boolean, never the value. */
export function publicProviders() {
  return mergedProviders().map((provider) => ({
    id: provider.id,
    label: provider.label,
    billing: provider.billing,
    envVar: provider.envVar,
    keyPresent: keyPresent(provider),
    protocol: provider.protocol,
    baseUrl: provider.baseUrl,
    editable: provider.editable,
    models: provider.models.map((m) => ({
      id: m.id,
      label: m.label,
      async: m.async,
      supportsNegative: m.supportsNegative,
      supportsSeed: m.supportsSeed,
      supportsAutoSize: !!m.supportsAutoSize,
      // Reference-image capability for UI gating. Models that predate these
      // fields keep the legacy behaviour: references allowed, none required.
      supportsReferences: m.supportsReferences !== false,
      requiresReferences: m.requiresReferences === true,
      maxReferences: Number.isInteger(m.maxReferences) ? m.maxReferences : null,
      maxCount: Number.isInteger(m.maxCount) ? m.maxCount : null,
      customSize: m.customSize ? { ...m.customSize } : null,
      qualities: Array.isArray(m.qualities) ? m.qualities.slice() : [],
      defaultQuality: m.defaultQuality || null,
      complexities: Array.isArray(m.complexities) ? m.complexities.slice() : [],
      defaultComplexity: m.defaultComplexity || null,
      outputFormats: Array.isArray(m.outputFormats) ? m.outputFormats.slice() : [],
      defaultOutputFormat: m.defaultOutputFormat || null,
      backgrounds: Array.isArray(m.backgrounds) ? m.backgrounds.slice() : [],
      defaultBackground: m.defaultBackground || null,
      moderations: Array.isArray(m.moderations) ? m.moderations.slice() : [],
      defaultModeration: m.defaultModeration || null,
      inputFidelities: Array.isArray(m.inputFidelities) ? m.inputFidelities.slice() : [],
      defaultInputFidelity: m.defaultInputFidelity || null,
      priceByQualityCny: provider.protocol === 'openai-images' && /^gpt-image-/i.test(m.id)
        ? openaiQualityBaseCny()
        : null,
      priceByQualityUsd: provider.protocol === 'openai-images' && /^gpt-image-/i.test(m.id)
        ? { ...OPENAI_GPT_IMAGE_BASE_USD }
        : null,
      sizes: m.sizes.map((s) => ({
        ratio: s.ratio,
        tier: s.tier,
        width: s.width,
        height: s.height,
        unitPriceCny: unitPriceForSize(provider, m, s, m.defaultQuality),
      })),
      unitPriceCny: m.unitPriceCny,
    })),
  }));
}

// ---------------------------------------------------------------------------
// Cost estimation
// ---------------------------------------------------------------------------

const ARK_PRICE_RULES = [
  {
    match: /^doubao-seedream-5-5-/,
    tiers: [[2_610_000, 0.13], [4_630_000, 0.23], [8_300_000, 0.52]],
  },
  {
    match: /^doubao-seedream-5-0-pro-/,
    tiers: [[2_610_000, 0.30], [Infinity, 0.60]],
  },
  { match: /^doubao-seedream-5-0-flash-/, flat: 0.12 },
  { match: /^doubao-seedream-4-0-/, flat: 0.20 },
];

/** Ark publishes per-output-image prices by pixel tier (CNY, 2026-12-03). */
export function arkUnitPrice(modelId, width, height) {
  const rule = ARK_PRICE_RULES.find((item) => item.match.test(modelId));
  if (!rule) return null;
  if (rule.flat !== undefined) return rule.flat;
  const pixels = width * height;
  for (const [limit, price] of rule.tiers) {
    if (pixels <= limit) return price;
  }
  return rule.tiers[rule.tiers.length - 1][1];
}

function sizeForPricing(model, sizeOrDimensions) {
  if (!sizeOrDimensions) return null;
  if (Object.prototype.hasOwnProperty.call(sizeOrDimensions, 'unitPriceCny')) {
    return sizeOrDimensions;
  }
  const width = Number(sizeOrDimensions.width);
  const height = Number(sizeOrDimensions.height);
  const match = model.sizes.find((s) => s.width === width && s.height === height);
  return match || sizeOrDimensions;
}

// OpenAI GPT Image 2 / 2.5 / 2.6 token-based pricing estimates (USD/image at 1024x1024,
// converted to CNY at 7.2; scales proportionally with pixel count for 1.5K/2K/4K/custom).
const OPENAI_USD_TO_CNY = 7.2;
const OPENAI_BASE_PIXELS = 1024 * 1024;
const OPENAI_GPT_IMAGE_BASE_USD = {
  low: 0.025,
  medium: 0.044,
  high: 0.053,
  xhigh: 0.094,
  max: 0.211,
  auto: 0.053,
};

function openaiQualityBaseCny() {
  const out = {};
  for (const [k, usd] of Object.entries(OPENAI_GPT_IMAGE_BASE_USD)) {
    out[k] = roundCny(usd * OPENAI_USD_TO_CNY);
  }
  return out;
}

export function openaiUnitPriceUsd(modelId, width, height, quality) {
  if (!/^gpt-image-/i.test(String(modelId || ''))) return null;
  const q = String(quality || 'high').toLowerCase();
  const baseUsd = OPENAI_GPT_IMAGE_BASE_USD[q] ?? OPENAI_GPT_IMAGE_BASE_USD.high;
  const w = Number(width);
  const h = Number(height);
  const pixels = w > 0 && h > 0 ? w * h : OPENAI_BASE_PIXELS;
  const scale = Math.max(0.5, pixels / OPENAI_BASE_PIXELS);
  return Math.round(baseUsd * scale * 1000) / 1000;
}

export function openaiUnitPrice(modelId, width, height, quality) {
  const usd = openaiUnitPriceUsd(modelId, width, height, quality);
  return usd === null ? null : roundCny(usd * OPENAI_USD_TO_CNY);
}

/**
 * The single source of truth for a tier price. Precedence:
 *   1. explicit sizes[].unitPriceCny (including explicit null = no price)
 *   2. verified Ark pixel-tier rule / OpenAI GPT Image quality+pixel estimate
 *   3. models[].unitPriceCny as the default reference
 *   4. null (custom provider with no published CNY price)
 * GET /api/providers, POST /api/generate estimates and job costCny all call
 * this with the same size, so the three cannot disagree.
 */
export function unitPriceForSize(provider, model, sizeOrDimensions, quality = null) {
  const size = sizeForPricing(model, sizeOrDimensions);
  if (!size) return null;
  if (Object.prototype.hasOwnProperty.call(size, 'unitPriceCny')) {
    return size.unitPriceCny === null ? null : roundCny(size.unitPriceCny);
  }
  if (provider?.protocol === 'ark-images') {
    const ark = arkUnitPrice(model.id, size.width, size.height);
    if (ark !== null) return ark;
  }
  if (provider?.protocol === 'openai-images') {
    const oai = openaiUnitPrice(model.id, size.width, size.height, quality || model.defaultQuality);
    if (oai !== null) return oai;
  }
  if (model.unitPriceCny === null || model.unitPriceCny === undefined) return null;
  return model.unitPriceCny;
}

/**
 * Returns a CNY estimate, or null when the provider has no published CNY price
 * (a custom provider whose catalogue omits one). The estimate is used for
 * the session spend guard and as the job's costCny before/after success.
 */
export function estimateCost(provider, model, width, height, count, quality = null) {
  const unit = unitPriceForSize(provider, model, { width, height }, quality);
  if (unit === null || unit === undefined) return null;
  return roundCny(unit * count);
}
