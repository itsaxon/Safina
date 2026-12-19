/*
 * GENERATE — controller for the local image generator.
 *
 * The browser never sees an API key: every request goes through the local proxy,
 * and only a boolean indicates whether a provider has credentials.
 * IndexedDB holds browser history. Originals can also be recovered from
 * the local proxy's disk archive on explicit request.
 */
(() => {
  'use strict';

  const I18N = window.REAL_MEDIA_I18N || { tx: (key) => key, lang: 'en' };
  const tx = (key, vars) => I18N.tx(key, vars);
  const JOB_KEY = 'realmedia.gen.job';
  const PREF_KEY = 'realmedia.gen.prefs';
  const DB_NAME = 'realmedia-generate';
  const DB_STORE = 'history';
  const MAX_FAILURES = 20;
  const POLL_MS = 900;
  const COUNT_MAX = 6;
  const REF_MAX = 10;
  const REF_MAX_BYTES = 10 * 1024 * 1024;
  const REF_MIME_RE = /^image\/(png|jpeg|webp)$/i;
  // Mirrors server LIMITS.maxConcurrentJobs; the status bar shows n/6.
  const MAX_ACTIVE_JOBS = 6;
  const MAX_PROMPT = 8000;
  // Contact-sheet cells can reach ~220 CSS px and are viewed at dpr 2, so a
  // 360px thumb was being upscaled. 1280px covers the cell at any dpr.
  const THUMB_MAX_EDGE = 1280;
  const THUMB_QUALITY = 0.88;
  // Gallery sync thumbs: the site's derived files use 960 / 480 long edges at q82.
  const SYNC_THUMB_MD = 960;
  const SYNC_THUMB_SM = 480;
  const SYNC_THUMB_QUALITY = 0.82;
  // Custom providers must supply exact sizes to the server. When the compact
  // "model-id, model-id" form is used, these common 1K cells keep it usable;
  // the model list also accepts the full JSON form when a provider differs.
  const CUSTOM_FALLBACK_SIZES = [
    { ratio: '1:1', tier: '1K', width: 1024, height: 1024 },
    { ratio: '4:3', tier: '1K', width: 1152, height: 864 },
    { ratio: '3:4', tier: '1K', width: 864, height: 1152 },
    { ratio: '16:9', tier: '1K', width: 1360, height: 765 },
    { ratio: '9:16', tier: '1K', width: 765, height: 1360 },
  ];
  const ERR_KEY = {
    KEY_MISSING: 'errKeyMissing',
    AUTH_FAILED: 'errAuth',
    QUOTA_EXCEEDED: 'errQuota',
    CONTENT_BLOCKED: 'errBlocked',
    TIMEOUT: 'errTimeout',
    RATE_LIMITED: 'errRate',
    SPEND_LIMIT: 'errSpend',
    PARTIAL_IMAGE: 'genPartial',
    PROVIDER_ERROR: 'errProvider',
    BAD_REQUEST: 'errBadRequest',
  };

  const EL_IDS = {
    newSession: 'gen-new',
    sheet: 'gen-sheet',
    lbNo: 'gen-lb-no',
    lbPrompt: 'gen-lb-prompt',
    metaCreated: 'gen-meta-created',
    status: 'gen-status',
    modelChip: 'gen-model-chip',
    modelMenu: 'gen-model-menu',
    modelName: 'gen-model-current',
    modelLogo: 'gen-model-logo',
    modelIcon: 'gen-model-icon',
    modelSettings: 'gen-model-settings',
    countSeg: 'gen-count-seg',
    film: 'gen-film',
    filmList: 'gen-film-list',
    filmEmpty: 'gen-film-empty',
    batch: 'gen-batch',
    actions: 'gen-actions',
    meta: 'gen-meta',
    barLogo: 'gen-bar-logo',
    barIcon: 'gen-bar-icon',
    barModel: 'gen-bar-model',
    barRatio: 'gen-bar-ratio',
    barSize: 'gen-bar-size',
    barTime: 'gen-bar-time',
    barRatioSep: 'gen-bar-ratio-sep',
    barSizeSep: 'gen-bar-size-sep',
    barTimeSep: 'gen-bar-time-sep',
    viewTools: 'gen-view-tools',
    zoomLevel: 'gen-zoom-level',
    zoomIn: 'gen-zoom-in',
    zoomOut: 'gen-zoom-out',
    zoomFit: 'gen-zoom-fit',
    viewFull: 'gen-view-full',
    translate: 'gen-translate',
    inspire: 'gen-inspire',
    prompt: 'gen-prompt',
    promptCount: 'gen-prompt-count',
    refDock: 'gen-ref-dock',
    refBar: 'gen-ref-bar',
    refInput: 'gen-ref-input',
    refList: 'gen-ref-list',
    refAdd: 'gen-ref-add',
    refHint: 'gen-ref-hint',
    refMeta: 'gen-ref-meta',
    refCount: 'gen-ref-count',
    refClear: 'gen-ref-clear',
    optimize: 'gen-optimize',
    negativeCard: 'gen-negative-card',
    negativeWrap: 'gen-negative-wrap',
    negative: 'gen-negative',
    negativeHint: 'gen-negative-hint',
    ratio: 'gen-ratio',
    tier: 'gen-tier',
    customSizeRow: 'gen-custom-size-row',
    customWidth: 'gen-custom-width',
    customHeight: 'gen-custom-height',
    quality: 'gen-quality',
    qualityRow: 'gen-quality-row',
    complexity: 'gen-complexity',
    complexityRow: 'gen-complexity-row',
    outputFormat: 'gen-output-format',
    outputFormatRow: 'gen-output-format-row',
    background: 'gen-background',
    backgroundRow: 'gen-background-row',
    moderation: 'gen-moderation',
    moderationRow: 'gen-moderation-row',
    inputFidelity: 'gen-input-fidelity',
    inputFidelityRow: 'gen-input-fidelity-row',
    advancedSummary: 'gen-advanced-summary',
    count: 'gen-count',
    countMinus: 'gen-count-minus',
    countPlus: 'gen-count-plus',
    costTotal: 'gen-cost-total',
    openaiBalance: 'gen-openai-balance',
    openaiBalanceVal: 'gen-openai-balance-val',
    openaiUsedVal: 'gen-openai-used-val',
    submit: 'gen-submit',
    composer: 'gen-composer',
    advancedToggle: 'gen-advanced-toggle',
    advancedHint: 'gen-advanced-hint',
    lightbox: 'gen-lightbox',
    lbImage: 'gen-lb-image',
    lbFullscreen: 'gen-lb-fullscreen',
    lbMeta: 'gen-lb-meta',
    metaModel: 'gen-meta-model',
    metaSize: 'gen-meta-size',
    metaTime: 'gen-meta-time',
    metaCost: 'gen-meta-cost',
    lbDownload: 'gen-lb-download',
    lbCopy: 'gen-lb-copy',
    lbFill: 'gen-lb-fill',
    lbAgain: 'gen-lb-again',
    lbUseRef: 'gen-lb-use-ref',
    lbPrev: 'gen-lb-prev',
    lbNext: 'gen-lb-next',
    lbDelete: 'gen-lb-delete',
    lbSync: 'gen-lb-sync',
    lbClose: 'gen-lb-close',
    confirm: 'gen-confirm',
    confirmCancel: 'gen-confirm-cancel',
    confirmDelete: 'gen-confirm-delete',
  };

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
  const esc = (value) => String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
  // Sync-to-gallery icon: two circular arrows chasing head-to-tail. One glyph
  // for both the grid key and the lightbox action. The presentation attributes
  // size the lightbox copy (13px, stroke 1.6); the grid key's own CSS keeps its
  // 11px rendering. Same viewBox / round caps language as the site's other icons.
  const SYNC_ICON = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8M21 3v5h-5M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16M8 16H3v5"/></svg>';

  let dbPromise = null;

  function openDB() {
    if (!('indexedDB' in window)) return Promise.reject(new Error('no-indexeddb'));
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(DB_STORE)) {
          const store = db.createObjectStore(DB_STORE, { keyPath: 'id', autoIncrement: true });
          store.createIndex('ts', 'ts');
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => { db.close(); dbPromise = null; };
        db.onclose = () => { dbPromise = null; };
        resolve(db);
      };
      req.onerror = () => reject(req.error || new Error('indexeddb'));
    }).catch((err) => {
      dbPromise = null;
      throw err;
    });
    return dbPromise;
  }

  function requestResult(req) {
    return new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function historyRows() {
    const db = await openDB();
    return requestResult(db.transaction(DB_STORE).objectStore(DB_STORE).getAll());
  }

  // Resolve only when committed. New rows have a stable job:image key so an
  // import or resumed job cannot duplicate them. Legacy numeric IDs still work.
  async function historyWrite(write) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(DB_STORE, 'readwrite');
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error || new Error('indexeddb'));
      write(transaction.objectStore(DB_STORE));
    });
  }

  async function historyAddMany(records) {
    await historyWrite((store) => {
      for (const record of records) {
        const read = store.get(record.id);
        read.onsuccess = () => {
          if (read.result) return;
          store.add(record);
        };
      }
    });
  }

  function readPrefs() {
    try {
      const value = JSON.parse(localStorage.getItem(PREF_KEY) || '{}');
      return value && typeof value === 'object' ? value : {};
    } catch (_) {
      return {};
    }
  }

  function safeSession(key, value) {
    try {
      if (value === null) sessionStorage.removeItem(key);
      else sessionStorage.setItem(key, value);
    } catch (_) { /* private mode */ }
  }

  function readSession(key) {
    try { return sessionStorage.getItem(key); } catch (_) { return null; }
  }

  function errKey(code) {
    return ERR_KEY[code] || 'errProvider';
  }

  function errText(err) {
    const code = typeof err === 'string' ? err : err && err.code;
    return tx(errKey(code));
  }

  function safeErrorDetail(value) {
    let text = String(value || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
    text = text.replace(/\bBearer\s+[A-Za-z0-9._~+\/=-]{6,}/gi, 'Bearer [redacted]');
    text = text.replace(/\bsk-[A-Za-z0-9_-]{8,}\b/g, 'sk-[redacted]');
    text = text.replace(/\b(api[_-]?key|access[_-]?key|secret|token)\s*[:=]\s*["']?[^"'\s,;]{6,}/gi, '$1=[redacted]');
    if (text.length > 400) text = `${text.slice(0, 400)}…`;
    return text;
  }

  function money(value, currency = 'CNY') {
    const num = Number(value);
    if (!Number.isFinite(num)) return '—';
    const rounded = Math.round(num * 1000) / 1000;
    const symbol = currency === 'USD' ? '$' : '¥';
    return `${symbol}${rounded.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 3 })}`;
  }

  function duration(ms) {
    const total = Math.max(0, Math.round((Number(ms) || 0) / 1000));
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
  }

  function paintElapsed(node, ms) {
    const label = duration(ms);
    if (node.textContent !== label) node.textContent = label;
  }

  function cellNo(number) {
    return `G-${String(Math.max(1, Number(number) || 1)).padStart(3, '0')}`;
  }

  function normalizeSize(size) {
    if (!size) return null;
    const width = Number(size.width);
    const height = Number(size.height);
    if (!(width > 0 && height > 0) || !size.ratio || !size.tier) return null;
    const normalized = {
      ratio: String(size.ratio),
      tier: String(size.tier),
      width,
      height,
    };
    if (Object.prototype.hasOwnProperty.call(size, 'unitPriceCny')) {
      normalized.unitPriceCny = size.unitPriceCny == null || !Number.isFinite(Number(size.unitPriceCny))
        ? null
        : Number(size.unitPriceCny);
    }
    return normalized;
  }

  function normalizeModel(model) {
    if (!model || !model.id) return null;
    const id = String(model.id).trim();
    if (!id || id.length > 120 || /[\s]/.test(id)) return null;
    return {
      id,
      label: String(model.label || id),
      async: !!model.async,
      supportsNegative: !!model.supportsNegative,
      supportsAutoSize: !!model.supportsAutoSize,
      supportsReferences: model.supportsReferences !== false,
      requiresReferences: !!model.requiresReferences,
      maxReferences: model.maxReferences == null || !Number.isFinite(Number(model.maxReferences))
        ? null
        : Math.max(0, Math.floor(Number(model.maxReferences))),
      maxCount: model.maxCount == null || !Number.isFinite(Number(model.maxCount))
        ? null
        : Math.max(1, Math.floor(Number(model.maxCount))),
      customSize: model.customSize && typeof model.customSize === 'object' ? { ...model.customSize } : null,
      qualities: Array.isArray(model.qualities) ? model.qualities.map(String).filter(Boolean) : [],
      defaultQuality: model.defaultQuality ? String(model.defaultQuality) : null,
      complexities: Array.isArray(model.complexities) ? model.complexities.map(String).filter(Boolean) : [],
      defaultComplexity: model.defaultComplexity ? String(model.defaultComplexity) : null,
      outputFormats: Array.isArray(model.outputFormats) ? model.outputFormats.map(String).filter(Boolean) : [],
      defaultOutputFormat: model.defaultOutputFormat ? String(model.defaultOutputFormat) : null,
      backgrounds: Array.isArray(model.backgrounds) ? model.backgrounds.map(String).filter(Boolean) : [],
      defaultBackground: model.defaultBackground ? String(model.defaultBackground) : null,
      moderations: Array.isArray(model.moderations) ? model.moderations.map(String).filter(Boolean) : [],
      defaultModeration: model.defaultModeration ? String(model.defaultModeration) : null,
      inputFidelities: Array.isArray(model.inputFidelities) ? model.inputFidelities.map(String).filter(Boolean) : [],
      defaultInputFidelity: model.defaultInputFidelity ? String(model.defaultInputFidelity) : null,
      priceByQualityCny: model.priceByQualityCny && typeof model.priceByQualityCny === 'object'
        ? { ...model.priceByQualityCny }
        : null,
      priceByQualityUsd: model.priceByQualityUsd && typeof model.priceByQualityUsd === 'object'
        ? { ...model.priceByQualityUsd }
        : null,
      sizes: (Array.isArray(model.sizes) ? model.sizes : []).map(normalizeSize).filter(Boolean),
      unitPriceCny: model.unitPriceCny == null || !Number.isFinite(Number(model.unitPriceCny))
        ? null
        : Number(model.unitPriceCny),
    };
  }

  function normalizeProvider(provider) {
    if (!provider || !provider.id) return null;
    return {
      id: String(provider.id),
      label: String(provider.label || provider.id),
      billing: provider.billing === 'custom' ? provider.billing : 'metered',
      keyPresent: !!provider.keyPresent,
      models: (Array.isArray(provider.models) ? provider.models : []).map(normalizeModel).filter(Boolean),
    };
  }

  async function api(path, options = {}) {
    const { method = 'GET', body, signal } = options;
    const init = { method, headers: { Accept: 'application/json' }, signal };
    if (body !== undefined) {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    let res;
    try {
      res = await fetch(path, init);
    } catch (err) {
      if (err && err.name === 'AbortError') throw err;
      throw { code: 'PROVIDER_ERROR', message: '' };
    }
    let data = null;
    try {
      const type = res.headers.get('content-type') || '';
      data = type.includes('json') ? await res.json() : await res.text();
    } catch (_) {
      data = null;
    }
    const error = data && typeof data === 'object' ? data.error : null;
    if (!res.ok) {
      throw {
        code: (error && error.code) || 'PROVIDER_ERROR',
        message: (error && error.message) || '',
        status: res.status,
      };
    }
    if (data == null) throw { code: 'PROVIDER_ERROR', message: '' };
    return data;
  }

  // Reuse the decoded grid image instead of downloading the original twice.
  function makeThumb(image) {
    const scale = Math.min(1, THUMB_MAX_EDGE / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    return new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', THUMB_QUALITY));
  }

  function blobDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(reader.error || new Error('read-failed'));
      reader.readAsDataURL(blob);
    });
  }

  /** Draw one canvas, encode WebP, then release the canvas immediately. */
  function webpThumbDataUrl(bitmap, maxEdge) {
    return new Promise((resolve, reject) => {
      const longEdge = Math.max(bitmap.width, bitmap.height);
      if (!longEdge) {
        reject(new Error('empty-bitmap'));
        return;
      }
      const scale = maxEdge / longEdge;
      const width = Math.max(1, Math.round(bitmap.width * scale));
      const height = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        canvas.width = 0;
        canvas.height = 0;
        reject(new Error('no-canvas'));
        return;
      }
      ctx.imageSmoothingEnabled = true;
      if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bitmap, 0, 0, width, height);
      canvas.toBlob((blob) => {
        canvas.width = 0;
        canvas.height = 0;
        if (!blob) {
          reject(new Error('encode-failed'));
          return;
        }
        blobDataUrl(blob).then(resolve, reject);
      }, 'image/webp', SYNC_THUMB_QUALITY);
    });
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (_) {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
      document.body.appendChild(area);
      area.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch (__) { ok = false; }
      area.remove();
      return ok;
    }
  }

  function toast(message, isError) {
    if (window.RealMedia && typeof window.RealMedia.toast === 'function') {
      window.RealMedia.toast(message, isError);
    }
  }

  function createController(root) {
    const els = {};
    const listeners = new AbortController();
    const thumbUrls = new Map();
    const prefs = readPrefs();
    let historyReady;
    let mounted = true;
    let failureSeq = 0;
    let jobSeq = 0;
    let promptWarnAt = 0;
    const canvasCells = new Map();
    const thumbUpgrades = new Set();

    const state = {
      providers: [],
      spend: null,
      providersLoading: false,
      providerId: null,
      modelId: null,
      ratio: prefs.ratio || null,
      tier: prefs.tier || null,
      quality: prefs.quality || null,
      complexity: prefs.complexity || null,
      outputFormat: prefs.outputFormat || null,
      background: prefs.background || null,
      moderation: prefs.moderation || null,
      inputFidelity: prefs.inputFidelity || null,
      width: null,
      height: null,
      customWidth: Math.round(Number(prefs.customWidth)) || 1024,
      customHeight: Math.round(Number(prefs.customHeight)) || 1024,
      count: clamp(Math.round(Number(prefs.count)) || 1, 1, COUNT_MAX),
      refImages: [],
      advancedOpen: true,
      selectedKey: null,
      zoom: 1,
      zoomKey: null,
      jobs: [],
      batchId: null,
      results: [],
      failures: [],
      tickTimer: 0,
      history: [],
      // Gallery sync state keyed by `${jobId}:${imageIndex}`.
      synced: Object.create(null),
      syncing: new Set(),
      stale: new Set(),
      prefill: null,
      lightboxOpen: false,
      lightboxItems: [],
      lightboxIndex: -1,
      lightboxReturn: null,
      confirmOpen: false,
      confirmItem: null,
      confirmReturn: null,
      confirmViewInert: false,
    };

    function on(target, type, handler, options) {
      if (!target) return;
      const opts = options === true || options === false
        ? { capture: options, signal: listeners.signal }
        : Object.assign({ signal: listeners.signal }, options || {});
      target.addEventListener(type, handler, opts);
    }

    function setText(el, text) {
      if (el && el.textContent !== text) el.textContent = text;
    }

    function cacheElements() {
      Object.entries(EL_IDS).forEach(([key, id]) => {
        els[key] = document.getElementById(id);
      });
      // updateLightboxSync owns this button's icon + label (and aria-label);
      // keep the i18n innerHTML pass from replacing them on a language switch.
      if (els.lbSync) els.lbSync.removeAttribute('data-i18n');
      els.stage = els.sheet.closest('.gen-stage');
      els.canvas = els.sheet.closest('.gen-canvas');
      if (/Mac|iPhone|iPad/.test(navigator.platform)) setText($('.gen-shortcut', root), '(⌘+Enter)');
      els.genView = document.querySelector('[data-view="generate"]');
      const advancedId = els.advancedToggle && els.advancedToggle.getAttribute('aria-controls');
      els.advancedPanel = (advancedId ? document.getElementById(advancedId) : null)
        || document.getElementById('gen-advanced')
        || document.querySelector('[data-gen-advanced]')
        || (els.advancedToggle && $('.gen-advanced__panel, .gen-chip__menu', els.advancedToggle))
        || document.querySelector('.gen-advanced-panel, .gen-advanced-layer, .gen-composer__advanced')
        || (els.negativeWrap
          ? els.negativeWrap.closest('.gen-advanced__panel, .gen-advanced-layer, .gen-advanced-panel')
          : null);
    }

    function currentProvider() {
      return state.providers.find((provider) => provider.id === state.providerId) || null;
    }

    function currentModel() {
      const provider = currentProvider();
      return provider ? provider.models.find((model) => model.id === state.modelId) || null : null;
    }

    // Only providers with a credential are selectable. A default model or a
    // remembered draft never makes an unconfigured provider usable.
    function configuredProviders() {
      return state.providers.filter((provider) => provider.keyPresent && provider.models.length);
    }

    function unconfiguredLabel() {
      if (I18N.lang === 'zh') return '未配置';
      if (I18N.lang === 'ja') return '未設定';
      return 'Not configured';
    }

    function noProviderMessage() {
      if (I18N.lang === 'zh') return '请先在设置中配置图像模型 API 密钥';
      if (I18N.lang === 'ja') return '設定で画像モデルの API キーを先に設定してください';
      return 'Configure an image model API key in Settings first';
    }

    function activeCount() {
      return state.jobs.length;
    }

    function atCapacity() {
      return activeCount() >= MAX_ACTIVE_JOBS;
    }

    function unitPriceForSelection(model, width, height, quality) {
      if (!model) return null;
      const table = model.priceByQualityUsd || model.priceByQualityCny;
      if (table) {
        const q = String(quality || model.defaultQuality || 'high').toLowerCase();
        const base = table[q] ?? table.high;
        if (base != null && Number.isFinite(Number(base))) {
          const w = Number(width);
          const h = Number(height);
          const pixels = w > 0 && h > 0 ? w * h : 1024 * 1024;
          const scale = Math.max(0.5, pixels / (1024 * 1024));
          return Math.round(Number(base) * scale * 1000) / 1000;
        }
      }
      const size = model.sizes.find((item) => (
        item.width === Number(width) && item.height === Number(height)
      ));
      const raw = size && Object.prototype.hasOwnProperty.call(size, 'unitPriceCny')
        ? size.unitPriceCny
        : model.unitPriceCny;
      if (raw == null || !Number.isFinite(Number(raw))) return null;
      return Number(raw);
    }

    function savePrefs() {
      try {
        const data = {
          ratio: state.ratio,
          tier: state.tier,
          customWidth: state.customWidth,
          customHeight: state.customHeight,
          quality: state.quality || prefs.quality || null,
          complexity: state.complexity || prefs.complexity || null,
          outputFormat: state.outputFormat || prefs.outputFormat || null,
          background: state.background || prefs.background || null,
          moderation: state.moderation || prefs.moderation || null,
          inputFidelity: state.inputFidelity || prefs.inputFidelity || null,
          count: state.count,
        };
        Object.assign(prefs, data);
        localStorage.setItem(PREF_KEY, JSON.stringify(data));
      } catch (_) { /* private mode */ }
    }

    function isAutoSize(model = currentModel()) {
      return !!(model && model.supportsAutoSize && state.ratio === 'auto');
    }

    function isCustomSize(model = currentModel()) {
      return !!(model && model.customSize && state.ratio === 'custom');
    }

    function isValidCustomSize(model, width, height) {
      const c = model && model.customSize;
      if (!c || !Number.isInteger(width) || !Number.isInteger(height)) return false;
      const pixels = width * height;
      const ratio = width / height;
      return width % c.step === 0
        && height % c.step === 0
        && width <= c.maxEdge
        && height <= c.maxEdge
        && pixels >= c.minPixels
        && pixels <= c.maxPixels
        && ratio >= c.minRatio - 1e-6
        && ratio <= c.maxRatio + 1e-6;
    }

    // Reference capabilities come from /api/providers. Older providers omit
    // them and keep the full reference-image support they always had.
    function refLimit(model = currentModel()) {
      if (!model || model.supportsReferences === false) return 0;
      if (model.maxReferences != null) return clamp(model.maxReferences, 0, REF_MAX);
      return REF_MAX;
    }

    function refsMissing(model = currentModel()) {
      return !!(model && model.requiresReferences && refLimit(model) > 0) && state.refImages.length === 0;
    }

    // Layer decomposition caps a single request at one prompt while returning
    // several layer images; every other model keeps the global 1–6 selection.
    function countLimit(model = currentModel()) {
      if (!model || model.maxCount == null) return COUNT_MAX;
      return clamp(model.maxCount, 1, COUNT_MAX);
    }

    function updateSubmit() {
      if (!els.submit) return;
      const provider = currentProvider();
      const model = currentModel();
      const autoSize = isAutoSize(model);
      const customSize = isCustomSize(model);
      const sizeInvalid = !autoSize && (
        !state.width || !state.height || (customSize && !isValidCustomSize(model, state.width, state.height))
      );
      els.submit.disabled = state.providersLoading || !els.prompt.value.trim() || !provider
        || !provider.keyPresent
        || !model
        || sizeInvalid
        || refsMissing(model)
        || atCapacity();
      els.submit.setAttribute('aria-busy', String(activeCount() > 0));
      els.submit.dataset.atCapacity = String(atCapacity());
      renderStatus();
    }

    function updatePromptCount() {
      const length = (els.prompt && els.prompt.value || '').length;
      els.composer.classList.toggle('has-prompt', !!els.prompt.value.trim());
      updateSubmit();
      const over = length > MAX_PROMPT;
      setText(els.promptCount, `${length} / ${MAX_PROMPT}`);
      if (els.promptCount) els.promptCount.dataset.state = over ? 'over' : '';
      if (els.prompt) els.prompt.setAttribute('aria-invalid', String(over));
      if (over) warnPromptLimit();
    }

    function blobToDataUrl(blob) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('read failed'));
        reader.readAsDataURL(blob);
      });
    }

    function renderRefs() {
      if (!els.refList) return;
      const model = currentModel();
      const limit = refLimit(model);
      const supported = limit > 0;
      if (state.refImages.length > limit) state.refImages = state.refImages.slice(0, limit);
      $$('.ref-item', els.refList).forEach((node) => node.remove());
      state.refImages.forEach((ref, idx) => {
        const item = document.createElement('div');
        item.className = 'ref-item';
        const img = document.createElement('img');
        img.src = ref.dataUrl;
        img.alt = ref.name || `#${idx + 1}`;
        img.draggable = false;
        const badge = document.createElement('span');
        badge.className = 'ref-item__idx';
        badge.textContent = String(idx + 1);
        const rm = document.createElement('button');
        rm.type = 'button';
        rm.className = 'ref-item__rm';
        rm.setAttribute('aria-label', tx('close'));
        rm.innerHTML = '<svg aria-hidden="true" width="10" height="10" viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>';
        rm.addEventListener('click', () => {
          state.refImages.splice(idx, 1);
          renderRefs();
        });
        item.append(img, badge, rm);
        const before = els.refAdd && els.refAdd.parentNode === els.refList ? els.refAdd : null;
        els.refList.insertBefore(item, before);
      });
      const count = state.refImages.length;
      const required = supported && !!(model && model.requiresReferences);
      if (els.refBar) els.refBar.hidden = !supported;
      if (els.refList) els.refList.hidden = !supported || count === 0;
      if (els.refAdd) {
        els.refAdd.hidden = !supported;
        els.refAdd.disabled = !supported || count >= limit;
      }
      if (els.refCount) {
        els.refCount.hidden = !supported;
        els.refCount.textContent = `${count}/${limit}`;
      }
      if (els.refHint) {
        els.refHint.hidden = !required;
        if (required) els.refHint.textContent = tx('genRefRequiredHint', { max: limit });
      }
      updateSubmit();
    }

    async function addRefFiles(fileList) {
      const files = Array.from(fileList || []).filter(Boolean);
      if (!files.length) return;
      const limit = refLimit();
      if (limit <= 0) return;
      let added = 0;
      let invalid = false;
      for (const file of files) {
        if (state.refImages.length >= limit) {
          toast(tx('genRefFull', { max: limit }));
          break;
        }
        if (!REF_MIME_RE.test(file.type || '') || file.size > REF_MAX_BYTES) {
          invalid = true;
          continue;
        }
        try {
          const dataUrl = await blobToDataUrl(file);
          if (dataUrl.startsWith('data:image/')) {
            state.refImages.push({ id: `${Date.now()}-${Math.random()}`, name: file.name || '', dataUrl });
            added += 1;
          }
        } catch {
          invalid = true;
        }
      }
      if (added) renderRefs();
      if (invalid && !added) toast(tx('genRefInvalid'));
    }

    async function imageElementToDataUrl(img) {
      if (!img || !img.naturalWidth || !img.naturalHeight) return '';
      const maxDim = 2048;
      const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) return '';
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const png = canvas.toDataURL('image/png');
      if (png.length * 0.75 <= REF_MAX_BYTES) return png;
      return canvas.toDataURL('image/jpeg', 0.9);
    }

    async function addItemAsRef(item) {
      if (!item) return;
      const limit = refLimit();
      if (limit <= 0) return;
      if (state.refImages.length >= limit) {
        toast(tx('genRefFull', { max: limit }));
        return;
      }
      const src = item.url || item.thumbSrc || '';
      if (!src) return;
      try {
        let dataUrl = '';
        if (src.startsWith('data:image/')) {
          dataUrl = src;
        } else {
          try {
            const res = await fetch(src, { credentials: 'same-origin' });
            if (res.ok) {
              const rawBlob = await res.blob();
              if (rawBlob.size > 0 && rawBlob.size <= REF_MAX_BYTES) {
                const typedBlob = rawBlob.type && rawBlob.type.startsWith('image/')
                  ? rawBlob
                  : new Blob([rawBlob], { type: 'image/png' });
                dataUrl = await blobToDataUrl(typedBlob);
              }
            }
          } catch {
            // Fall back to already-loaded image element below
          }
          if (!dataUrl || !dataUrl.startsWith('data:image/')) {
            const img = $('.gen-cell__img', els.sheet) || els.lbImage;
            if (img && img.complete && img.naturalWidth > 0) {
              dataUrl = await imageElementToDataUrl(img);
            }
          }
        }
        if (!dataUrl || !dataUrl.startsWith('data:image/')) {
          toast(tx('genRefInvalid'));
          return;
        }
        state.refImages.push({ id: `${Date.now()}-${Math.random()}`, name: item.id || '', dataUrl });
        renderRefs();
        toast(tx('genRefAdded', { count: state.refImages.length, max: limit }));
      } catch {
        toast(tx('genRefInvalid'));
      }
    }

    function promptTooLong(value) {
      return String(value != null ? value : (els.prompt ? els.prompt.value : '')).length > MAX_PROMPT;
    }

    function warnPromptLimit() {
      const now = Date.now();
      if (now - promptWarnAt < 1200) return;
      promptWarnAt = now;
      toast(`${tx('genPrompt')} > ${MAX_PROMPT}`, true);
      if (els.prompt) {
        els.prompt.setAttribute('aria-invalid', 'true');
        els.prompt.focus({ preventScroll: true });
      }
    }

    function inputLengthAfter(data, event) {
      if (!els.prompt) return 0;
      const value = els.prompt.value || '';
      const start = event && Number.isInteger(event.target.selectionStart)
        ? event.target.selectionStart : value.length;
      const end = event && Number.isInteger(event.target.selectionEnd)
        ? event.target.selectionEnd : start;
      return value.length - Math.max(0, end - start) + String(data || '').length;
    }

    function onPromptBeforeInput(event) {
      const type = String(event.inputType || '');
      if (!type.startsWith('insert')) return;
      const data = event.data != null
        ? String(event.data)
        : (event.dataTransfer ? event.dataTransfer.getData('text') : '');
      if (data && inputLengthAfter(data, event) > MAX_PROMPT) {
        event.preventDefault();
        warnPromptLimit();
      }
    }

    function onPromptPaste(event) {
      const data = event.clipboardData ? event.clipboardData.getData('text') : '';
      if (data && inputLengthAfter(data, event) > MAX_PROMPT) {
        event.preventDefault();
        warnPromptLimit();
      }
    }

    function updateCount() {
      const max = countLimit();
      state.count = clamp(Math.round(Number(state.count)) || 1, 1, max);
      if (els.count && els.count.value !== String(state.count)) els.count.value = String(state.count);
      if (els.countSeg) {
        $$('[data-count-choice]', els.countSeg).forEach((btn) => {
          const value = Number(btn.dataset.countChoice);
          btn.disabled = value > max;
          btn.setAttribute('aria-pressed', String(value === state.count));
        });
      }
      if (els.countMinus) els.countMinus.disabled = state.count <= 1;
      if (els.countPlus) els.countPlus.disabled = state.count >= max;
      renderCost();
    }

    function syncNegative() {
      const model = currentModel();
      const supported = !!(model && model.supportsNegative);
      if (els.negativeWrap) els.negativeWrap.hidden = !supported;
      if (els.negative) els.negative.disabled = !supported;
      if (els.negativeHint) els.negativeHint.hidden = supported;
    }

    function syncAdvanced() {
      const details = !!(els.advancedToggle && els.advancedToggle.tagName === 'DETAILS');
      if (els.advancedToggle) {
        // The disclosure itself is stable for every model; unsupported knobs
        // are replaced by a one-line note inside.
        els.advancedToggle.hidden = false;
        els.advancedToggle.setAttribute('aria-expanded', String(state.advancedOpen));
        els.advancedToggle.dataset.open = String(state.advancedOpen);
        if (details && els.advancedToggle.open !== state.advancedOpen) {
          els.advancedToggle.open = state.advancedOpen;
        }
      }
      if (els.advancedPanel) {
        if (details && els.advancedToggle.contains(els.advancedPanel)) {
          els.advancedPanel.hidden = false;
        } else {
          els.advancedPanel.hidden = !state.advancedOpen;
        }
      }
    }

    function setAdvanced(open) {
      state.advancedOpen = !!open;
      syncAdvanced();
      syncNegative();
    }

    function closeChip(el) {
      if (!el) return;
      if (el === els.advancedToggle && el.tagName !== 'DETAILS') {
        setAdvanced(false);
        return;
      }
      if (el.tagName === 'DETAILS') {
        if (el.open) el.open = false;
        if (el === els.advancedToggle) setAdvanced(false);
      }
    }

    function closeOtherChips(except) {
      [els.modelChip, els.ratioChip, els.tier, els.quality].forEach((el) => {
        if (el && el !== except) closeChip(el);
      });
    }

    function closeAllChips() {
      closeOtherChips(null);
    }

    function bindChipDismiss(el) {
      if (!el) return;
      on(el, 'focusout', (event) => {
        const next = event.relatedTarget;
        if (next && el.contains(next)) return;
        setTimeout(() => {
          if (!mounted) return;
          if (el.contains(document.activeElement)) return;
          closeChip(el);
        }, 0);
      });
      if (el.tagName === 'DETAILS') {
        on(el, 'toggle', () => {
          if (el.open) closeOtherChips(el);
        });
      }
    }

    function renderBalance() {
      if (!els.openaiBalance || !els.openaiBalanceVal) return;
      const spend = state.spend;
      const hasBalance = spend && spend.openaiBalanceUsd != null && Number.isFinite(Number(spend.openaiBalanceUsd));
      els.openaiBalance.hidden = !hasBalance;
      if (!hasBalance) return;
      const used = Number.isFinite(Number(spend.openaiUsedUsd)) ? Number(spend.openaiUsedUsd) : 0;
      const balance = Number(spend.openaiBalanceUsd);
      setText(els.openaiBalanceVal, money(balance, 'USD'));
      if (els.openaiUsedVal) setText(els.openaiUsedVal, money(used, 'USD'));
    }

    function renderCost() {
      renderBalance();
      const model = currentModel();
      const unit = unitPriceForSelection(model, state.width, state.height, state.quality);
      const unknown = unit == null;
      els.costTotal.closest('.gen-cost').classList.toggle('is-unknown', unknown);
      if (unknown) {
        setText(els.costTotal, tx('genCostUnknown'));
        return;
      }
      const currency = model && model.priceByQualityUsd ? 'USD' : 'CNY';
      setText(els.costTotal, money(Number(unit) * state.count, currency));
    }

    function unique(values) {
      return Array.from(new Set(values.filter(Boolean)));
    }

    function markChoice(button, selected) {
      button.tabIndex = -1;
      button.setAttribute('role', 'option');
      button.setAttribute('aria-selected', String(selected));
    }

    function renderRatios(container, values) {
      const options = values.map(value => {
        if (value === 'auto') return { value, order: -1, aspect: 1, label: 'Auto' };
        if (value === 'custom') return { value, order: 1, aspect: 1, label: 'Custom' };
        const [w, h] = value.split(':').map(Number);
        return { value, order: 0, aspect: w > 0 && h > 0 ? w / h : 1, label: value };
      }).sort((a, b) => a.order - b.order || a.aspect - b.aspect);
      const focused = container.contains(document.activeElement) ? document.activeElement : null;
      const buttons = new Map($$('button[data-ratio]', container).map(button => [button.dataset.ratio, button]));
      options.forEach(({ value, aspect, label }, index) => {
        let button = buttons.get(value);
        if (!button) {
          button = document.createElement('button');
          button.type = 'button';
          button.dataset.ratio = value;
          button.textContent = label;
          button.style.setProperty('--shape-width', Math.max(8, Math.min(16, 16 * aspect)) + 'px');
          button.style.setProperty('--shape-height', Math.max(8, Math.min(16, 16 / aspect)) + 'px');
        } else if (button.textContent !== label) {
          button.textContent = label;
        }
        button.setAttribute('aria-pressed', String(value === state.ratio));
        buttons.delete(value);
        if (container.children[index] !== button) container.insertBefore(button, container.children[index] || null);
      });
      buttons.forEach(button => button.remove());
      if (focused && focused !== document.activeElement) {
        const target = focused.isConnected ? focused : $('[aria-pressed=true]', container);
        target?.focus({ preventScroll: true });
      }
    }

    function fillChoices(container, attr, values) {
      if (!container) return;
      if (container === els.ratio) return renderRatios(container, values);
      const dataKey = attr.slice(5);
      const menu = $('.gen-chip__menu', container) || container;
      const present = new Set($$(`[${attr}]`, menu).map((btn) => btn.getAttribute(attr)));
      values.forEach((value) => {
        if (present.has(value)) return;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.setAttribute(attr, value);
        btn.dataset.genAuto = '1';
        btn.className = 'gen-pick__opt';
        btn.textContent = value;
        menu.appendChild(btn);
      });
      $$(`[${attr}]`, menu).forEach((btn) => {
        const value = btn.getAttribute(attr);
        const enabled = values.includes(value);
        btn.disabled = !enabled;
        btn.hidden = !enabled;
        btn.dataset.unsupported = String(!enabled);
        const selected = value === state[dataKey];
        if (container.classList.contains('segment')) {
          btn.removeAttribute('role');
          btn.setAttribute('aria-pressed', String(selected));
        } else {
          markChoice(btn, selected);
          btn.setAttribute('aria-pressed', String(selected));
        }
      });
    }

    function optionLabel(value, kind) {
      if (kind === 'outputFormat') return String(value).toUpperCase();
      if (kind === 'quality') return String(value).toUpperCase();
      const map = {
        auto: 'genOptAuto',
        default: 'genOptDefault',
        low: 'genOptLow',
        medium: 'genOptMedium',
        high: 'genOptHigh',
        xhigh: 'genOptXhigh',
        max: 'genOptMax',
        transparent: 'genOptTransparent',
        opaque: 'genOptOpaque',
      };
      return map[value] ? tx(map[value]) : String(value).toUpperCase();
    }

    function renderOptionRow({
      container, row, options, stateKey, defaultValue, dataAttr, kind,
    }) {
      if (!container) return false;
      const list = Array.isArray(options) ? options : [];
      if (!list.length) {
        container.hidden = true;
        container.textContent = '';
        if (row) row.hidden = true;
        state[stateKey] = null;
        return false;
      }
      container.hidden = false;
      if (row) row.hidden = false;
      if (!list.includes(state[stateKey])) {
        if (list.includes(prefs[stateKey])) state[stateKey] = prefs[stateKey];
        else if (defaultValue && list.includes(defaultValue)) state[stateKey] = defaultValue;
        else state[stateKey] = list[0];
      }
      container.textContent = '';
      list.forEach((value) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.setAttribute(dataAttr, value);
        btn.className = 'gen-pick__opt';
        btn.setAttribute('aria-pressed', String(value === state[stateKey]));
        btn.textContent = optionLabel(value, kind);
        container.appendChild(btn);
      });
      return true;
    }

    function renderAdvancedChoices(model) {
      if (state.background === 'transparent' && state.outputFormat === 'jpeg') {
        state.outputFormat = 'png';
      }
      const hasQuality = renderOptionRow({
        container: els.quality,
        row: els.qualityRow,
        options: model && model.qualities,
        stateKey: 'quality',
        defaultValue: model && model.defaultQuality,
        dataAttr: 'data-quality',
        kind: 'quality',
      });
      const hasComplexity = renderOptionRow({
        container: els.complexity,
        row: els.complexityRow,
        options: model && model.complexities,
        stateKey: 'complexity',
        defaultValue: model && model.defaultComplexity,
        dataAttr: 'data-complexity',
        kind: 'complexity',
      });
      const hasFormat = renderOptionRow({
        container: els.outputFormat,
        row: els.outputFormatRow,
        options: model && model.outputFormats,
        stateKey: 'outputFormat',
        defaultValue: model && model.defaultOutputFormat,
        dataAttr: 'data-output-format',
        kind: 'outputFormat',
      });
      const hasBackground = renderOptionRow({
        container: els.background,
        row: els.backgroundRow,
        options: model && model.backgrounds,
        stateKey: 'background',
        defaultValue: model && model.defaultBackground,
        dataAttr: 'data-background',
        kind: 'background',
      });
      const hasModeration = renderOptionRow({
        container: els.moderation,
        row: els.moderationRow,
        options: model && model.moderations,
        stateKey: 'moderation',
        defaultValue: model && model.defaultModeration,
        dataAttr: 'data-moderation',
        kind: 'moderation',
      });
      const hasFidelity = renderOptionRow({
        container: els.inputFidelity,
        row: els.inputFidelityRow,
        options: model && model.inputFidelities,
        stateKey: 'inputFidelity',
        defaultValue: model && model.defaultInputFidelity,
        dataAttr: 'data-input-fidelity',
        kind: 'inputFidelity',
      });
      const hasAny = hasQuality || hasComplexity || hasFormat || hasBackground || hasModeration || hasFidelity;
      if (els.advancedHint) els.advancedHint.hidden = hasAny;
      setText(els.advancedSummary, '');
    }

    function renderChoices() {
      const model = currentModel();
      const sizes = model ? model.sizes : [];
      const ratios = unique(sizes.map((size) => size.ratio));
      if (model && model.supportsAutoSize && !ratios.includes('auto')) {
        ratios.push('auto');
      }
      if (model && model.customSize && !ratios.includes('custom')) {
        ratios.push('custom');
      }
      if (!ratios.includes(state.ratio)) {
        state.ratio = ratios.includes(prefs.ratio) ? prefs.ratio : (ratios[0] || state.ratio || '9:16');
      }
      const autoSize = isAutoSize(model);
      const customSize = isCustomSize(model);
      const tiers = (autoSize || customSize)
        ? []
        : unique(sizes.filter((size) => size.ratio === state.ratio).map((size) => size.tier));
      if (!autoSize && !customSize && !tiers.includes(state.tier)) {
        state.tier = tiers.includes(prefs.tier) ? prefs.tier : (tiers[0] || state.tier || '2K');
      }
      fillChoices(els.ratio, 'data-ratio', ratios);
      fillChoices(els.tier, 'data-tier', tiers);
      if (els.tier && els.tier.closest) {
        const tierRow = els.tier.closest('.setting-row');
        if (tierRow) tierRow.hidden = autoSize || customSize;
      }
      if (els.customSizeRow) {
        els.customSizeRow.hidden = !customSize;
      }
      if (customSize && model && model.customSize) {
        if (els.customWidth) {
          els.customWidth.step = String(model.customSize.step);
          els.customWidth.max = String(model.customSize.maxEdge);
          if (document.activeElement !== els.customWidth) els.customWidth.value = String(state.customWidth);
        }
        if (els.customHeight) {
          els.customHeight.step = String(model.customSize.step);
          els.customHeight.max = String(model.customSize.maxEdge);
          if (document.activeElement !== els.customHeight) els.customHeight.value = String(state.customHeight);
        }
      }
      renderAdvancedChoices(model);
      updateSize();
    }

    function updateTierLabels() {
      const model = currentModel();
      const sizes = model ? model.sizes : [];
      $$('#gen-tier [data-tier]').forEach((btn) => {
        const tier = btn.dataset.tier;
        const size = sizes.find((item) => item.ratio === state.ratio && item.tier === tier);
        const px = size ? Math.max(size.width, size.height) : null;
        btn.textContent = tier;
        btn.title = px ? `${tier} · ${size.width} × ${size.height}` : tier;
      });
    }

    function updateSize() {
      const model = currentModel();
      if (isCustomSize(model)) {
        state.width = Number.isInteger(state.customWidth) ? state.customWidth : null;
        state.height = Number.isInteger(state.customHeight) ? state.customHeight : null;
      } else {
        const sizes = model ? model.sizes : [];
        const exact = sizes.find((size) => size.ratio === state.ratio && size.tier === state.tier);
        const fallback = sizes.find((size) => size.ratio === state.ratio);
        const size = exact || fallback || null;
        state.width = size ? size.width : null;
        state.height = size ? size.height : null;
        if (size && size.tier !== state.tier) state.tier = size.tier;
      }
      updateTierLabels();
      updateMetaBar();
      renderCost();
      updateSubmit();
    }

    function updateMetaBar() {
      const item = !state.jobs.length && !state.failures.length ? selectedItem() : null;
      if (els.meta) els.meta.hidden = !item;
      if (item) {
        const providerId = item.providerId || (item.payload && item.payload.providerId) || state.providerId;
        renderProviderLogo(els.barLogo, els.barIcon, providerId);
        setText(els.barModel, item.modelLabel || modelText(currentModel()) || '—');
        setText(els.barRatio, item.ratio || '—');
        setText(els.barSize, item.width && item.height ? `${item.width} × ${item.height} px` : '—');
        const sec = Number(item.elapsedMs) > 0 ? (Number(item.elapsedMs) / 1000).toFixed(1) : '';
        if (els.barTimeSep) els.barTimeSep.hidden = !sec;
        if (els.barTime) { els.barTime.hidden = !sec; setText(els.barTime, sec ? `${tx('genElapsed')} ${sec}s` : ''); }
      } else {
        renderProviderLogo(els.barLogo, els.barIcon, currentProvider());
        setText(els.barModel, modelText(currentModel()) || '—');
        setText(els.barRatio, state.ratio || '—');
        setText(els.barSize, state.width && state.height ? `${state.width} × ${state.height} px` : '—');
        if (els.barTimeSep) els.barTimeSep.hidden = true;
        if (els.barTime) els.barTime.hidden = true;
      }
    }

    function updateViewTools() {
      const visible = Boolean(selectedItem()) && !state.jobs.length && !state.failures.length;
      if (els.viewTools) els.viewTools.hidden = !visible;
      if (els.zoomLevel) setText(els.zoomLevel, `${Math.round(state.zoom * 100)}%`);
    }

    function setZoom(value) {
      state.zoom = clamp(Math.round(value * 100) / 100, 0.5, 4);
      if (els.canvas) els.canvas.style.setProperty('--zoom', String(state.zoom));
      updateViewTools();
    }

    function providerName(provider) {
      if (provider.id === 'ark' && I18N.lang === 'en') return 'Volcengine Ark';
      if (provider.id === 'bailian' && I18N.lang === 'en') return 'Alibaba Cloud Bailian';
      if (provider.id === 'bailian-token-plan' && I18N.lang === 'en') return 'Bailian Token Plan';
      if (provider.id === 'antdigital' && I18N.lang === 'en') return 'Ant Technology';
      return provider.label || provider.id;
    }

    function providerLogo(provider) {
      const id = typeof provider === 'string' ? provider : provider && provider.id;
      if (id === 'ark') return 'ark-logo.svg';
      if (id === 'openai') return 'openai-logo.svg';
      if (id === 'bailian' || id === 'bailian-token-plan') return 'bailian-logo.svg';
      if (id === 'antdigital') return 'antdigital-logo.svg';
      return '';
    }

    function modelText(model) {
      return model ? model.label || model.id : '—';
    }

    function renderProviderLogo(image, fallback, provider) {
      if (!image || !fallback) return;
      const logo = providerLogo(provider);
      if (!logo) {
        image.hidden = true;
        fallback.removeAttribute('hidden');
        return;
      }
      if (image.getAttribute('src') !== logo) image.src = logo;
      image.hidden = false;
      fallback.setAttribute('hidden', '');
    }

    function renderModelLogo() {
      renderProviderLogo(els.modelLogo, els.modelIcon, currentProvider());
    }

    function renderModelSelect() {
      const menu = els.modelMenu;
      if (!menu) return;
      const visibleProviders = configuredProviders();
      if (!visibleProviders.length) {
        state.providerId = null;
        state.modelId = null;
      } else if (!visibleProviders.some((entry) => entry.id === state.providerId)) {
        state.providerId = visibleProviders[0].id;
        state.modelId = visibleProviders[0].models[0] ? visibleProviders[0].models[0].id : null;
      }
      const provider = currentProvider();
      const unavailable = !visibleProviders.length || !provider;
      if (els.modelChip) {
        els.modelChip.dataset.unconfigured = String(unavailable);
        els.modelChip.setAttribute('aria-disabled', String(unavailable));
        if (els.modelChip.tagName === 'DETAILS' && unavailable && els.modelChip.open) els.modelChip.open = false;
        els.modelChip.style.opacity = unavailable ? '0.55' : '';
        els.modelChip.style.cursor = unavailable ? 'default' : '';
      }
      renderModelLogo();
      menu.textContent = '';
      if (unavailable) {
        setText(els.modelName, unconfiguredLabel());
        return;
      }
      if (!provider.models.some((model) => model.id === state.modelId)) {
        state.modelId = provider.models[0] ? provider.models[0].id : null;
      }
      const multiProvider = visibleProviders.length > 1;
      visibleProviders.forEach((entry) => {
        if (!entry.models.length) return;
        if (multiProvider) {
          const heading = document.createElement('div');
          heading.className = 'gen-model__group mono';
          heading.setAttribute('role', 'presentation');
          const logo = providerLogo(entry);
          if (logo) {
            const image = new Image();
            image.className = 'gen-model__logo';
            image.src = logo;
            image.alt = '';
            image.draggable = false;
            image.setAttribute('aria-hidden', 'true');
            heading.appendChild(image);
          }
          const name = document.createElement('span');
          name.textContent = providerName(entry);
          heading.appendChild(name);
          menu.appendChild(heading);
        }
        entry.models.forEach((model) => {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'gen-pick__opt gen-model__opt';
          button.dataset.genProvider = entry.id;
          button.dataset.genModel = model.id;
          markChoice(button, entry.id === state.providerId && model.id === state.modelId);
          button.textContent = modelText(model);
          if (multiProvider) button.setAttribute('aria-label', providerName(entry) + ' · ' + button.textContent);
          menu.appendChild(button);
        });
      });
      setText(els.modelName, modelText(currentModel()));
    }

    // Reference controls follow the selected model: text-to-image models hide
    // them and drop any draft references; capped models keep only their limit.
    function syncRefs() {
      const limit = refLimit();
      if (state.refImages.length > limit) state.refImages = state.refImages.slice(0, limit);
      if (limit <= 0 && els.refDock) els.refDock.classList.remove('is-dragover');
      if (els.refInput) {
        els.refInput.disabled = limit <= 0;
        els.refInput.multiple = limit > 1;
      }
      renderRefs();
      renderActions();
      if (els.lbUseRef) els.lbUseRef.hidden = limit <= 0;
      if (state.lightboxOpen) renderLightbox();
    }

    function syncModel() {
      renderChoices();
      syncNegative();
      syncAdvanced();
      syncRefs();
      renderCost();
      updateCount();
      updateSubmit();
      if (currentModel()) savePrefs();
    }

    // Respect explicit changes made in Settings. A credential refresh alone
    // must not overwrite the temporary model selected for this draft.
    let defaultProvider, defaultModel;
    let hasDraftModel = false;
    let providerVersion = 0;
    function applyProviders(data) {
      const list = Array.isArray(data?.providers) ? data.providers : [];
      state.providers = list.map(normalizeProvider).filter(item => item?.models.length);
      if (els.modelChip) els.modelChip.dataset.providers = 'ready';
      if (data.defaultProvider !== defaultProvider || data.defaultModel !== defaultModel) hasDraftModel = false;
      defaultProvider = data.defaultProvider;
      defaultModel = data.defaultModel;
      const configured = configuredProviders();
      const draft = hasDraftModel
        ? configured.find(item => item.id === state.providerId
          && item.models.some(model => model.id === state.modelId))
        : null;
      if (hasDraftModel && !draft) hasDraftModel = false;
      const preferred = configured.find(item => item.id === defaultProvider);
      const preferredModel = preferred?.models.find(item => item.id === defaultModel);
      const provider = draft || (preferredModel ? preferred : null) || configured[0];
      const model = draft ? state.modelId : (preferredModel ? defaultModel : provider?.models[0]?.id);
      state.providerId = provider?.id || null;
      state.modelId = provider?.models.find(item => item.id === model)?.id || provider?.models[0]?.id || null;
      renderModelSelect();
      syncModel();
      applyPrefillModel();
    }

    async function loadProviders(options = {}) {
      const version = ++providerVersion;
      state.providersLoading = true;
      updateSubmit();
      try {
        const data = options.reload
          ? await api('/api/providers/reload', { method: 'POST' })
          : await api('/api/providers');
        if (!mounted || providerVersion !== version) return;
        state.spend = data && data.spend ? data.spend : state.spend;
        applyProviders(data);
        renderBalance();
      } catch (err) {
        if (!mounted || providerVersion !== version) return;
        if (!options.quiet) toast(errText(err?.code || 'PROVIDER_ERROR'), true);
        if (state.providers.length) return;
        state.providerId = null;
        state.modelId = null;
        renderModelSelect();
        syncModel();
      } finally {
        if (mounted && version === providerVersion) {
          state.providersLoading = false;
          updateSubmit();
        }
      }
    }

    function stopJob(job, abort = true) {
      if (!job) return;
      if (job.timer) clearTimeout(job.timer);
      job.timer = 0;
      if (abort && job.abort) {
        try { job.abort.abort(); } catch (_) { /* ignore */ }
        job.abort = null;
      }
    }

    function clearTimers() {
      clearInterval(state.tickTimer);
      state.tickTimer = 0;
      state.jobs.forEach((job) => stopJob(job, true));
      closeConfirm(false);
    }

    function stripRefImages(payload) {
      if (!payload || typeof payload !== 'object') return payload;
      if (!Object.prototype.hasOwnProperty.call(payload, 'images')) return payload;
      const copy = Object.assign({}, payload, { hadReferences: !!payload.images?.length });
      delete copy.images;
      return copy;
    }

    // Persist accepted jobs, never the reference image bytes or requests still
    // waiting for an id. A reload can rejoin other results from the same batch.
    function persistJobs() {
      const jobs = state.jobs.filter(job => job.id).map(job => ({
        jobId: job.id,
        seq: job.seq,
        payload: stripRefImages(job.payload),
        startedAt: job.startedAt,
        ratio: job.ratio,
        tier: job.tier,
      }));
      safeSession(JOB_KEY, jobs.length ? JSON.stringify({ batchId: state.batchId, jobs }) : null);
    }

    function jobElapsed(job) {
      if (job.job && Number.isFinite(Number(job.job.elapsedMs))) return Number(job.job.elapsedMs);
      return Math.max(0, Date.now() - job.startedAt);
    }

    function jobState(job) {
      return job.job?.state === 'running' ? 'running' : 'armed';
    }

    function startTick() {
      if (state.tickTimer) return;
      state.tickTimer = setInterval(() => {
        if (!state.jobs.length) {
          clearInterval(state.tickTimer);
          state.tickTimer = 0;
          return;
        }
        for (const job of state.jobs) {
          const shell = canvasCells.get('active:' + job.seq);
          if (shell) paintElapsed(shell.elapsed, jobElapsed(job));
        }
      }, 500);
    }

    function renderStatus() {
      if (!els.status) return;
      const queued = state.jobs.filter(job => job.id && jobState(job) === 'armed').length;
      const running = state.jobs.length - queued;
      setText($('[data-gen-status="run"]', els.status), running + '/' + MAX_ACTIVE_JOBS);
      setText($('[data-gen-status="queue"]', els.status), String(queued));
      els.status.dataset.state = running ? 'running' : (queued ? 'queued' : 'idle');
    }

    // Jobs keep their launch order even if later requests finish first.
    function sheetEntries() {
      const entries = [
        ...state.jobs.map(job => ({ key: 'active:' + job.seq, seq: job.seq, job })),
        ...doneItems().map(item => ({ key: item.key, seq: item.seq, item })),
        ...state.failures.map(failure => ({ key: 'error:' + failure.id, seq: failure.seq, failure })),
      ];
      return entries.sort((a, b) => a.seq - b.seq);
    }

    function canvasElement(tag, className) {
      const el = document.createElement(tag);
      el.className = className;
      return el;
    }

    function cellShell(entry) {
      const cell = canvasElement('article', 'gen-cell');
      cell.dataset.genCell = '';
      if (entry.item) {
        const backdrop = canvasElement('img', 'gen-cell__backdrop');
        backdrop.alt = '';
        backdrop.draggable = false;
        backdrop.setAttribute('aria-hidden', 'true');
        const image = canvasElement('img', 'gen-cell__img');
        image.draggable = false;
        image.decoding = 'async';
        cell.append(backdrop, image);
        renderDoneCell({ cell, image, backdrop }, entry.item);
        return { cell };
      }
      if (entry.failure) {
        const error = canvasElement('div', 'gen-cell__error');
        const errorMsg = canvasElement('p', 'gen-error__msg');
        const retry = canvasElement('button', 'gen-retry');
        retry.type = 'button';
        error.append(errorMsg, retry);
        cell.dataset.state = 'error';
        cell.append(error);
        return { cell, errorMsg, retry };
      }
      const running = canvasElement('div', 'gen-cell__running');
      const motion = canvasElement('div', 'gen-motion');
      motion.setAttribute('aria-hidden', 'true');
      const controls = canvasElement('div', 'gen-job-controls');
      const status = canvasElement('span', 'gen-cell__status');
      status.setAttribute('role', 'status');
      const elapsed = canvasElement('span', 'gen-cell__elapsed mono');
      elapsed.setAttribute('role', 'timer');
      const cancel = canvasElement('button', 'gen-cancel');
      cancel.type = 'button';
      controls.append(status, elapsed, cancel);
      running.append(motion, controls);
      cell.append(running);
      return { cell, elapsed, cancel, status };
    }

    // Right-click a finished image to copy it to the OS clipboard as PNG.
    let ctxMenu = null;
    function closeCtxMenu() {
      if (ctxMenu) { ctxMenu.remove(); ctxMenu = null; }
    }
    function openCtxMenu(x, y, image) {
      closeCtxMenu();
      const menu = canvasElement('div', 'gen-ctxmenu');
      menu.setAttribute('role', 'menu');
      const item = canvasElement('button', 'gen-ctxmenu__item');
      item.type = 'button';
      item.setAttribute('role', 'menuitem');
      item.textContent = tx('genCopyImage');
      item.addEventListener('click', () => { closeCtxMenu(); void copyImageToClipboard(image); });
      menu.append(item);
      document.body.append(menu);
      const box = menu.getBoundingClientRect();
      menu.style.left = Math.max(8, Math.min(x, innerWidth - box.width - 8)) + 'px';
      menu.style.top = Math.max(8, Math.min(y, innerHeight - box.height - 8)) + 'px';
      ctxMenu = menu;
      item.focus({ preventScroll: true });
    }
    async function copyImageToClipboard(image) {
      let blob = null;
      try {
        if (!image || !image.naturalWidth) throw Error('no image');
        const canvas = document.createElement('canvas');
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        canvas.getContext('2d').drawImage(image, 0, 0);
        // toDataURL is synchronous and deterministic. canvas.toBlob callbacks
        // can stall indefinitely in offscreen/sandboxed Electron frames, which
        // silently turned a copy click into a no-op.
        const dataUrl = canvas.toDataURL('image/png');
        const comma = dataUrl.indexOf(',');
        if (comma < 0) throw Error('encode');
        const binary = atob(dataUrl.slice(comma + 1));
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        blob = new Blob([bytes], { type: 'image/png' });
      } catch (_) {
        toast(tx('genCopyFail'), true);
        return;
      }
      try {
        // Embedded in Safina: let the trusted host perform the clipboard write.
        // Sandboxed/offscreen frames otherwise spend up to 1.5s waiting for a
        // rejected navigator.clipboard call before reaching the same fallback.
        if (window.parent !== window) throw Error('delegated');
        if (!navigator.clipboard || !window.ClipboardItem) throw Error('unsupported');
        await Promise.race([
          navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]),
          new Promise((_, reject) => setTimeout(() => reject(Error('timeout')), 1500)),
        ]);
        toast(tx('genCopyDone'));
      } catch (_) {
        // Unfocused or offscreen documents cannot write the clipboard directly;
        // the host writes it through the desktop bridge and reports back.
        parent.postMessage({ type: 'studio:copy-image', blob }, '*');
      }
    }
    function copyResult(ok) {
      toast(tx(ok ? 'genCopyDone' : 'genCopyFail'), !ok);
    }
    function onImageContext(event, image) {
      if (!image || image.hidden || !image.naturalWidth) return;
      event.preventDefault();
      openCtxMenu(event.clientX, event.clientY, image);
    }

    function renderDoneCell({ cell, image, backdrop }, item) {
      cell.dataset.state = 'done';
      cell.dataset.cellKey = item.key;
      cell.tabIndex = 0;
      cell.setAttribute('role', 'button');
      image.oncontextmenu = event => onImageContext(event, image);
      image.alt = itemPrompt(item).slice(0, 160);
      // Prefer the original on the large canvas. A cached preview is a fallback
      // if an older file has been moved or the service no longer has the job.
      image.onload = () => {
        backdrop.src = image.src;
        if (item.record && !item.record.thumb) void cachePreview(item.record, image);
      };
      image.onerror = () => {
        const preview = item.thumbSrc;
        if (preview && image.getAttribute('src') !== preview) {
          image.src = preview;
          return;
        }
        image.hidden = backdrop.hidden = true;
        cell.dataset.unavailable = tx('genUnavailable');
      };
      image.src = item.url || item.thumbSrc;
    }

    function renderJobCell(shell, job) {
      const { cell, status, elapsed, cancel } = shell;
      const phase = jobState(job);
      cell.dataset.state = phase;
      if (job.id) {
        cell.dataset.jobId = job.id;
        cancel.dataset.jobCancel = job.id;
      }
      const text = tx(!job.id ? 'genStarting' : phase === 'running' ? 'genRunning' : 'genQueued');
      cell.setAttribute('aria-label', cell.dataset.cellNo + ' · ' + text);
      setText(status, text);
      setText(cancel, tx(job.canceling ? 'genCanceling' : 'genCancel'));
      cancel.disabled = !job.id || !!job.canceling;
      paintElapsed(elapsed, jobElapsed(job));
    }

    function renderErrorCell({ cell, errorMsg, retry }, failure) {
      cell.dataset.failureId = failure.id;
      cell.setAttribute('aria-label', cell.dataset.cellNo + ' · ' + errText(failure.code));
      errorMsg.textContent = errText(failure.code);
      if (failure.detail) {
        const detail = canvasElement('small', 'gen-error__detail gen-cell__error-detail mono');
        detail.textContent = failure.detail;
        errorMsg.append(detail);
      }
      retry.dataset.retryFailure = String(failure.id);
      setText(retry, tx('genRetry'));
    }

    function renderSheet() {
      const box = els.sheet;
      if (!mounted || !box) return;
      if (state.zoomKey !== state.selectedKey) {
        state.zoomKey = state.selectedKey;
        state.zoom = 1;
      }
      if (els.canvas) els.canvas.style.setProperty('--zoom', String(state.zoom));
      // While a job runs (or after a failure) the canvas stacks the working
      // cells; once settled it shows the single image picked in the filmstrip.
      const working = state.jobs.length > 0 || state.failures.length > 0;
      const current = selectedItem();
      const entries = working
        ? sheetEntries()
        : (current ? [{ key: current.key, seq: current.seq, item: current }] : []);
      const visible = new Set(entries.map(entry => entry.key));
      for (const [key, shell] of canvasCells) {
        if (visible.has(key)) continue;
        shell.cell.remove();
        canvasCells.delete(key);
      }
      // Keep the same motion node from submission through queuing and polling.
      // Completed images and focused controls stay mounted during sibling updates.
      entries.forEach((entry, index) => {
        const shell = canvasCells.get(entry.key) || cellShell(entry);
        canvasCells.set(entry.key, shell);
        const { cell } = shell;
        cell.dataset.cellNo = cellNo(index + 1);
        if (entry.item) {
          cell.setAttribute('aria-label', [tx('genOutput'), cell.dataset.cellNo, entry.item.modelLabel].join(' · '));
        } else if (entry.job) {
          renderJobCell(shell, entry.job);
        } else {
          renderErrorCell(shell, entry.failure);
        }
        if (box.children[index] !== cell) box.insertBefore(cell, box.children[index] || null);
      });
      box.dataset.count = String(entries.length);
      (els.canvas || els.stage).classList.toggle('has-content', entries.length > 0);
      renderFilm();
      renderBatch();
      renderActions();
      updateMetaBar();
      updateViewTools();
      updateSubmit();
    }

    // Current batch first, then the rest of the local generation history.
    // The filmstrip keeps showing older results while a new job is running.
    function filmEntries() {
      const entries = [];
      const seen = new Set();
      for (const item of doneItems()) {
        seen.add(item.key);
        entries.push({ key: item.key, item });
      }
      const history = [];
      for (const record of state.history) {
        const item = historyItem(record);
        if (!item || seen.has(item.key)) continue;
        const src = item.thumbSrc || item.url;
        if (!src) continue;
        seen.add(item.key);
        history.push({ key: item.key, item });
      }
      history.sort((a, b) => (Number(b.item.ts) || 0) - (Number(a.item.ts) || 0));
      entries.push(...history.slice(0, 36));
      return entries;
    }

    function filmItems() {
      return filmEntries().map(entry => entry.item);
    }

    function selectedItem() {
      const items = filmItems();
      if (!items.length) return null;
      return items.find(item => item.key === state.selectedKey) || items[0];
    }

    function renderFilm() {
      const list = els.filmList;
      if (!list) return;
      const items = filmItems();
      if (els.filmEmpty) els.filmEmpty.hidden = items.length > 0;
      const current = selectedItem();
      const hadFocus = list.contains(document.activeElement);
      list.textContent = '';
      items.forEach((item, index) => {
        const button = canvasElement('button', 'film-thumb');
        button.type = 'button';
        button.dataset.filmKey = item.key;
        button.setAttribute('aria-pressed', String(!!current && current.key === item.key));
        button.setAttribute('aria-label', [tx('genOutput'), cellNo(index + 1)].join(' · '));
        const image = document.createElement('img');
        image.alt = '';
        image.draggable = false;
        image.loading = 'lazy';
        const src = item.thumbSrc || item.url;
        if (src) image.src = src;
        image.onerror = () => {
          if (item.url && image.getAttribute('src') !== item.url) image.src = item.url;
        };
        button.appendChild(image);
        if (item.ratio) {
          const tag = document.createElement('span');
          tag.className = 'ratio-tag';
          tag.textContent = item.ratio;
          button.appendChild(tag);
        }
        list.appendChild(button);
      });
      if (hadFocus) $('[aria-pressed="true"]', list)?.focus({ preventScroll: true });
    }

    function renderBatch() {
      const box = els.batch;
      if (!box) return;
      const current = !state.jobs.length && !state.failures.length ? selectedItem() : null;
      let items = [];
      if (current) {
        const done = doneItems();
        if (done.some((item) => item.key === current.key)) {
          items = done;
        } else if (current.jobId) {
          items = filmEntries()
            .map((entry) => entry.item)
            .filter((item) => item && item.jobId === current.jobId);
        }
        if (!items.length) items = [current];
      }
      box.hidden = !items.length;
      box.textContent = '';
      items.forEach((item) => {
        const button = canvasElement('button', 'batch-thumb');
        button.type = 'button';
        button.dataset.batchKey = item.key;
        button.setAttribute('aria-pressed', String(!!current && current.key === item.key));
        button.setAttribute('aria-label', itemPrompt(item).slice(0, 80) || tx('genOutput'));
        const image = document.createElement('img');
        image.alt = '';
        image.draggable = false;
        image.loading = 'lazy';
        const src = item.thumbSrc || item.url;
        if (src) image.src = src;
        image.onerror = () => {
          if (item.url && image.getAttribute('src') !== item.url) image.src = item.url;
        };
        button.appendChild(image);
        box.appendChild(button);
      });
    }

    function renderActions() {
      if (!els.actions) return;
      const refAction = $('[data-canvas-act="ref"]', els.actions);
      if (refAction) refAction.hidden = refLimit() <= 0;
      els.actions.hidden = !(selectedItem() && !state.jobs.length && !state.failures.length);
    }

    function jobImageUrl(jobId, image, index) {
      if (image && image.url) return String(image.url);
      return jobId ? `/api/jobs/${encodeURIComponent(jobId)}/images/${Number(index) || 0}` : '';
    }

    function thumbUrl(record) {
      if (!(record && record.thumb instanceof Blob)) return '';
      const cacheKey = String(record.id != null ? record.id : record.ts || 'x');
      if (!thumbUrls.has(cacheKey)) thumbUrls.set(cacheKey, URL.createObjectURL(record.thumb));
      return thumbUrls.get(cacheKey);
    }

    function recordKeyFor(record) {
      if (!record) return '';
      return record.jobId
        ? `job:${record.jobId}:${Number(record.imageIndex) || 0}`
        : `hist:${record.id}`;
    }

    function historyItem(record) {
      if (!record) return null;
      const imageIndex = Number(record.imageIndex) || 0;
      return {
        key: recordKeyFor(record),
        seq: Number(record.seq) || 0,
        recordId: record.id,
        jobId: record.jobId ? String(record.jobId) : '',
        imageIndex,
        url: String(record.url || ''),
        record,
        get thumbSrc() { return thumbUrl(record); },
        mime: String(record.mime || ''),
        width: Number(record.width) || 0,
        height: Number(record.height) || 0,
        prompt: String(record.prompt || ''),
        negative: String(record.negative || ''),
        providerId: String(record.providerId || ''),
        providerLabel: String(record.providerLabel || ''),
        providerBilling: record.providerBilling || '',
        modelId: String(record.modelId || ''),
        modelLabel: String(record.modelLabel || record.modelId || ''),
        ratio: String(record.ratio || ''),
        tier: String(record.tier || ''),
        count: Number(record.count) || 1,
        costCny: record.costCny == null || !Number.isFinite(Number(record.costCny)) ? null : Number(record.costCny),
        elapsedMs: Number(record.elapsedMs) || 0,
        ts: Number(record.ts) || 0,
        payload: record.payload || null,
        quality: record.quality || null,
        hadReferences: record.hadReferences ?? record.payload?.hadReferences ?? null,
        source: 'history',
      };
    }

    function doneItems() {
      return state.results.slice().sort((a, b) => a.seq - b.seq || a.imageIndex - b.imageIndex);
    }

    // Old rows predate batch ids. Group those by job, keeping unrelated
    // legacy single images separate even if they share a timestamp.
    function batchFor(record) {
      return record.batchId || (record.jobId ? 'job:' + record.jobId : recordKeyFor(record));
    }

    function selectStoredBatch() {
      if (!state.batchId) {
        let latest;
        for (const row of state.history) {
          if (!latest || (Number(row.ts) || 0) > (Number(latest.ts) || 0)) latest = row;
        }
        if (!latest) return;
        state.batchId = batchFor(latest);
      }
      const present = new Set(state.results.map(item => item.key));
      for (const record of state.history) {
        if (batchFor(record) !== state.batchId || present.has(recordKeyFor(record))) continue;
        const item = historyItem(record);
        state.results.push(item);
        present.add(item.key);
        jobSeq = Math.max(jobSeq, item.seq);
      }
    }

    function replaceBatch(id) {
      // Persisted records retain their own thumbnail blobs. Release URLs and
      // full reference payloads when leaving the canvas that owned them.
      thumbUrls.forEach(url => URL.revokeObjectURL(url));
      thumbUrls.clear();
      state.batchId = id;
      state.results = [];
      state.failures = [];
      state.selectedKey = null;
    }

    function itemCostLabel(item) {
      return item && item.costCny != null ? money(item.costCny) : '—';
    }

    function lightboxCurrent() {
      return state.lightboxIndex >= 0 ? state.lightboxItems[state.lightboxIndex] || null : null;
    }

    function itemPrompt(item) {
      return String((item && item.prompt) || (item && item.payload && item.payload.prompt) || '');
    }

    function itemNegative(item) {
      return String((item && item.negative) || (item && item.payload && item.payload.negative) || '');
    }

    function syncKey(item) {
      if (!item || !item.jobId) return '';
      return `${item.jobId}:${Number(item.imageIndex) || 0}`;
    }

    function updateLightboxSync(item) {
      const button = els.lbSync;
      if (!button) return;
      const key = syncKey(item);
      button.hidden = !key;
      if (!key) {
        button.removeAttribute('data-sync-key');
        button.removeAttribute('data-work-id');
        button.classList.remove('is-synced', 'is-syncing', 'is-stale');
        button.disabled = true;
        return;
      }
      const workId = state.synced[key] || '';
      const stale = state.stale.has(key);
      const syncing = state.syncing.has(key);
      button.dataset.syncKey = key;
      button.classList.toggle('is-synced', !!workId);
      button.classList.toggle('is-syncing', syncing);
      button.classList.toggle('is-stale', stale && !workId);
      button.disabled = syncing || (stale && !workId);
      button.setAttribute('aria-busy', syncing ? 'true' : 'false');
      let label;
      if (workId) {
        button.dataset.workId = String(workId);
        label = tx('genSynced', { id: workId });
      } else {
        button.removeAttribute('data-work-id');
        label = stale ? tx('genSyncStale') : (syncing ? tx('genSyncing') : tx('genSync'));
      }
      // Icon + label span: the same sync glyph as the grid key. Built lazily so
      // an i18n innerHTML pass (which replaces children) heals on the next update.
      let labelEl = button.querySelector('[data-gen-sync-label]');
      if (!labelEl) {
        button.textContent = '';
        button.insertAdjacentHTML('afterbegin', SYNC_ICON);
        labelEl = document.createElement('span');
        labelEl.dataset.genSyncLabel = '1';
        labelEl.style.minWidth = '0';
        labelEl.style.overflow = 'hidden';
        labelEl.style.textOverflow = 'ellipsis';
        button.appendChild(labelEl);
      }
      labelEl.textContent = label;
      button.setAttribute('aria-label', label);
      button.title = stale ? label : `${label} · ${tx('genSyncHint')}`;
    }

    function refreshSyncButtons() {
      if (state.lightboxOpen) updateLightboxSync(lightboxCurrent());
    }

    function addGalleryWork(work) {
      if (!work) return;
      const list = (window.GALLERY && Array.isArray(window.GALLERY.works))
        ? window.GALLERY.works
        : (Array.isArray(window.GALLERY_WORKS) ? window.GALLERY_WORKS : null);
      if (!list) return;
      if (list.some((row) => row && String(row.id) === String(work.id))) return;
      list.push(work);
    }

    async function loadSyncedWorks() {
      try {
        const data = await api('/api/gallery/synced');
        if (!mounted) return;
        const works = data && data.works && typeof data.works === 'object' ? data.works : {};
        state.synced = Object.create(null);
        Object.entries(works).forEach(([key, id]) => {
          if (id != null) state.synced[key] = String(id);
        });
        if (Array.isArray(data?.deletedKeys) && data.deletedKeys.length) {
          pruneHistoryByKeys(new Set(data.deletedKeys.map(String)), new Set());
        }
        refreshSyncButtons();
      } catch (_) { /* an older server without the route: leave buttons unsynced */ }
    }

    function removeSynced(ids) {
      const removed = new Set((Array.isArray(ids) ? ids : []).map(String));
      let changed = false;
      for (const [key, id] of Object.entries(state.synced)) {
        if (removed.has(String(id))) {
          delete state.synced[key];
          changed = true;
        }
      }
      if (changed) refreshSyncButtons();
    }

    async function syncItem(item) {
      const key = syncKey(item);
      if (!key) return;
      if (state.stale.has(key)) {
        toast(tx('genSyncStale'), true);
        return;
      }
      const already = state.synced[key];
      if (already) {
        parent.postMessage({ type: 'studio:show', id: already }, '*');
        return;
      }
      if (state.syncing.has(key)) return;
      const url = String(item.url || '');

      state.syncing.add(key);
      refreshSyncButtons();
      let blob = null;
      try {
        // Prefer the live original. If the /api/jobs URL died with an earlier
        // server run, the stored preview still has enough pixels for the two
        // derived thumbnails, and the server can rebuild the work from its own
        // persisted original. A failed local fetch must not mark the key stale.
        try {
          if (url) {
            const res = await fetch(url, { cache: 'no-store' });
            if (res.ok) blob = await res.blob();
          }
        } catch (_) { /* fall through to the stored preview */ }
        if ((!blob || !blob.size) && item.thumbSrc) {
          try {
            const res = await fetch(item.thumbSrc, { cache: 'no-store' });
            if (res.ok) blob = await res.blob();
          } catch (_) { /* no preview either */ }
        }
        if (!blob || !blob.size) throw { code: 'PROVIDER_ERROR' };
        if (!('createImageBitmap' in window)) throw { code: 'PROVIDER_ERROR' };
        const bitmap = await createImageBitmap(blob);
        // Drop the original blob before encoding; only the decoded bitmap and
        // one canvas at a time stay alive.
        blob = null;
        let md;
        let sm;
        try {
          md = await webpThumbDataUrl(bitmap, SYNC_THUMB_MD);
          sm = await webpThumbDataUrl(bitmap, SYNC_THUMB_SM);
        } finally {
          if (bitmap.close) bitmap.close();
        }
        const data = await api('/api/gallery/sync', {
          method: 'POST',
          body: {
            jobId: item.jobId,
            index: Number(item.imageIndex) || 0,
            thumbs: { md, sm },
          },
        });
        const work = data && data.work;
        if (!work || work.id == null) throw { code: 'SYNC_FAILED' };
        state.synced[key] = String(work.id);
        state.stale.delete(key);
        addGalleryWork(work);
        parent.postMessage({ type: 'studio:sync' }, '*');
        toast(tx('genSyncDone', { id: work.id }));
      } catch (err) {
        // Only the server saying "no original anywhere" disables the key; a
        // network/500 error stays retryable.
        const code = err && err.code;
        if (code === 'JOB_NOT_FOUND' || code === 'IMAGE_NOT_FOUND'
          || Number(err && err.status) === 404) {
          state.stale.add(key);
          toast(tx('genSyncStale'), true);
        } else {
          toast(tx('genSyncFail'), true);
        }
      } finally {
        blob = null;
        state.syncing.delete(key);
        refreshSyncButtons();
      }
    }

    function syncModalFocus() {
      for (const section of root.children) {
        if (section !== els.lightbox) section.inert = state.lightboxOpen;
      }
    }

    function setLightbox(open) {
      state.lightboxOpen = !!open;
      if (!els.lightbox) return;
      els.lightbox.hidden = !open;
      els.lightbox.classList.toggle('is-open', !!open);
      els.lightbox.classList.toggle('is-active', !!open);
      els.lightbox.setAttribute('aria-hidden', String(!open));
      syncModalFocus();
      if (open) els.lightbox.removeAttribute('inert');
      else els.lightbox.setAttribute('inert', '');
    }

    function renderLightbox() {
      const item = lightboxCurrent();
      if (!item) {
        setLightbox(false);
        return;
      }
      updateLightboxNav();
      setText(els.lbPrompt, itemPrompt(item));
      els.lbPrompt.scrollTop = 0;
      setText(els.metaCreated, item.ts ? new Date(item.ts).toLocaleString(I18N.lang, {
        year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
      }) : '—');
      if (els.lbImage) {
        const image = els.lbImage;
        image.oncontextmenu = event => onImageContext(event, image);
        const thumb = item.thumbSrc;
        image.hidden = false;
        delete image.parentElement.dataset.unavailable;
        image.onerror = () => {
          if (thumb && image.getAttribute('src') !== thumb) {
            image.src = thumb;
            setText(els.lbDownload, tx('genPreviewOnly'));
            return;
          }
          image.hidden = true;
          image.parentElement.dataset.unavailable = tx('genUnavailable');
          els.lbDownload.disabled = true;
        };
        image.src = item.url || thumb;
        image.alt = String(itemPrompt(item) || tx('genImageAlt')).slice(0, 180);
        setText(els.lbDownload, tx(item.url ? 'genDownload' : 'genPreviewOnly'));
      }
      setText(els.metaModel, modelText({ label: item.modelLabel, id: item.modelId || '—' }));
      setText(
        els.metaSize,
        item.width && item.height ? `${item.width} × ${item.height}` : '—',
      );
      setText(els.metaTime, item.elapsedMs ? duration(item.elapsedMs) : '—');
      setText(els.metaCost, itemCostLabel(item));
      els.lbDownload.disabled = !(item.url || item.thumbSrc);
      if (els.lbDelete) {
        els.lbDelete.disabled = !item;
      }
      if (els.lbUseRef) els.lbUseRef.hidden = refLimit() <= 0;
      setText(els.lbAgain, tx('genAgain'));
      updateLightboxSync(item);
    }

    function updateLightboxNav() {
      setText(els.lbNo, (state.lightboxIndex + 1) + ' / ' + state.lightboxItems.length);
      const many = state.lightboxItems.length > 1;
      if (els.lbPrev) els.lbPrev.disabled = !many;
      if (els.lbNext) els.lbNext.disabled = !many;
    }

    function openLightbox(item) {
      if (!item) return;
      const list = filmItems();
      let index = list.findIndex((row) => row.key === item.key);
      if (index < 0) {
        list.unshift(item);
        index = 0;
      }
      state.lightboxItems = list;
      state.lightboxIndex = index;
      state.lightboxReturn = document.activeElement;
      setLightbox(true);
      if (els.lightbox) els.lightbox.classList.add('is-fullscreen');
      renderLightbox();
      els.lbFullscreen?.focus({ preventScroll: true });
    }

    function closeLightbox() {
      if (!state.lightboxOpen) return;
      if (els.lightbox) {
        els.lightbox.classList.remove('is-fullscreen');
        if (els.lbImage) els.lbImage.style.removeProperty('--lb-zoom');
      }
      setLightbox(false);
      state.lightboxOpen = false;
      state.lightboxIndex = -1;
      state.lightboxItems = [];
      const target = state.lightboxReturn;
      state.lightboxReturn = null;
      if (target && document.contains(target)) target.focus({ preventScroll: true });
      else els.prompt.focus({ preventScroll: true });
    }

    function stepLightbox(delta) {
      if (!state.lightboxOpen || state.lightboxItems.length < 2) return;
      const total = state.lightboxItems.length;
      state.lightboxIndex = (state.lightboxIndex + delta + total) % total;
      renderLightbox();
    }

    function fillItem(item) {
      if (!item) return;
      prefill({
        prompt: itemPrompt(item),
        negative: itemNegative(item),
        model: item.providerId && item.modelId ? item.providerId + ':' + item.modelId : item.modelId || item.modelLabel,
        aspect: item.ratio,
        width: item.width,
        height: item.height,
        quality: item.payload?.quality || item.quality,
        count: item.count,
      });
    }

    function payloadFromItem(item) {
      if (!item) return null;
      if (item.payload && item.payload.providerId && item.payload.modelId) {
        return Object.assign({}, item.payload);
      }
      return {
        providerId: item.providerId,
        modelId: item.modelId,
        prompt: item.prompt,
        width: item.width,
        height: item.height,
        count: item.count || 1,
        ...(item.negative ? { negative: item.negative } : {}),
        ...(item.quality ? { quality: item.quality } : {}),
      };
    }

    function finishJob(job, jobData) {
      stopJob(job, false);
      state.jobs = state.jobs.filter((item) => item !== job);
      persistJobs();
      const payload = job.payload || {};
      const provider = state.providers.find((item) => item.id === payload.providerId) || null;
      const model = provider
        ? provider.models.find((item) => item.id === payload.modelId) || null
        : null;
      const images = (Array.isArray(jobData.images) ? jobData.images : [])
        .filter((image) => image && typeof image === 'object');
      if (!images.length) {
        addFailure(job, { code: 'PROVIDER_ERROR' });
        return;
      }
      const elapsed = Number.isFinite(Number(jobData.elapsedMs))
        ? Number(jobData.elapsedMs)
        : jobElapsed(job);
      const unit = unitPriceForSelection(model, payload.width, payload.height);
      const totalCost = jobData.costCny != null && Number.isFinite(Number(jobData.costCny))
        ? Number(jobData.costCny)
        : null;
      const cost = totalCost != null ? totalCost / images.length : unit;
      const now = Date.now();
      const results = images.map((image, index) => ({
        key: `job:${job.id}:${index}`,
        jobId: job.id,
        seq: job.seq,
        imageIndex: index,
        url: jobImageUrl(job.id, image, index),
        get thumbSrc() { return thumbUrl(this.record); },
        mime: image.mime || '',
        width: Number(image.width) || Number(payload.width) || 0,
        height: Number(image.height) || Number(payload.height) || 0,
        costCny: cost,
        elapsedMs: elapsed,
        ts: now - index,
        payload,
        providerId: provider ? provider.id : payload.providerId,
        providerLabel: provider ? provider.label : '',
        providerBilling: provider ? provider.billing : '',
        modelId: model ? model.id : payload.modelId,
        modelLabel: model ? model.label : (payload.modelId || ''),
        ratio: job.ratio || state.ratio || '',
        tier: job.tier || state.tier || '',
        count: Number(payload.count) || state.count,
        source: 'result',
      }));
      // The archive is indexed by the desktop backend before a job completes.
      // A missing workId leaves the explicit save action available for retry.
      let added = 0;
      images.forEach((image, index) => {
        if (!/^\d+$/.test(String(image.workId))) return;
        state.synced[syncKey(results[index])] = String(image.workId);
        added++;
      });
      if (added) parent.postMessage({ type: 'studio:sync' }, '*');
      if (added < images.length) toast(tx('genAutoSaveFailed'), true);
      // A resumed job may have been committed immediately before a reload.
      const current = new Set(results.map(item => item.key));
      state.results = state.results.filter(item => !current.has(item.key)).concat(results);
      if (!state.selectedKey || !state.results.some(item => item.key === state.selectedKey)) {
        state.selectedKey = results[0] ? results[0].key : null;
      }
      void saveResults(results);
      // Make a completed sibling navigable without reloading the image in view.
      const viewing = lightboxCurrent();
      if (viewing) {
        const list = filmItems();
        const index = list.findIndex(item => item.key === viewing.key);
        if (index >= 0) {
          state.lightboxItems = list;
          state.lightboxIndex = index;
          updateLightboxNav();
        }
      }
      const missing = Number(payload.count) - images.length;
      if (missing > 0) {
        addFailure({ ...job, payload: { ...payload, count: missing } }, { code: 'PARTIAL_IMAGE' });
        return;
      }
      renderSheet();
    }

    function addFailure(source, err) {
      const code = (err && err.code) || 'PROVIDER_ERROR';
      const message = err && err.message ? String(err.message) : '';
      state.failures.unshift({
        id: ++failureSeq,
        seq: source?.seq || ++jobSeq,
        code,
        detail: message ? safeErrorDetail(message) : null,
        payload: (source && source.payload) || {},
        ratio: (source && source.ratio) || state.ratio || '',
        tier: (source && source.tier) || state.tier || '',
        startedAt: (source && source.startedAt) || Date.now(),
      });
      state.failures = state.failures.slice(0, MAX_FAILURES);
      toast(errText(code), true);
      renderSheet();
    }

    function failJob(job, err) {
      stopJob(job, false);
      state.jobs = state.jobs.filter((item) => item !== job);
      persistJobs();
      // jobs.mjs also reports a canceled job as failed, including after a reload.
      if (err?.code === 'BAD_REQUEST' && err.message === '任务已取消') {
        if (!state.jobs.length && !state.results.length && !state.failures.length) {
          state.batchId = null;
          selectStoredBatch();
        }
        renderSheet();
        toast(I18N.lang === 'zh' ? '已取消生成。' : 'Generation canceled.');
        return;
      }
      addFailure(job, err);
    }

    function downloadName(item) {
      const mime = String(item && item.mime || '').toLowerCase();
      const ext = mime.includes('png') ? 'png'
        : mime.includes('webp') ? 'webp'
          : mime.includes('avif') ? 'avif'
            : mime.includes('jpeg') || mime.includes('jpg') ? 'jpg' : 'png';
      const clean = (value, fallback) => String(value || fallback)
        .replace(/[\u0000-\u001f\u007f/\\:*?"<>|]/g, '-')
        .replace(/\s+/g, '-')
        .replace(/-+/g, '-')
        .replace(/^[.-]+|[.-]+$/g, '')
        .slice(0, 80) || fallback;
      const provider = clean(
        (item && (item.providerId || (item.payload && item.payload.providerId))) || '',
        'provider',
      );
      const model = clean(
        (item && (item.modelId || (item.payload && item.payload.modelId))) || '',
        'model',
      );
      const index = String((Number(item && item.imageIndex) || 0) + 1).padStart(2, '0');
      return `real-media_${provider}_${model}_${index}.${ext}`;
    }

    async function saveResults(results) {
      const records = results.map((result, index) => ({
        batchId: state.batchId,
        seq: result.seq,
        ts: Number(result.ts) || (Date.now() - index),
        prompt: (result.payload && result.payload.prompt) || '',
        negative: (result.payload && result.payload.negative) || '',
        providerId: result.providerId || '',
        providerLabel: result.providerLabel || '',
        providerBilling: result.providerBilling || '',
        modelId: result.modelId || '',
        modelLabel: result.modelLabel || '',
        ratio: result.ratio || '',
        tier: result.tier || '',
        width: result.width || 0,
        height: result.height || 0,
        count: result.count || (result.payload && result.payload.count) || state.count,
        jobId: result.jobId || '',
        imageIndex: Number(result.imageIndex) || 0,
        url: result.url || '',
        mime: result.mime || '',
        costCny: result.costCny == null ? null : Number(result.costCny),
        elapsedMs: Number(result.elapsedMs) || 0,
        hadReferences: !!(result.payload?.hadReferences || result.payload?.images?.length),
        payload: stripRefImages(result.payload) || null,
        id: result.key,
      }));
      // Make metadata available immediately and commit independently of image
      // loading, thumbnail encoding and whether the user stays in this view.
      const known = new Map(state.history.map(record => [recordKeyFor(record), record]));
      records.forEach((record, index) => {
        results[index].record = known.get(record.id) || record;
        if (!known.has(record.id)) state.history.push(record);
      });
      try {
        await historyAddMany(records);
      } catch (_) {
        if (mounted) toast(tx('genStorageError'), true);
      }
    }

    async function pollJob(job) {
      if (!mounted || !job || !state.jobs.includes(job)) return;
      const abort = new AbortController();
      job.abort = abort;
      try {
        const signal = job.canceling ? AbortSignal.any([abort.signal, AbortSignal.timeout(10000)]) : abort.signal;
        const data = await api(`/api/jobs/${encodeURIComponent(job.id)}`, { signal });
        if (!mounted || abort.signal.aborted || !state.jobs.includes(job)) return;
        job.abort = null;
        job.failures = 0;
        const beforeState = jobState(job);
        job.job = data || {};
        if (job.job.state === 'succeeded') {
          finishJob(job, job.job);
          void loadProviders({ quiet: true });
          if (job.canceling) toast(I18N.lang === 'zh' ? '图片已生成，已保留结果。' : 'Generation finished before cancellation. The image was kept.');
          return;
        }
        if (job.job.state === 'failed') {
          failJob(job, job.job.error || { code: 'PROVIDER_ERROR' });
          return;
        }
        if (beforeState !== jobState(job)) renderSheet();
        job.timer = setTimeout(() => pollJob(job), POLL_MS);
      } catch (err) {
        if (!mounted || abort.signal.aborted || !state.jobs.includes(job)) return;
        job.abort = null;
        job.failures = (job.failures || 0) + 1;
        if (Number(err && err.status) === 404 || job.failures >= 3) {
          failJob(job, err);
          return;
        }
        job.timer = setTimeout(() => pollJob(job), POLL_MS + 600);
      }
    }

    function cleanPayload(payload) {
      if (!payload || typeof payload !== 'object') return null;
      const clean = {
        providerId: payload.providerId,
        modelId: payload.modelId,
        prompt: payload.prompt,
        width: payload.width,
        height: payload.height,
        count: payload.count,
      };
      if (payload.negative) clean.negative = payload.negative;
      if (payload.quality) clean.quality = String(payload.quality);
      // Reference bytes stay data URLs and are re-validated here: only images
      // the current model's gating already allowed reach /api/generate.
      if (Array.isArray(payload.images) && payload.images.length) {
        const refs = payload.images
          .filter((item) => typeof item === 'string' && item.startsWith('data:image/'))
          .slice(0, REF_MAX);
        if (refs.length) clean.images = refs;
      }
      return clean;
    }

    async function launch(payload, ratio, tier, retry) {
      if (!mounted || !payload) return;
      const provider = state.providers.find((p) => p.id === payload.providerId);
      if (!provider || !provider.keyPresent) {
        if (provider) parent.postMessage({ type: 'studio:settings', provider: provider.id }, '*');
        else toast(noProviderMessage(), true);
        return;
      }
      if (payload.prompt && promptTooLong(payload.prompt)) {
        warnPromptLimit();
        return;
      }
      if (atCapacity()) {
        toast(errText('RATE_LIMITED'), true);
        return;
      }
      const requestPayload = cleanPayload(payload);
      if (!requestPayload) return;
      // Overlapping requests share a canvas. A later, independent submission
      // replaces it. Retrying one failure never discards successful siblings.
      if (retry) {
        state.failures = state.failures.filter(entry => entry !== retry);
      } else if (!state.jobs.length) {
        replaceBatch(crypto.randomUUID());
      }
      const job = {
        id: null,
        payload: requestPayload,
        ratio,
        tier,
        startedAt: Date.now(),
        seq: ++jobSeq,
        job: null,
        failures: 0,
        timer: 0,
        abort: null,
      };
      state.jobs.push(job);
      renderSheet();
      startTick();
      try {
        const data = await api('/api/generate', { method: 'POST', body: requestPayload });
        if (!data?.jobId) throw { code: 'PROVIDER_ERROR' };
        job.id = String(data.jobId);
        persistJobs();
        if (!mounted) return;
        renderSheet();
        job.timer = setTimeout(() => pollJob(job), 0);
      } catch (err) {
        if (mounted) failJob(job, err);
      }
    }

    function buildPayload() {
      const provider = currentProvider();
      const model = currentModel();
      if (!provider || !model || !els.prompt) return null;
      const prompt = els.prompt.value.trim();
      const autoSize = isAutoSize(model);
      if (!prompt || (!autoSize && (!state.width || !state.height))) return null;
      const countMax = countLimit(model);
      if (els.count) {
        const typed = parseInt(els.count.value, 10);
        if (Number.isFinite(typed)) state.count = clamp(typed, 1, countMax);
        updateCount();
      }
      state.count = clamp(state.count, 1, countMax);
      const payload = {
        providerId: provider.id,
        modelId: model.id,
        prompt,
        count: state.count,
      };
      if (autoSize) {
        payload.size = 'auto';
      } else {
        payload.width = state.width;
        payload.height = state.height;
      }
      if (model.supportsNegative && els.negative && els.negative.value.trim()) {
        payload.negative = els.negative.value.trim();
      }
      if (Array.isArray(model.qualities) && model.qualities.length && state.quality) {
        payload.quality = state.quality;
      }
      if (Array.isArray(model.complexities) && model.complexities.length && state.complexity) {
        payload.complexity = state.complexity;
      }
      if (Array.isArray(model.outputFormats) && model.outputFormats.length && state.outputFormat) {
        payload.outputFormat = state.outputFormat;
      }
      if (Array.isArray(model.backgrounds) && model.backgrounds.length && state.background) {
        payload.background = state.background;
      }
      if (Array.isArray(model.moderations) && model.moderations.length && state.moderation) {
        payload.moderation = state.moderation;
      }
      if (Array.isArray(model.inputFidelities) && model.inputFidelities.length && state.inputFidelity) {
        payload.inputFidelity = state.inputFidelity;
      }
      const limit = refLimit(model);
      const refs = limit > 0 ? state.refImages.slice(0, limit) : [];
      if (model.requiresReferences && limit > 0 && !refs.length) return null;
      if (refs.length) {
        payload.images = refs.map((ref) => ref.dataUrl);
      }
      return payload;
    }

    function submit() {
      if (!mounted || state.providersLoading) return;
      if (!els.prompt) return;
      if (!els.prompt.value.trim()) {
        els.prompt.focus();
        return;
      }
      if (promptTooLong()) {
        warnPromptLimit();
        return;
      }
      if (atCapacity()) {
        toast(errText('RATE_LIMITED'), true);
        return;
      }
      const provider = currentProvider();
      const model = currentModel();
      if (!provider || !provider.keyPresent || !model) {
        toast(noProviderMessage(), true);
        return;
      }
      if (refsMissing(model)) {
        toast(tx('genRefRequiredHint', { max: refLimit(model) }), true);
        return;
      }
      const payload = buildPayload();
      if (!payload) {
        addFailure({ payload: { prompt: els.prompt.value }, startedAt: Date.now() }, { code: 'BAD_REQUEST' });
        return;
      }
      void launch(payload, state.ratio, state.tier);
    }

    function againFromItem(item) {
      const payload = payloadFromItem(item);
      if (!payload) return;
      payload.count = 1;
      const provider = state.providers.find((entry) => entry.id === payload.providerId);
      const model = provider ? provider.models.find((entry) => entry.id === payload.modelId) : null;
      const needsRefs = !!(model && model.requiresReferences && refLimit(model) > 0);
      const hasRefs = Array.isArray(payload.images) && payload.images.length > 0;
      if (promptTooLong(payload.prompt) || (needsRefs && !hasRefs)) {
        closeLightbox();
        fillItem({ ...item, count: 1 });
        if (needsRefs && !hasRefs) toast(tx('genRefRequiredHint', { max: refLimit(model) }), false);
        return;
      }
      if (atCapacity()) {
        toast(errText('RATE_LIMITED'), true);
        return;
      }
      closeLightbox();
      void launch(payload, item.ratio, item.tier);
    }

    async function cancelJobById(id) {
      const job = state.jobs.find((item) => item.id === id);
      if (!mounted || !job || job.canceling) return;
      job.canceling = true;
      stopJob(job, true);
      renderSheet();
      // POST also returns ok for finished jobs. Keep the session entry until a
      // fresh poll confirms the outcome, even if the POST response was lost.
      try {
        await api(`/api/jobs/${encodeURIComponent(id)}/cancel`, { method: 'POST', signal: AbortSignal.timeout(10000) });
      } catch (_) { /* poll below reconciles the server's actual state */ }
      if (!mounted || !state.jobs.includes(job)) return;
      job.failures = 0;
      await pollJob(job);
      if (!mounted || !state.jobs.includes(job)) return;
      job.canceling = false;
      renderSheet();
      toast(I18N.lang === 'zh' ? '尚未确认取消，将继续检查生成状态。'
        : 'Cancellation was not confirmed. Checking the job again.', true);
    }

    function resumeJob() {
      if (state.jobs.length) return false;
      const raw = readSession(JOB_KEY);
      if (!raw) return false;
      let saved = null;
      try { saved = JSON.parse(raw); } catch (_) { saved = null; }
      const savedJobs = saved && Array.isArray(saved.jobs)
        ? saved.jobs
        : (saved && saved.jobId ? [saved] : []);
      if (!savedJobs.length) {
        safeSession(JOB_KEY, null);
        return false;
      }
      const seen = new Set();
      savedJobs.slice(0, MAX_ACTIVE_JOBS).forEach((entry) => {
        if (!entry || !entry.jobId) return;
        const id = String(entry.jobId);
        if (seen.has(id)) return;
        seen.add(id);
        jobSeq = Math.max(jobSeq + 1, Number(entry.seq) || 0);
        state.jobs.push({
          id,
          seq: jobSeq,
          payload: entry.payload || {},
          ratio: entry.ratio || null,
          tier: entry.tier || null,
          startedAt: Number(entry.startedAt) || Date.now(),
          job: null,
          failures: 0,
          timer: 0,
          abort: null,
        });
      });
      if (!state.jobs.length) {
        safeSession(JOB_KEY, null);
        return false;
      }
      state.batchId = saved.batchId || crypto.randomUUID();
      persistJobs();
      renderSheet();
      startTick();
      state.jobs.forEach((job) => {
        job.timer = setTimeout(() => pollJob(job), 0);
      });
      return true;
    }

    function modelMatch(reference) {
      const raw = String(reference || '').trim();
      if (!raw) return null;
      const upper = raw.toUpperCase();
      const pool = configuredProviders();
      for (const provider of pool) {
        for (const model of provider.models) {
          if (model.id === raw
            || raw === `${provider.id}:${model.id}`
            || raw.endsWith(`::${model.id}`)
            || raw.endsWith(`/${model.id}`)
            || model.label === raw
            || String(model.label || '').toUpperCase() === upper) {
            return { provider, model };
          }
        }
      }
      const tail = raw.split(/[:/]/).pop();
      if (tail && tail !== raw) {
        for (const provider of pool) {
          const model = provider.models.find((item) => item.id === tail);
          if (model) return { provider, model };
        }
      }
      for (const provider of pool) {
        const model = provider.models.find((item) => String(item.label || '').toUpperCase().startsWith(upper));
        if (model) return { provider, model };
      }
      return null;
    }

    function applyPrefillModel() {
      const detail = state.prefill;
      if (!detail || !state.providers.length) return;
      const match = modelMatch(detail.model || (detail.params && detail.params.Model));
      if (match) {
        hasDraftModel = true;
        state.providerId = match.provider.id;
        state.modelId = match.model.id;
        renderModelSelect();
        syncModel();
      }
      if (detail.negative && els.negative) els.negative.value = detail.negative;
      if (detail.aspect || detail.ratio) state.ratio = String(detail.aspect || detail.ratio);
      if (detail.quality) state.quality = String(detail.quality).toLowerCase();
      if (detail.width && detail.height) {
        const model = currentModel();
        const exact = model && model.sizes.find((size) => size.width === Number(detail.width)
          && size.height === Number(detail.height));
        if (exact) {
          state.ratio = exact.ratio;
          state.tier = exact.tier;
        }
      }
      if (detail.count != null) state.count = clamp(Math.round(Number(detail.count)) || 1, 1, COUNT_MAX);
      renderChoices();
      updateCount();
      updatePromptCount();
      renderCost();
      updateSubmit();
      savePrefs();
      state.prefill = null;
    }

    function prefill(detail) {
      if (!detail) return;
      state.prefill = detail;
      if (els.prompt && detail.prompt != null) {
        els.prompt.value = String(detail.prompt);
        updatePromptCount();
      }
      if (els.negative && detail.negative != null) els.negative.value = String(detail.negative);
      if (detail.count != null) {
        state.count = clamp(Math.round(Number(detail.count)) || 1, 1, COUNT_MAX);
        updateCount();
      }
      applyPrefillModel();
      if (els.prompt) {
        els.prompt.focus({ preventScroll: true });
        const end = els.prompt.value.length;
        try { els.prompt.setSelectionRange(end, end); } catch (_) { /* type=search */ }
      }
    }

    function historyMatchesItem(record, item) {
      if (!record || !item) return false;
      if (item.recordId != null && String(record.id) === String(item.recordId)) return true;
      if (item.jobId && String(record.jobId || '') === String(item.jobId)
        && Number(record.imageIndex || 0) === Number(item.imageIndex || 0)) return true;
      if (!item.jobId && item.url && record.url === item.url) return true;
      return false;
    }

    function revokeHistoryThumb(record) {
      if (!record) return;
      const key = String(record.id != null ? record.id : record.ts || 'x');
      const url = thumbUrls.get(key);
      if (url) {
        URL.revokeObjectURL(url);
        thumbUrls.delete(key);
      }
    }

    function refreshLightboxAfterDelete(previousKey, oldIndex) {
      if (!state.lightboxOpen) return;
      const list = filmItems();
      if (!list.length) {
        closeLightbox();
        return;
      }
      let index = list.findIndex((row) => row.key === previousKey);
      if (index < 0) index = clamp(oldIndex, 0, list.length - 1);
      state.lightboxItems = list;
      state.lightboxIndex = index;
      renderLightbox();
    }

    function openConfirm(item, trigger) {
      if (!els.confirm || !item) return;
      for (const [el, key] of [
        [$('#gen-confirm-title'), 'genDelete'],
        [$('#gen-confirm-text'), 'genDeleteConfirm'],
        [$('span', els.confirmDelete), 'genDelete'],
      ]) {
        el.dataset.i18n = key;
        setText(el, tx(key));
      }
      els.confirmDelete.setAttribute('aria-label', tx('genDelete'));
      if (state.confirmOpen) closeConfirm(false);
      state.confirmOpen = true;
      state.confirmItem = item;
      state.confirmReturn = trigger || document.activeElement;
      if (els.genView) {
        state.confirmViewInert = els.genView.hasAttribute('inert');
        els.genView.setAttribute('inert', '');
      }
      els.confirm.hidden = false;
      els.confirm.removeAttribute('inert');
      els.confirm.classList.add('is-open');
      els.confirm.setAttribute('aria-hidden', 'false');
      if (els.confirmCancel) {
        setTimeout(() => {
          if (state.confirmOpen && els.confirmCancel) {
            els.confirmCancel.focus({ preventScroll: true });
          }
        }, 0);
      }
    }

    function closeConfirm(restoreFocus) {
      if (!state.confirmOpen) return;
      const target = state.confirmReturn;
      state.confirmOpen = false;
      state.confirmItem = null;
      state.confirmReturn = null;
      if (els.confirm) {
        els.confirm.hidden = true;
        els.confirm.classList.remove('is-open');
        els.confirm.setAttribute('aria-hidden', 'true');
        els.confirm.setAttribute('inert', '');
      }
      if (els.genView && !state.confirmViewInert) els.genView.removeAttribute('inert');
      state.confirmViewInert = false;
      if (restoreFocus && target && document.contains(target)) {
        const visible = !target.closest('[inert]') && (target.offsetParent !== null || target.getClientRects().length > 0);
        if (visible) {
          setTimeout(() => {
            if (document.contains(target)) target.focus({ preventScroll: true });
          }, 0);
        }
      }
    }

    function confirmFocusables() {
      if (!els.confirm) return [];
      return $$('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])', els.confirm)
        .filter((el) => !el.disabled && el.getClientRects().length > 0);
    }

    function trapConfirmFocus(event) {
      const list = confirmFocusables();
      if (!list.length) return;
      const first = list[0];
      const last = list[list.length - 1];
      const inside = els.confirm && els.confirm.contains(document.activeElement);
      if (event.shiftKey && (!inside || document.activeElement === first)) {
        event.preventDefault();
        last.focus({ preventScroll: true });
      } else if (!event.shiftKey && (!inside || document.activeElement === last)) {
        event.preventDefault();
        first.focus({ preventScroll: true });
      }
    }

    async function deleteItem(item) {
      if (!item) return;
      const previousKey = lightboxCurrent() ? lightboxCurrent().key : null;
      const oldIndex = state.lightboxIndex;
      const matches = state.history.filter((record) => historyMatchesItem(record, item));
      try {
        await historyWrite((store) => matches.forEach((row) => store.delete(row.id)));
      } catch (_) {
        toast(tx('genStorageError'), true);
        return;
      }
      if (!mounted) return;
      state.history = state.history.filter((record) => !historyMatchesItem(record, item));
      matches.forEach(revokeHistoryThumb);
      state.results = state.results.filter((row) => !(
        row.key === item.key
        || (item.jobId && String(row.jobId) === String(item.jobId)
          && Number(row.imageIndex) === Number(item.imageIndex))
      ));
      renderSheet();
      refreshLightboxAfterDelete(previousKey, oldIndex);
    }

    function requestDelete(item, trigger) {
      if (!item) return;
      openConfirm(item, trigger);
    }

    async function cachePreview(record, image) {
      if (thumbUpgrades.has(record.id)) return;
      thumbUpgrades.add(record.id);
      try {
        const thumb = await makeThumb(image);
        if (!thumb) return;
        await historyWrite((store) => {
          const read = store.get(record.id);
          read.onsuccess = () => {
            // A concurrent delete or clear always wins.
            if (read.result && !read.result.thumb) store.put({ ...read.result, thumb });
          };
        });
        record.thumb = thumb;
      } catch (_) {
        // Thumbnail caching is optional. A quota error must keep the metadata.
      } finally {
        thumbUpgrades.delete(record.id);
      }
    }

    async function loadHistory() {
      try {
        const rows = await historyRows();
        if (!mounted) return;
        const pending = new Set(state.history.map(recordKeyFor));
        state.history.push(...rows.filter((row) => !pending.has(recordKeyFor(row))));
        selectStoredBatch();
        renderSheet();
        return true;
      } catch (_) {
        if (mounted) toast(tx('genStorageError'), true);
        return false;
      }
    }

    async function restoreHistory() {
      const data = await api('/api/history');
      if (!mounted) return;
      if (!Array.isArray(data.images)) throw new Error('bad-history');
      const known = new Set(state.history.map(recordKeyFor));
      const records = [];
      for (const image of data.images) {
        if (!image.jobId || !Number.isInteger(image.index) || image.index < 0) continue;
        const row = {
          ...image,
          ts: Number(image.createdAt) || 0,
          imageIndex: image.index,
          url: jobImageUrl(image.jobId, null, image.index),
        };
        row.id = recordKeyFor(row);
        if (known.has(row.id)) continue;
        known.add(row.id);
        records.push(row);
      }
      if (records.length) await historyAddMany(records);
      if (!mounted) return;
      if (records.length) {
        const keys = new Set(state.history.map(recordKeyFor));
        state.history.push(...records.filter((r) => !keys.has(r.id)));
        if (!state.jobs.length && !state.failures.length && !state.lightboxOpen) {
          replaceBatch(null);
          selectStoredBatch();
        }
        renderSheet();
      }
    }

    async function clearHistory() {
      const cleared = new Set(state.history);
      await historyWrite((store) => store.clear());
      if (!mounted) return;
      if (state.confirmOpen) closeConfirm(false);
      if (state.lightboxOpen) closeLightbox();
      // A job may have completed while the browser committed the clear.
      state.history = state.history.filter((row) => !cleared.has(row));
      const remaining = new Set(state.history.map(recordKeyFor));
      state.results = state.results.filter((item) => remaining.has(item.key));
      cleared.forEach(revokeHistoryThumb);
      if (!state.jobs.length && !state.results.length && !state.failures.length) state.batchId = null;
      renderSheet();
    }

    // The isolated parent handles confirmations and all success/error notices.
    let managingHistory = false;
    async function manageHistory(action) {
      if (managingHistory || (action !== 'clear' && action !== 'restore')) return false;
      managingHistory = true;
      try {
        if (!(await historyReady) || !mounted) return false;
        if (action === 'restore') await restoreHistory();
        else await clearHistory();
        return mounted;
      } catch {
        return false;
      } finally {
        managingHistory = false;
      }
    }

    function newSession() {
      closeConfirm(false);
      if (els.prompt) els.prompt.value = '';
      if (els.negative) els.negative.value = '';
      state.prefill = null;
      if (!state.jobs.length) replaceBatch(null);
      closeLightbox();
      setAdvanced(false);
      renderSheet();
      updatePromptCount();
      updateCount();
      savePrefs();
      if (els.prompt) els.prompt.focus({ preventScroll: true });
    }

    async function copyPrompt() {
      const item = lightboxCurrent();
      const text = itemPrompt(item);
      if (!text) return;
      const ok = await copyText(text);
      if (ok) toast(tx('genCopyPrompt'), false);
      else toast(errText('PROVIDER_ERROR'), true);
    }

    function downloadItem(item) {
      if (!item) return;
      const src = item.url || item.thumbSrc;
      if (!src) return;
      const link = document.createElement('a');
      link.href = src;
      link.download = downloadName(item);
      link.rel = 'noopener';
      document.body.appendChild(link);
      link.click();
      link.remove();
    }

    function downloadResult(event) {
      const item = lightboxCurrent();
      const src = item && els.lbImage.getAttribute('src');
      if (!src) return;
      if (event) event.preventDefault();
      const link = document.createElement('a');
      link.href = src;
      link.download = downloadName(src === item.url ? item : { ...item, mime: item.record?.thumb?.type });
      link.rel = 'noopener';
      document.body.appendChild(link);
      link.click();
      link.remove();
    }

    function bind() {
      let lastHistoryId;
      on(window, 'message', async event => {
        if (!event.isTrusted || parent === window || event.source !== parent) return;
        const msg = event.data;
        if (msg?.type !== 'studio:history' || !Number.isSafeInteger(msg.id) || msg.id === lastHistoryId) return;
        lastHistoryId = msg.id;
        const ok = await manageHistory(msg.action);
        parent.postMessage({ type: 'studio:history-result', id: msg.id, ok }, '*');
      });
      on(els.modelMenu, 'click', (event) => {
        const btn = event.target.closest && event.target.closest('[data-gen-model]');
        if (!btn) return;
        event.preventDefault();
        const provider = state.providers.find((item) => item.id === btn.dataset.genProvider && item.keyPresent);
        if (!provider || !provider.models.some((model) => model.id === btn.dataset.genModel)) return;
        hasDraftModel = true;
        state.providerId = provider.id;
        state.modelId = btn.dataset.genModel;
        renderModelSelect();
        syncModel();
        savePrefs();
        closeChip(els.modelChip);
      });
      on(els.modelSettings, 'click', () => {
        const message = { type: 'studio:settings' };
        if (state.providerId) message.provider = state.providerId;
        parent.postMessage(message, '*');
      });
      on(els.filmList, 'click', (event) => {
        const btn = event.target.closest && event.target.closest('[data-film-key]');
        if (!btn) return;
        state.selectedKey = btn.dataset.filmKey;
        renderSheet();
      });
      on(els.batch, 'click', (event) => {
        const btn = event.target.closest && event.target.closest('[data-batch-key]');
        if (!btn) return;
        state.selectedKey = btn.dataset.batchKey;
        renderSheet();
      });
      on(els.actions, 'click', (event) => {
        const btn = event.target.closest && event.target.closest('[data-canvas-act]');
        if (!btn) return;
        const item = selectedItem();
        if (!item) return;
        switch (btn.dataset.canvasAct) {
          case 'ref':
            void addItemAsRef(item);
            break;
          case 'copy-prompt':
            void copyText(item.prompt || '');
            break;
          case 'download':
            downloadItem(item);
            break;
        }
      });
      on(els.zoomIn, 'click', () => setZoom(state.zoom + 0.25));
      on(els.zoomOut, 'click', () => setZoom(state.zoom - 0.25));
      on(els.zoomFit, 'click', () => setZoom(1));
      on(els.refAdd, 'click', () => {
        if (refLimit() <= 0) return;
        if (els.refInput) els.refInput.click();
      });
      on(els.refInput, 'change', () => {
        if (els.refInput && els.refInput.files) void addRefFiles(els.refInput.files);
        if (els.refInput) els.refInput.value = '';
      });
      on(els.refClear, 'click', () => {
        state.refImages = [];
        renderRefs();
      });
      on(els.refDock, 'dragover', (event) => {
        event.preventDefault();
        if (els.refDock && refLimit() > 0) els.refDock.classList.add('is-dragover');
      });
      on(els.refDock, 'dragleave', () => {
        if (els.refDock) els.refDock.classList.remove('is-dragover');
      });
      on(els.refDock, 'drop', (event) => {
        event.preventDefault();
        if (els.refDock) els.refDock.classList.remove('is-dragover');
        if (refLimit() > 0 && event.dataTransfer && event.dataTransfer.files) {
          void addRefFiles(event.dataTransfer.files);
        }
      });
      on(els.prompt, 'paste', (event) => {
        const items = event.clipboardData && event.clipboardData.items;
        if (!items) return;
        const files = [];
        for (const it of items) {
          if (it.kind === 'file' && REF_MIME_RE.test(it.type)) {
            const f = it.getAsFile();
            if (f) files.push(f);
          }
        }
        if (files.length && refLimit() > 0) void addRefFiles(files);
      });
      renderRefs();
      on(els.viewFull, 'click', () => {
        const item = selectedItem();
        if (item) openLightbox(item);
      });
      on(els.countSeg, 'click', (event) => {
        const btn = event.target.closest && event.target.closest('[data-count-choice]');
        if (!btn || btn.disabled) return;
        state.count = clamp(Number(btn.dataset.countChoice) || 1, 1, countLimit());
        updateCount();
        savePrefs();
      });
      on(els.prompt, 'input', updatePromptCount);
      on(els.prompt, 'beforeinput', onPromptBeforeInput);
      on(els.prompt, 'paste', onPromptPaste);
      const promptCard = $('.prompt-editor', root);
      on(promptCard, 'click', (event) => {
        const target = event.target;
        if (!(target instanceof Element)) return;
        if (target.closest('button, input, textarea, select, summary, a, [role=button]')) return;
        if (!els.prompt) return;
        els.prompt.focus({ preventScroll: true });
        const end = els.prompt.value.length;
        try { els.prompt.setSelectionRange(end, end); } catch (_) { /* ignore */ }
      });
      on(els.optimize, 'click', () => {
        if (els.prompt && !els.prompt.value.trim()) els.prompt.focus({ preventScroll: true });
        toast(tx('genOptimizeSoon'));
      });
      on(els.translate, 'click', () => toast(tx('genTranslateSoon')));
      on(els.inspire, 'click', () => toast(tx('genInspireSoon')));
      on(document, 'pointerdown', event => {
        if (ctxMenu && !ctxMenu.contains(event.target)) closeCtxMenu();
      }, true);
      on(document, 'scroll', closeCtxMenu, true);
      on(window, 'resize', closeCtxMenu);
      on(document, 'keydown', event => { if (event.key === 'Escape') closeCtxMenu(); });
      on(els.advancedToggle, 'click', (event) => {
        if (els.advancedToggle && els.advancedToggle.tagName === 'DETAILS') return;
        event.preventDefault();
        setAdvanced(!state.advancedOpen);
      });
      on(els.advancedToggle, 'toggle', () => {
        if (els.advancedToggle && els.advancedToggle.tagName === 'DETAILS') {
          setAdvanced(!!els.advancedToggle.open);
        }
      });
      [els.modelChip, els.ratioChip, els.tier, els.quality].forEach(bindChipDismiss);
      // The model picker is unavailable until a provider has a credential.
      // Keep the native <details> closed and explain the only way forward.
      const modelUnavailable = () => !!els.modelChip && els.modelChip.dataset.unconfigured === 'true';
      on(els.modelChip, 'click', (event) => {
        if (!modelUnavailable()) return;
        event.preventDefault();
        event.stopPropagation();
        toast(noProviderMessage(), true);
      }, true);
      on(els.modelChip, 'keydown', (event) => {
        if (!modelUnavailable()) return;
        if (!['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) return;
        event.preventDefault();
        event.stopPropagation();
        toast(noProviderMessage(), true);
      }, true);
      on(document, 'pointerdown', (event) => {
        const target = event.target;
        [els.modelChip, els.ratioChip, els.tier, els.quality].forEach((el) => {
          if (el && el.tagName === 'DETAILS' && el.open && !el.contains(target)) closeChip(el);
        });
      }, true);
      function pruneHistoryByKeys(keySet, workIdSet) {
        if (!keySet.size && !workIdSet.size) return;
        const matches = (item) => {
          if (!item) return false;
          const rk = recordKeyFor(item);
          const jk = item.jobId != null && item.index != null ? `${item.jobId}:${item.index}` : null;
          const ik = item.jobId != null && item.imageIndex != null ? `${item.jobId}:${item.imageIndex}` : null;
          return keySet.has(String(item.id))
            || (rk && keySet.has(String(rk)))
            || (jk && keySet.has(jk))
            || (ik && keySet.has(ik))
            || (item.workId != null && workIdSet.has(String(item.workId)));
        };
        const removedIds = [];
        const beforeHistory = state.history.length;
        state.history = state.history.filter((item) => {
          if (matches(item)) {
            if (item.id != null) removedIds.push(item.id);
            return false;
          }
          return true;
        });
        const beforeResults = state.results.length;
        state.results = state.results.filter((item) => {
          if (matches(item)) {
            if (item.id != null) removedIds.push(item.id);
            if (item.url) { try { URL.revokeObjectURL(item.url); } catch (_) { /* ignore */ } }
            if (item.thumbUrl) { try { URL.revokeObjectURL(item.thumbUrl); } catch (_) { /* ignore */ } }
            return false;
          }
          return true;
        });
        if (removedIds.length) {
          void historyWrite((store) => {
            for (const id of removedIds) store.delete(id);
          }).catch(() => {});
        }
        if (state.history.length !== beforeHistory || state.results.length !== beforeResults) {
          if (!state.results.length) selectStoredBatch();
          renderSheet();
          updateMetaBar();
        }
      }

      if (typeof BroadcastChannel !== 'undefined') {
        try {
          const syncChannel = new BroadcastChannel('realmedia-sync');
          syncChannel.onmessage = (event) => {
            const msg = event && event.data;
            if (!msg || msg.type !== 'gallery-deleted') return;
            const keySet = new Set(Array.isArray(msg.keys) ? msg.keys.map(String) : []);
            const workIdSet = new Set(Array.isArray(msg.workIds) ? msg.workIds.map(String) : []);
            pruneHistoryByKeys(keySet, workIdSet);
          };
          cleanups.push(() => syncChannel.close());
        } catch (_) { /* ignore */ }
      }
      on(els.newSession, 'click', (event) => {
        event.preventDefault();
        newSession();
      });
      on(els.ratio, 'click', (event) => {
        const btn = event.target.closest && event.target.closest('[data-ratio]');
        if (!btn || btn.disabled) return;
        state.ratio = btn.dataset.ratio;
        renderChoices();
        savePrefs();
        if (els.ratioChip && els.ratioChip.tagName === 'DETAILS') els.ratioChip.open = false;
      });
      on(els.tier, 'click', (event) => {
        const btn = event.target.closest && event.target.closest('[data-tier]');
        if (!btn || btn.disabled) return;
        state.tier = btn.dataset.tier;
        renderChoices();
        savePrefs();
        if (els.tier && els.tier.tagName === 'DETAILS') els.tier.open = false;
      });
      on(els.customWidth, 'input', () => {
        const val = parseInt(els.customWidth.value, 10);
        state.customWidth = Number.isFinite(val) ? val : null;
        updateSize();
        savePrefs();
      });
      on(els.customHeight, 'input', () => {
        const val = parseInt(els.customHeight.value, 10);
        state.customHeight = Number.isFinite(val) ? val : null;
        updateSize();
        savePrefs();
      });
      on(els.quality, 'click', (event) => {
        const btn = event.target.closest && event.target.closest('[data-quality]');
        if (!btn || btn.disabled) return;
        state.quality = btn.dataset.quality;
        renderChoices();
        savePrefs();
        if (els.quality && els.quality.tagName === 'DETAILS') els.quality.open = false;
      });
      on(els.complexity, 'click', (event) => {
        const btn = event.target.closest && event.target.closest('[data-complexity]');
        if (!btn || btn.disabled) return;
        state.complexity = btn.dataset.complexity;
        renderChoices();
        savePrefs();
      });
      on(els.outputFormat, 'click', (event) => {
        const btn = event.target.closest && event.target.closest('[data-output-format]');
        if (!btn || btn.disabled) return;
        state.outputFormat = btn.dataset.outputFormat;
        if (state.outputFormat === 'jpeg' && state.background === 'transparent') {
          state.background = 'auto';
        }
        renderChoices();
        savePrefs();
      });
      on(els.background, 'click', (event) => {
        const btn = event.target.closest && event.target.closest('[data-background]');
        if (!btn || btn.disabled) return;
        state.background = btn.dataset.background;
        if (state.background === 'transparent' && state.outputFormat === 'jpeg') {
          state.outputFormat = 'png';
        }
        renderChoices();
        savePrefs();
      });
      on(els.moderation, 'click', (event) => {
        const btn = event.target.closest && event.target.closest('[data-moderation]');
        if (!btn || btn.disabled) return;
        state.moderation = btn.dataset.moderation;
        renderChoices();
        savePrefs();
      });
      on(els.inputFidelity, 'click', (event) => {
        const btn = event.target.closest && event.target.closest('[data-input-fidelity]');
        if (!btn || btn.disabled) return;
        state.inputFidelity = btn.dataset.inputFidelity;
        renderChoices();
        savePrefs();
      });
      on(els.count, 'change', () => {
        state.count = clamp(Math.round(Number(els.count.value)) || 1, 1, countLimit());
        updateCount();
        savePrefs();
      });
      on(els.countMinus, 'click', () => {
        state.count = clamp(state.count - 1, 1, countLimit());
        updateCount();
        savePrefs();
      });
      on(els.countPlus, 'click', () => {
        state.count = clamp(state.count + 1, 1, countLimit());
        updateCount();
        savePrefs();
      });
      on(els.composer, 'submit', (event) => {
        event.preventDefault();
        void submit();
      });
      on(els.submit, 'click', (event) => {
        event.preventDefault();
        void submit();
      });
      on(els.sheet, 'click', (event) => {
        const cancel = event.target.closest && event.target.closest('[data-job-cancel]');
        if (cancel) {
          event.preventDefault();
          void cancelJobById(cancel.dataset.jobCancel);
          return;
        }
        const retry = event.target.closest && event.target.closest('[data-retry-failure]');
        if (retry) {
          event.preventDefault();
          const failure = state.failures.find((row) => String(row.id) === retry.dataset.retryFailure);
          if (!failure) return;
          if (atCapacity()) {
            toast(errText('RATE_LIMITED'), true);
            return;
          }
          if (failure.payload && failure.payload.providerId && failure.payload.modelId
            && failure.payload.width && failure.payload.height) {
            void launch(failure.payload, failure.ratio, failure.tier, failure);
          } else {
            submit();
          }
          return;
        }
        const cell = event.target.closest && event.target.closest('[data-gen-cell][data-cell-key]');
        if (cell) {
          const item = doneItems().find((row) => row.key === cell.dataset.cellKey) || selectedItem();
          if (item) openLightbox(item);
          return;
        }
        const img = event.target.closest && event.target.closest('.gen-cell__img');
        if (img) {
          const item = selectedItem();
          if (item) openLightbox(item);
        }
      });
      on(els.sheet, 'keydown', (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        const cell = event.target.closest && event.target.closest('[data-gen-cell][data-cell-key]');
        if (!cell) return;
        event.preventDefault();
        const item = doneItems().find((row) => row.key === cell.dataset.cellKey);
        if (item) openLightbox(item);
      });
      on(els.lightbox, 'click', (event) => {
        if (event.target === els.lightbox) {
          closeLightbox();
          return;
        }
        if (event.target.closest && event.target.closest('[data-gen-lb-close]')) {
          closeLightbox();
          return;
        }
        if (
          els.lightbox &&
          els.lightbox.classList.contains('is-fullscreen') &&
          event.target instanceof Element &&
          !event.target.closest('img, button')
        ) {
          closeLightbox();
        }
      });
      on(els.lbClose, 'click', () => closeLightbox());
      on(els.lbPrev, 'click', () => stepLightbox(-1));
      on(els.lbNext, 'click', () => stepLightbox(1));
      on(els.lbCopy, 'click', () => void copyPrompt());
      on(els.lbDownload, 'click', (event) => void downloadResult(event));
      on(els.lbFill, 'click', () => {
        const item = lightboxCurrent();
        if (!item) return;
        closeLightbox();
        fillItem(item);
      });
      on(els.lbAgain, 'click', () => againFromItem(lightboxCurrent()));
      on(els.lbUseRef, 'click', () => { void addItemAsRef(lightboxCurrent()); });
      let lbZoom = 1;
      const setLbZoom = (next) => {
        lbZoom = clamp(Math.round(next * 100) / 100, 0.5, 4);
        if (els.lbImage) els.lbImage.style.setProperty('--lb-zoom', String(lbZoom));
      };
      const toggleLbFullscreen = () => {
        if (!els.lightbox) return;
        setLbZoom(1);
        closeLightbox();
      };
      on(els.lbFullscreen, 'click', toggleLbFullscreen);
      const lbPreview = els.lightbox ? $('.preview', els.lightbox) : null;
      on(lbPreview, 'wheel', (event) => {
        if (!state.lightboxOpen) return;
        event.preventDefault();
        setLbZoom(lbZoom + (event.deltaY < 0 ? 0.15 : -0.15));
      }, { passive: false });
      on(els.lbPrev, 'click', () => setLbZoom(1));
      on(els.lbNext, 'click', () => setLbZoom(1));
      on(els.lbSync, 'click', () => void syncItem(lightboxCurrent()));
      on(els.lbDelete, 'click', (event) => {
        event.preventDefault();
        requestDelete(lightboxCurrent(), els.lbDelete);
      });
      on(els.confirmCancel, 'click', () => closeConfirm(true));
      on(els.confirmDelete, 'click', () => {
        const item = state.confirmItem;
        closeConfirm(false);
        if (item) void deleteItem(item);
      });
      on(els.confirm, 'click', (event) => {
        if (event.target === els.confirm
          || (event.target.closest && event.target.closest('[data-gen-confirm-close]'))) {
          closeConfirm(true);
        }
      });
      on(document, 'keydown', (event) => {
        if (!mounted) return;
        if (event.isComposing) {
          if (event.key === 'Escape') event.stopPropagation();
          return;
        }
        if (state.confirmOpen) {
          if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            closeConfirm(true);
          } else if (event.key === 'Tab') {
            trapConfirmFocus(event);
          }
          return;
        }
        if (state.lightboxOpen && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
          event.preventDefault();
          event.stopPropagation();
          stepLightbox(event.key === 'ArrowLeft' ? -1 : 1);
          return;
        }
        if (event.key === 'Escape') {
          if (state.lightboxOpen) {
            event.preventDefault();
            event.stopPropagation();
            closeLightbox();
            return;
          }
          const openChip = [els.modelChip, els.ratioChip, els.tier, els.quality, els.advancedToggle]
            .find((el) => el && el.tagName === 'DETAILS' && el.open);
          if (openChip) {
            event.preventDefault();
            event.stopPropagation();
            closeAllChips();
            $('summary', openChip)?.focus({ preventScroll: true });
            return;
          }
          if (state.advancedOpen) {
            event.preventDefault();
            event.stopPropagation();
            setAdvanced(false);
            return;
          }
          if (state.jobs.length) {
            event.preventDefault();
            event.stopPropagation();
            // Escape never cancels a paid job. Each job has its own cancel button.
            document.activeElement?.blur();
          }
          return;
        }
        if ((event.metaKey || event.ctrlKey) && event.key === 'Enter'
          && !state.lightboxOpen) {
          if (event.repeat) return;
          event.preventDefault();
          submit();
        }
      }, true);
      on(document, 'realmedia:lang', () => {
        if (!mounted) return;
        renderModelSelect();
        syncModel();
        renderSheet();
        if (state.lightboxOpen) renderLightbox();
      });
    }

    function init() {
      cacheElements();
      if (!root) root = document.querySelector('[data-view="generate"]');
      els.prompt.maxLength = MAX_PROMPT;
      bind();
      renderSheet();
      updatePromptCount();
      updateCount();
      renderModelSelect();
      syncModel();
      setAdvanced(false);
      setLightbox(false);
      void loadProviders({ quiet: true });
      historyReady = loadHistory();
      void loadSyncedWorks();
      resumeJob();
    }

    function destroy() {
      mounted = false;
      listenCleanup();
      clearTimers();
      persistJobs();
      setLightbox(false);
      thumbUrls.forEach((url) => URL.revokeObjectURL(url));
      thumbUrls.clear();
      canvasCells.clear();
      els.sheet.replaceChildren();
      closeAllChips();
    }

    function listenCleanup() {
      listeners.abort();
    }

    return {
      init,
      loadProviders,
      prefill(detail) {
        prefill(detail);
      },
      copyResult,
      removeSynced,
      destroy,
    };
  }

  let controller = null;
  let pendingPrefill = null;

  function mount(root) {
    if (controller) return controller;
    controller = createController(root || document);
    controller.init();
    if (pendingPrefill) {
      controller.prefill(pendingPrefill);
      pendingPrefill = null;
    }
    return controller;
  }

  function unmount() {
    if (!controller) return;
    controller.destroy();
    controller = null;
  }

  function prefill(detail) {
    if (!detail) return;
    pendingPrefill = detail;
    if (controller) {
      controller.prefill(detail);
      pendingPrefill = null;
    }
  }

  window.RealMediaGenerate = {
    mount,
    unmount,
    prefill,
    reloadProviders() { return controller?.loadProviders({ reload: true }); },
    copyResult(ok) { return controller?.copyResult(ok); },
    removeSynced(ids) { return controller?.removeSynced(ids); },
    get mounted() { return !!controller; },
  };
})();
