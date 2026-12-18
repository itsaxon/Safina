// Safina's local collection. Imported content is text and validated image paths only.
(() => {
  'use strict';
  const $ = (selector) => document.querySelector(selector);
  const all = (selector) => document.querySelectorAll(selector);
  const root = document.documentElement;
  const params = new URLSearchParams(location.search);
  const post = (message) => parent.postMessage(message, '*');
  const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
  const create = (tag, className, text) => {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
  };
  const label = (el, text) => {
    el.title = text;
    el.setAttribute('aria-label', text);
  };
  const pressed = (el, value) => el.setAttribute('aria-pressed', String(value));
  const words = {
    gallery: ['我的图库', 'My gallery'], search: ['搜索图片、提示词或标签', 'Search images, prompts or tags'],
    clear: ['清空搜索', 'Clear search'], favorites: ['收藏', 'Favorites'], category: ['按标签筛选', 'Filter by tag'],
    all: ['全部标签', 'All tags'], order: ['排序', 'Sort by'], newest: ['最新添加', 'Newest first'],
    oldest: ['最早添加', 'Oldest first'], byName: ['按名称', 'Name'], display: ['显示选项', 'View options'],
    layout: ['布局', 'Layout'], masonry: ['瀑布流', 'Masonry'], rows: ['网格', 'Grid'],
    density: ['缩略图大小', 'Thumbnail size'], small: ['小', 'Small'], medium: ['中', 'Medium'], large: ['大', 'Large'],
    reset: ['清除筛选', 'Clear filters'], more: ['加载更多', 'Load more'],
    noFavorites: ['还没有收藏', 'No favorites yet'], likeHint: ['点击图片旁的爱心即可收藏。', 'Select the heart next to an image to save it here.'],
    none: ['没有找到图片', 'No matching images'], hint: ['试试其他关键词或清除筛选。', 'Try another search or clear the filters.'],
    add: ['加入收藏', 'Add to favorites'], remove: ['取消收藏', 'Remove from favorites'],
    select: ['选择', 'Select'], deselect: ['取消选择', 'Deselect'],
    selectAll: ['全选', 'Select all'], selectNone: ['取消全选', 'Deselect all'],
    delete: ['删除', 'Delete'], deleteFailed: ['删除失败，请检查本机存储。', 'Could not delete. Check local storage.'],
    reveal: ['在文件夹中展示', 'Show in folder'], revealFailed: ['找不到本地图片文件。', 'Could not locate the image file.'],
    storageError: ['本机存储不可用，更改仅本次有效。', 'Local storage unavailable. Changes will last for this visit only.'],
    copy: ['复制提示词', 'Copy prompt'], copyNegative: ['复制反向提示词', 'Copy negative prompt'],
    copied: ['已复制', 'Copied'], copyFailed: ['复制失败，请选中文字后手动复制。', 'Could not copy. Select the text and copy it manually.'],
    back: ['返回图库', 'Back to gallery'], browse: ['浏览图片', 'Browse images'],
    prev: ['上一项', 'Previous item'], next: ['下一项', 'Next item'], download: ['下载原图', 'Download original'],
    details: ['图片详情', 'Image details'], zoomIn: ['放大', 'Zoom in'], zoomOut: ['缩小', 'Zoom out'], fit: ['适应窗口', 'Fit to window'],
    shotPrev: ['组内上一张', 'Previous in set'], shotNext: ['组内下一张', 'Next in set'],
    prompt: ['提示词', 'Prompt'], negative: ['反向提示词', 'Negative prompt'],
    reuse: ['复用提示词', 'Reuse prompt'], attach: ['添加到对话', 'Attach to chat'],
    source: ['原始参考图', 'Original reference'], missing: ['图片无法加载', 'Image unavailable'],
    thumbOnly: ['原图不可用，仅显示缩略图', 'Original unavailable. Showing thumbnail.'],
    badImage: ['无法读取图片，请检查原图。', 'Cannot read the original image.'],
    tooLarge: ['图片超过 15 MB，无法添加。', 'Use an image up to 15 MB.'],
    unknown: ['找不到这张图片。', 'This image could not be found.'],
    ageTitle: ['查看成人内容', 'View mature content'],
    ageNote: ['此分类包含成人内容，仅限年满 18 岁的用户查看。', 'This category contains mature content for viewers aged 18 and over.'],
    ageConfirm: ['我已满 18 岁', 'I am 18 or older'], cancel: ['取消', 'Cancel'],
    loadFailed: ['图库读取失败', 'Cannot read the gallery'], retry: ['请重新打开图像创作，或检查本机图库文件。', 'Reopen Create images or check your local gallery files.'],
  };
  const tagNames = { Portrait: '人像', Anime: '动漫', Poster: '海报', Other: '其他', Landscape: '风景', Feian: '废案' };
  const metaNames = { Model: '模型', Steps: '步数', Seed: '种子', Sampler: '采样器', Size: '尺寸', Quality: '质量', Style: '风格' };
  let zh = params.get('lang') !== 'en';
  const t = key => words[key][zh ? 0 : 1];
  const tagName = tag => zh && Object.hasOwn(tagNames, tag) ? tagNames[tag] : !zh && tag === 'Feian' ? 'Outtakes' : tag;
  const titleOf = work => !work.title || work.title === 'Work ' + work.id
    ? (zh ? '作品 ' : 'Work ') + work.id : work.title;
  const icons = {
    search: 'M21 21l-5-5M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0',
    close: 'm6 6 12 12M6 18 18 6',
    heart: 'M12 21S2 14.5 2 8.6C2 3 8.6 1.5 12 6.4 15.4 1.5 22 3 22 8.6 22 14.5 12 21 12 21Z',
    tag: 'M3 3h9l9 9a1.4 1.4 0 0 1 0 2l-7 7a1.4 1.4 0 0 1-2 0l-9-9zM8 8h.1',
    down: 'm6 9 6 6 6-6', sort: 'M8 20V4L4 8m4-4 4 4m4-4v16l4-4m-4 4-4-4',
    layout: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
    masonry: 'M3 3h7v10H3zM14 3h7v5h-7zM3 17h7v4H3zM14 12h7v9h-7z',
    image: 'M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2ZM3 18l6-6 4 4 4-4 4 4M15 8a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0',
    copy: 'M10 8h9q2 0 2 2v9q0 2-2 2h-9q-2 0-2-2v-9q0-2 2-2ZM15 5q0-2-2-2H5q-2 0-2 2v8q0 2 2 2',
    back: 'M20 12H4l7-7M4 12l7 7', left: 'm15 5-7 7 7 7', right: 'm9 5 7 7-7 7',
    download: 'M12 3v12m-5-5 5 5 5-5M4 16v3q0 2 2 2h12q2 0 2-2v-3',
    panel: 'M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2ZM15 4v16',
    plus: 'M4 12h16M12 4v16', minus: 'M4 12h16',
    spark: 'm10 4 2.5 7 6.5 2-6.5 2.5L10 22l-2.5-6.5L1 13l6.5-2zM19 2v6m-3-3h6',
    attach: 'm20 11-9 9a5.6 5.6 0 0 1-8-8l10-10a4.2 4.2 0 0 1 6 6L9 18a2.1 2.1 0 0 1-3-3l9-9',
    select: 'M4 4h16v16H4zM8 12l3 3 5-6',
    check: 'm5 12 4.5 4.5L19 7',
    trash: 'M4 7h16M9 7V4h6v3m-8 0 1 13h8l1-13M10 11v6M14 11v6',
    folder: 'M3 7v11a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-7l-2-2H5a2 2 0 0 0-2 2Z',
  };
  function icon(element, key) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const path = document.createElementNS(svg.namespaceURI, 'path');
    for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
      'stroke-width': 1.7, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) svg.setAttribute(k, v);
    path.setAttribute('d', icons[key]);
    svg.append(path);
    element.prepend(svg);
    element.dataset.icon = key;
  }
  all('[data-icon]').forEach(el => icon(el, el.dataset.icon));

  let toastTimer;
  const viewer = $('#viewer');
  function toast(message) {
    const node = $('#toast');
    (viewer.open ? viewer : document.body).append(node);
    node.textContent = message;
    node.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { node.hidden = true; }, 2600);
  }
  function get(key) {
    try { return localStorage.getItem(key); } catch { return null; }
  }
  function save(key, value) {
    try { localStorage.setItem(key, value); } catch { toast(t('storageError')); }
  }
  const favoritesKey = 'safina:gallery:favorites:v1';
  let favorites = new Set();
  try {
    const ids = JSON.parse(get(favoritesKey));
    if (Array.isArray(ids)) favorites = new Set(ids.map(String));
  } catch { /* Corrupt preferences must not prevent opening the gallery. */ }
  const mediaPath = name => typeof name === 'string' && /^\/?media\/prompt\/(?:images|thumbs(?:\/sm)?)\/[\w-]+\.(?:png|jpe?g|webp)$/i.test(name) ? name : '';
  const string = value => typeof value === 'string' ? value.trim() : '';
  function shotOf(value) {
    return {
      file: mediaPath(value?.image || value?.file), thumb: mediaPath(value?.thumb),
      width: Number(value?.width) || 0, height: Number(value?.height) || 0,
    };
  }
  const library = new Map();
  const tags = new Set();
  for (const item of Array.isArray(window.GALLERY_WORKS) ? window.GALLERY_WORKS : []) {
    const id = String(item?.id);
    if (item?.slot || !/^\d+$/.test(id) || library.has(id)) continue;
    const shots = [];
    for (const s of [item, ...(Array.isArray(item.shots) ? item.shots : [])]) {
      const shot = shotOf(s);
      if (shot.file && !shots.some(alt => alt.file === shot.file)) shots.push(shot);
    }
    if (!shots.length) continue;
    const labels = [...new Set((Array.isArray(item.tags) ? item.tags : []).map(string).filter(Boolean))];
    labels.forEach(tag => tags.add(tag));
    const meta = Object.entries(item.params || {}).filter(([, v]) => ['number', 'string'].includes(typeof v));
    const model = string(item.params?.Model || item.params?.model);
    const negative = string(item.negative || item.params?.Negative || item.params?.negative);
    const work = { id, title: string(item.title), prompt: string(item.prompt), date: string(item.date),
      tags: labels, shots, ref: shotOf(item.ref), model, negative,
      meta: meta.filter(([key]) => !/^(negative|prompt)$/i.test(key)),
      mature: labels.some(tag => /^NSFW$/i.test(tag)), outtake: labels.includes('Feian') };
    work.search = [work.id, work.title, work.prompt, work.negative, work.date, ...labels, ...labels.map(tag => Object.hasOwn(tagNames, tag) ? tagNames[tag] : tag), work.model].join('\n').toLowerCase();
    library.set(id, work);
  }
  const works = Array.from(library.values()).reverse();
  const grid = $('#grid');
  const search = $('#search');
  const category = $('#category .picker-menu');
  const order = $('#order .picker-menu');
  let sortKey = 'newest';
  const more = $('#more');
  const age = $('#age');
  const selectBar = $('#select-bar');
  const selectButton = $('#select');
  const selectCount = $('#select-count');
  const selectAllButton = $('#select-all');
  const selectDeleteButton = $('#select-delete');
  const deleteDialog = $('#delete-dialog');
  const cardMenu = $('#card-menu');
  const toolbarSearch = $('#toolbar .search');
  const toolbarFilters = $('#toolbar .filters');
  let selectionMode = false;
  let selectedIds = new Set();
  let pendingDeleteIds = [];
  let menuWork = null;
  let deleting = false;
  $('#age-cancel').onclick = () => age.close('cancel');
  $('#age-confirm').onclick = () => age.close('ok');
  let adult = get('realmedia.adult') === '1';
  let favoriteOnly = false;
  let tag = '';
  let layout = get('pa:layout') === 'rows' ? 'rows' : 'masonry';
  let density = ['0', '1', '2'].includes(get('pa:density')) ? get('pa:density') : '1';
  let filtered = [];
  let current = null;
  let sequence = [];
  let index = 0;
  let shotIndex = 0;
  let reference = false;

  function collectTags() {
    tags.clear();
    for (const work of works) for (const value of work.tags) tags.add(value);
  }
  function refreshCategories() {
    if (tag && !tags.has(tag)) tag = '';
    category.replaceChildren(choice('', t('all')), ...Array.from(tags).sort().map(value => choice(value, tagName(value))));
    syncPicker(category, tag);
  }
  function deleteTitle(count) {
    if (!selectionMode && count === 1) return zh ? '删除这张图片？' : 'Delete this image?';
    return zh ? `删除选中的 ${count} 张图片？` : `Delete ${count} selected ${count === 1 ? 'image' : 'images'}?`;
  }
  function paintCard(item) {
    const work = library.get(item.dataset.id);
    if (!work) return;
    const on = selectionMode && selectedIds.has(work.id);
    item.classList.toggle('is-selected', on);
    const button = item.querySelector('.card__open');
    if (!button) return;
    if (selectionMode) {
      pressed(button, on);
      label(button, t(on ? 'deselect' : 'select') + ' · ' + titleOf(work));
    } else {
      button.removeAttribute('aria-pressed');
      label(button, titleOf(work));
    }
  }
  function paintCards() {
    for (const item of grid.children) paintCard(item);
  }
  function updateSelection() {
    const count = selectedIds.size;
    selectCount.textContent = zh ? `已选 ${count} 项` : `${count} selected`;
    const allSelected = filtered.length > 0 && filtered.every(work => selectedIds.has(work.id));
    selectAllButton.textContent = t(allSelected ? 'selectNone' : 'selectAll');
    selectAllButton.disabled = !filtered.length || deleting;
    selectDeleteButton.disabled = !count || deleting;
    selectDeleteButton.setAttribute('aria-label', zh ? `删除已选 ${count} 张` : `Delete ${count} selected`);
    $('#select-cancel').disabled = deleting;
    $('#delete-confirm').disabled = deleting;
    $('#delete-cancel').disabled = deleting;
    if (deleteDialog.open) $('#delete-title').textContent = deleteTitle(pendingDeleteIds.length || count);
  }
  function setSelectionMode(on) {
    if (selectionMode === on) return;
    selectionMode = on;
    selectedIds.clear();
    toolbarSearch.hidden = on;
    toolbarFilters.hidden = on;
    selectBar.hidden = !on;
    grid.classList.toggle('is-selecting', on);
    if (on) pressed(selectButton, true);
    else selectButton.removeAttribute('aria-pressed');
    updateGrid(false);
    if (on) updateSelection();
  }
  function toggleSelected(work) {
    if (deleting) return;
    if (selectedIds.has(work.id)) selectedIds.delete(work.id);
    else selectedIds.add(work.id);
    const item = grid.querySelector('.card[data-id="' + work.id + '"]');
    if (item) paintCard(item);
    updateSelection();
  }
  function closeCardMenu() {
    if (!cardMenu || cardMenu.hidden) return;
    cardMenu.hidden = true;
    menuWork = null;
  }
  function openCardMenu(work, x, y) {
    if (!cardMenu || deleting || selectionMode) return;
    menuWork = work;
    cardMenu.hidden = false;
    const rect = cardMenu.getBoundingClientRect();
    const pad = 8;
    const left = clamp(x, pad, Math.max(pad, window.innerWidth - rect.width - pad));
    const top = clamp(y, pad, Math.max(pad, window.innerHeight - rect.height - pad));
    cardMenu.style.left = left + 'px';
    cardMenu.style.top = top + 'px';
  }
  function openDeleteDialog(ids = [...selectedIds]) {
    if (!ids.length || deleting) return;
    pendingDeleteIds = [...ids];
    $('#delete-title').textContent = deleteTitle(pendingDeleteIds.length);
    $('#delete-confirm').disabled = false;
    $('#delete-cancel').disabled = false;
    deleteDialog.showModal();
  }
  async function deleteSelected() {
    if (deleting || !pendingDeleteIds.length) return;
    const ids = [...pendingDeleteIds];
    const fromSelection = selectionMode;
    deleting = true;
    updateSelection();
    try {
      const response = await fetch('/api/gallery/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.error?.message || '');
      const removedKeys = Array.isArray(data?.removedSourceKeys) ? data.removedSourceKeys : [];
      if ('indexedDB' in window && (removedKeys.length || ids.length)) {
        try {
          const req = indexedDB.open('realmedia-generate', 1);
          req.onsuccess = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains('history')) { db.close(); return; }
            const txDb = db.transaction('history', 'readwrite');
            const store = txDb.objectStore('history');
            const keySet = new Set(removedKeys);
            const idSet = new Set(ids.map(String));
            const allReq = store.getAll();
            allReq.onsuccess = () => {
              for (const row of allReq.result || []) {
                const rowKey = row && row.jobId != null && row.index != null ? `${row.jobId}:${row.index}` : String(row && row.id);
                if (keySet.has(String(row && row.id)) || keySet.has(rowKey) || (row && row.workId != null && idSet.has(String(row.workId)))) {
                  store.delete(row.id);
                }
              }
            };
            txDb.oncomplete = () => db.close();
            txDb.onabort = () => db.close();
          };
        } catch (_) { /* ignore */ }
      }
      if (typeof BroadcastChannel !== 'undefined') {
        try {
          const ch = new BroadcastChannel('realmedia-sync');
          ch.postMessage({ type: 'gallery-deleted', keys: removedKeys, workIds: ids });
          ch.close();
        } catch (_) { /* ignore */ }
      }
      for (const id of ids) {
        library.delete(id);
        const position = works.findIndex(work => work.id === id);
        if (position >= 0) works.splice(position, 1);
        favorites.delete(id);
        selectedIds.delete(id);
      }
      save(favoritesKey, JSON.stringify([...favorites]));
      collectTags();
      refreshCategories();
      deleting = false;
      pendingDeleteIds = [];
      deleteDialog.close('ok');
      if (fromSelection) setSelectionMode(false);
      else updateGrid(false);
      updateSelection();
      toast(zh ? `已删除 ${ids.length} 张图片` : `Deleted ${ids.length} ${ids.length === 1 ? 'image' : 'images'}`);
      post({ type: 'studio:gallery', count: works.length, ids });
    } catch {
      deleting = false;
      pendingDeleteIds = [];
      if (deleteDialog.open) deleteDialog.close('cancel');
      updateSelection();
      toast(t('deleteFailed'));
    }
  }

  function requireAge(accept, decline) {
    if (adult) return accept();
    if (age.open) return;
    age.returnValue = 'cancel';
    age.onclose = () => {
      if (age.returnValue !== 'ok') return decline?.();
      adult = true;
      save('realmedia.adult', '1');
      accept();
    };
    age.showModal();
  }
  function matchesTag(work) {
    if (work.mature && !adult) return false;
    if (work.mature && !/^NSFW$/i.test(tag) && !(work.outtake && tag === 'Feian')) return false;
    if (work.outtake && tag !== 'Feian') return false;
    return !tag || work.tags.includes(tag);
  }
  function setTag(value) {
    const apply = () => {
      tag = value;
      syncPicker(category, tag);
      updateGrid();
    };
    if (works.some(w => w.mature && w.tags.includes(value)) && (value === 'Feian' || /^NSFW$/i.test(value))) {
      requireAge(apply);
    } else apply();
  }
  function markFavorite(button, work) {
    const on = favorites.has(work.id);
    pressed(button, on);
    label(button, t(on ? 'remove' : 'add') + ' · ' + titleOf(work));
  }
  function toggleFavorite(work) {
    if (favorites.has(work.id)) favorites.delete(work.id);
    else favorites.add(work.id);
    save(favoritesKey, JSON.stringify([...favorites]));
    if (current) markFavorite($('#v-favorite'), current);
    const button = grid.querySelector('[data-id="' + work.id + '"] .card__favorite');
    if (button) markFavorite(button, work);
    if (favoriteOnly && !current) updateGrid(false);
  }
  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const before = document.activeElement;
      const field = create('textarea');
      field.value = text;
      field.style.position = 'fixed';
      field.style.opacity = '0';
      (viewer.open ? viewer : document.body).append(field);
      field.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch { /* unavailable */ }
      field.remove();
      before?.focus({ preventScroll: true });
      if (!ok) return toast(t('copyFailed'));
    }
    toast(t('copied'));
  }
  function thumbnail(shot) {
    const img = new Image();
    img.loading = 'lazy';
    img.decoding = 'async';
    img.draggable = false;
    img.alt = '';
    img.onerror = () => {
      if (img.getAttribute('src') !== shot.file) img.src = shot.file;
      else img.replaceWith(document.createTextNode(t('missing')));
    };
    img.src = shot.thumb || shot.file;
    return img;
  }
  function card(work) {
    const item = create('article', 'card');
    item.dataset.id = work.id;
    const button = create('button', 'card__open');
    const name = titleOf(work);
    label(button, name);
    button.append(thumbnail(work.shots[0]));
    const mark = create('span', 'card__check');
    mark.setAttribute('aria-hidden', 'true');
    icon(mark, 'check');
    button.append(mark);
    button.onclick = () => selectionMode ? toggleSelected(work) : openViewer(work);
    if (work.shots.length > 1) {
      const count = create('span', 'card-stack', String(work.shots.length));
      icon(count, 'copy');
      button.append(count);
    }
    const caption = create('div', 'card-label');
    const title = create('span', '', name);
    title.title = name;
    caption.append(title);
    if (work.prompt) {
      const button = create('button', 'card__copy');
      icon(button, 'copy');
      label(button, t('copy') + ' · ' + name);
      button.onclick = () => copy(work.prompt);
      caption.append(button);
    }
    const like = create('button', 'card__favorite');
    icon(like, 'heart');
    markFavorite(like, work);
    like.onclick = () => toggleFavorite(work);
    caption.append(like);
    item.append(button, caption);
    item.oncontextmenu = event => {
      if (selectionMode || deleting) return;
      event.preventDefault();
      openCardMenu(work, event.clientX, event.clientY);
    };
    if (selectionMode) paintCard(item);
    return item;
  }

  // Fill shortest columns in source order. Batch DOM creation and lazy-load thumbnails.
  let gridWidth = 0;
  function positionCards() {
    const width = grid.clientWidth;
    if (!width) { gridWidth = 0; return; }
    gridWidth = width;
    const gap = width < 620 ? 12 : 18;
    const columns = Math.max(1, Math.round((width + gap) / [174, 244, 328][density]));
    const size = (width - (columns - 1) * gap) / columns;
    const heights = Array(columns).fill(0);
    for (const item of grid.children) {
      const shot = library.get(item.dataset.id).shots[0];
      const ratio = layout === 'rows' || !shot.width || !shot.height ? 1 : clamp(shot.height / shot.width, .55, 1.9);
      const height = Math.round(size * ratio);
      const column = heights.indexOf(Math.min(...heights));
      item.style.width = size + 'px';
      item.style.left = (size + gap) * column + 'px';
      item.style.top = heights[column] + 'px';
      item.firstElementChild.style.height = height + 'px';
      heights[column] += height + 38 + gap;
    }
    grid.style.height = Math.max(...heights) + 'px';
  }
  function appendCards(batch = 72) {
    const start = grid.childElementCount;
    const page = filtered.slice(start, start + batch);
    grid.append(...page.map(card));
    more.hidden = grid.childElementCount >= filtered.length;
    positionCards();
  }
  // Changing the masonry height triggers a second ResizeObserver delivery. Only
  // a new width needs reflow, and all writes belong to the next animation frame.
  new ResizeObserver(() => {
    if (grid.clientWidth && grid.clientWidth !== gridWidth) requestAnimationFrame(positionCards);
  }).observe(grid);
  new IntersectionObserver(entries => {
    if (!more.hidden && entries.some(entry => entry.isIntersecting)) appendCards();
  }, { rootMargin: '700px' }).observe(more);
  more.onclick = () => appendCards();
  function updateGrid(reset = true) {
    const query = search.value.trim().toLowerCase();
    const terms = query.split(/\s+/).filter(Boolean);
    filtered = works.filter(work => matchesTag(work) && (!favoriteOnly || favorites.has(work.id)) &&
      terms.every(term => work.search.includes(term) || titleOf(work).toLowerCase().includes(term)));
    if (sortKey === 'oldest') filtered.reverse();
    if (sortKey === 'byName') {
      const collator = new Intl.Collator(zh ? 'zh' : 'en', { numeric: true });
      filtered.sort((a, b) => collator.compare(titleOf(a), titleOf(b)));
    }
    $('#clear').hidden = !search.value;
    $('#results').hidden = selectionMode || (!query && !tag && !favoriteOnly);
    selectButton.disabled = !filtered.length || selectionMode;
    $('#result-count').textContent = zh ? filtered.length + ' 项' : filtered.length + (filtered.length === 1 ? ' item' : ' items');
    pressed($('#favorites'), favoriteOnly);
    const failed = !Array.isArray(window.GALLERY_WORKS);
    const noLikes = favoriteOnly && !favorites.size;
    $('#empty').hidden = !!filtered.length || (!works.length && !failed);
    $('#empty h2').textContent = t(failed ? 'loadFailed' : noLikes ? 'noFavorites' : 'none');
    $('#empty p').textContent = t(failed ? 'retry' : noLikes ? 'likeHint' : 'hint');
    const limit = reset ? 0 : grid.childElementCount;
    grid.replaceChildren();
    appendCards(Math.max(72, limit));
    if (reset) window.scrollTo(0, 0);
  }
  search.oninput = () => updateGrid();
  $('#clear').onclick = () => { search.value = ''; updateGrid(); search.focus(); };
  $('#favorites').onclick = () => { favoriteOnly = !favoriteOnly; updateGrid(); };
  selectButton.onclick = () => setSelectionMode(true);
  $('#select-cancel').onclick = () => { if (!deleting) setSelectionMode(false); };
  selectAllButton.onclick = () => {
    if (deleting) return;
    const allSelected = filtered.length > 0 && filtered.every(work => selectedIds.has(work.id));
    for (const work of filtered) {
      if (allSelected) selectedIds.delete(work.id);
      else selectedIds.add(work.id);
    }
    paintCards();
    updateSelection();
  };
  selectDeleteButton.onclick = () => openDeleteDialog();
  $('#delete-cancel').onclick = () => { if (!deleting) { pendingDeleteIds = []; deleteDialog.close('cancel'); } };
  $('#delete-confirm').onclick = () => void deleteSelected();
  deleteDialog.addEventListener('cancel', event => {
    if (deleting) event.preventDefault();
    else { pendingDeleteIds = []; deleteDialog.close('cancel'); }
  });
  if (cardMenu) {
    cardMenu.onclick = event => {
      const actionBtn = event.target.closest('button[data-action]');
      if (!actionBtn || !menuWork) return;
      const target = menuWork;
      const action = actionBtn.dataset.action;
      closeCardMenu();
      if (action === 'reveal') {
        const file = target.shots[0]?.file;
        if (file) post({ type: 'studio:reveal', file });
        else toast(t('revealFailed'));
      } else if (action === 'delete') {
        openDeleteDialog([target.id]);
      }
    };
  }
  document.addEventListener('pointerdown', event => { if (!event.target.closest('#card-menu')) closeCardMenu(); });
  window.addEventListener('scroll', closeCardMenu, true);
  window.addEventListener('resize', closeCardMenu);
  window.addEventListener('blur', closeCardMenu);
  function choice(value, text) {
    const button = create('button', '', text);
    button.type = 'button';
    button.value = value;
    button.tabIndex = -1;
    button.setAttribute('role', 'option');
    return button;
  }
  function syncPicker(list, value) {
    const summary = list.previousElementSibling;
    for (const button of list.children) {
      const selected = button.value === value;
      button.setAttribute('aria-selected', String(selected));
      if (selected) {
        summary.querySelector('span').textContent = button.textContent;
        label(summary, t(list.dataset.label) + ' · ' + button.textContent);
      }
    }
  }
  category.onclick = event => {
    const option = event.target.closest('[role=option]');
    if (option) setTag(option.value);
  };
  order.onclick = event => {
    const option = event.target.closest('[role=option]');
    if (!option) return;
    sortKey = option.value;
    syncPicker(order, sortKey);
    updateGrid();
  };
  $('#reset').onclick = () => {
    search.value = '';
    favoriteOnly = false;
    setTag('');
  };
  const display = $('#display');
  const layouts = $('#layouts');
  function menu(open) {
    layouts.hidden = !open;
    display.setAttribute('aria-expanded', String(open));
  }
  display.onclick = () => menu(layouts.hidden);
  document.addEventListener('pointerdown', event => { if (!event.target.closest('.display')) menu(false); });
  document.addEventListener('focusin', event => { if (!event.target.closest('.display')) menu(false); });
  function refreshOptions() {
    grid.dataset.layout = layout;
    grid.dataset.density = density;
    all('#layouts [data-layout]').forEach(el => pressed(el, el.dataset.layout === layout));
    all('#layouts [data-density]').forEach(el => pressed(el, el.dataset.density === density));
    positionCards();
  }
  layouts.onclick = event => {
    const el = event.target.closest('button');
    if (!el) return;
    if (el.dataset.layout) save('pa:layout', layout = el.dataset.layout);
    if (el.dataset.density) save('pa:density', density = el.dataset.density);
    refreshOptions();
  };

  // The displayed scale is relative to fit, so 100% always restores the initial view.
  const stage = $('#stage');
  let image = $('#v-img');
  let scale = 1, panX = 0, panY = 0, drag = null;
  const activeShot = () => reference ? current.ref : current.shots[shotIndex];
  function paint() {
    if (!current || !image.naturalWidth || !stage.clientWidth) return;
    const width = stage.clientWidth, height = stage.clientHeight;
    const fit = Math.min(width / image.naturalWidth, height / image.naturalHeight);
    const w = image.naturalWidth * fit, h = image.naturalHeight * fit;
    const x = Math.max(0, (w * scale - width) / 2), y = Math.max(0, (h * scale - height) / 2);
    panX = clamp(panX, -x, x);
    panY = clamp(panY, -y, y);
    image.style.width = w + 'px';
    image.style.height = h + 'px';
    image.style.transform = 'translate(-50%, -50%) translate(' + panX + 'px,' + panY + 'px) scale(' + scale + ')';
    stage.classList.toggle('zoom', scale > 1);
    $('#v-zoom-out').disabled = scale <= 1;
    $('#v-zoom-in').disabled = scale >= 8;
    $('#v-reset').textContent = Math.round(scale * 100) + '%';
  }
  function zoom(next, event) {
    const bounds = stage.getBoundingClientRect();
    const x = event ? event.clientX - bounds.left - bounds.width / 2 : 0;
    const y = event ? event.clientY - bounds.top - bounds.height / 2 : 0;
    const target = clamp(next, 1, 8);
    panX = x + (panX - x) * target / scale;
    panY = y + (panY - y) * target / scale;
    scale = target;
    paint();
  }
  new ResizeObserver(() => requestAnimationFrame(paint)).observe(stage);
  $('#v-zoom-in').onclick = () => zoom(scale * 1.25);
  $('#v-zoom-out').onclick = () => zoom(scale / 1.25);
  $('#v-reset').onclick = () => zoom(1);
  stage.addEventListener('wheel', event => {
    if (!current || !event.deltaY) return;
    event.preventDefault();
    zoom(scale * Math.exp(-clamp(event.deltaY * .002, -.35, .35)), event);
  }, { passive: false });
  stage.onpointerdown = event => {
    if (event.button || !event.isPrimary || event.target !== image) return;
    stage.setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, panX, panY };
  };
  stage.onpointermove = event => {
    if (!drag || drag.id !== event.pointerId || scale <= 1) return;
    panX = drag.panX + event.clientX - drag.x;
    panY = drag.panY + event.clientY - drag.y;
    paint();
  };
  stage.onlostpointercapture = () => { drag = null; };
  const viewerEl = $('#viewer');
  let suppressFullscreenExit = false;
  const setViewerFullscreen = on => {
    if (!viewerEl) return;
    viewerEl.classList.toggle('is-fullscreen', Boolean(on));
    scale = 1;
    panX = 0;
    panY = 0;
    requestAnimationFrame(paint);
  };
  if (viewerEl) {
    viewerEl.addEventListener('click', event => {
      if (suppressFullscreenExit) {
        suppressFullscreenExit = false;
        return;
      }
      if (!viewerEl.classList.contains('is-fullscreen')) return;
      if (event.target instanceof Element && !event.target.closest('img, button')) {
        setViewerFullscreen(false);
      }
    });
  }
  stage.onpointerup = event => {
    if (!drag || drag.id !== event.pointerId) return;
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    drag = null;
    if (Math.hypot(dx, dy) < 5) {
      if (viewerEl && !viewerEl.classList.contains('is-fullscreen')) {
        suppressFullscreenExit = true;
        setViewerFullscreen(true);
        setTimeout(() => { suppressFullscreenExit = false; }, 0);
      } else {
        zoom(scale > 1 ? 1 : 2, event);
      }
    }
    else if (scale === 1 && Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy)) step(dx < 0 ? 1 : -1);
  };

  function summary() {
    const shot = activeShot();
    const size = shot.width && shot.height ? shot.width + ' × ' + shot.height : '';
    const position = current.shots.length > 1 ? (shotIndex + 1) + ' / ' + current.shots.length : '';
    $('#v-summary').textContent = [reference ? t('source') : position, size, current.date].filter(Boolean).join(' · ');
  }
  function renderShot() {
    const shot = activeShot();
    const failure = $('#v-failure');
    const list = $('#v-shot-list');
    const multi = current.shots.length > 1;
    summary();
    $('#v-shots').hidden = !multi;
    $('#v-shot-prev').disabled = shotIndex === 0 && !reference;
    $('#v-shot-next').disabled = shotIndex === current.shots.length - 1 && !reference;
    pressed($('#v-source'), reference);
    if (multi) {
      Array.from(list.children).forEach((el, i) => pressed(el, i === shotIndex && !reference));
      const selected = list.children[shotIndex];
      list.scrollLeft = selected.offsetLeft - list.offsetLeft - (list.clientWidth - selected.offsetWidth) / 2;
    }
    failure.hidden = true;
    $('#v-tools').hidden = false;
    panX = panY = 0;
    scale = 1;
    drag = null;
    const img = new Image();
    img.id = 'v-img';
    img.alt = reference ? t('source') : titleOf(current);
    img.draggable = false;
    img.hidden = true;
    img.onload = () => {
      if (image !== img || !current) return;
      if (img.getAttribute('src') === shot.file) {
        shot.width = img.naturalWidth;
        shot.height = img.naturalHeight;
        summary();
      }
      img.hidden = false;
      paint();
    };
    img.onerror = () => {
      if (image !== img || !current) return;
      const fallback = shot.thumb && shot.thumb !== shot.file && img.getAttribute('src') === shot.file;
      failure.hidden = false;
      failure.textContent = t(fallback ? 'thumbOnly' : 'missing');
      $('#v-tools').hidden = !fallback;
      if (fallback) img.src = shot.thumb;
    };
    image.replaceWith(img);
    image = img;
    img.src = shot.file;
  }
  function renderInfo() {
    $('#v-title').textContent = titleOf(current);
    const counterText = (index + 1) + ' / ' + sequence.length;
    $('#v-counter').textContent = counterText;
    if ($('#v-fs-counter')) $('#v-fs-counter').textContent = counterText;
    const single = sequence.length < 2;
    $('#v-prev').disabled = $('#v-next').disabled = single;
    if ($('#v-fs-prev')) $('#v-fs-prev').disabled = single;
    if ($('#v-fs-next')) $('#v-fs-next').disabled = single;
    markFavorite($('#v-favorite'), current);
    $('#v-tags').replaceChildren(...current.tags.map(value => {
      const button = create('button', '', tagName(value));
      button.onclick = () => {
        closeViewer();
        search.value = '';
        favoriteOnly = false;
        setTag(value);
      };
      return button;
    }));
    $('#v-tags').hidden = !current.tags.length;
    $('#v-prompt').textContent = current.prompt;
    $('#v-positive').hidden = $('#v-gen').hidden = !current.prompt;
    $('#v-negative').textContent = current.negative;
    $('#v-negative-block').hidden = !current.negative;
    const metaMap = new Map(current.meta.map(([k, v]) => [String(k).toLowerCase(), [k, v]]));
    const pickMeta = (keys) => {
      for (const k of keys) {
        const hit = metaMap.get(k);
        if (hit && String(hit[1] || '').trim()) {
          metaMap.delete(k);
          return String(hit[1]);
        }
      }
      return '';
    };
    const shot = activeShot();
    const sizeVal = pickMeta(['size', '尺寸', 'resolution', '分辨率'])
      || (shot.width && shot.height ? `${shot.width} × ${shot.height}` : '—');
    const modelVal = pickMeta(['model', '模型']) || '—';
    const createdVal = pickMeta(['created', '生成时间', 'date', '时间']) || current.date || '—';
    const elapsedVal = pickMeta(['elapsed', 'time', '用时', 'duration']) || '—';
    const costVal = pickMeta(['cost', '费用', 'price']) || '—';
    const orderedMeta = [
      [zh ? '模型' : 'Model', modelVal],
      [zh ? '尺寸' : 'Size', sizeVal],
      [zh ? '生成时间' : 'Created', createdVal],
      [zh ? '用时' : 'Time', elapsedVal],
      [zh ? '费用' : 'Cost', costVal],
      ...Array.from(metaMap.values()).map(([key, value]) => [
        zh && Object.hasOwn(metaNames, key) ? metaNames[key] : key,
        String(value),
      ]),
    ];
    $('#v-meta').hidden = false;
    $('#v-meta').replaceChildren(...orderedMeta.flatMap(([key, value]) => [
      create('dt', '', key),
      create('dd', '', value),
    ]));
    $('#v-source').hidden = !current.ref.file;
    if (current.ref.file) $('#v-source img').src = current.ref.thumb || current.ref.file;
    $('#v-shot-list').replaceChildren(...(current.shots.length < 2 ? [] : current.shots.map((shot, i) => {
      const button = create('button', 'shot');
      button.dataset.shot = String(i);
      label(button, zh ? '组内第 ' + (i + 1) + ' 张' : 'Image ' + (i + 1) + ' in set');
      button.append(thumbnail(shot));
      button.onclick = () => chooseShot(i);
      return button;
    })));
    summary();
  }
  function chooseShot(i) {
    reference = false;
    shotIndex = clamp(i, 0, current.shots.length - 1);
    renderShot();
  }
  function navigate(work) {
    current = work;
    index = sequence.indexOf(work);
    shotIndex = 0;
    reference = false;
    renderInfo();
    if (!viewer.open) {
      viewer.setAttribute('aria-hidden', 'false');
      viewer.showModal();
    }
    viewer.scrollTop = $('#v-info').scrollTop = 0;
    renderShot();
    history.replaceState(null, '', '#' + work.id);
  }
  function openViewer(work) {
    sequence = filtered.includes(work) ? filtered.slice() : [work];
    navigate(work);
  }
  function step(delta) {
    if (sequence.length > 1) navigate(sequence[(index + delta + sequence.length) % sequence.length]);
  }
  function closeViewer() {
    if (!current) return;
    const previous = current;
    current = null;
    image.onload = image.onerror = null;
    image.removeAttribute('src');
    viewer.close();
    viewer.setAttribute('aria-hidden', 'true');
    history.replaceState(null, '', '#prompt');
    if (favoriteOnly) updateGrid(false);
    const target = grid.querySelector('[data-id="' + previous.id + '"] .card__open');
    if (target) {
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: 'nearest' });
    } else $('#favorites').focus({ preventScroll: true });
  }
  function followLocation() {
    const id = location.hash.slice(1);
    if (!id || id === 'prompt') return closeViewer();
    const work = library.get(id);
    const cancel = () => history.replaceState(null, '', '#prompt');
    if (!work) {
      cancel();
      toast(t('unknown'));
      return;
    }
    const reveal = () => {
      if (!filtered.includes(work)) {
        search.value = '';
        favoriteOnly = false;
        tag = work.outtake ? 'Feian' : work.mature ? work.tags.find(name => /^NSFW$/i.test(name)) : '';
        syncPicker(category, tag);
        updateGrid();
      }
      openViewer(work);
    };
    if (work.mature) requireAge(reveal, cancel);
    else reveal();
  }
  addEventListener('hashchange', followLocation);
  viewer.oncancel = event => { event.preventDefault(); closeViewer(); };
  $('#v-close').onclick = closeViewer;
  $('#v-prev').onclick = () => step(-1);
  $('#v-next').onclick = () => step(1);
  if ($('#v-fs-prev')) $('#v-fs-prev').onclick = () => step(-1);
  if ($('#v-fs-next')) $('#v-fs-next').onclick = () => step(1);
  if ($('#v-fs-exit')) $('#v-fs-exit').onclick = () => setViewerFullscreen(false);
  $('#v-shot-prev').onclick = () => chooseShot(shotIndex - 1);
  $('#v-shot-next').onclick = () => chooseShot(shotIndex + 1);
  $('#v-source').onclick = () => { reference = !reference; renderShot(); };
  $('#v-details').onclick = () => {
    const panel = $('#v-panel');
    panel.hidden = !panel.hidden;
    pressed($('#v-details'), !panel.hidden);
  };
  $('#v-favorite').onclick = () => toggleFavorite(current);
  $('#v-copy').onclick = () => copy(current.prompt);
  if ($('#v-copy-btn')) $('#v-copy-btn').onclick = () => copy(current.prompt);
  if ($('#v-fill-btn')) $('#v-fill-btn').onclick = () => $('#v-gen')?.click();
  $('#v-negative-copy').onclick = () => copy(current.negative);
  $('#v-gen').onclick = () => {
    const { width, height } = current.shots[shotIndex];
    const ratios = ['9:16', '2:3', '3:4', '1:1', '4:3', '3:2', '16:9'];
    const distance = value => {
      const [w, h] = value.split(':');
      return Math.abs(h / w - (width && height ? height / width : 1));
    };
    const aspect = ratios.sort((a, b) => distance(a) - distance(b))[0];
    post({ type: 'studio:prefill', detail: {
      prompt: current.prompt, negative: current.negative, model: current.model, aspect, width, height,
    } });
  };
  async function useImage(button, action) {
    const shot = activeShot();
    const work = current;
    button.disabled = true;
    try {
      const response = await fetch(shot.file);
      if (!response.ok) throw Error();
      const blob = await response.blob();
      if (!blob.size || !/^image\/(png|jpeg|webp)$/.test(blob.type)) throw Error();
      if (!current || activeShot() !== shot) return;
      if (action === 'download') {
        const link = create('a');
        link.download = 'Safina-' + work.id + (reference ? '-ref' : '-' + (shotIndex + 1)) + '.' + shot.file.split('.').pop();
        link.href = URL.createObjectURL(blob);
        viewer.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(link.href), 60000);
      } else if (blob.size > 15 * 1024 * 1024) toast(t('tooLarge'));
      else post({ type: 'studio:' + action, blob });
    } catch { toast(t('badImage')); }
    finally { button.disabled = false; }
  }
  for (const action of ['attach', 'download']) {
    $('#v-' + action).onclick = event => useImage(event.currentTarget, action);
  }
  addEventListener('keydown', event => {
    if (event.defaultPrevented || event.isComposing || age.open || deleteDialog.open) return;
    if (!current) {
      if (event.key === 'Escape' && cardMenu && !cardMenu.hidden) { closeCardMenu(); return; }
      if (event.key === 'Escape' && selectionMode) { setSelectionMode(false); selectButton.focus(); return; }
      if (event.key === 'Escape' && !layouts.hidden) { menu(false); display.focus(); }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        search.focus();
        search.select();
      }
      return;
    }
    if (event.altKey || event.metaKey || event.ctrlKey) return;
    switch (event.key) {
      case 'Escape':
        if (viewerEl && viewerEl.classList.contains('is-fullscreen')) setViewerFullscreen(false);
        else closeViewer();
        break;
      case 'ArrowLeft': step(-1); break;
      case 'ArrowRight': step(1); break;
      case 'ArrowUp':
      case 'ArrowDown':
        if (current.shots.length < 2) return;
        chooseShot(shotIndex + (event.key === 'ArrowDown' ? 1 : -1));
        break;
      case '+': case '=': zoom(scale * 1.25); break;
      case '-': zoom(scale / 1.25); break;
      case '0': zoom(1); break;
      default: return;
    }
    event.preventDefault();
  });
  function localize() {
    root.lang = zh ? 'zh-CN' : 'en';
    document.title = t('gallery');
    all('[data-text]').forEach(el => { el.textContent = t(el.dataset.text); });
    all('[data-label]').forEach(el => label(el, t(el.dataset.label)));
    search.placeholder = t('search');
    search.setAttribute('aria-label', t('search'));
    collectTags();
    refreshCategories();
    order.replaceChildren(...['newest', 'oldest', 'byName'].map(value => choice(value, t(value))));
    syncPicker(order, sortKey);
    updateGrid(false);
    if (selectionMode) updateSelection();
    if (current) {
      renderInfo();
      Array.from($('#v-shot-list').children).forEach((el, i) => pressed(el, i === shotIndex && !reference));
    }
  }
  addEventListener('message', event => {
    if (event.source !== parent) return;
    if (event.data?.type === 'studio:reveal-result') {
      if (event.data.ok !== true) toast(t('revealFailed'));
      return;
    }
    if (event.data?.type !== 'studio:lang') return;
    const { lang, theme, palette } = event.data;
    const colors = { paper: 'bg-main', surface: 'bg-elev-2', ink: 'text-1', muted: 'text-3', action: 'cta-bg', inverse: 'cta-ink' };
    for (const [token, key] of Object.entries(colors)) {
      const value = palette?.['--' + key];
      if (/^#[a-f0-9]{6}$/i.test(value)) root.style.setProperty('--' + token, value);
    }
    if (theme === 'dark' || theme === 'light') root.dataset.theme = theme;
    if ((lang === 'zh' || lang === 'en') && zh !== (lang === 'zh')) {
      zh = lang === 'zh';
      localize();
    }
  });
  root.dataset.theme = params.get('theme') === 'dark' ? 'dark' : 'light';
  root.dataset.activeView = 'prompt';
  localize();
  refreshOptions();
  followLocation();
  if (Array.isArray(window.GALLERY_WORKS)) post({ type: 'studio:ready', count: library.size });
})();
