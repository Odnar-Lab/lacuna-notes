/* Schnellwechsler (Strg+P) und Befehlspalette (mit ">" beginnen). */
window.NW = window.NW || {};
(function (NW) {
  const { h, iconEl } = NW;
  const P = window.NWParse;

  class Palette {
    constructor(app) {
      this.app = app;
      this.el = null;
    }

    isOpen() {
      return !!this.el;
    }

    close() {
      if (!this.el) return;
      this.el.remove();
      this.el = null;
      document.removeEventListener('keydown', this._onKey, true);
      if (this.onClosed) this.onClosed();
    }

    // mode: 'pages' | 'insert' | 'commands'
    open({ mode = 'pages' } = {}) {
      if (this.el) this.close();
      this.mode = mode;
      this.index = 0;
      if (mode === 'insert') this.app.markLink(); // Markierung merken, bevor die Auswahl den Fokus nimmt
      this.items = [];
      this.input = h('input', {
        class: 'pal-input',
        type: 'text',
        placeholder: mode === 'insert' ? 'Seite für den Link wählen …' : 'Seite suchen …   (">" für Befehle)',
        spellcheck: 'false',
        autocomplete: 'off',
        value: mode === 'commands' ? '>' : '',
      });
      this.list = h('div', { class: 'pal-list', role: 'listbox' });
      this.el = h(
        'div',
        { class: 'overlay top', onmousedown: (e) => e.target === this.el && this.close() },
        h('div', { class: 'palette' }, h('div', { class: 'pal-head' }, iconEl(mode === 'insert' ? 'wiki' : 'search', 16), this.input), this.list, h('div', { class: 'pal-foot' }, h('span', null, '↑↓ wählen'), h('span', null, '↵ öffnen'), h('span', null, 'Esc schließen')))
      );
      document.getElementById('layer').append(this.el);
      this.input.addEventListener('input', () => {
        this.index = 0;
        this.update();
      });
      this._onKey = (e) => this.onKey(e);
      document.addEventListener('keydown', this._onKey, true);
      this.update();
      this.input.focus();
      if (mode === 'commands') this.input.setSelectionRange(1, 1);
    }

    update() {
      const raw = this.input.value;
      const app = this.app;
      let items;
      if (raw.startsWith('>')) {
        const q = raw.slice(1).trim();
        const cmds = app.commands();
        const hits = q ? NW.fuzzy(q, cmds, (c) => c.label, 30) : cmds;
        items = hits.map((c) => ({ type: 'cmd', cmd: c }));
      } else {
        const q = raw.trim();
        const pages = app.state.pages;
        const shown = pages.filter((p) => !/^Aufgaben(:|$)/.test(p.id)); // Aufgabenordner sind keine Seiten
        const hits = q ? NW.fuzzy(q, shown, (p) => p.id, 30) : [...shown].sort((a, b) => b.mtimeMs - a.mtimeMs).slice(0, 30);
        items = hits.map((p) => ({ type: 'page', page: p }));
        if (q && !pages.some((p) => P.key(p.id) === P.key(q))) items.push({ type: 'new', title: P.sanitizeId(q) });
      }
      this.items = items;
      if (this.index >= items.length) this.index = Math.max(0, items.length - 1);
      this.draw();
    }

    draw() {
      this.list.replaceChildren(
        ...(this.items.length
          ? this.items.map((it, i) => {
              const cls = 'pal-item' + (i === this.index ? ' active' : '');
              const onmousedown = (e) => {
                e.preventDefault();
                this.index = i;
                this.choose();
              };
              if (it.type === 'cmd') return h('div', { class: cls, onmousedown }, iconEl('corner', 15), h('span', { class: 'pal-title' }, it.cmd.label), it.cmd.hint ? h('kbd', null, it.cmd.hint) : null);
              if (it.type === 'new') return h('div', { class: cls, onmousedown }, iconEl('plus', 15), h('span', { class: 'pal-title' }, 'Neue Seite „', h('b', null, it.title), '“ anlegen'));
              const parent = it.page.parent ? it.page.parent.split(':').join(' › ') : '';
              return h('div', { class: cls, onmousedown }, iconEl('file', 15), h('span', { class: 'pal-title' }, it.page.name), parent ? h('span', { class: 'pal-sub' }, parent) : null);
            })
          : [h('div', { class: 'pal-empty' }, 'Nichts gefunden')])
      );
      const act = this.list.querySelector('.active');
      if (act) act.scrollIntoView({ block: 'nearest' });
    }

    onKey(e) {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        this.close();
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const n = this.items.length;
        if (n) this.index = (this.index + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
        this.draw();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        this.choose();
      }
    }

    choose() {
      const it = this.items[this.index];
      if (!it) return;
      const mode = this.mode;
      this.close();
      if (it.type === 'cmd') return it.cmd.run();
      if (mode === 'insert') {
        if (it.type === 'new') this.app.insertLink(it.title);
        else this.app.insertLink(this.app.linkTextFor(it.page));
        return;
      }
      if (it.type === 'new') return this.app.createAndOpen(it.title);
      this.app.openPage(it.page.id);
    }
  }

  NW.Palette = Palette;
})(window.NW);
