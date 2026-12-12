// Safina's image composer runs on the private media origin, with no preload bridge.
(() => {
  'use strict';
  const id = key => document.getElementById(key);
  const labels = window.REAL_MEDIA_I18N;
  const generator = window.RealMediaGenerate;
  const page = document.documentElement;
  const query = new URLSearchParams(location.search);
  const prompt = id('gen-prompt');
  const stage = document.querySelector('.gen-stage');
  const ideas = [
    ['落日灯塔', 'Lighthouse at sunset',
      '暮色下的海角，一座红顶白色灯塔亮起暖灯。海浪撞上深色礁石，海鸥飞过珊瑚色的天空。长焦胶片摄影，暖橙色落日与深青色海水形成对比。',
      'A white lighthouse with a red roof glows on a rocky headland at sunset. Gulls cross a coral sky above crashing teal waves. Cinematic telephoto film photography.'],
    ['黏土小店', 'Clay bakery',
      '用手工黏土做一间微缩街角面包店，奶油色墙面，橙白条纹遮阳棚，橱窗里有刚出炉的面包。门前摆着绿植和小花，暖杏色背景，柔和棚拍光。',
      'A miniature handmade clay bakery with a striped orange and cream awning, fresh loaves in the window and potted flowers by the door. Soft studio light on an apricot backdrop.'],
    ['山野插画', 'Alpine gouache',
      '复古丝网印刷风格的水粉插画。阿尔卑斯雪山与蓬松白云下，一座黄色小木屋坐落在草甸上。前景有珊瑚红色野花和冷杉，用大块群青与翠绿色表现明暗，保留纸张颗粒。',
      'A gouache travel print of the snowy Alps and billowing clouds. A yellow cabin on a meadow with coral poppies and firs. Crisp ultramarine shadows, emerald greens and paper grain.'],
    ['香氛静物', 'Fragrance study',
      '商业静物摄影，一瓶浅绿色切面香水摆在象牙色石台上，圆形银色瓶盖，一枝白花。鼠尾草绿背景，斜射阳光穿过瓶身，在石台上投下清晰的光影。无文字。',
      'A pale green faceted perfume bottle with a round silver cap and a single white flower on ivory stone. Sage backdrop, diagonal sunlight, luminous caustics. Premium product photography, no text.'],
  ];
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
    const zh = lang === 'zh';
    id('ideas').replaceChildren(...ideas.map((idea, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      const art = document.createElement('span');
      art.className = 'sample';
      art.setAttribute('aria-hidden', 'true');
      const title = document.createElement('span');
      title.textContent = idea[zh ? 0 : 1];
      button.title = idea[zh ? 2 : 3];
      button.append(art, title);
      button.addEventListener('click', () => {
        // Keep an existing draft. Only replace it if it is an unedited example.
        const replace = !prompt.value.trim() || ideas.some(item => item.slice(2).includes(prompt.value));
        const draft = replace ? '' : prompt.value.trimEnd() + '\n';
        const text = draft + button.title;
        if (text.length > prompt.maxLength) return toast(zh ? '提示词最多 8000 字符。' : 'Use up to 8,000 characters.', true);
        prompt.value = text;
        prompt.dispatchEvent(new Event('input', { bubbles: true }));
        prompt.focus();
        prompt.setSelectionRange(text.length, text.length);
        prompt.scrollIntoView({ block: 'nearest' });
      });
      return button;
    }));
  }

  // Position menus inside the frame, including short windows and wrapped controls.
  function placeMenu(details) {
    if (!details.open) return;
    const menu = details.querySelector('.gen-chip__menu');
    const anchor = details.querySelector('summary').getBoundingClientRect();
    const below = innerHeight - anchor.bottom - 14;
    const above = anchor.top - 14;
    const up = below < Math.min(menu.scrollHeight + 2, 280) && above > below;
    menu.style.maxHeight = Math.min(345, Math.max(60, up ? above : below)) + 'px';
    menu.style.left = Math.max(8, Math.min(anchor.left, innerWidth - menu.offsetWidth - 8)) + 'px';
    menu.style.top = (up ? anchor.top - menu.offsetHeight - 6 : anchor.bottom + 6) + 'px';
  }
  document.querySelectorAll('details').forEach(details => {
    details.addEventListener('toggle', () => placeMenu(details));
  });
  function reposition() { document.querySelectorAll('details[open]').forEach(placeMenu); }
  addEventListener('resize', reposition);
  document.querySelector('.workspace').addEventListener('scroll', reposition, { passive: true });
  const toggle = id('toggle-ideas');
  toggle.setAttribute('aria-controls', 'ideas');
  toggle.addEventListener('click', () => stage.classList.toggle('expand-ideas'));
  new MutationObserver(() => {
    toggle.setAttribute('aria-expanded', String(stage.classList.contains('expand-ideas')));
  }).observe(stage, { attributes: true, attributeFilter: ['class'] });

  id('edit-key').addEventListener('click', () => {
    id('gen-drawer-close').click();
    id('gen-keystate').click();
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
    if (event.source !== parent) return;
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
    if (msg?.type === 'studio:reference' && msg.file instanceof File) generator.addReference(msg.file);
    if (msg?.type === 'studio:apply') generator.prefill(msg.detail);
  });
  parent.postMessage({ type: 'studio:ready' }, '*');
})();
