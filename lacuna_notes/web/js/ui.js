/* UI-Helfer: DOM, Modals, Kontextmenü, Toasts. */
window.NW = window.NW || {};
(function (NW) {
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

  // h('div', {class:'x', onclick:fn, dataset:{a:1}}, 'Text', child)
  function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v == null || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k === 'dataset') Object.assign(el.dataset, v);
        else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
        else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
        else if (v === true) el.setAttribute(k, '');
        else el.setAttribute(k, v);
      }
    }
    for (const c of children.flat()) {
      if (c == null || c === false) continue;
      el.append(c.nodeType ? c : document.createTextNode(String(c)));
    }
    return el;
  }
  const iconEl = (name, size, cls) => {
    const t = document.createElement('template');
    t.innerHTML = NW.icon(name, size, cls);
    return t.content.firstChild;
  };
  const setIcon = (el, name, size) => {
    el.innerHTML = NW.icon(name, size);
  };

  function debounce(fn, ms) {
    let t;
    const d = (...a) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...a), ms);
    };
    d.flush = (...a) => {
      clearTimeout(t);
      fn(...a);
    };
    d.cancel = () => clearTimeout(t);
    return d;
  }

  const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  const fmtDate = (ms) =>
    new Intl.DateTimeFormat((document.documentElement.lang === 'en' ? 'en-GB' : 'de-DE'), { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(ms));

  function highlight(text, ranges) {
    const frag = document.createDocumentFragment();
    let last = 0;
    for (const [a, b] of ranges || []) {
      if (a > last) frag.append(text.slice(last, a));
      frag.append(h('mark', null, text.slice(a, b)));
      last = b;
    }
    if (last < text.length) frag.append(text.slice(last));
    return frag;
  }

  /* ---------------------------------------------------------------- Toast */

  function toast(message, { kind = 'info', ms = 3500 } = {}) {
    let box = $('#toasts');
    if (!box) {
      box = h('div', { id: 'toasts', role: 'status', 'aria-live': 'polite' });
      $('#layer').append(box);
    }
    const el = h('div', { class: 'toast ' + kind }, message);
    box.append(el);
    setTimeout(() => {
      el.classList.add('out');
      setTimeout(() => el.remove(), 250);
    }, ms);
    return el;
  }

  /* ---------------------------------------------------------------- Modal */

  let modalStack = 0;
  // body: Element; buttons: [{label, kind:'primary'|'danger'|'', value, onclick?}]
  function modal({ title, body, buttons = [], width = 460, onClose, dismissable = true }) {
    return new Promise((resolve) => {
      const overlay = h('div', { class: 'overlay', role: 'dialog', 'aria-modal': 'true', 'aria-label': title });
      const box = h('div', { class: 'modal', style: { width: width + 'px' } });
      const close = (value) => {
        overlay.remove();
        modalStack--;
        document.removeEventListener('keydown', onKey, true);
        if (onClose) onClose(value);
        resolve(value);
      };
      const api = { close, el: box, overlay };
      const head = h('div', { class: 'modal-head' }, h('h2', null, title));
      if (dismissable) head.append(h('button', { class: 'icon-btn', title: 'Schließen', onclick: () => close(null), html: null }, iconEl('x', 16)));
      const foot = h('div', { class: 'modal-foot' });
      for (const b of buttons) {
        foot.append(
          h(
            'button',
            {
              class: 'btn ' + (b.kind || ''),
              dataset: { value: b.value === undefined ? '' : String(b.value) },
              onclick: async () => {
                if (b.onclick) {
                  const r = await b.onclick(api);
                  if (r === false) return;
                }
                close(b.value);
              },
            },
            b.label
          )
        );
      }
      box.append(head, h('div', { class: 'modal-body' }, body), buttons.length ? foot : null);
      overlay.append(box);
      overlay.addEventListener('mousedown', (e) => {
        if (e.target === overlay && dismissable) close(null);
      });
      const onKey = (e) => {
        if (e.key === 'Escape' && dismissable) {
          e.stopPropagation();
          close(null);
        } else if (e.key === 'Enter' && !e.shiftKey && !(e.target instanceof HTMLTextAreaElement) && !(e.target instanceof HTMLButtonElement)) {
          const primary = $('.btn.primary, .btn.danger', foot);
          if (primary) {
            e.preventDefault();
            primary.click();
          }
        }
      };
      document.addEventListener('keydown', onKey, true);
      $('#layer').append(overlay);
      modalStack++;
      setTimeout(() => {
        const f = $('[autofocus], input:not([type=radio]):not([type=checkbox]), textarea', box) || $('.btn.primary, .btn.danger', foot);
        if (f) {
          f.focus();
          if (f.select) f.select();
        }
      }, 20);
    });
  }
  const modalOpen = () => modalStack > 0;

  async function prompt({ title, label, value = '', placeholder = '', okText = 'OK', hint, validate }) {
    const input = h('input', { type: 'text', value, placeholder, class: 'field', spellcheck: 'false', autofocus: true });
    const err = h('div', { class: 'field-error' });
    const body = h('div', null, label ? h('label', { class: 'field-label' }, label) : null, input, hint ? h('div', { class: 'field-hint' }, hint) : null, err);
    const res = await modal({
      title,
      body,
      buttons: [
        { label: 'Abbrechen', value: null },
        {
          label: okText,
          kind: 'primary',
          value: 'ok',
          onclick: () => {
            const msg = validate ? validate(input.value) : null;
            if (msg) {
              err.textContent = msg;
              return false;
            }
          },
        },
      ],
    });
    return res === 'ok' ? input.value : null;
  }

  async function confirm({ title, message, okText = 'OK', danger = false, detail }) {
    const body = h('div', null, h('p', { class: 'confirm-msg' }, message), detail ? h('p', { class: 'field-hint' }, detail) : null);
    const r = await modal({
      title,
      body,
      buttons: [
        { label: 'Abbrechen', value: null },
        { label: okText, kind: danger ? 'danger' : 'primary', value: 'ok' },
      ],
    });
    return r === 'ok';
  }

  /* -------------------------------------------------------- Kontextmenü */

  function swatch(colour) {
    const el = h('span', { class: 'ic swatch' });
    el.style.background = colour;
    return el;
  }

  function contextMenu(x, y, items) {
    closeContextMenu();
    const menu = h('div', { class: 'ctx', role: 'menu', onmousedown: (e) => e.preventDefault() }); // Auswahl im Text behalten
    for (const it of items) {
      if (it === '-') {
        menu.append(h('div', { class: 'ctx-sep' }));
        continue;
      }
      menu.append(
        h(
          'button',
          {
            class: 'ctx-item' + (it.danger ? ' danger' : ''),
            role: 'menuitem',
            disabled: it.disabled,
            onclick: () => {
              closeContextMenu();
              it.action();
            },
          },
          it.swatch ? swatch(it.swatch) : it.icon ? iconEl(it.icon, 15) : h('span', { class: 'ic-gap' }),
          h('span', null, it.label),
          it.hint ? h('span', { class: 'ctx-hint' }, it.hint) : null
        )
      );
    }
    $('#layer').append(menu);
    const r = menu.getBoundingClientRect();
    menu.style.left = Math.max(4, Math.min(x, window.innerWidth - r.width - 6)) + 'px';
    menu.style.top = Math.max(4, Math.min(y, window.innerHeight - r.height - 6)) + 'px';
    const off = (e) => {
      if (!menu.contains(e.target)) closeContextMenu();
    };
    setTimeout(() => {
      document.addEventListener('mousedown', off, true);
      document.addEventListener('keydown', escClose, true);
      window.addEventListener('blur', closeContextMenu);
    });
    menu._off = off;
    function escClose(e) {
      if (e.key === 'Escape') closeContextMenu();
    }
    menu._esc = escClose;
  }
  function closeContextMenu() {
    const m = $('#layer .ctx');
    if (!m) return;
    document.removeEventListener('mousedown', m._off, true);
    document.removeEventListener('keydown', m._esc, true);
    window.removeEventListener('blur', closeContextMenu);
    m.remove();
  }

  Object.assign(NW, { $, $$, h, iconEl, setIcon, debounce, escapeHtml, fmtDate, highlight, toast, modal, modalOpen, prompt, confirm, contextMenu, closeContextMenu });
})(window.NW);
