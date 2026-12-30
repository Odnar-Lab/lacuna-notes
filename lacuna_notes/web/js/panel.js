/* Rechtes Seitenpanel: ein einziger Info-Bereich ohne Reiter.
 * Untereinander: 1. Verweise, 2. Gliederung, 3. Dateipfad + „Im Dateimanager zeigen“. */
window.NW = window.NW || {};
(function (NW) {
  const { h, $, iconEl } = NW;
  const P = window.NWParse;
  const invoke = (c, p) => window.electron.invoke(c, p);

  class Panel {
    constructor(app) {
      this.app = app;
      this.body = $('#panelBody');
      this.tok = 0;
      this.outlineEl = null;
    }

    async render() {
      const cur = this.app.state.cur;
      if (!cur) {
        this.outlineEl = null;
        this.body.replaceChildren(h('div', { class: 'sb-empty small' }, 'Keine Seite geöffnet.'));
        return;
      }
      const tok = ++this.tok;
      let back = [];
      let abs = '';
      try {
        [back, abs] = await Promise.all([invoke('page:backlinks', cur.id).catch(() => []), invoke('page:path', cur.id).catch(() => '')]);
      } catch {
        /* ignore */
      }
      if (tok !== this.tok || this.app.state.cur !== cur) return;

      this.outlineEl = h('div', { class: 'psec-body' });
      this.fillOutline(cur);
      // replaceChildren flacht verschachtelte Listen nicht ab → vorher glätten (sonst erscheint „[object HTMLDivElement]“)
      const parts = [
        // 1. Verweise
        ...this.linksSection(cur, back),
        // 2. Gliederung
        h('div', { class: 'psec' }, iconEl('list', 14), 'Gliederung'),
        this.outlineEl,
        // 3. Dateipfad + Button
        h('div', { class: 'psec' }, iconEl('file', 14), 'Datei'),
        h(
          'div',
          { class: 'info' },
          h('code', { class: 'path' }, abs || '–'),
          h('button', { class: 'btn small', onclick: () => invoke('page:reveal', cur.id) }, iconEl('folder', 14), ' Im Dateimanager zeigen')
        ),
      ];
      this.body.replaceChildren(...parts.flat(Infinity));
    }

    // Beim Tippen nur die Gliederung auffrischen
    renderLive() {
      const cur = this.app.state.cur;
      if (cur && this.outlineEl && this.outlineEl.isConnected) this.fillOutline(cur);
    }

    linksSection(cur, back) {
      const parsed = P.parsePage(cur.content);
      const seen = new Set();
      const outgoing = [];
      for (const l of parsed.links) {
        const r = this.app.state.resolver.resolve(l.target, cur.id);
        const k = r.id ? P.key(r.id) : 'new:' + P.key(r.suggested);
        if (seen.has(k)) continue;
        seen.add(k);
        outgoing.push({ target: l.target, id: r.id, suggested: r.suggested });
      }
      return [
        h('div', { class: 'psec' }, iconEl('link', 14), 'Verweise auf diese Seite', h('span', { class: 'badge' }, String(back.length))),
        back.length
          ? back.map((b) =>
              h(
                'div',
                { class: 'bl', onclick: () => this.app.openPage(b.id, { terms: [P.fold(cur.id.split(':').pop())] }) },
                h('div', { class: 'bl-title' }, iconEl('file', 13), h('b', null, b.name), b.id.includes(':') ? h('small', null, b.id.split(':').slice(0, -1).join(' › ')) : null),
                b.contexts.map((c) => h('div', { class: 'bl-ctx' }, c))
              )
            )
          : h('div', { class: 'sb-empty small' }, 'Noch keine Seite verweist hierher.'),
        h('div', { class: 'psec' }, 'Links auf dieser Seite', h('span', { class: 'badge' }, String(outgoing.length))),
        outgoing.length
          ? outgoing.map((o) =>
              h('button', { class: 'list-row' + (o.id ? '' : ' missing'), onclick: () => this.app.followLink(o.target) }, iconEl(o.id ? 'file' : 'plus', 14), h('span', null, (o.id || o.suggested).split(':').join(' › ')), o.id ? null : h('em', null, 'neu'))
            )
          : h('div', { class: 'sb-empty small' }, 'Diese Seite enthält keine [[Links]].'),
      ];
    }

    fillOutline(cur) {
      const heads = P.parsePage(cur.content).headings;
      this.outlineEl.replaceChildren(
        heads.length
          ? h(
              'div',
              { class: 'outline' },
              heads.map((hd) => h('button', { class: 'ol l' + hd.level, onclick: () => this.app.jumpToHeading(hd) }, hd.text))
            )
          : h('div', { class: 'sb-empty small' }, 'Keine Überschriften.', h('br'), h('small', null, 'Mit # Text legst du eine Überschrift an.'))
      );
    }
  }

  NW.Panel = Panel;
})(window.NW);
