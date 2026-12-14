// Safina's image composer runs on the private media origin, with no preload bridge.
(() => {
  'use strict';
  const id = key => document.getElementById(key);
  const labels = window.REAL_MEDIA_I18N;
  const generator = window.RealMediaGenerate;
  const page = document.documentElement;
  const query = new URLSearchParams(location.search);
  let toastTimer;
  function toast(text, error = false) {
    const notice = id('notice');
    notice.textContent = text;
    notice.classList.toggle('danger', !!error);
    notice.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { notice.hidden = true; }, error ? 5400 : 2800);
  }
  window.RealMedia = { toast };

  function localize(lang, theme) {
    page.dataset.theme = theme === 'dark' ? 'dark' : 'light';
    if (lang !== 'zh' && lang !== 'en') return;
    if (page.dataset.language === lang) return;
    page.dataset.language = lang;
    if (!labels.set(lang)) labels.apply();
  }

  id('gen-empty').addEventListener('click', () => id('gen-ref-input').click());

  // Keep the original aspect ratio unless the user explicitly fills the canvas.
  const fit = id('gen-fit');
  const stage = document.querySelector('.gen-stage');
  fit.addEventListener('click', () => {
    const fill = stage.classList.toggle('fill');
    fit.setAttribute('aria-pressed', String(fill));
    const label = fill ? 'canvasFit' : 'canvasFill';
    fit.dataset.i18nAttr = 'title:' + label + ',aria-label:' + label;
    fit.title = labels.tx(label);
    fit.setAttribute('aria-label', fit.title);
  });

  id('gen-attach').addEventListener('click', async event => {
    const button = event.currentTarget;
    const src = id('gen-lb-image').currentSrc;
    button.disabled = true;
    try {
      if (!src) throw Error();
      const response = await fetch(src);
      if (!response.ok) throw Error();
      const blob = await response.blob();
      if (!/^image\/(png|jpeg|webp)$/.test(blob.type) || !blob.size || blob.size > 15 * 1024 * 1024) throw Error();
      parent.postMessage({ type: 'studio:attach', blob }, '*');
    } catch {
      toast(labels.lang === 'zh' ? '请使用不超过 15 MB 的有效图片。' : 'Choose a valid image up to 15 MB.', true);
    } finally { button.disabled = false; }
  });

  localize(query.get('lang'), query.get('theme'));
  generator.mount(document.querySelector('[data-view=generate]'));
  addEventListener('message', event => {
    if (parent === window || event.source !== parent) return;
    const msg = event.data;
    if (msg?.type === 'studio:lang') {
      localize(msg.lang, msg.theme);
      const colors = {
        page: 'bg-main', surface: 'bg-elev', soft: 'bg-elev-2', ink: 'text-1', secondary: 'text-2',
        muted: 'text-3', action: 'cta-bg', inverse: 'cta-ink',
      };
      for (const [token, key] of Object.entries(colors)) {
        const value = msg.palette?.['--' + key];
        if (/^#[a-f0-9]{6}$/i.test(value)) page.style.setProperty('--' + token, value);
      }
    }
    if (msg?.type === 'studio:reload') generator.reloadProviders();
    if (msg?.type === 'studio:copy-result') generator.copyResult(msg.ok === true);
    if (msg?.type === 'studio:reference' && msg.file instanceof File) generator.addReference(msg.file);
    if (msg?.type === 'studio:apply') generator.prefill(msg.detail);
  });
  parent.postMessage({ type: 'studio:ready' }, '*');
})();
