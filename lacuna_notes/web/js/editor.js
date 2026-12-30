/* Editor: Textarea mit Markdown-Komfort (Listen, Tastenkürzel, [[-Autovervollständigung, Einfügen von Bildern). */
window.NW = window.NW || {};
(function (NW) {
  const { h, escapeHtml } = NW;
  const P = window.NWParse;

  /* ---------- Fuzzy-Suche (für Palette und Autovervollständigung) ---------- */
  // Treffer-Wert (höher = besser) oder -1
  function fuzzyScore(query, text) {
    const q = P.fold(query);
    const t = P.fold(text);
    if (!q) return 0;
    const idx = t.indexOf(q);
    if (idx !== -1) {
      const leafStart = t.lastIndexOf(':') + 1;
      let s = 1000 - t.length;
      if (idx === leafStart) s += 400;
      else if (idx === 0) s += 300;
      else if (/[\s:_-]/.test(t[idx - 1])) s += 200;
      return s;
    }
    let ti = 0;
    let score = 0;
    let streak = 0;
    for (const ch of q) {
      const f = t.indexOf(ch, ti);
      if (f === -1) return -1;
      streak = f === ti ? streak + 1 : 0;
      score += 1 + streak * 2 - Math.min(f - ti, 5) * 0.2;
      ti = f + 1;
    }
    return score;
  }
  NW.fuzzy = (query, items, getText, limit = 50) => {
    const out = [];
    for (const it of items) {
      const s = fuzzyScore(query, getText(it));
      if (s >= 0) out.push([s, it]);
    }
    out.sort((a, b) => b[0] - a[0]);
    return out.slice(0, limit).map((x) => x[1]);
  };

  const LIST_RE = /^(\s*)([-*+] \[[ xX]\] |[-*+] |\d+[.)] |> )(.*)$/;
  const ANY_PREFIX = /^(\s*)(?:[-*+] \[[ xX]\] |[-*+] |\d+[.)] |> |#{1,6} )?/;

  class Editor {
    constructor(ta, opts) {
      this.ta = ta;
      this.opts = opts;
      this.ac = null; // Autovervollständigung: { items, index, start, el }
      ta.addEventListener('input', () => {
        this.updateAutocomplete();
        opts.onChange && opts.onChange();
      });
      ta.addEventListener('keydown', (e) => this.onKeydown(e));
      ta.addEventListener('keyup', (e) => {
        if (!['ArrowDown', 'ArrowUp', 'Enter', 'Tab', 'Escape'].includes(e.key)) this.updateAutocomplete();
        this.reportCursor();
      });
      ta.addEventListener('click', () => {
        this.closeAutocomplete();
        this.reportCursor();
      });
      ta.addEventListener('blur', () => setTimeout(() => this.closeAutocomplete(), 120));
      ta.addEventListener('scroll', () => {
        this.closeAutocomplete();
        opts.onScroll && opts.onScroll();
      });
      ta.addEventListener('paste', (e) => this.onPaste(e));
      ta.addEventListener('dragover', (e) => {
        if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault();
      });
      ta.addEventListener('drop', (e) => this.onDrop(e));
    }

    get value() {
      return this.ta.value;
    }
    set value(v) {
      this.ta.value = v;
      this.closeAutocomplete();
      this.reportCursor();
    }
    focus() {
      this.ta.focus();
    }

    reportCursor() {
      if (!this.opts.onCursor) return;
      const v = this.ta.value;
      const pos = this.ta.selectionStart;
      const before = v.slice(0, pos);
      const line = before.split('\n').length;
      const col = pos - before.lastIndexOf('\n');
      this.opts.onCursor({ line, col });
    }

    /* ---------------------------------------------------------- Textoperationen */

    insertText(start, end, text, selStart, selEnd) {
      const ta = this.ta;
      ta.focus();
      ta.setSelectionRange(start, end);
      let ok = false;
      try {
        ok = text === '' ? (start === end ? true : document.execCommand('delete')) : document.execCommand('insertText', false, text);
      } catch {
        ok = false;
      }
      if (!ok) {
        ta.setRangeText(text, start, end, 'end');
        ta.dispatchEvent(new Event('input', { bubbles: true }));
      }
      if (selStart != null) ta.setSelectionRange(selStart, selEnd == null ? selStart : selEnd);
    }

    lineBounds(pos) {
      const v = this.ta.value;
      const start = v.lastIndexOf('\n', pos - 1) + 1;
      let end = v.indexOf('\n', pos);
      if (end === -1) end = v.length;
      return { start, end };
    }

    selectedLines() {
      const { selectionStart: s, selectionEnd: e, value: v } = this.ta;
      const a = this.lineBounds(s).start;
      let endPos = e;
      if (e > s && v[e - 1] === '\n') endPos = e - 1;
      const b = this.lineBounds(endPos).end;
      return { start: a, end: b, lines: v.slice(a, b).split('\n') };
    }

    wrap(before, after = before, placeholder = 'Text') {
      const { selectionStart: s, selectionEnd: e, value: v } = ta(this);
      const sel = v.slice(s, e);
      const bl = before.length;
      const al = after.length;
      if (sel.length >= bl + al && sel.startsWith(before) && sel.endsWith(after)) {
        const inner = sel.slice(bl, sel.length - al);
        return this.insertText(s, e, inner, s, s + inner.length);
      }
      if (v.slice(s - bl, s) === before && v.slice(e, e + al) === after) {
        return this.insertText(s - bl, e + al, sel, s - bl, s - bl + sel.length);
      }
      const body = sel || placeholder;
      this.insertText(s, e, before + body + after, s + bl, s + bl + body.length);
    }

    // Textfarbe (kind 'color') oder Markierung ('bg'); ohne colour wird sie entfernt
    paint(kind, colour) {
      let { selectionStart: s, selectionEnd: e, value: v } = this.ta;
      if (s === e) return false;
      const tag = kind === 'color' ? 'span' : 'mark';
      const style = kind === 'color' ? 'color' : 'background';
      const open = new RegExp('<' + tag + '(?: style="' + style + ':\\s*#[0-9a-fA-F]{6};?")?>$').exec(v.slice(0, s));
      const close = '</' + tag + '>';
      if (open && v.startsWith(close, e)) {
        s -= open[0].length;
        e += close.length;
      }
      const tags = new RegExp('<' + tag + '(?: style="' + style + ':[^"<>]*")?>|</' + tag + '>', 'g');
      const out = v
        .slice(s, e)
        .replace(tags, '')
        .split('\n')
        .map((line) => {
          if (!colour || !line.trim()) return line;
          const pre = ANY_PREFIX.exec(line)[0];
          return pre + '<' + tag + ' style="' + style + ':' + colour + '">' + line.slice(pre.length) + close;
        })
        .join('\n');
      this.insertText(s, e, out, s, s + out.length);
      return true;
    }

    // kind: bullet | number | task | quote | h1 | h2 | h3
    setLineKind(kind) {
      const { start, end, lines } = this.selectedLines();
      const mk = (n) => ({ bullet: '- ', number: n + '. ', task: '- [ ] ', quote: '> ', h1: '# ', h2: '## ', h3: '### ' })[kind];
      const matches = (l) => {
        const m = ANY_PREFIX.exec(l);
        const rest = l.slice(m[0].length);
        const pre = m[0].slice(m[1].length);
        if (kind === 'number') return /^\d+[.)] $/.test(pre) && rest !== undefined;
        if (kind === 'task') return /^[-*+] \[[ xX]\] $/.test(pre);
        if (kind === 'bullet') return /^[-*+] $/.test(pre);
        return pre === mk(1);
      };
      const nonEmpty = lines.filter((l) => l.trim());
      const allHave = nonEmpty.length > 0 && nonEmpty.every(matches);
      let n = 1;
      const out = lines.map((l) => {
        const m = ANY_PREFIX.exec(l);
        const rest = l.slice(m[0].length);
        if (allHave) return m[1] + rest;
        if (!l.trim() && lines.length > 1) return l;
        return m[1] + mk(n++) + rest;
      });
      const text = out.join('\n');
      const { selectionStart: from, selectionEnd: to } = this.ta;
      // Ohne Markierung bleibt der Cursor beim Text, damit man weiterschreiben kann
      if (from === to) return this.insertText(start, end, text, start + Math.max(0, from - start + text.length - (end - start)));
      this.insertText(start, end, text, start, start + text.length);
    }

    toggleTask() {
      const { selectionStart: pos, selectionEnd: to, value } = this.ta;
      const { start, end } = this.lineBounds(pos);
      const line = value.slice(start, end);
      let m;
      // Nur ein Teil der Zeile markiert: der wird eine eigene Aufgabe darunter, die Zeile bleibt
      const part = value.slice(pos, to).trim();
      const content = line.replace(/^\s*(?:(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?|#{1,6}\s+|>\s+)?/, '').trim();
      if (part && to <= end && part !== content) {
        const item = /^(\s*)(?:[-*+]|\d+[.)])\s/.exec(line);
        const task = `${item ? item[1] : ''}- [ ] ${part}`;
        const rest = value.slice(end + 1, value.indexOf('\n', end + 1) < 0 ? value.length : value.indexOf('\n', end + 1));
        const gap = rest.trim() && !/^\s*(?:[-*+]|\d+[.)])\s/.test(rest) ? '\n' : '';
        const out = (item ? '\n' : '\n\n') + task + gap;
        return this.insertText(end, end, out, end + out.length - gap.length);
      }
      let out;
      const d0 = new Date();
      const adv = window.NWParse && window.NWParse.recurAdvance(line, `${d0.getFullYear()}-${String(d0.getMonth() + 1).padStart(2, '0')}-${String(d0.getDate()).padStart(2, '0')}`);
      if (adv) out = adv.line;
      else if ((m = /^(\s*[-*+] )\[ \] (.*)$/.exec(line))) out = `${m[1]}[x] ${m[2]}`;
      else if ((m = /^(\s*[-*+] )\[[xX]\] (.*)$/.exec(line))) out = `${m[1]}[ ] ${m[2]}`;
      else if ((m = /^(\s*)[-*+] (.*)$/.exec(line))) out = `${m[1]}- [ ] ${m[2]}`;
      else if ((m = /^(\s*)(.*)$/.exec(line))) out = `${m[1]}- [ ] ${m[2]}`;
      const off = Math.min(Math.max(0, pos - start + out.length - line.length), out.length); // hinter dem Kästchen
      this.insertText(start, end, out, start + off);
    }

    insertLink() {
      if (window.NW.addLink) return window.NW.addLink(); // Fenster mit der Adresse (Strg+K)
      const { selectionStart: s, selectionEnd: e, value: v } = this.ta;
      const sel = v.slice(s, e);
      if (/^https?:\/\//.test(sel)) {
        this.insertText(s, e, `[Link](${sel})`, s + 1, s + 5);
      } else {
        const label = sel || 'Linktext';
        this.insertText(s, e, `[${label}](https://)`, s + label.length + 3, s + label.length + 11);
      }
    }

    insertBlock(text, caretOffset) {
      const { selectionStart: s, selectionEnd: e, value: v } = this.ta;
      const lead = s > 0 && v[s - 1] !== '\n' ? '\n' : '';
      const full = lead + text;
      this.insertText(s, e, full, s + (caretOffset == null ? full.length : lead.length + caretOffset));
    }

    // Leere Tabelle mit Leerzeile davor und danach; die erste Überschrift ist zum Überschreiben markiert
    insertTable() {
      const { selectionEnd: s, value: v } = this.ta;
      const word = document.documentElement.lang === 'en' ? 'Column' : 'Spalte';
      const before = v.slice(0, s);
      const after = v.slice(s);
      const lead = !before || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
      const tail = !after || after.startsWith('\n\n') ? '' : after.startsWith('\n') ? '\n' : '\n\n';
      const table = `| ${word} 1 | ${word} 2 |\n| --- | --- |\n|  |  |`;
      const at = s + lead.length + 2;
      this.insertText(s, s, lead + table + tail, at, at + word.length + 2);
    }

    insertWikiLink(target, alias) {
      const { selectionStart: s, selectionEnd: e } = this.ta;
      this.insertText(s, e, `[[${target}${alias ? '|' + alias : ''}]]`);
    }

    goToLine(line) {
      const v = this.ta.value;
      let pos = 0;
      for (let i = 0; i < line; i++) {
        const n = v.indexOf('\n', pos);
        if (n === -1) break;
        pos = n + 1;
      }
      const end = v.indexOf('\n', pos);
      this.ta.focus();
      this.ta.setSelectionRange(pos, end === -1 ? v.length : end);
      const lh = parseFloat(getComputedStyle(this.ta).lineHeight) || 22;
      this.ta.scrollTop = Math.max(0, line * lh - this.ta.clientHeight / 3);
      this.reportCursor();
    }

    /* ---------------------------------------------------------------- Tasten */

    onKeydown(e) {
      const mod = e.ctrlKey || e.metaKey;
      if (this.ac) {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          const n = this.ac.items.length;
          this.ac.index = (this.ac.index + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
          this.renderAutocomplete();
          return;
        }
        if (e.key === 'Enter' || e.key === 'Tab') {
          e.preventDefault();
          this.acceptAutocomplete();
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          this.closeAutocomplete();
          return;
        }
      }
      if (mod && !e.shiftKey && !e.altKey) {
        const k = e.key.toLowerCase();
        if (k === 'b') return this.stop(e, () => this.wrap('**', '**', 'fett'));
        if (k === 'i') return this.stop(e, () => this.wrap('*', '*', 'kursiv'));
        if (k === 'k') return this.stop(e, () => this.insertLink());
        if (e.key === ' ') return this.stop(e, () => this.toggleTask());
      }
      if (mod && e.shiftKey && e.key.toLowerCase() === 'x') return this.stop(e, () => this.wrap('~~', '~~', 'durchgestrichen'));
      if (e.key === 'Enter' && !mod && !e.shiftKey && !e.altKey) return this.onEnter(e);
      if (e.key === 'Tab' && !mod && !e.altKey) return this.onTab(e);
    }

    stop(e, fn) {
      e.preventDefault();
      fn();
    }

    onEnter(e) {
      const { selectionStart: s, selectionEnd: en, value: v } = this.ta;
      if (s !== en) return;
      const { start, end } = this.lineBounds(s);
      const line = v.slice(start, end);
      const m = LIST_RE.exec(line);
      if (!m) return;
      const markerEnd = start + m[1].length + m[2].length;
      if (s < markerEnd) return;
      e.preventDefault();
      if (!m[3].trim()) {
        // leeres Listenelement: Marker entfernen bzw. eine Ebene ausrücken
        if (m[1].length >= 2) this.insertText(start, end, m[1].slice(2) + m[2]);
        else this.insertText(start, end, '');
        return;
      }
      let marker = m[2];
      if (/^[-*+] \[[ xX]\] $/.test(marker)) marker = marker.replace(/\[[ xX]\]/, '[ ]');
      else if (/^\d+[.)] $/.test(marker)) marker = parseInt(marker, 10) + 1 + marker.trim().slice(-1) + ' ';
      this.insertText(s, en, '\n' + m[1] + marker);
    }

    onTab(e) {
      const { selectionStart: s, selectionEnd: en } = this.ta;
      const lines = this.selectedLines();
      const multi = lines.lines.length > 1;
      const inList = LIST_RE.test(lines.lines[0]);
      if (!e.shiftKey && !multi && !inList) {
        e.preventDefault();
        this.insertText(s, en, '  ');
        return;
      }
      e.preventDefault();
      const out = lines.lines.map((l) => {
        if (e.shiftKey) return l.replace(/^(?: {1,2}|\t)/, '');
        return l.length ? '  ' + l : l;
      });
      const text = out.join('\n');
      if (text === lines.lines.join('\n')) return;
      const delta = text.length - lines.lines.join('\n').length;
      this.insertText(lines.start, lines.end, text, multi ? lines.start : Math.max(lines.start, s + (e.shiftKey ? -Math.min(2, s - lines.start) : 2)), multi ? lines.start + text.length : undefined);
      void delta;
    }

    /* --------------------------------------------------- Einfügen / Ablegen */

    async attachFiles(files) {
      for (const file of files) {
        try {
          const res = await this.opts.onAttach(file);
          if (!res) continue;
          const label = res.name.replace(/\.[^.]+$/, '');
          const md = res.isImage ? `![${label}](${res.link})` : `[${res.name}](${res.link})`;
          const { selectionStart: s, selectionEnd: e } = this.ta;
          this.insertText(s, e, md + '\n');
        } catch (err) {
          NW.toast('Anhang konnte nicht gespeichert werden: ' + err.message, { kind: 'error' });
        }
      }
    }

    onPaste(e) {
      const cd = e.clipboardData;
      if (!cd) return;
      const files = [...cd.files];
      if (files.length) {
        e.preventDefault();
        this.attachFiles(files.map((f) => (f.name && f.name !== 'image.png' ? f : new File([f], `Bild ${new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19)}.${(f.type.split('/')[1] || 'png').replace('jpeg', 'jpg')}`, { type: f.type }))));
        return;
      }
      const text = cd.getData('text/plain');
      const { selectionStart: s, selectionEnd: en, value: v } = this.ta;
      if (s !== en && /^https?:\/\/\S+$/.test(text.trim()) && !/^https?:\/\//.test(v.slice(s, en))) {
        e.preventDefault();
        this.insertText(s, en, `[${v.slice(s, en)}](${text.trim()})`);
        return;
      }
      // Code aus der Zwischenablage → automatisch als Code-Block ablegen (die App verwaltet Code-Snippets)
      if (!this.insideFence(v, s)) {
        const hint = this.editorLanguage(cd);
        const code = NW.codeDetect.detect(text, hint);
        if (code) {
          e.preventDefault();
          const body = text.replace(/\r\n?/g, '\n').replace(/^\n+|\s+$/g, '');
          const fence = body.includes('```') ? '~~~' : '```';
          const before = s > 0 && v[s - 1] !== '\n' ? '\n\n' : s > 1 && v[s - 2] !== '\n' ? '\n' : '';
          const after = en < v.length && v[en] !== '\n' ? '\n\n' : '\n';
          this.insertText(s, en, `${before}${fence}${code.lang}\n${body}\n${fence}${after}`);
        }
      }
    }

    // Steht der Cursor schon in einem Code-Block? Dann wird unverändert eingefügt.
    insideFence(v, pos) {
      const lines = v.slice(0, pos).split('\n');
      let open = false;
      for (const l of lines) if (/^\s*(```|~~~)/.test(l)) open = !open;
      return open;
    }

    // VS Code (und einige andere Editoren) liefern die Sprache beim Kopieren mit.
    editorLanguage(cd) {
      try {
        const raw = cd.getData('vscode-editor-data');
        if (raw) {
          const m = JSON.parse(raw).mode;
          if (m && m !== 'plaintext') return String(m).toLowerCase().replace(/[^a-z0-9+#-]/g, '');
        }
      } catch {
        /* ignorieren */
      }
      return '';
    }

    onDrop(e) {
      const files = e.dataTransfer && [...e.dataTransfer.files];
      if (files && files.length) {
        e.preventDefault();
        this.attachFiles(files);
      }
    }

    /* ----------------------------------------------- [[ Autovervollständigung */

    updateAutocomplete() {
      const ta = this.ta;
      if (ta.selectionStart !== ta.selectionEnd) return this.closeAutocomplete();
      const pos = ta.selectionStart;
      const before = ta.value.slice(this.lineBounds(pos).start, pos);
      const m = /\[\[([^\[\]|\n]*)$/.exec(before);
      if (!m) return this.closeAutocomplete();
      const query = m[1];
      const pages = this.opts.getPages ? this.opts.getPages() : [];
      const shown = pages.filter((p) => !/^Aufgaben(:|$)/.test(p.id)); // Aufgabenordner sind keine Seiten
      let items = query ? NW.fuzzy(query, shown, (p) => p.id, 8) : [...shown].sort((a, b) => b.mtimeMs - a.mtimeMs).slice(0, 8);
      items = items.map((p) => ({ kind: 'page', page: p }));
      const q = query.trim();
      if (q && !pages.some((p) => P.key(p.id) === P.key(q) || P.key(p.name) === P.key(q))) items.push({ kind: 'new', title: q });
      if (!items.length) return this.closeAutocomplete();
      const prevIndex = this.ac && this.ac.query === query ? this.ac.index : 0;
      const el = this.ac ? this.ac.el : null; // vorhandenes Popup weiterverwenden (kein Leck)
      this.ac = { items, index: Math.min(prevIndex, items.length - 1), start: pos - query.length, query, pos, el };
      this.renderAutocomplete();
    }

    renderAutocomplete() {
      const ac = this.ac;
      if (!ac) return;
      if (!ac.el) {
        ac.el = h('div', { class: 'ac', role: 'listbox' });
        document.getElementById('layer').append(ac.el);
      }
      ac.el.replaceChildren(
        ...ac.items.map((it, i) =>
          h(
            'div',
            {
              class: 'ac-item' + (i === ac.index ? ' active' : ''),
              role: 'option',
              onmousedown: (ev) => {
                ev.preventDefault();
                ac.index = i;
                this.acceptAutocomplete();
              },
            },
            NW.iconEl(it.kind === 'new' ? 'plus' : 'file', 14),
            it.kind === 'new'
              ? h('span', null, 'Neue Seite „', h('b', null, it.title), '“ anlegen')
              : h('span', null, h('b', null, it.page.name), it.page.parent ? h('em', null, '  ' + it.page.parent.split(':').join(' › ')) : null)
          )
        )
      );
      const c = this.caretXY(ac.pos);
      const r = ac.el.getBoundingClientRect();
      ac.el.style.left = Math.max(8, Math.min(c.x, window.innerWidth - r.width - 12)) + 'px';
      const below = c.y + c.lh + 4;
      ac.el.style.top = (below + r.height > window.innerHeight - 8 ? c.y - r.height - 4 : below) + 'px';
    }

    closeAutocomplete() {
      if (this.ac && this.ac.el) this.ac.el.remove();
      this.ac = null;
    }

    acceptAutocomplete() {
      const ac = this.ac;
      if (!ac) return;
      const it = ac.items[ac.index];
      this.closeAutocomplete();
      let target;
      if (it.kind === 'new') target = it.title;
      else target = this.opts.linkTextFor ? this.opts.linkTextFor(it.page) : it.page.id;
      const v = this.ta.value;
      const start = ac.start - 2;
      let end = ac.pos;
      if (v.slice(end, end + 2) === ']]') end += 2;
      this.insertText(start, end, `[[${target}]]`);
    }

    caretXY(pos) {
      const ta = this.ta;
      const cs = getComputedStyle(ta);
      const div = document.createElement('div');
      for (const p of ['boxSizing', 'width', 'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'fontStyle', 'fontVariant', 'fontWeight', 'fontStretch', 'fontSize', 'lineHeight', 'fontFamily', 'textAlign', 'textTransform', 'textIndent', 'letterSpacing', 'wordSpacing', 'tabSize']) div.style[p] = cs[p];
      div.style.position = 'absolute';
      div.style.visibility = 'hidden';
      div.style.left = '-9999px';
      div.style.top = '0';
      div.style.whiteSpace = 'pre-wrap';
      div.style.wordWrap = 'break-word';
      div.style.overflow = 'hidden';
      div.textContent = ta.value.slice(0, pos);
      const span = document.createElement('span');
      span.textContent = ta.value.slice(pos) || '.';
      div.append(span);
      document.body.append(div);
      const rect = ta.getBoundingClientRect();
      const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.5;
      const x = rect.left + span.offsetLeft - ta.scrollLeft;
      const y = rect.top + span.offsetTop - ta.scrollTop;
      div.remove();
      return { x, y, lh };
    }
  }

  function ta(ed) {
    return ed.ta;
  }

  NW.Editor = Editor;
})(window.NW);
