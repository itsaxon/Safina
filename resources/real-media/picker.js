// Shared by the two isolated Safina image views. Keep the options in their
// original details element so focus and translated labels stay together.
(() => {
  'use strict';
  const menus = [...document.querySelectorAll('details > .picker-menu')];
  const options = menu => [...menu.querySelectorAll('[role=option]:not([hidden]):not(:disabled)')];
  function place(menu) {
    const details = menu.parentElement;
    if (!details.open) return;
    const anchor = menu.previousElementSibling.getBoundingClientRect();
    if (!anchor.width || anchor.bottom <= 0 || anchor.top >= innerHeight) {
      details.open = false;
      return;
    }
    const below = innerHeight - anchor.bottom - 14;
    const above = anchor.top - 14;
    const end = !!details.closest('#gen-composer');
    const maxHeight = menu.id === 'gen-model-menu' ? 400 : 320;
    const up = below < Math.min(menu.scrollHeight + 2, maxHeight) && above > below;
    menu.style.maxHeight = Math.min(maxHeight, Math.max(48, up ? above : below)) + 'px';
    const left = end ? anchor.right - menu.offsetWidth : anchor.left;
    menu.style.left = Math.max(8, Math.min(left, innerWidth - menu.offsetWidth - 8)) + 'px';
    menu.style.top = Math.max(8, up ? anchor.top - menu.offsetHeight - 6 : anchor.bottom + 6) + 'px';
  }
  function focusChoice(menu, item) {
    if (!item) return;
    item.focus({ preventScroll: true });
    const itemBox = item.getBoundingClientRect();
    const menuBox = menu.getBoundingClientRect();
    if (itemBox.top < menuBox.top + 6) menu.scrollTop += itemBox.top - menuBox.top - 6;
    if (itemBox.bottom > menuBox.bottom - 6) menu.scrollTop += itemBox.bottom - menuBox.bottom + 6;
  }
  function dismissOutside(event) {
    for (const menu of menus) {
      const details = menu.parentElement;
      if (details.open && !details.contains(event.target)) details.open = false;
    }
  }
  document.addEventListener('pointerdown', dismissOutside, true);
  document.addEventListener('focusin', dismissOutside);
  document.addEventListener('scroll', event => {
    if (!menus.includes(event.target)) menus.forEach(place);
  }, { capture: true, passive: true });
  addEventListener('resize', () => menus.forEach(place));
  // These frames have their own keyboard focus. Forward only the host navigation actions.
  addEventListener('keydown', event => {
    if (event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey || !(event.ctrlKey || event.metaKey)) return;
    const key = event.key.toLowerCase();
    if (key !== ',' && key !== 'k') return;
    event.preventDefault();
    parent.postMessage({ type: 'studio:shortcut', action: key === ',' ? 'settings' : 'search' }, '*');
  });
  addEventListener('message', event => {
    if (event.source !== parent || event.data?.type !== 'studio:lang') return;
    const family = event.data.fontFamily;
    if (typeof family === 'string') document.documentElement.style.fontFamily = family;
    for (const key of ['--bg-elev', '--run']) {
      const value = event.data.palette?.[key];
      if (/^#[a-f0-9]{6}$/i.test(value)) document.documentElement.style.setProperty(key, value);
    }
  });
  for (const menu of menus) {
    const details = menu.parentElement;
    const trigger = menu.previousElementSibling;
    const list = menu.getAttribute('role') === 'listbox';
    menu.id ||= details.id + '-menu';
    trigger.setAttribute('aria-controls', menu.id);
    trigger.setAttribute('aria-expanded', 'false');
    if (list) trigger.setAttribute('aria-haspopup', 'listbox');
    let query = '';
    let lastKey = 0;
    details.addEventListener('toggle', () => {
      trigger.setAttribute('aria-expanded', String(details.open));
      query = '';
      if (!details.open) return;
      menu.scrollTop = 0;
      place(menu);
      if (list && details.open) {
        const items = options(menu);
        focusChoice(menu, items.find(item => item.getAttribute('aria-selected') === 'true') || items[0]);
      }
    });
    if (!list) continue;
    const close = () => {
      details.open = false;
      trigger.focus({ preventScroll: true });
    };
    menu.addEventListener('click', event => {
      if (details.open && event.target.closest('[role=option]')) close();
    });
    details.addEventListener('keydown', event => {
      if (event.isComposing || event.metaKey || event.ctrlKey || event.altKey) return;
      const key = event.key;
      if (!details.open) {
        if (key === 'ArrowDown' || key === 'ArrowUp') {
          event.preventDefault();
          details.open = true;
        }
        return;
      }
      if (key === 'Tab') { close(); return; }
      const items = options(menu);
      const index = items.indexOf(document.activeElement);
      let next;
      if (key === 'Escape') close();
      else if (key === 'Home') next = items[0];
      else if (key === 'End') next = items.at(-1);
      else if (key === 'ArrowDown') next = items[index + 1] || items[0];
      else if (key === 'ArrowUp') next = items[index - 1] || items.at(-1);
      else if (key === 'Enter' || key === ' ') {
        if (index < 0) return;
        items[index].click();
      } else if (key.length === 1) {
        const now = performance.now();
        query = (now - lastKey > 650 ? '' : query) + key.toLocaleLowerCase();
        lastKey = now;
        next = items.find(item => item.textContent.trim().toLocaleLowerCase().startsWith(query));
      } else return;
      event.stopPropagation();
      event.preventDefault();
      focusChoice(menu, next);
    });
  }
})();
