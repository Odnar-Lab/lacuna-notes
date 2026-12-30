/* Seitenleiste: Seitenbaum, Journal-Kalender, Tags, Aufgaben, Suchergebnisse. */
window.NW = window.NW || {};
(function (NW) {
  const { h, $, iconEl, toast } = NW;
  const P = window.NWParse;
  const invoke = (c, p) => window.electron.invoke(c, p);

  const TABS = [
    ['pages', 'Seiten', 'book'],
    ['journal', 'Kalender', 'calendar'],
    ['tags', 'Tags', 'tag'],
    ['tasks', 'Aufgaben', 'checkSquare'],
  ];
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  class Sidebar {
    constructor(app) {
      this.app = app;
      this.body = $('#sbBody');
      this.tabsEl = $('#sbTabs');
      this.input = $('#searchInput');
      this.tab = 'pages';
      this.query = '';
      const now = new Date();
      this.jMonth = { y: now.getFullYear(), m: now.getMonth() + 1 };
      this.showDone = false;
      this.dragId = null;
      this.drafts = {}; // angefangene Eingaben je Aufgabenordner
      $('#searchIcon').innerHTML = NW.icon('search', 15);

      const run = NW.debounce(() => this.runSearch(), 180);
      this.input.addEventListener('input', () => {
        this.query = this.input.value;
        run();
      });
      this.input.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          this.clearSearch();
          this.input.blur();
        } else if (e.key === 'Enter' && this.firstResult) {
          this.app.openPage(this.firstResult.id, { terms: this.lastTerms, line: this.firstResult.line });
        }
      });
      this.body.addEventListener('dragend', () => document.body.classList.remove('dragging'));
      // Rechtsklick irgendwo in der Leiste; Einträge mit eigenem Menü und das Suchfeld behalten ihres
      $('#sidebar').addEventListener('contextmenu', (e) => {
        if (e.defaultPrevented || e.target.closest('input, textarea')) return;
        e.preventDefault();
        const cur = this.app.state.cur;
        NW.contextMenu(e.clientX, e.clientY, [
          { label: 'Neue Seite …', icon: 'plus', hint: 'Strg+N', action: () => this.app.newPage() },
          ...(cur ? [{ label: 'Neue Unterseite …', icon: 'plus', action: () => this.app.newPage(cur.id + ':') }] : []),
          { label: 'Neuer Aufgabenordner …', icon: 'folder', action: () => this.newTaskFolder() },
          ...this.foldItems(),
        ]);
      });
      this.renderTabs();
    }

    focusSearch() {
      this.input.focus();
      this.input.select();
    }
    setSearch(q) {
      this.input.value = q;
      this.query = q;
      this.runSearch();
    }
    clearSearch() {
      this.input.value = '';
      this.query = '';
      this.refresh();
    }

    setTab(tab) {
      this.tab = tab;
      this.app.setSetting({ sidebarTab: tab });
      this.clearSearch();
      this.renderTabs();
    }

    renderTabs() {
      this.tabsEl.replaceChildren(
        ...TABS.map(([id, label, icon]) =>
          h('button', { class: 'sb-tab' + (this.tab === id ? ' active' : ''), title: label, onclick: () => this.setTab(id) }, iconEl(icon, 15), h('span', null, label))
        )
      );
      this.refresh();
    }

    refresh() {
      if (this.query.trim()) return this.runSearch();
      if (this.tab === 'pages') this.renderTree();
      else if (this.tab === 'journal') this.renderJournal();
      else if (this.tab === 'tags') this.renderTags();
      else this.renderTasks();
    }

    /* ------------------------------------------------------------ Baum */

    renderTree() {
      const app = this.app;
      const tree = app.state.tree;
      const wrap = h('div', { class: 'tree', role: 'tree', tabindex: '0' });
      wrap.addEventListener('keydown', (e) => this.treeKey(e));
      wrap.append(h('button', { class: 'btn small tree-new', onclick: () => app.newPage() }, iconEl('plus', 14), ' Neue Seite'));
      const add = (nodes, depth, parent) => {
        for (const n of nodes) {
          const open = app.expanded.has(n.id);
          const row = h(
            'div',
            {
              class: 'tree-row' + (n.id === app.state.cur?.id ? ' active' : '') + (n.exists ? '' : ' virtual'),
              role: 'treeitem',
              'aria-expanded': n.children.length ? String(open) : null,
              dataset: { id: n.id },
              draggable: 'true',
              style: { paddingLeft: 8 + depth * 14 + 'px' },
              title: n.id.split(':').join(' › '),
              onclick: (e) => {
                if (e.target.closest('.twisty')) return;
                if (n.exists) app.openPage(n.id);
                else if (n.children.length) this.toggle(n.id);
                else app.openPage(n.id);
              },
              ondblclick: () => n.children.length && this.toggle(n.id),
              oncontextmenu: (e) => {
                e.preventDefault();
                this.nodeMenu(e, n);
              },
              ondragstart: (e) => {
                this.dragId = n.id;
                e.dataTransfer.setData('text/nw-page', n.id);
                e.dataTransfer.effectAllowed = 'move';
                document.body.classList.add('dragging');
              },
              ondragover: (e) => {
                if (!this.dragId || this.dragId === n.id || n.id.startsWith(this.dragId + ':')) return;
                e.preventDefault();
                e.currentTarget.classList.add('drop');
              },
              ondragleave: (e) => e.currentTarget.classList.remove('drop'),
              ondrop: (e) => {
                e.preventDefault();
                e.stopPropagation();
                e.currentTarget.classList.remove('drop');
                const id = this.dragId;
                this.dragId = null;
                document.body.classList.remove('dragging');
                if (id && id !== n.id) {
                  app.expanded.add(n.id);
                  app.moveTo(id, n.id + ':' + P.leafOf(id));
                }
              },
            },
            h(
              'span',
              {
                class: 'twisty' + (n.children.length ? '' : ' none'),
                onclick: () => this.toggle(n.id),
              },
              n.children.length ? iconEl(open ? 'chevronDown' : 'chevronRight', 13) : null
            ),
            iconEl(n.exists ? 'file' : 'folder', 15, 'node-ic'),
            h('span', { class: 'tree-label' }, n.name),
            n.children.length ? h('span', { class: 'tree-count' }, String(countPages(n))) : null
          );
          wrap.append(row);
          if (n.children.length && open) add(n.children, depth + 1, n);
        }
      };
      // Aufgabenordner stehen nur im Reiter „Aufgaben“
      const pages = tree.filter((n) => n.id !== 'Aufgaben' || n.exists);
      if (!pages.length) {
        wrap.append(h('div', { class: 'sb-empty' }, 'Noch keine Seiten.', h('br'), h('button', { class: 'btn small', onclick: () => app.newPage() }, 'Erste Seite anlegen')));
      } else add(pages, 0, null);
      wrap.append(
        h('div', {
          class: 'root-drop',
          ondragover: (e) => {
            if (!this.dragId) return;
            e.preventDefault();
            e.currentTarget.classList.add('drop');
          },
          ondragleave: (e) => e.currentTarget.classList.remove('drop'),
          ondrop: (e) => {
            e.preventDefault();
            e.currentTarget.classList.remove('drop');
            const id = this.dragId;
            this.dragId = null;
            document.body.classList.remove('dragging');
            if (id && id.includes(':')) app.moveTo(id, P.leafOf(id));
          },
        }, 'Hierher ziehen: Hauptebene')
      );
      this.body.replaceChildren(wrap);
      const act = $('.tree-row.active', wrap);
      if (act) act.scrollIntoView({ block: 'nearest' });
    }

    // Im Reiter „Seiten“ alle Unterseiten, im Reiter „Aufgaben“ alle Ordner auf einmal
    foldItems() {
      if (this.tab !== 'pages' && this.tab !== 'tasks') return [];
      return [
        '-',
        { label: 'Alle einklappen', icon: 'chevronRight', action: () => this.foldAll(true) },
        { label: 'Alle ausklappen', icon: 'chevronDown', action: () => this.foldAll(false) },
      ];
    }

    foldAll(close) {
      const set = this.app.expanded;
      if (this.tab === 'tasks') {
        // gemerkt wird, was zu ist
        for (const n of this.taskFolders()) set[close ? 'add' : 'delete']('zu:' + n.id);
      } else {
        // gemerkt wird, was offen ist
        const walk = (nodes) => {
          for (const n of nodes) {
            if (n.children.length) set[close ? 'delete' : 'add'](n.id);
            walk(n.children);
          }
        };
        walk(this.app.state.tree);
      }
      this.app.persistExpanded();
      this.refresh();
    }

    toggle(id) {
      const a = this.app.expanded;
      if (a.has(id)) a.delete(id);
      else a.add(id);
      this.app.persistExpanded();
      this.renderTree();
    }

    revealCurrent() {
      const id = this.app.state.cur && this.app.state.cur.id;
      if (!id) return;
      const parts = id.split(':');
      let changed = false;
      for (let i = 1; i < parts.length; i++) {
        const anc = parts.slice(0, i).join(':');
        if (!this.app.expanded.has(anc)) {
          this.app.expanded.add(anc);
          changed = true;
        }
      }
      if (changed) this.app.persistExpanded();
    }

    treeKey(e) {
      const rows = [...this.body.querySelectorAll('.tree-row')];
      if (!rows.length) return;
      let i = rows.findIndex((r) => r.classList.contains('active'));
      const id = i >= 0 ? rows[i].dataset.id : null;
      const node = id ? this.findNode(this.app.state.tree, id) : null;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        i = Math.max(0, Math.min(rows.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)));
        this.app.openPage(rows[i].dataset.id);
      } else if (e.key === 'ArrowRight' && node && node.children.length && !this.app.expanded.has(id)) {
        e.preventDefault();
        this.toggle(id);
      } else if (e.key === 'ArrowLeft' && node) {
        e.preventDefault();
        if (node.children.length && this.app.expanded.has(id)) this.toggle(id);
        else if (P.parentOf(id)) this.app.openPage(P.parentOf(id));
      } else if (e.key === 'Delete' && id) {
        e.preventDefault();
        this.app.deletePage(id);
      }
    }

    findNode(nodes, id) {
      for (const n of nodes) {
        if (n.id === id) return n;
        const f = this.findNode(n.children, id);
        if (f) return f;
      }
      return null;
    }

    nodeMenu(e, n) {
      const app = this.app;
      NW.contextMenu(e.clientX, e.clientY, [
        n.exists ? { label: 'Öffnen', icon: 'file', action: () => app.openPage(n.id) } : { label: 'Seite anlegen', icon: 'plus', action: () => app.openPage(n.id) },
        { label: 'Neue Seite …', icon: 'plus', hint: 'Strg+N', action: () => app.newPage() },
        { label: 'Neue Unterseite …', icon: 'plus', action: () => app.newPage(n.id + ':') },
        '-',
        { label: 'Umbenennen …', icon: 'edit', hint: 'F2', action: () => app.renamePage(n.id) },
        { label: 'Verschieben nach …', icon: 'corner', action: () => app.movePrompt(n.id) },
        { label: 'Link kopieren', icon: 'link', action: () => app.copyLink(n.id) },
        { label: 'Im Dateimanager zeigen', icon: 'folder', action: () => invoke('page:reveal', n.id) },
        '-',
        { label: 'Löschen …', icon: 'trash', danger: true, action: () => app.deletePage(n.id) },
        ...this.foldItems(),
      ]);
    }

    /* ------------------------------------------------------------ Journal */

    async renderJournal() {
      const { y, m } = this.jMonth;
      const token = (this._jtok = (this._jtok || 0) + 1);
      let days = [];
      try {
        days = await invoke('journal:month', { year: y, month: m });
      } catch {
        /* ignore */
      }
      const pad = (n) => String(n).padStart(2, '0');
      const sel = this.jDay && this.jDay.startsWith(`${y}-${pad(m)}-`) ? this.jDay : null;
      let day = null;
      if (this.jDay) {
        try {
          day = await invoke('journal:day', { iso: this.jDay });
        } catch {
          /* ignore */
        }
      }
      if (token !== this._jtok || this.tab !== 'journal' || this.query.trim()) return;
      const today = new Date();
      const todayIso = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
      const first = new Date(y, m - 1, 1);
      const offset = (first.getDay() + 6) % 7; // Montag = 0
      const count = new Date(y, m, 0).getDate();
      const cur = this.app.state.cur ? this.app.state.cur.id : '';
      const grid = h('div', { class: 'cal-grid' }, ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map((d) => h('div', { class: 'cal-wd' }, d)));
      for (let i = 0; i < offset; i++) grid.append(h('div', { class: 'cal-day empty' }));
      for (let d = 1; d <= count; d++) {
        const iso = `${y}-${pad(m)}-${pad(d)}`;
        const has = days.includes(d);
        grid.append(
          h(
            'button',
            {
              class: 'cal-day' + (iso === todayIso ? ' today' : '') + (has ? ' has' : '') + (sel === iso ? ' cur' : ''),
              title: new Intl.DateTimeFormat((document.documentElement.lang === 'en' ? 'en-GB' : 'de-DE'), { dateStyle: 'full' }).format(new Date(y, m - 1, d)),
              onclick: () => {
                this.jDay = iso;
                this.renderJournal();
              },
            },
            String(d)
          )
        );
      }
      const shift = (delta) => {
        const d = new Date(y, m - 1 + delta, 1);
        this.jMonth = { y: d.getFullYear(), m: d.getMonth() + 1 };
        this.renderJournal();
      };
      const parts = [
        h(
          'div',
          { class: 'cal-head' },
          h('button', { class: 'icon-btn sb-icon', title: 'Vorheriger Monat', onclick: () => shift(-1) }, iconEl('chevronRight', 15, 'flip')),
          h('div', { class: 'cal-title' }, new Intl.DateTimeFormat((document.documentElement.lang === 'en' ? 'en-GB' : 'de-DE'), { month: 'long', year: 'numeric' }).format(new Date(y, m - 1, 1))),
          h('button', { class: 'icon-btn sb-icon', title: 'Nächster Monat', onclick: () => shift(1) }, iconEl('chevronRight', 15))
        ),
        grid,
        h('div', { class: 'cal-legend' }, 'Punkt = Datum im Text [t: …] oder fällige Aufgabe')
      ];
      if (day) {
        const [yy, mm, dd] = day.iso.split('-').map(Number);
        const label = new Intl.DateTimeFormat((document.documentElement.lang === 'en' ? 'en-GB' : 'de-DE'), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(yy, mm - 1, dd));
        const tasks = day.entries.filter((e) => e.kind === 'task');
        const dates = day.entries.filter((e) => e.kind === 'date');
        const input = h('input', {
          class: 'day-add',
          placeholder: 'Aufgabe für diesen Tag … (Enter)',
          onkeydown: async (e) => {
            if (e.key !== 'Enter' || !e.currentTarget.value.trim()) return;
            const val = e.currentTarget.value;
            e.currentTarget.disabled = true;
            try {
              await this.app.flushSave();
              await invoke('task:add', { id: 'Aufgaben:Allgemein', text: `${val} [d: ${day.iso}]` });
              await this.app.refreshIndex();
              await this.app.afterExternalWrite('Aufgaben:Allgemein');
            } catch (err) {
              toast(err.message, { kind: 'error' });
            }
            this.renderJournal();
          },
        });
        parts.push(h('div', { class: 'sb-section' }, label), input);
        if (tasks.length) {
          parts.push(h('div', { class: 'day-sub' }, 'Aufgaben'));
          for (const t of tasks) parts.push(this.taskRowEl({ id: t.id, line: t.line, text: t.rawText, done: t.done, due: day.iso, implicit: t.onDayPage }, { showPage: !t.onDayPage, refresh: () => this.renderJournal() }));
        }
        if (dates.length) {
          parts.push(
            h('div', { class: 'day-sub' }, 'Einträge mit Datum'),
            h(
              'div',
              { class: 'list day-entries' },
              dates.map((e) =>
                h(
                  'button',
                  { class: 'list-row', title: e.id.split(':').join(' › '), onclick: () => this.app.openPage(e.id, { line: e.line }) },
                  iconEl('file', 14),
                  h('span', null, h('b', null, e.text || e.name), h('small', null, e.id.split(':').join(' › ')))
                )
              )
            )
          );
        }
        if (!tasks.length && !dates.length) parts.push(h('div', { class: 'sb-empty small' }, 'Noch nichts für diesen Tag.', h('br'), 'Schreibe oben eine Aufgabe oder „[t: ' + `${pad(dd)}.${pad(mm)}.${yy}` + ']“ in eine Seite.'));
      }
      this.body.replaceChildren(h('div', { class: 'journal' }, ...parts));
    }

    /* ------------------------------------------------------------ Tags */

    async renderTags() {
      let tags = [];
      try {
        tags = await invoke('tags:list');
      } catch {
        /* ignore */
      }
      if (this.tab !== 'tags' || this.query.trim()) return;
      this.body.replaceChildren(
        tags.length
          ? h('div', { class: 'tag-cloud' }, tags.map((t) => h('button', { class: 'tag-chip', onclick: () => this.setSearch('#' + t.tag) }, '#' + t.tag, h('span', null, String(t.count)))))
          : h('div', { class: 'sb-empty' }, 'Noch keine Tags.', h('br'), h('small', null, 'Schreibe #tag oder @tag in eine Seite.'))
      );
    }

    /* ------------------------------------------------------------ Aufgaben */

    // Eine Aufgabenzeile: Häkchen, Text (Klick springt zur Stelle), Fälligkeit (Klick ändert das Datum)
    taskRowEl(t, { showPage = false, refresh } = {}) {
      const todayIso = iso(new Date());
      const redo = refresh || (() => this.refresh());
      const text = t.text.replace(/\s*(?:\[d:\s*\d{4}-\d{2}-\d{2}\]|📅\s*\d{4}-\d{2}-\d{2}|\[t:\s*[\d.-]+\]|\[g:\s*(?:klein|mittel|groß)\]|\[o:[^\[\]]*\])/g, '').replace(/\s*\[(?:r|wiederholt):[^\]]*\]/i, '').trim();
      const setDue = async (due) => {
        try {
          await invoke('task:setDue', { id: t.id, line: t.line, text: t.text.replace(/\s+$/, ''), due });
          await this.app.refreshIndex();
          await this.app.afterExternalWrite(t.id);
        } catch (err) {
          toast(err.message, { kind: 'error' });
        }
        redo();
      };
      const pick = (btn) => {
        const inp = h('input', { type: 'date', class: 'due-input', value: t.due || todayIso, onchange: (e) => e.target.value && setDue(e.target.value), onblur: () => inp.remove() });
        btn.after(inp);
        try {
          inp.showPicker();
        } catch {
          inp.focus();
        }
      };
      const label = t.due ? new Intl.DateTimeFormat((document.documentElement.lang === 'en' ? 'en-GB' : 'de-DE'), { day: 'numeric', month: 'short' }).format(new Date(t.due + 'T12:00:00')) : null;
      const cls = !t.due ? '' : t.due < todayIso ? 'overdue' : t.due === todayIso ? 'today' : '';
      const chip = h(
        'button',
        { class: 'due ' + cls + (t.due ? '' : ' none'), title: t.due ? 'Datum ändern' : 'Datum zuordnen', onclick: (e) => pick(e.currentTarget) },
        label || '+ Datum'
      );
      const size = (/\[g:\s*(klein|mittel|groß)\]/.exec(t.text) || [])[1] || '';
      const setSize = async (value) => {
        try {
          await this.app.flushSave();
          await invoke('task:setSize', { id: t.id, line: t.line, text: t.text, size: value });
          await this.app.refreshIndex();
          await this.app.afterExternalWrite(t.id);
        } catch (err) {
          toast(err.message, { kind: 'error' });
        }
        redo();
      };
      const sizes = [['klein', '1–2 h'], ['mittel', '4 h'], ['groß', '8–16 h']].map(([name, hint]) => ({ label: name, hint, action: () => setSize(name) }));
      const sizeChip = h(
        'button',
        {
          class: 'due size' + (size ? '' : ' none'),
          title: 'Größe',
          onclick: (e) => {
            const r = e.currentTarget.getBoundingClientRect();
            e.stopPropagation();
            NW.contextMenu(r.left, r.bottom + 4, [...sizes, '-', { label: 'Ohne Größe', action: () => setSize('') }]);
          },
        },
        size || '+ Größe'
      );
      return h(
        'div',
        {
          class: 'task-row' + (t.done ? ' done' : ''),
          draggable: 'true',
          ondragstart: (e) => {
            this.dragTask = t;
            e.dataTransfer.setData('text/nw-task', t.id);
            e.dataTransfer.effectAllowed = 'move';
          },
          ondragend: () => (this.dragTask = null),
          oncontextmenu: (e) => {
            e.preventDefault();
            const others = this.taskFolders().filter((n) => n.id !== t.id && n.id !== this.folderOf(t));
            NW.contextMenu(e.clientX, e.clientY, [
              { label: 'Verschieben in Ordner:', disabled: true },
              ...others.map((n) => ({ label: n.name, icon: 'folder', action: () => this.moveTask(t, n.id) })),
              { label: 'Neuer Ordner …', icon: 'plus', action: () => this.newTaskFolder(t) },
              ...(t.folder ? [{ label: 'Aus Ordner nehmen', action: () => this.moveTask(t, '') }] : []),
              '-',
              { label: 'Größe:', disabled: true },
              ...sizes,
              { label: 'Ohne Größe', action: () => setSize('') },
              '-',
              { label: 'Seite öffnen', icon: 'file', action: () => this.app.openPage(t.id, { line: t.line }) },
            ]);
          },
        },
        h('input', {
          type: 'checkbox',
          checked: t.done,
          onchange: async (e) => {
            e.target.disabled = true;
            try {
              const r = await invoke('page:toggleTask', { id: t.id, line: t.line, text: t.text });
              if (r && r.recurred) toast('Wiederholt sich – nächster Termin: ' + new Date(r.due + 'T12:00:00').toLocaleDateString((document.documentElement.lang === 'en' ? 'en-GB' : 'de-DE')), { ms: 3000 });
              await this.app.refreshIndex();
              await this.app.afterExternalWrite(t.id);
            } catch (err) {
              toast(err.message, { kind: 'error' });
            }
            redo();
          },
        }),
        h('span', { class: 'task-text', onclick: () => this.app.openPage(t.id, { line: t.line }) }, text, showPage ? h('small', { class: 'task-where' }, (/^Journal:(\d{4}):(\d{2}):(\d{2})$/.exec(t.id) || []).length ? t.id.replace(/^Journal:(\d{4}):(\d{2}):(\d{2})$/, 'Tagesseite $3.$2.$1') : t.id.split(':').join(' › ')) : null),
        t.recur ? h('span', { class: 'due-note', title: 'Wiederholt sich: ' + t.recur }, '↻') : null,
        t.due && t.implicit ? h('span', { class: 'due-note', title: 'Datum der Tagesseite' }) : null,
        h('span', { class: 'task-chips' }, sizeChip, chip)
      );
    }

    /* ------------------------------------------------------------ Aufgabenordner */

    // Ein Ordner ist eine Seite unter „Aufgaben“
    taskFolders() {
      const root = this.findNode(this.app.state.tree, 'Aufgaben');
      return root ? root.children.filter((n) => n.exists) : [];
    }

    // Ordner, unter dem eine Aufgabe steht: ihre eigene Ordnerseite oder der Vermerk [o: …]
    folderOf(t) {
      const want = t.folder && ('Aufgaben:' + t.folder).toLowerCase();
      return this.taskFolders().find((n) => n.id === t.id || n.id.toLowerCase() === want)?.id || null;
    }

    async moveTask(t, target) {
      try {
        await this.app.flushSave();
        await invoke('task:move', { id: t.id, line: t.line, text: t.text, target });
        await this.app.refreshIndex();
        await this.app.afterExternalWrite(t.id);
        if (target) await this.app.afterExternalWrite(target);
      } catch (e) {
        toast(e.message, { kind: 'error' });
      }
      this.refresh();
    }

    async newTaskFolder(task) {
      const name = await NW.prompt({
        title: 'Neuer Aufgabenordner',
        label: 'Name des Ordners',
        okText: 'Anlegen',
        validate: (v) => (P.sanitizeName(v) && !v.includes(':') ? null : 'Bitte einen Namen ohne „:“ eingeben.'),
      });
      if (name == null) return;
      const clean = P.sanitizeName(name);
      try {
        await invoke('page:create', { id: 'Aufgaben:' + clean });
        await this.app.refreshIndex();
      } catch (e) {
        return toast(e.message, { kind: 'error' });
      }
      if (task) return this.moveTask(task, 'Aufgaben:' + clean);
      if (this.app.expanded.delete('zu:Aufgaben:' + clean)) this.app.persistExpanded();
      this.focusFolder = 'Aufgaben:' + clean;
      if (this.tab === 'tasks') this.renderTasks();
      else this.setTab('tasks');
    }

    folderEl(node, list) {
      const id = node.id;
      const key = 'zu:' + id; // eingeklappt, wird je Notizbuch gemerkt
      const closed = this.app.expanded.has(key);
      const fold = () => {
        // nicht toggle(): das zeichnet den Seitenbaum
        if (closed) this.app.expanded.delete(key);
        else this.app.expanded.add(key);
        this.app.persistExpanded();
        this.renderTasks();
      };
      const input = h('input', {
        type: 'text',
        class: 'folder-input',
        placeholder: 'Neue Aufgabe … (Enter)',
        value: this.drafts[id] || '',
        dataset: { folder: id },
        oninput: () => (this.drafts[id] = input.value),
        onfocus: () => (this.focusFolder = id),
        onkeydown: async (e) => {
          if (e.key !== 'Enter' || !input.value.trim()) return;
          const text = input.value;
          input.value = '';
          delete this.drafts[id];
          this.focusFolder = id;
          try {
            await this.app.flushSave();
            await invoke('task:add', { id, text });
            await this.app.refreshIndex();
            await this.app.afterExternalWrite(id);
          } catch (err) {
            input.value = this.drafts[id] = text;
            return toast(err.message, { kind: 'error' });
          }
          this.renderTasks();
        },
      });
      const head = h(
        'button',
        {
          class: 'folder-head',
          'aria-expanded': String(!closed),
          onclick: fold,
          oncontextmenu: (e) => {
            e.preventDefault();
            NW.contextMenu(e.clientX, e.clientY, [
              { label: 'Als Seite öffnen', icon: 'file', action: () => this.app.openPage(id) },
              { label: 'Umbenennen …', icon: 'edit', action: () => this.app.renamePage(id) },
              { label: 'Löschen …', icon: 'trash', danger: true, action: () => this.app.deletePage(id) },
              ...this.foldItems(),
            ]);
          },
        },
        iconEl(closed ? 'chevronRight' : 'chevronDown', 13),
        iconEl('folder', 14),
        h('span', { class: 'folder-name' }, node.name),
        h('span', { class: 'tree-count' }, String(list.filter((t) => !t.done).length))
      );
      const box = h(
        'div',
        {
          class: 'task-folder',
          ondragover: (e) => {
            if (!this.dragTask || this.dragTask.id === id) return;
            e.preventDefault();
            box.classList.add('drop');
          },
          ondragleave: (e) => !box.contains(e.relatedTarget) && box.classList.remove('drop'),
          ondrop: (e) => {
            e.preventDefault();
            box.classList.remove('drop');
            if (this.dragTask) this.moveTask(this.dragTask, id);
          },
        },
        head,
        closed ? null : list.map((t) => this.taskRowEl(t, { showPage: t.id !== id })),
        closed ? null : input
      );
      return box;
    }

    async renderTasks() {
      let tasks = [];
      try {
        tasks = await invoke('tasks:list', { includeDone: this.showDone });
      } catch {
        /* ignore */
      }
      if (this.tab !== 'tasks' || this.query.trim()) return;
      const mode = (this.app.state.settings.taskGroup || 'date') === 'page' ? 'page' : 'date';
      const todayIso = iso(new Date());
      const addDays = (n) => {
        const d = new Date();
        d.setDate(d.getDate() + n);
        return iso(d);
      };
      const rows = [];
      const folders = this.taskFolders();
      const folderEls = folders.map((n) => this.folderEl(n, tasks.filter((t) => this.folderOf(t) === n.id)));
      tasks = tasks.filter((t) => !this.folderOf(t));
      if (mode === 'page') {
        const groups = new Map();
        for (const t of tasks) {
          if (!groups.has(t.id)) groups.set(t.id, []);
          groups.get(t.id).push(t);
        }
        for (const [id, list] of groups) {
          rows.push(h('button', { class: 'task-page', onclick: () => this.app.openPage(id) }, iconEl('file', 13), id.split(':').join(' › ')));
          for (const t of list) rows.push(this.taskRowEl(t));
        }
      } else {
        const order = ['Überfällig', 'Heute', 'Morgen', 'Diese Woche', 'Später', 'Ohne Datum', 'Erledigt'];
        const buckets = new Map(order.map((k) => [k, []]));
        for (const t of tasks) {
          let k;
          if (t.done) k = 'Erledigt';
          else if (!t.due) k = 'Ohne Datum';
          else if (t.due < todayIso) k = 'Überfällig';
          else if (t.due === todayIso) k = 'Heute';
          else if (t.due === addDays(1)) k = 'Morgen';
          else if (t.due <= addDays(7)) k = 'Diese Woche';
          else k = 'Später';
          buckets.get(k).push(t);
        }
        for (const k of order) {
          const list = buckets.get(k);
          if (!list.length) continue;
          list.sort((x, y) => (x.due || '9') < (y.due || '9') ? -1 : (x.due || '9') > (y.due || '9') ? 1 : 0);
          rows.push(h('div', { class: 'task-page static' + (k === 'Überfällig' ? ' overdue' : '') }, `${k} (${list.length})`));
          for (const t of list) rows.push(this.taskRowEl(t, { showPage: true }));
        }
      }
      const setMode = (m) => {
        this.app.setSetting({ taskGroup: m });
        this.renderTasks();
      };
      // Wer gerade in einem Ordnerfeld tippt, bleibt auch nach dem Neuzeichnen dort
      this.focusFolder = document.activeElement?.dataset?.folder || this.focusFolder;
      this.body.replaceChildren(
        h(
          'div',
          { class: 'tasks' },
          h('button', { class: 'btn small tree-new', onclick: () => this.newTaskFolder() }, iconEl('folder', 14), ' Neuer Ordner'),
          folderEls,
          h(
            'div',
            { class: 'task-tools' },
            h('div', { class: 'tgl' }, ['date', 'page'].map((m) => h('button', { class: 'tgl-btn' + (mode === m ? ' active' : ''), onclick: () => setMode(m) }, m === 'date' ? 'Nach Datum' : 'Nach Seite'))),
            h('label', { class: 'opt small' }, h('input', { type: 'checkbox', checked: this.showDone, onchange: (e) => { this.showDone = e.target.checked; this.renderTasks(); } }), 'Erledigte')
          ),
          rows.length || folderEls.length ? rows : h('div', { class: 'sb-empty' }, 'Keine offenen Aufgaben. 🎉', h('br'), h('small', null, 'Mit „- [ ] Text“ legst du Aufgaben an; „[d: 2026-12-24]“ setzt ein Datum. Im Reiter Kalender legst du Aufgaben direkt für einen Tag an.'))
        )
      );
      if (this.focusFolder) this.body.querySelector(`[data-folder="${CSS.escape(this.focusFolder)}"]`)?.focus();
      this.focusFolder = null;
    }

    /* ------------------------------------------------------------ Suche */

    async runSearch() {
      const q = this.query.trim();
      if (!q) return this.refresh();
      let res;
      try {
        res = await invoke('search:query', q);
      } catch (e) {
        return toast(e.message, { kind: 'error' });
      }
      if (q !== this.query.trim()) return;
      this.lastTerms = res.terms || [];
      const results = res.results || [];
      this.firstResult = results[0] ? { id: results[0].id, line: results[0].snippets[0] ? results[0].snippets[0].line : undefined } : null;
      const head = h('div', { class: 'search-head' }, h('span', null, results.length ? `${res.total} Treffer` : 'Keine Treffer'), h('button', { class: 'link-btn', onclick: () => this.clearSearch() }, 'Zurücksetzen'));
      const list = results.map((r) =>
        h(
          'div',
          { class: 'result', onclick: () => this.app.openPage(r.id, { terms: res.terms, line: r.snippets[0] && r.snippets[0].line }) },
          h('div', { class: 'result-title' }, iconEl('file', 14), h('b', null, r.name), r.id.includes(':') ? h('small', null, r.id.split(':').slice(0, -1).join(' › ')) : null),
          r.snippets.map((s) => h('div', { class: 'snippet', onclick: (ev) => { ev.stopPropagation(); this.app.openPage(r.id, { terms: res.terms, line: s.line }); } }, NW.highlight(s.text, s.ranges)))
        )
      );
      this.body.replaceChildren(h('div', { class: 'search' }, head, list.length ? list : h('div', { class: 'sb-empty small' }, 'Tipp: #tag sucht nach Tags, "genaue Phrase" in Anführungszeichen, -wort schließt aus. Filter: hat:offen · datum:heute · datum:woche · in:Projekte · geändert:7t')));
    }
  }

  function countPages(n) {
    let c = 0;
    for (const ch of n.children) c += (ch.exists ? 1 : 0) + countPages(ch);
    return c;
  }

  NW.Sidebar = Sidebar;
})(window.NW);
