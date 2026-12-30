/*
 * Live-Ansicht: Die Seite wird gerendert angezeigt und direkt dort bearbeitet.
 * Ein Klick auf einen Absatz (Überschrift, Liste, Codeblock, Tabelle …) macht genau diesen Block als Markdown
 * editierbar; beim Verlassen wird er wieder gerendert. Der übrige Text der Datei bleibt dabei unverändert.
 */
window.NW = window.NW || {};
(function (NW) {
  const { h } = NW;
  const P = window.NWParse;
  const lexer = new window.marked.Marked({ gfm: true });
  lexer.use({ extensions: NW.md.extensions }); // Fußnoten sind eigene Blöcke

  const trimEnd = (s) => s.replace(/\s+$/, '');

  // Zerlegt Markdown in Top-Level-Blöcke; die Rohtexte ergeben zusammen wieder exakt die Vorlage.
  function splitBlocks(text) {
    let lead = '';
    const blocks = [];
    for (const t of lexer.lexer(text)) {
      if (t.type === 'space') {
        if (blocks.length) blocks[blocks.length - 1].raw += t.raw;
        else lead += t.raw;
      } else blocks.push({ raw: t.raw, type: t.type });
    }
    return { lead, blocks };
  }

  const kindOf = (text) => {
    const t = lexer.lexer(text).find((x) => x.type !== 'space');
    return t ? t.type : 'paragraph';
  };
  const isCommentOnly = (body) => /^\s*(<!--[\s\S]*?-->\s*)+$/.test(body);

  // Tabellen: Zeilen ↔ Zellen. „\|“ ist ein senkrechter Strich im Zellentext.
  const splitRow = (line) => line.trim().replace(/^\|/, '').replace(/(^|[^\\])\|$/, '$1').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
  const escCell = (c) => c.replace(/\r?\n/g, ' ').replace(/\|/g, '\\|');

  class Live {
    constructor(opts) {
      this.opts = opts; // { container, pane, ctx(), onChange, onCursor, onAttach, getPages, linkTextFor }
      this.box = opts.container;
      this.pane = opts.pane;
      this.lead = '';
      this.blocks = [];
      this.active = null;
      this.needsRender = false;
      this.tail = h('div', { class: 'live-tail', title: 'Hier klicken, um weiterzuschreiben' });
      this.box.addEventListener('click', (e) => this.onClick(e));
      this.box.addEventListener('change', (e) => this.onCheckbox(e));
    }

    /* ------------------------------------------------------------ Text */

    getText() {
      let out = this.lead;
      for (const b of this.blocks) {
        if (this.active && this.active.block === b) out += this.active.ta.value + this.active.tail;
        else out += b.raw;
      }
      return out;
    }

    setText(text) {
      const { lead, blocks } = splitBlocks(String(text || ''));
      this.active = null;
      this.lead = lead;
      this.blocks = blocks;
      this.needsRender = true;
      queueMicrotask(() => this.needsRender && this.render());
    }

    /* --------------------------------------------------------- Rendern */

    renderBlock(b) {
      const el = b.el || h('div', { class: 'blk' });
      b.el = el;
      el.className = 'blk';
      const body = trimEnd(b.raw);
      if (isCommentOnly(body)) {
        el.classList.add('blk-hidden');
        el.replaceChildren();
      } else {
        const r = NW.md.render(el, body, this.opts.ctx());
        el.dataset.tasks = String(r.taskCount);
      }
      this.showGap(b);
      return el;
    }

    // Leerzeilen über die übliche eine hinaus werden als Abstand gezeigt
    extraLines(b) {
      return Math.max(0, (b.raw.slice(trimEnd(b.raw).length).match(/\n/g) || []).length - 2);
    }

    showGap(b) {
      const n = this.extraLines(b);
      if (b.el) b.el.style.paddingBottom = n ? n * 1.7 + 'em' : '';
    }

    render() {
      this.needsRender = false;
      const top = this.pane.scrollTop;
      const els = this.blocks.map((b) => {
        b.el = null;
        return this.renderBlock(b);
      });
      if (!this.blocks.length) {
        els.push(h('p', { class: 'live-empty' }, 'Schreibe hier … Mit [[ verknüpfst du Seiten.'));
      }
      this.box.replaceChildren(...els, this.tail);
      this.pane.scrollTop = top;
    }

    // Links neu einfärben (z. B. wenn Seiten angelegt oder gelöscht wurden), ohne den aktiven Block anzufassen
    rerender() {
      if (this.needsRender || !this.box.firstChild) return this.render();
      for (const b of this.blocks) if (!(this.active && this.active.block === b) && /\[\[/.test(b.raw)) this.renderBlock(b);
    }

    /* -------------------------------------------------- Bearbeiten */

    keepScroll(el, fn) {
      const before = el.getBoundingClientRect().top;
      fn();
      const after = el.getBoundingClientRect().top;
      if (Math.abs(after - before) > 0.5) this.pane.scrollTop += after - before;
    }

    startLine(block) {
      let n = (this.lead.match(/\n/g) || []).length;
      for (const b of this.blocks) {
        if (b === block) break;
        n += (b.raw.match(/\n/g) || []).length;
      }
      return n;
    }

    ensureGap(b) {
      if (!/\n\n$/.test(b.raw)) b.raw = trimEnd(b.raw) + '\n\n';
    }

    activate(block, caret = 'end') {
      if (this.needsRender) this.render();
      if (this.active && this.active.block === block) {
        this.focusCaret(caret);
        return;
      }
      this.commit();
      if (!this.blocks.includes(block)) return;
      if (kindOf(trimEnd(block.raw)) === 'table') return this.activateGrid(block, caret);
      const body = trimEnd(block.raw);
      const tail = block.raw.slice(body.length);
      const el = block.el;
      const ta = h('textarea', { class: 'blk-edit', rows: 1, spellcheck: 'true', lang: 'de', autocomplete: 'off', autocapitalize: 'off' });
      ta.value = body;
      const o = this.opts;
      const editor = new NW.Editor(ta, {
        onChange: () => {
          this.grow(ta);
          o.onChange && o.onChange();
        },
        onCursor: (c) => o.onCursor && o.onCursor({ line: c.line + this.startLine(block), col: c.col }),
        onScroll: () => {},
        onAttach: o.onAttach,
        getPages: o.getPages,
        linkTextFor: o.linkTextFor,
      });
      const origAttach = editor.attachFiles.bind(editor);
      editor.attachFiles = async (files) => {
        await origAttach(files);
        // Bilder/Anhänge sofort gerendert zeigen
        if (this.active && this.active.editor === editor) this.commit();
      };
      ta.addEventListener('keydown', (e) => this.onKey(e));
      block.html = el.innerHTML;
      this.keepScroll(el, () => {
        el.className = 'blk editing';
        el.replaceChildren(ta);
        this.grow(ta);
      });
      this.active = { block, ta, editor, tail, body };
      this.focusCaret(caret);
    }

    focusCaret(caret) {
      const a = this.active;
      if (!a) return;
      if (a.grid) return a.grid.focus(caret);
      a.ta.focus({ preventScroll: true });
      const n = a.ta.value.length;
      const pos = caret === 'start' ? 0 : caret === 'end' || caret == null ? n : Math.max(0, Math.min(n, caret));
      a.ta.setSelectionRange(pos, pos);
      a.editor.reportCursor();
      this.scrollCaretIntoView();
    }

    scrollCaretIntoView() {
      const a = this.active;
      if (!a) return;
      const r = a.ta.getBoundingClientRect();
      const p = this.pane.getBoundingClientRect();
      if (r.bottom > p.bottom - 20) this.pane.scrollTop += r.bottom - p.bottom + 60;
      else if (r.top < p.top + 10) this.pane.scrollTop -= p.top - r.top + 40;
    }

    grow(ta) {
      ta.style.height = 'auto';
      ta.style.height = ta.scrollHeight + 'px';
    }

    // Eine Tabelle wird als Raster bearbeitet. Das versteckte Textfeld hält das Markdown, damit
    // Speichern, Übernehmen und die Werkzeugleiste wie bei jedem anderen Absatz arbeiten.
    activateGrid(block, caret) {
      const body = trimEnd(block.raw);
      const tail = block.raw.slice(body.length);
      const el = block.el;
      const o = this.opts;
      const lines = body.split('\n').filter((l) => l.trim());
      const seps = splitRow(lines[1] || '');
      const rows = [lines[0], ...lines.slice(2)].map(splitRow);
      let cols = Math.max(1, ...rows.map((r) => r.length));
      for (const r of rows) while (r.length < cols) r.push('');
      while (seps.length < cols) seps.push('---');
      const ta = h('textarea', { class: 'blk-edit', hidden: true });
      ta.value = body;
      const table = h('table', { class: 'grid-edit' });
      const cur = { row: 0, col: 0 };
      let starts = [];

      const markdown = () => {
        let out = '';
        starts = [];
        const line = (cells, r) => {
          let l = '|';
          starts[r] = cells.map((c) => {
            l += ' ';
            const at = out.length + l.length;
            l += escCell(c) + ' |';
            return at;
          });
          out += l + '\n';
        };
        line(rows[0], 0);
        out += '| ' + seps.slice(0, cols).join(' | ') + ' |\n';
        rows.slice(1).forEach((r, i) => line(r, i + 1));
        return out.slice(0, -1);
      };
      // Cursor der Zelle ins Markdown spiegeln: Datum, Kommentar und Links landen an der richtigen Stelle
      const mirror = (cell) => {
        if (!starts.length) markdown();
        const at = (n) => starts[cur.row][cur.col] + escCell(cell.value.slice(0, n)).length;
        ta.setSelectionRange(at(cell.selectionStart), at(cell.selectionEnd));
      };
      const changed = () => {
        ta.value = markdown();
        o.onChange && o.onChange();
      };
      const cellAt = (r, c) => table.rows[r].cells[c].firstChild;
      const grow = (cell) => this.grow(cell);
      const go = (r, c, pos = 'end') => {
        const cell = cellAt(Math.max(0, Math.min(r, rows.length - 1)), Math.max(0, Math.min(c, cols - 1)));
        cell.focus();
        const n = pos === 'start' ? 0 : cell.value.length;
        cell.setSelectionRange(pos === 'all' ? 0 : n, n);
      };
      const addRow = (at) => {
        rows.splice(at, 0, Array(cols).fill(''));
        draw();
        changed();
      };
      const after = () => {
        this.commit();
        const i = this.blocks.indexOf(block) >= 0 ? this.blocks.indexOf(block) : idx;
        this.insertAt(i + 1, '', 'start');
      };
      let idx = this.blocks.indexOf(block);

      const onKey = (e, cell) => {
        const a = this.active;
        if (!a || e.isComposing || (a.editor && a.editor.ac)) return;
        const stop = () => {
          e.preventDefault();
          e.stopImmediatePropagation();
        };
        const { row, col } = cur;
        const first = cell.selectionStart === 0 && cell.selectionEnd === 0;
        const last = cell.selectionStart === cell.value.length;
        if (e.key === 'Escape') {
          stop();
          this.commit();
        } else if (e.key === 'Tab') {
          stop();
          const n = row * cols + col + (e.shiftKey ? -1 : 1);
          if (n >= rows.length * cols) addRow(rows.length);
          if (n >= 0) go(Math.floor(n / cols), n % cols, 'all');
        } else if (e.key === 'Enter') {
          stop();
          if (row === rows.length - 1 && row > 0 && rows[row].every((c) => !c)) {
            // Enter in einer leeren letzten Zeile beendet die Tabelle
            rows.pop();
            changed();
            after();
          } else {
            if (row === rows.length - 1) addRow(rows.length);
            go(row + 1, col);
          }
        } else if (e.key === 'ArrowUp' && !e.shiftKey && first) {
          stop();
          if (row > 0) go(row - 1, col);
          else if (idx > 0) this.activate(this.blocks[idx - 1], 'end');
        } else if (e.key === 'ArrowDown' && !e.shiftKey && last) {
          stop();
          if (row < rows.length - 1) go(row + 1, col);
          else if (idx < this.blocks.length - 1) this.activate(this.blocks[idx + 1], 'start');
        }
      };

      const makeCell = (r, c) => {
        const cell = h('textarea', { class: 'grid-cell', rows: '1', spellcheck: 'true' });
        cell.value = rows[r][c];
        let editor = null;
        cell.addEventListener('focus', () => {
          cur.row = r;
          cur.col = c;
          if (this.active && this.active.ta === ta && editor) this.active.editor = editor;
          mirror(cell);
        });
        cell.addEventListener('keydown', (e) => onKey(e, cell));
        cell.addEventListener('input', () => {
          if (/[\r\n]/.test(cell.value)) cell.value = cell.value.replace(/[\r\n]+/g, ' ');
          rows[r][c] = cell.value;
          grow(cell);
          changed();
          mirror(cell);
        });
        cell.addEventListener('keyup', () => mirror(cell));
        cell.addEventListener('mouseup', () => mirror(cell));
        cell.addEventListener('select', () => mirror(cell));
        editor = new NW.Editor(cell, {
          onChange: () => {},
          onCursor: () => {},
          onScroll: () => {},
          onAttach: o.onAttach,
          getPages: o.getPages,
          linkTextFor: o.linkTextFor,
        });
        cell.editor = editor;
        return cell;
      };

      const draw = () => {
        table.replaceChildren(...rows.map((r, i) => h('tr', null, r.map((_, c) => h(i ? 'td' : 'th', null, makeCell(i, c))))));
        for (const cell of table.querySelectorAll('textarea')) grow(cell);
      };

      const tool = (label, fn) =>
        h('button', {
          class: 'btn small',
          type: 'button',
          onmousedown: (e) => e.preventDefault(), // der Cursor bleibt in seiner Zelle
          onclick: (e) => {
            e.stopPropagation();
            fn();
          },
        }, label);
      const bar = h(
        'div',
        { class: 'grid-tools' },
        tool('+ Zeile', () => {
          const { row, col } = cur;
          addRow(row + 1);
          go(row + 1, col);
        }),
        tool('+ Spalte', () => {
          const { row, col } = cur;
          rows.forEach((r) => r.splice(col + 1, 0, ''));
          seps.splice(col + 1, 0, '---');
          cols++;
          draw();
          changed();
          go(row, col + 1);
        }),
        tool('Zeile löschen', () => {
          const { row, col } = cur;
          if (rows.length === 1) return;
          rows.splice(row, 1);
          draw();
          changed();
          go(row, col);
        }),
        tool('Spalte löschen', () => {
          const { row, col } = cur;
          if (cols === 1) return;
          rows.forEach((r) => r.splice(col, 1));
          seps.splice(col, 1);
          cols--;
          draw();
          changed();
          go(row, col);
        }),
        tool('Tabelle löschen', () => {
          ta.value = '';
          this.commit();
          o.onChange && o.onChange();
        })
      );

      block.html = el.innerHTML;
      this.active = { block, ta, editor: null, tail, body };
      this.keepScroll(el, () => {
        el.className = 'blk editing';
        el.replaceChildren(h('div', { class: 'table-wrap' }, table), bar, ta);
        draw();
      });
      this.active.grid = {
        focus: (at) => {
          if (at && typeof at === 'object') go(at.row, at.col, at.pos || 'end');
          else if (at === 'start') go(0, 0);
          else go(rows.length - 1, cols - 1);
          const cell = cellAt(cur.row, cur.col);
          this.active.editor = cell.editor;
        },
      };
      this.active.grid.focus(caret);
    }

    // Neue Tabelle aus der Werkzeugleiste: gleich im Raster öffnen, erste Überschrift markiert
    insertTable() {
      const editor = this.ensureActive();
      if (this.active.grid) return;
      editor.insertTable();
      const at = this.offset();
      this.commit();
      let n = this.lead.length;
      for (const b of this.blocks) {
        n += b.raw.length;
        if (at < n) return this.activate(b, { row: 0, col: 0, pos: 'all' });
      }
    }

    // Aktiven Block übernehmen und neu rendern. Gibt den (ersten) Nachfolger-Block zurück.
    commit() {
      const a = this.active;
      if (!a) return null;
      this.active = null;
      const { block, ta } = a;
      const idx = this.blocks.indexOf(block);
      const text = ta.value;
      const el = block.el;
      const isLast = idx === this.blocks.length - 1;

      if (!text.trim()) {
        // Block ist leer geworden → entfernen
        this.keepScroll(el, () => {
          el.remove();
          this.blocks.splice(idx, 1);
          if (!this.blocks.length) this.render();
        });
        return null;
      }
      if (text === a.body) {
        block.raw = text + a.tail;
        el.className = 'blk';
        el.innerHTML = block.html;
        if (isCommentOnly(text)) el.classList.add('blk-hidden');
        return block;
      }
      const tail = isLast ? a.tail : /\n\n/.test(a.tail) ? a.tail : '\n\n';
      const parts = splitBlocks(text.replace(/^\s*\n/, '') + tail).blocks;
      if (!parts.length) {
        el.remove();
        this.blocks.splice(idx, 1);
        return null;
      }
      this.keepScroll(el, () => {
        const made = parts.map((p, i) => {
          const nb = { raw: p.raw, type: p.type, el: i === 0 ? el : null };
          this.renderBlock(nb);
          return nb;
        });
        let anchor = el;
        for (let i = 1; i < made.length; i++) {
          anchor.after(made[i].el);
          anchor = made[i].el;
        }
        this.blocks.splice(idx, 1, ...made);
        block.el = null;
        // letzter Teil ohne Leerzeile, falls danach noch ein Block folgt
        if (idx + made.length < this.blocks.length) this.ensureGap(made[made.length - 1]);
      });
      return this.blocks[idx];
    }

    // Neuen Block an Position i einfügen und aktivieren
    insertAt(i, raw = '', caret = 'start') {
      if (this.needsRender) this.render();
      i = Math.max(0, Math.min(i, this.blocks.length));
      if (i > 0) this.ensureGap(this.blocks[i - 1]);
      const nb = { raw, type: 'paragraph' };
      this.blocks.splice(i, 0, nb);
      const el = h('div', { class: 'blk' });
      nb.el = el;
      this.renderBlock(nb);
      const prev = i > 0 ? this.blocks[i - 1].el : null;
      const next = this.blocks[i + 1] ? this.blocks[i + 1].el : this.tail;
      if (prev) prev.after(el);
      else this.box.insertBefore(el, this.box.firstChild);
      void next;
      const empty = this.box.querySelector('.live-empty');
      if (empty) empty.remove();
      if (i + 1 < this.blocks.length) this.ensureGap(nb);
      this.activate(nb, caret);
      return nb;
    }

    // Für Werkzeugleiste und Tastenkürzel: sicherstellen, dass ein Block aktiv ist
    ensureActive() {
      if (this.needsRender) this.render();
      if (this.active) return this.active.editor;
      const last = [...this.blocks].reverse().find((b) => !/^\[\^[\w-]+\]:/.test(b.raw));
      if (last) this.activate(last, 'end');
      else this.insertAt(0, '', 'start');
      return this.active.editor;
    }

    blur() {
      this.commit();
    }

    // Stelle des Cursors im gesamten Text (Ende der Auswahl)
    offset() {
      let n = this.lead.length;
      for (const b of this.blocks) {
        if (this.active && this.active.block === b) return n + this.active.ta.selectionEnd;
        n += b.raw.length;
      }
      return n;
    }

    // In der fertigen Ansicht markierten Text im Quelltext auswählen, damit man ihn formatieren kann
    selectRendered() {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || !sel.rangeCount) return false;
      const range = sel.getRangeAt(0);
      const block = this.blocks.find((b) => b.el && b.el.contains(range.startContainer) && b.el.contains(range.endContainer));
      const text = range.toString().trim();
      if (!block || !text) return false;
      const pre = document.createRange();
      pre.selectNodeContents(block.el);
      pre.setEnd(range.startContainer, range.startOffset);
      let skip = pre.toString().split(text).length - 1;
      const body = trimEnd(block.raw);
      let at = body.indexOf(text);
      while (at !== -1 && skip-- > 0) at = body.indexOf(text, at + 1);
      if (at === -1) return false;
      sel.removeAllRanges();
      this.activate(block, at);
      this.active.ta.setSelectionRange(at, at + text.length);
      return true;
    }

    /* ----------------------------------------------------- Ereignisse */

    onClick(e) {
      if (e.defaultPrevented) return;
      if (e.target.closest('a, .tag, input[type=checkbox]')) return;
      const img = e.target.closest('img');
      if (img && img.dataset.rel) return;
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed && this.box.contains(sel.anchorNode)) return; // Text markieren statt bearbeiten
      const blkEl = e.target.closest('.blk');
      if (!blkEl || !this.box.contains(blkEl)) {
        const last = this.blocks[this.blocks.length - 1];
        if (last && !trimEnd(last.raw)) this.activate(last, 'end');
        else this.insertAt(this.blocks.length, '', 'start');
        return;
      }
      if (blkEl.classList.contains('editing')) return;
      const block = this.blocks.find((b) => b.el === blkEl);
      if (!block) return;
      const td = e.target.closest('td, th');
      this.activate(block, td && block.type === 'table' ? { row: td.parentElement.rowIndex, col: td.cellIndex } : this.caretFromPoint(blkEl, block, e.clientX, e.clientY));
    }

    caretFromPoint(blkEl, block, x, y) {
      const body = trimEnd(block.raw);
      try {
        const r = document.caretRangeFromPoint(x, y);
        if (!r || !blkEl.contains(r.startContainer)) return 'end';
        const pre = document.createRange();
        pre.selectNodeContents(blkEl);
        pre.setEnd(r.startContainer, r.startOffset);
        const before = pre.toString();
        const total = blkEl.textContent.length || 1;
        const snippet = before.replace(/\s+/g, ' ').slice(-14);
        if (snippet.trim().length >= 3) {
          const i = body.indexOf(snippet.trim());
          if (i !== -1) return i + snippet.trim().length + (snippet.endsWith(' ') ? 1 : 0);
        }
        return Math.round((before.length / total) * body.length);
      } catch {
        return 'end';
      }
    }

    onCheckbox(e) {
      const box = e.target;
      if (!(box instanceof HTMLInputElement) || box.type !== 'checkbox') return;
      const blkEl = box.closest('.blk');
      const block = this.blocks.find((b) => b.el === blkEl);
      if (!block) return;
      const tasks = P.parsePage(trimEnd(block.raw)).tasks;
      const t = tasks[Number(box.dataset.idx)];
      if (!t) return;
      const lines = block.raw.split('\n');
      const d0 = new Date();
      const adv = t.done ? null : P.recurAdvance(lines[t.line], `${d0.getFullYear()}-${String(d0.getMonth() + 1).padStart(2, '0')}-${String(d0.getDate()).padStart(2, '0')}`);
      lines[t.line] = adv ? adv.line : lines[t.line].replace(/\[( |x|X)\]/, t.done ? '[ ]' : '[x]');
      block.raw = lines.join('\n');
      this.renderBlock(block);
      this.opts.onChange && this.opts.onChange();
    }

    onKey(e) {
      const a = this.active;
      if (!a) return;
      const ta = a.ta;
      const mod = e.ctrlKey || e.metaKey;
      if (e.defaultPrevented) return;
      const collapsed = ta.selectionStart === ta.selectionEnd;
      const pos = ta.selectionStart;
      const idx = this.blocks.indexOf(a.block);

      if (e.key === 'Escape') {
        e.preventDefault();
        this.commit();
        ta.blur();
        return;
      }
      // Enter vor dem ersten Zeichen eines Absatzes schiebt ihn um eine Leerzeile nach unten
      if (e.key === 'Enter' && !mod && !e.shiftKey && !e.altKey && collapsed && idx > 0 && !ta.value.slice(0, pos).trim()) {
        e.preventDefault();
        const prev = this.blocks[idx - 1];
        this.ensureGap(prev);
        prev.raw += '\n';
        this.showGap(prev);
        ta.scrollIntoView({ block: 'nearest' });
        if (this.opts.onChange) this.opts.onChange();
        return;
      }
      if (e.key === 'Enter' && !mod && !e.shiftKey && !e.altKey && collapsed) {
        const kind = kindOf(ta.value);
        const lineStart = ta.value.lastIndexOf('\n', pos - 1) + 1;
        const lineEnd = ta.value.indexOf('\n', pos) === -1 ? ta.value.length : ta.value.indexOf('\n', pos);
        const emptyLine = !ta.value.slice(lineStart, lineEnd).trim();
        const tableRow = ta.value.slice(lineStart, lineEnd).trimStart().startsWith('|'); // Zeilen gehören direkt untereinander
        const splittable = !tableRow && (kind === 'paragraph' || kind === 'text' || kind === 'heading' || ((kind === 'list' || kind === 'blockquote' || kind === 'table') && emptyLine));
        if (splittable && !(kind === 'code')) {
          e.preventDefault();
          const before = trimEnd(ta.value.slice(0, pos));
          const after = ta.value.slice(pos).replace(/^\s+/, '');
          ta.value = before;
          const n0 = this.blocks.length;
          this.commit();
          const added = this.blocks.length - n0; // -1: Block war leer, sonst Anzahl zusätzlicher Teile
          this.insertAt(idx + added + 1, after, 'start');
          if (this.opts.onChange) this.opts.onChange();
          return;
        }
      }
      if (e.key === 'ArrowUp' && collapsed && !mod && !e.shiftKey && !ta.value.slice(0, pos).includes('\n') && idx > 0) {
        e.preventDefault();
        this.activate(this.blocks[idx - 1], 'end');
        return;
      }
      if (e.key === 'ArrowDown' && collapsed && !mod && !e.shiftKey && !ta.value.slice(pos).includes('\n') && idx < this.blocks.length - 1) {
        e.preventDefault();
        this.activate(this.blocks[idx + 1], 'start');
        return;
      }
      if (e.key === 'Backspace' && collapsed && pos === 0 && !mod && idx > 0) {
        e.preventDefault();
        const prev = this.blocks[idx - 1];
        if (this.extraLines(prev)) {
          prev.raw = prev.raw.slice(0, -1);
          this.showGap(prev);
          if (this.opts.onChange) this.opts.onChange();
          return;
        }
        const prevBody = trimEnd(prev.raw);
        const k = kindOf(prevBody);
        const cur = ta.value;
        if (!cur.trim()) {
          this.commit();
          this.activate(prev, 'end');
        } else if (k === 'paragraph' || k === 'heading' || k === 'text') {
          // Absätze zusammenführen
          const prevTail = prev.raw.slice(prevBody.length);
          this.active.block.raw = '';
          ta.value = '';
          this.commit();
          prev.raw = prevBody + cur + (/\n\n/.test(prevTail) ? prevTail : '\n\n');
          this.activate(prev, prevBody.length);
          if (this.opts.onChange) this.opts.onChange();
        } else this.activate(prev, 'end');
      }
    }

    /* ---------------------------------------------------- Navigation */

    currentLine() {
      return this.active ? this.startLine(this.active.block) + this.active.ta.value.slice(0, this.active.ta.selectionStart).split('\n').length - 1 : 0;
    }

    scrollToLine(line, flash = true) {
      if (this.needsRender) this.render();
      let n = (this.lead.match(/\n/g) || []).length;
      for (const b of this.blocks) {
        const lines = (b.raw.match(/\n/g) || []).length;
        if (line <= n + lines || b === this.blocks[this.blocks.length - 1]) {
          if (flash) this.flash(b.el);
          else b.el && b.el.scrollIntoView({ block: 'start' });
          return;
        }
        n += lines;
      }
    }

    flash(el) {
      if (!el) return;
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      el.classList.add('blk-flash');
      setTimeout(() => el.classList.remove('blk-flash'), 1400);
    }

    snapshot() {
      const a = this.active;
      return { top: this.pane.scrollTop, idx: a ? this.blocks.indexOf(a.block) : -1, caret: a ? a.ta.selectionStart : 0 };
    }

    restore(s) {
      if (!s) return;
      if (this.needsRender) this.render();
      if (s.idx >= 0 && this.blocks[s.idx]) this.activate(this.blocks[s.idx], s.caret);
      this.pane.scrollTop = s.top;
    }
  }

  NW.Live = Live;
})(window.NW);
