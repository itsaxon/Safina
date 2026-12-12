// Safina Desktop: private-origin client. No IPC / filesystem access here.
(() => {
  const url = new URL(location.href);
  const lang = url.searchParams.get('lang') === 'zh' ? 'zh' : 'en';
  try { localStorage.setItem('realmedia.lang', JSON.stringify(lang)); } catch {}
  window.REAL_MEDIA_API_READY = Promise.resolve(true);
  document.documentElement.dataset.apiAvailable = '1';
  const update = () => {
    const current = window.REAL_MEDIA_I18N.lang;
    const title = { zh: '添加到对话', en: 'Attach to chat', ja: 'チャットに添付' }[current];
    document.querySelectorAll('[data-attach]').forEach(button => { button.textContent = title; });
    document.getElementById('v-reference').textContent = { zh: '用作参考图', en: 'Use as reference', ja: '参考画像にする' }[current];
  };
  addEventListener('message', event => {
    if (event.source !== parent) return;
    if (event.data?.type === 'studio:reference') window.RealMediaGenerate?.addReference(event.data.file);
    if (event.data?.type === 'studio:reload') window.RealMediaGenerate?.reloadProviders();
    if (event.data?.type === 'studio:lang') window.REAL_MEDIA_I18N?.set(event.data.lang);
    if (event.data?.type === 'studio:apply') window.RealMediaGenerate?.prefill(event.data.detail);
  });
  addEventListener('DOMContentLoaded', () => {
    update();
    document.addEventListener('realmedia:lang', update);
    const ready = () => {
      const view = document.documentElement.dataset.activeView;
      if (!view || (view === 'generate' && !window.RealMediaGenerate?.mounted)) {
        setTimeout(ready, 40);
        return;
      }
      parent.postMessage({ type: 'studio:ready', count: window.GALLERY_WORKS.length }, '*');
    };
    ready();
    for (const button of document.querySelectorAll('[data-attach]')) {
      button.addEventListener('click', async () => {
        button.disabled = true;
        try {
          const src = button.id !== 'gen-attach' ? window.RealMedia.currentImage() : document.querySelector('#gen-lb-image').src;
          if (!src) throw Error();
          const response = await fetch(src);
          if (!response.ok) throw Error();
          const blob = await response.blob();
          if (!blob.size || !/^image\/(png|webp|jpeg)$/.test(blob.type) || blob.size > 15 * 1024 * 1024) throw Error();
          parent.postMessage({ type: button.id === 'v-reference' ? 'studio:reference' : 'studio:attach', blob }, '*');
        } catch {
          window.RealMedia.toast(window.REAL_MEDIA_I18N.lang === 'zh' ?
            '无法添加图片，请检查图片是否可用且不超过 15 MB。' : 'Use an available image up to 15 MB.', true);
        } finally { button.disabled = false; }
      });
    }
  });
})();
