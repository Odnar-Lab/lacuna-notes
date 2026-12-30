/* Hauptlogik der Oberfläche. */
(function () {
  const NW = window.NW;
  const { $, $$, h, iconEl, setIcon, toast, debounce } = NW;
  const P = window.NWParse;
  const invoke = (c, p) => window.electron.invoke(c, p);

  const state = {
    settings: {},
    nb: null,
    pages: [],
    tree: [],
    resolver: new P.Resolver([]),
    cur: null, // { id, exists, content, hash, dirty }
    nav: { stack: [], i: -1 },
    platform: 'linux',
    version: '',
  };
  const app = { state, expanded: new Set() };
  NW.app = app;

  let editor; // Fassade über Quelltext-Editor und Live-Ansicht
  let src, live;
  let sidebar;
  let panel;
  let palette;
  let saveTimer = null;
  let saving = false;
  let blockSave = false;
  let dismissedConflicts = 0;

  /* ------------------------------------------------------------ Einstellungen */

  app.enterNotebook = (info) => enterNotebook(info);
  app.setSetting = (patch) => {
    Object.assign(state.settings, patch);
    return invoke('settings:set', patch).catch(() => {});
  };

  // Akzentfarbe: ohne eigene Wahl gilt das Grün aus dem Stylesheet
  function applyAccent(colour) {
    const st = document.documentElement.style;
    const names = ['--accent', '--accent-hover', '--accent-soft', '--accent-fg', '--sb-active'];
    names.forEach((n) => st.removeProperty(n));
    if (!/^#[0-9a-f]{6}$/i.test(colour || '')) return;
    const n = parseInt(colour.slice(1), 16);
    const light = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255 > 0.5;
    [colour, `color-mix(in srgb, ${colour} 85%, #000)`, `color-mix(in srgb, ${colour} 16%, var(--bg))`, light ? '#111111' : '#ffffff', colour].forEach((v, i) => st.setProperty(names[i], v));
  }

  function applySettings() {
    const s = state.settings;
    const root = document.documentElement;
    root.style.setProperty('--editor-size', (s.fontSize || 15) + 'px');
    root.style.setProperty('--sbw', (s.sidebarWidth || 280) + 'px');
    root.dataset.theme = s.theme || 'system';
    applyAccent(s.accent);
    document.body.classList.toggle('editor-mono', s.editorFont === 'mono');
    $('#app').classList.toggle('no-panel', !s.panel);
    setView(s.view === 'source' ? 'source' : 'live', { silent: true });
  }

  // Datum wählen und als [t: …] setzen; hat die Aufgabenzeile schon eins, wird es ersetzt
  function insertDate() {
    const source = state.settings.view === 'source';
    if (!source && !live.selectRendered() && !live.active) return toast('Erst in den Text klicken oder eine Stelle markieren.');
    const at = source ? src.ta.selectionEnd : live.offset();
    const before = editor.value; // Stelle jetzt merken, ein Dialog kann den offenen Absatz schließen
    const ta = source ? src.ta : live.active.ta;
    const part = ta.value.slice(ta.selectionStart, ta.selectionEnd).trim(); // markierter Text wird zur Aufgabe
    const iso = (days) => new Date(Date.now() + days * 864e5).toLocaleDateString('sv-SE');
    const german = (d) => d.split('-').reverse().join('.');
    const set = (date) => {
      const start = before.slice(0, at).lastIndexOf('\n') + 1;
      const next = before.indexOf('\n', at);
      const end = next < 0 ? before.length : next;
      const line = before.slice(start, end);
      const mark = /\[d:\s*\d{4}-\d{2}-\d{2}\]|📅\s*\d{4}-\d{2}-\d{2}|\[t:\s*[\d.-]+\]/;
      const stamp = `[t: ${date}]`;
      const space = at > start && !/\s/.test(before[at - 1]) ? ' ' : '';
      // Bei Aufgaben zählt die Zeile, nicht die Cursorstelle
      const isTask = /^\s*(?:[-*+]|\d+[.)])\s+\[[ xX]\]/.test(line);
      if (part && !part.includes('\n') && !isTask) {
        const text = part.replace(new RegExp('\\s*(?:' + mark.source + ')', 'g'), '').trim();
        const rest = before.slice(end).replace(/^\n+/, '');
        const list = /^\s*(?:[-*+]|\d+[.)])\s/.test(rest);
        editor.value = `${before.slice(0, end)}\n\n- [ ] ${text} ${stamp}\n${rest ? (list ? '' : '\n') + rest : ''}`;
        onEditorInput();
        return toast('Als Aufgabe angelegt.');
      }
      editor.value = isTask
        ? before.slice(0, start) + `${line.replace(new RegExp('\\s*(?:' + mark.source + ')', 'g'), '').replace(/\s+$/, '')} ${stamp}` + before.slice(end)
        : before.slice(0, at) + space + stamp + before.slice(at);
      onEditorInput();
    };
    const pickOwn = async () => {
      const input = h('input', { type: 'date', class: 'due-input', value: iso(0) });
      const ok = await NW.modal({ title: 'Datum wählen …', body: input, buttons: [{ label: 'Abbrechen', value: null }, { label: 'Einfügen', kind: 'primary', value: true }] });
      if (ok && input.value) set(input.value);
    };
    const r = document.querySelector('#toolbar [data-date]').getBoundingClientRect();
    NW.contextMenu(r.left, r.bottom + 4, [
      ...(part ? [{ label: 'Markiertes als Aufgabe bis:', disabled: true }, '-'] : []),
      ...[['Heute', 0], ['Morgen', 1], ['In einer Woche', 7]].map(([label, n]) => ({ label, icon: 'calendar', hint: german(iso(n)), action: () => set(iso(n)) })),
      '-',
      { label: 'Datum wählen …', action: pickOwn },
    ]);
  }

  function makeFacade() {
    const mode = () => (state.settings.view === 'source' ? 'source' : 'live');
    const target = () => (mode() === 'source' ? src : live.ensureActive());
    const f = {
      get value() {
        return mode() === 'source' ? src.value : live.getText();
      },
      set value(v) {
        if (mode() === 'source') src.value = v;
        else live.setText(v);
      },
      focus() {
        if (mode() === 'source') src.focus();
        else live.ensureActive();
      },
      resetView() {
        if (mode() === 'source') {
          src.ta.scrollTop = 0;
          src.ta.setSelectionRange(0, 0);
        } else $('#previewPane').scrollTop = 0;
      },
      snapshot() {
        return mode() === 'source' ? { pos: src.ta.selectionStart, top: src.ta.scrollTop } : live.snapshot();
      },
      restore(sn) {
        if (!sn) return;
        if (mode() === 'source') {
          const p = Math.min(sn.pos, src.ta.value.length);
          src.ta.setSelectionRange(p, p);
          src.ta.scrollTop = sn.top;
        } else live.restore(sn);
      },
    };
    for (const m of ['wrap', 'setLineKind', 'toggleTask', 'insertLink', 'insertBlock', 'insertTable', 'insertWikiLink', 'insertText', 'attachFiles', 'paint']) {
      f[m] = (...a) => target()[m](...a);
    }
    return f;
  }

  /* ------------------------------------------------------------ Start */

  async function boot() {
    const s = await invoke('state:get');
    state.settings = s.settings;
    state.platform = s.platform;
    state.version = s.version;
    document.body.classList.add('platform-' + s.platform);
    buildChrome();
    applySettings();

    window.electron.on('index-changed', onIndexChanged);
    window.electron.on('cmd', onCmd);
    window.electron.on('gdrive:status', (st) => {
      state.gd = st;
      if (st.info && state.nb && st.info.root === state.nb.root) state.nb = st.info;
      drawSyncBadge();
    });
    window.electron.on('nb:opened', (info) => enterNotebook(info));
    window.electron.on('nb:error', (m) => showBanner('nberr', 'error', m));

    if (s.notebook) await enterNotebook(s.notebook);
    else showWelcome();
  }

  function buildChrome() {
    setIcon($('#btnNewPage'), 'plus', 16);
    setIcon($('#btnTrash'), 'trash', 16);
    $('#btnBoard').replaceChildren(iconEl('columns', 16), 'Board');
    setIcon($('#btnInbox'), 'inbox', 16);
    setIcon($('#btnSettings'), 'sliders', 16);
    setIcon($('#btnBack'), 'arrowLeft', 16);
    setIcon($('#btnForward'), 'arrowRight', 16);
    setIcon($('#btnPanel'), 'panel', 16);
    setIcon($('#btnMore'), 'more', 16);
    setIcon($('#btnSource'), 'code', 16);

    const edOpts = {
      onChange: onEditorInput,
      onCursor: ({ line, col }) => ($('#statPos').textContent = `Z ${line}, S ${col}`),
      onScroll: () => {},
      onAttach: attachFile,
      getPages: () => state.pages,
      linkTextFor: (p) => app.linkTextFor(p),
    };
    src = new NW.Editor($('#editor'), edOpts);
    live = new NW.Live({
      ...edOpts,
      container: $('#preview'),
      pane: $('#previewPane'),
      ctx: () => ({ pageId: state.cur ? state.cur.id : null, resolver: state.resolver }),
    });
    editor = makeFacade();
    app.editor = editor;
    sidebar = new NW.Sidebar(app);
    sidebar.tab = state.settings.sidebarTab || 'pages';
    sidebar.renderTabs();
    app.sidebar = sidebar;
    panel = new NW.Panel(app);
    app.panel = panel;
    palette = new NW.Palette(app);
    app.palette = palette;

    buildToolbar();

    $('#btnNewPage').onclick = () => app.newPage();
    $('#btnTrash').onclick = () => NW.dialogs.trash((id) => afterRestore(id));
    $('#btnInbox').onclick = () => cmdInbox();
    $('#btnBoard').onclick = () => NW.board();
    $('#btnSettings').onclick = () => NW.dialogs.settings(state.settings, (patch) => { app.setSetting(patch); applySettings(); }, state.version);
    $('#btnBack').onclick = () => go(-1);
    $('#btnForward').onclick = () => go(1);
    $('#btnPanel').onclick = togglePanel;
    $('#btnMore').onclick = (e) => moreMenu(e.currentTarget);
    $('#nbSwitch').onclick = (e) => notebookMenu(e.currentTarget);
    $('#syncBadge').onclick = () => (state.nb && (!state.nb.provider || state.nb.direct) ? app.syncSetup() : showSyncInfo());
    $('#btnSource').onclick = cycleView;
    $('#preview').addEventListener('click', onPreviewClick);
    document.addEventListener('keydown', onGlobalKey);
    window.addEventListener('blur', () => flushSave());
    document.addEventListener('visibilitychange', () => document.hidden && flushSave());

    // Breite der Seitenleiste ändern
    const rz = $('#sbResizer');
    rz.addEventListener('mousedown', (e) => {
      e.preventDefault();
      const startX = e.clientX;
      const startW = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--sbw')) || 280;
      document.body.classList.add('resizing');
      const move = (ev) => {
        const w = Math.max(200, Math.min(520, startW + ev.clientX - startX));
        document.documentElement.style.setProperty('--sbw', w + 'px');
      };
      const up = () => {
        document.removeEventListener('mousemove', move);
        document.removeEventListener('mouseup', up);
        document.body.classList.remove('resizing');
        app.setSetting({ sidebarWidth: parseInt(getComputedStyle(document.documentElement).getPropertyValue('--sbw')) });
      };
      document.addEventListener('mousemove', move);
      document.addEventListener('mouseup', up);
    });
  }

  /* ------------------------------------------------------------ Farben und Kommentare */

  const COLOURS = {
    color: [['Rot', '#e05252'], ['Orange', '#e08a21'], ['Grün', '#1fa870'], ['Blau', '#3b82c4'], ['Lila', '#8e63ce']],
    bg: [['Gelb', '#ffff00'], ['Grün', '#a6f0b0'], ['Blau', '#a9dcff'], ['Rot', '#ffc2c2'], ['Orange', '#ffd59e']],
  };

  // Liegt eine Auswahl vor? In der Live-Ansicht zählt auch eine Markierung im fertigen Text.
  function pickText() {
    // Eine Markierung im fertigen Text geht vor einem noch offenen Absatz
    if (state.settings.view !== 'source' && !live.selectRendered() && !live.active) return false;
    const ta = state.settings.view === 'source' ? src.ta : live.active.ta;
    return ta.selectionStart !== ta.selectionEnd;
  }

  function colourMenu(ev, kind) {
    const r = ev.currentTarget.getBoundingClientRect();
    ev.stopPropagation();
    if (!pickText()) return toast('Erst Text markieren.');
    NW.contextMenu(r.left, r.bottom + 4, [
      ...COLOURS[kind].map(([label, colour]) => ({ label, swatch: colour, action: () => editor.paint(kind, colour) })),
      '-',
      { label: 'Ohne Farbe', action: () => editor.paint(kind, null) },
    ]);
  }

  async function addComment() {
    if (!state.cur) return;
    const source = state.settings.view === 'source';
    if (!source && !live.selectRendered() && !live.active) return toast('Erst in den Text klicken oder eine Stelle markieren.');
    const at = source ? src.ta.selectionEnd : live.offset();
    const before = editor.value; // die Stelle jetzt merken, der Dialog kann den offenen Absatz schließen
    const text = await NW.prompt({ title: 'Kommentar einfügen', label: 'Dein Kommentar', okText: 'Einfügen' });
    if (!text || !text.trim()) return;
    const number = 1 + Math.max(0, ...[...before.matchAll(/\[\^k(\d+)\]/g)].map((m) => Number(m[1])));
    const marked = `${before.slice(0, at)}[^k${number}]${before.slice(at)}`;
    editor.value = `${marked.replace(/\s+$/, '')}\n\n[^k${number}]: Kommentar: ${text.trim()}\n`;
    onEditorInput();
  }

  // Internetadresse: ein Fenster fragt nach der Adresse, den Rest macht das Programm
  async function addLink() {
    if (!state.cur) return;
    if (!pickText() && state.settings.view !== 'source') return toast('Erst in den Text klicken oder eine Stelle markieren.');
    const source = state.settings.view === 'source';
    const ta = source ? src.ta : live.active.ta;
    const raw = ta.value.slice(ta.selectionStart, ta.selectionEnd);
    const part = /[\n\[\]]/.test(raw) ? '' : raw.trim();
    const end = (source ? ta.selectionEnd : live.offset()) - (part ? raw.length - raw.trimEnd().length : 0);
    const start = end - part.length;
    const before = editor.value; // die Stelle jetzt merken, das Fenster kann den offenen Absatz schließen
    const isUrl = /^https?:\/\/\S+$/i.test(part);
    let url = await NW.prompt({ title: 'Internetadresse verlinken', label: 'Adresse', placeholder: 'www.beispiel.de', value: isUrl ? part : '', okText: 'Einfügen' });
    url = (url || '').trim();
    if (!url) return;
    if (/^mailto:|^[^\/\s]+@[^\/\s]+$/i.test(url)) return toast('Hier sind nur Internetadressen möglich.');
    if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
    url = url.replace(/\s/g, '%20').replace(/\(/g, '%28').replace(/\)/g, '%29');
    const label = part && !isUrl ? part : url.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');
    editor.value = `${before.slice(0, start)}[${label}](${url})${before.slice(end)}`;
    onEditorInput();
  }

  NW.addLink = addLink;

  /* ------------------------------------------------------------ Werkzeugleiste */

  // ganz rechts in der Leiste
  const atEnd = (b) => (b.classList.add('at-end'), b);

  function buildToolbar() {
    const tb = $('#toolbar');
    const fileInput = h('input', { type: 'file', multiple: true, hidden: true, onchange: (e) => { editor.attachFiles([...e.target.files]); e.target.value = ''; } });
    const btn = (icon, title, fn, text) =>
      h('button', { class: 'tb-btn' + (text ? ' text' : ''), title, onmousedown: (e) => e.preventDefault(), onclick: fn }, text ? text : iconEl(icon, 16));
    const sep = () => h('span', { class: 'tb-sep' });
    const dated = (el) => ((el.dataset.date = ''), el);
    tb.replaceChildren(
      btn('bold', 'Fett (Strg+B)', () => editor.wrap('**', '**', 'fett')),
      btn('italic', 'Kursiv (Strg+I)', () => editor.wrap('*', '*', 'kursiv')),
      btn('strike', 'Durchgestrichen (Strg+Umschalt+X)', () => editor.wrap('~~', '~~', 'durchgestrichen')),
      sep(),
      btn(null, 'Überschrift 1', () => editor.setLineKind('h1'), 'H1'),
      btn(null, 'Überschrift 2', () => editor.setLineKind('h2'), 'H2'),
      btn(null, 'Überschrift 3', () => editor.setLineKind('h3'), 'H3'),
      btn('textColor', 'Textfarbe', (e) => colourMenu(e, 'color')),
      btn('marker', 'Markieren', (e) => colourMenu(e, 'bg')),
      sep(),
      btn('list', 'Aufzählung', () => editor.setLineKind('bullet')),
      btn(null, 'Nummerierte Liste', () => editor.setLineKind('number'), '1.'),
      btn('checkSquare', 'Aufgabe (Strg+Leertaste)', () => { pickText(); editor.toggleTask(); }),
      btn('quote', 'Zitat', () => editor.setLineKind('quote')),
      sep(),
      btn('link', 'Internetadresse verlinken (Strg+K)', () => addLink()),
      btn('wiki', 'Markierten Text mit einer Seite verknüpfen (Strg+L)', () => palette.open({ mode: 'insert' })),
      dated(btn('calendar', 'Datum einfügen (Strg+J) – erscheint im Kalender', () => insertDate())),
      btn('image', 'Bild oder Datei anhängen', () => fileInput.click()),
      btn('table', 'Tabelle einfügen', () => (state.settings.view === 'source' ? editor.insertTable() : live.insertTable())),
      btn('minus', 'Trennlinie', () => editor.insertBlock('\n---\n\n')),
      atEnd(btn('comment', 'Kommentar einfügen', () => addComment())),
      fileInput
    );
  }

  /* ------------------------------------------------------------ Willkommen */

  async function showWelcome() {
    state.nb = null;
    $('#app').hidden = true;
    const el = $('#welcome');
    el.hidden = false;
    const s = await invoke('state:get');
    state.settings = s.settings;
    const recent = (s.settings.recent || []).filter(Boolean).slice(0, 3);
    el.replaceChildren(
      h(
        'div',
        { class: 'welcome-card' },
        h('div', { class: 'logo' }, iconEl('book', 34)),
        h('h1', null, 'Lacuna Notes'),
        h('p', null, 'Dein Wiki-Notizbuch: verlinkte Seiten, Kalender, Aufgaben – als einfache Markdown-Dateien, in einem Ordner Ihrer Wahl.'),
        h(
          'div',
          { class: 'welcome-actions' },
          h('button', { class: 'btn primary big', onclick: () => cmdNewNotebook() }, iconEl('plus', 16), ' Neues Notizbuch'),
          h('button', { class: 'btn big', onclick: () => cmdOpenNotebook() }, iconEl('folder', 16), ' Notizbuch öffnen'),
          h('button', { class: 'btn big', onclick: () => cmdImport() }, iconEl('download', 16), ' Notizen importieren')
        ),
        recent.length
          ? h(
              'div',
              { class: 'welcome-recent' },
              h('h3', null, 'Zuletzt geöffnet (letzte 3)'),
              recent.map((r) =>
                h(
                  'div',
                  { class: 'recent-row' },
                  h(
                    'button',
                    {
                      class: 'list-row',
                      onclick: async () => {
                        try {
                          enterNotebook(await invoke('nb:open', r.root));
                        } catch (e) {
                          toast(e.message, { kind: 'error' });
                        }
                      },
                    },
                    iconEl('book', 14),
                    h('span', null, h('b', null, r.name), h('small', null, r.root))
                  ),
                  h('button', { class: 'icon-btn', title: 'Notizbuch löschen …', onclick: () => cmdDeleteNotebook({ name: r.name, root: r.root }) }, iconEl('trash', 15))
                )
              )
            )
          : null
      )
    );
  }

  app.syncSetup = () =>
    NW.modal({
      title: 'Synchronisierung',
      width: 520,
      body: h('p', { class: 'confirm-msg' }, 'Lacuna Notes gleicht selbst nichts ab. Legen Sie das Notizbuch in einen Ordner, den OneDrive, Google Drive, Nextcloud oder Dropbox synchronisiert. Änderungen anderer Geräte erscheinen dann von selbst.'),
      buttons: [{ label: 'Schließen', kind: 'primary', value: null }],
    });


  async function cmdDeleteNotebook(rec) {
    const target = rec || (state.nb ? { name: state.nb.name, root: state.nb.root, direct: state.nb.direct } : null);
    if (!target) return;
    const isCur = state.nb && state.nb.root === target.root;
    if (isCur) await flushSave();
    const choice = await NW.dialogs.deleteNotebook({ ...target, direct: isCur && state.nb.direct });
    if (!choice) return;
    try {
      const r = await invoke('nb:delete', choice);
      toast(choice.mode === 'trash' ? `„${target.name}“ wurde in den Papierkorb verschoben.` : `„${target.name}“ wurde aus der Liste entfernt.`, { ms: 4000 });
      if (r.closed) {
        state.cur = null;
        showWelcome();
      } else if (!state.nb) showWelcome();
    } catch (e) {
      toast(e.message, { kind: 'error', ms: 7000 });
    }
  }
  app.deleteNotebook = cmdDeleteNotebook;

  async function cmdNewNotebook() {
    await flushSave();
    const info = await NW.dialogs.newNotebook();
    if (info) enterNotebook(info);
  }
  async function cmdOpenNotebook() {
    await flushSave();
    try {
      const info = await invoke('nb:openDialog');
      if (info) enterNotebook(info);
    } catch (e) {
      toast(e.message, { kind: 'error' });
    }
  }
  async function cmdImport() {
    await flushSave();
    let r;
    try {
      r = await NW.io.importDialog({ hasNotebook: !!state.nb, notebookName: state.nb && state.nb.name });
    } catch (e) {
      toast(e.message, { kind: 'error' });
      return;
    }
    if (!r) return;
    if (r.info) await enterNotebook(r.info);
    else {
      await refreshIndex();
      const first = state.pages.map((p) => p.id).filter((id) => r.namespace && id.startsWith(r.namespace + ':')).sort()[0];
      if (r.namespace) {
        const parts = r.namespace.split(':');
        for (let i = 1; i <= parts.length; i++) app.expanded.add(parts.slice(0, i).join(':'));
        app.persistExpanded();
      }
      if (first) await app.openPage(first, { push: true });
    }
    await NW.io.report(r.stats);
  }
  // Export: genau zwei Formate für das ganze Notizbuch (Word oder SQLite); ohne fmt erscheint die Auswahl
  async function cmdExport(fmt) {
    await flushSave();
    if (!fmt) {
      const c = await NW.io.exportDialog({ pageCount: state.pages.length });
      if (!c) return;
      fmt = c.fmt;
    }
    if (!['docx', 'odt', 'pdf'].includes(fmt)) return;
    try {
      toast('Exportiere … das kann bei großen Notizbüchern einen Moment dauern.', { ms: 2500 });
      const r = await invoke('export:notebook', { format: fmt });
      if (r) toast('Exportiert: ' + r.path, { ms: 6000 });
    } catch (e) {
      toast('Export fehlgeschlagen: ' + e.message, { kind: 'error' });
    }
  }
  const cmdExportNotebook = () => cmdExport();
  async function enterNotebook(info) {
    await flushSave();
    state.nb = info;
    state.cur = null;
    state.nav = { stack: [], i: -1 };
    $('#welcome').hidden = true;
    $('#app').hidden = false;
    $('#banners').replaceChildren();
    const byNb = state.settings.expandedByNb || {};
    app.expanded = new Set(byNb[info.root] || []);
    $('#nbSwitch').replaceChildren(iconEl('book', 16), h('span', { class: 'nb-name' }, info.name), iconEl('chevronDown', 14));
    drawSyncBadge();
    document.title = `${info.name} – Lacuna Notes`;
    await refreshIndex();
    const last = (state.settings.lastPage || {})[info.root];
    const start = (last && state.resolver.find(last)) || state.resolver.find('Willkommen') || (state.pages[0] && state.pages[0].id) || null;
    if (start) await app.openPage(start, { push: true });
    else renderAll();
    checkSyncConflicts();
    maybeSyncHint();
    updateInboxBadge();
  }

  function drawSyncBadge() {
    const b = $('#syncBadge');
    const info = state.nb;
    if (!info) return;
    const gd = state.gd && info.direct ? state.gd : null;
    const suffix = !gd ? '' : { syncing: ' …', ok: ' ✓', idle: ' …', offline: ' (offline)', error: ' !', auth: ' !' }[gd.state] || '';
    b.replaceChildren(iconEl(info.provider ? 'cloud' : 'folder', 14), h('span', null, (info.direct ? 'Google Drive' : info.provider || 'Lokal') + suffix));
    b.classList.toggle('cloud', !!info.provider);
    b.classList.toggle('warn', info.warning === 'gvfs');
    b.classList.toggle('err', !!gd && ['error', 'auth'].includes(gd.state));
    let tip = info.provider ? `Synchronisiert über ${info.provider}\n${info.root}` : `Lokaler Ordner\n${info.root}`;
    if (gd) tip += '\n' + ({ ok: 'Alles synchronisiert', syncing: 'Synchronisiere …', offline: 'Keine Internetverbindung', error: gd.error, auth: gd.error }[gd.state] || '') + (gd.last ? '\nZuletzt: ' + new Date(gd.last).toLocaleTimeString('de-DE') : '');
    b.title = tip;
  }

  /* ------------------------------------------------------------ Index */

  async function refreshIndex() {
    const [pages, tree] = await Promise.all([invoke('idx:list'), invoke('idx:tree')]);
    state.pages = pages;
    state.tree = tree;
    state.resolver = new P.Resolver(pages.map((p) => p.id));
    sidebar.refresh();
  }
  app.refreshIndex = refreshIndex;

  async function onIndexChanged(diff) {
    await refreshIndex();
    updateInboxBadge();
    const cur = state.cur;
    if (cur) {
      const k = P.key(cur.id);
      const inList = (l) => l.some((x) => P.key(x) === k);
      if (inList(diff.removed)) {
        if (!cur.dirty) {
          cur.exists = false;
          cur.hash = null;
          cur.content = '';
          editor.value = '';
          renderAll();
          toast('Diese Seite wurde extern gelöscht.');
        }
      } else if (inList(diff.changed) || inList(diff.added)) {
        let disk = null;
        try {
          disk = await invoke('page:read', cur.id);
        } catch {
          /* ignore */
        }
        if (disk && disk.hash !== cur.hash) {
          if (!cur.dirty) {
            reloadFrom(disk);
            toast('Seite wurde extern aktualisiert (z. B. durch die Cloud-Synchronisierung).');
          } else {
            toast('Externe Änderung an dieser Seite – beim Speichern kannst du wählen, welche Version gilt.', { ms: 6000 });
            save();
          }
        }
      }
    }
    if (panel) panel.render();
    checkSyncConflicts();
  }

  function reloadFrom(disk) {
    const snap = editor.snapshot();
    state.cur.content = disk.content;
    state.cur.hash = disk.hash;
    state.cur.exists = disk.exists;
    state.cur.dirty = false;
    editor.value = disk.content;
    renderAll({ keepScroll: true });
    editor.restore(snap);
  }

  async function updateInboxBadge() {
    const b = $('#btnInbox');
    if (!b || !state.nb) return;
    try {
      const n = (await invoke('inbox:list')).length;
      b.dataset.count = n ? String(n) : '';
      b.title = n ? `Inbox sortieren (${n} Einträge)` : 'Inbox sortieren';
    } catch {
      /* ignorieren */
    }
  }
  app.updateInboxBadge = updateInboxBadge;
  async function cmdFromTemplate() {
    await flushSave();
    const r = await NW.dialogs.fromTemplate();
    if (!r) return;
    await refreshIndex();
    await app.openPage(r.id, { push: true });
  }
  async function cmdOrphans() {
    await NW.dialogs.orphans({ onOpen: (id) => { document.querySelector('.modal-foot .btn')?.click(); app.openPage(id, { push: true }); } });
  }
  async function cmdInbox() {
    await flushSave();
    await NW.dialogs.inbox({
      pageIds: state.pages.map((p) => p.id),
      onChanged: async (to) => {
        await refreshIndex();
        if (to && state.cur && P.key(state.cur.id) === P.key(to)) await reloadCurrent();
        updateInboxBadge();
      },
    });
    updateInboxBadge();
  }

  app.showHistory = async function showHistory() {
    if (!state.cur) return;
    await flushSave();
    const cur = state.cur;
    await NW.dialogs.history({
      id: cur.id,
      current: cur.content,
      onRestore: async (text) => {
        const r = await invoke('page:write', { id: cur.id, content: text, baseHash: cur.hash, force: true });
        if (r && r.ok) await reloadCurrent();
      },
    });
  };

  async function reloadCurrent() {
    if (!state.cur) return;
    const disk = await invoke('page:read', state.cur.id);
    reloadFrom(disk);
  }

  // Nach Änderungen an einer Seite, die nicht aus dem Editor kamen (z. B. Aufgabe in der Liste abgehakt)
  app.afterExternalWrite = async (id) => {
    if (state.cur && P.key(state.cur.id) === P.key(id) && !state.cur.dirty) await reloadCurrent();
    if (panel) panel.render();
  };

  async function checkSyncConflicts() {
    if (!state.nb) return;
    try {
      const list = await invoke('sync:conflicts');
      if (!list.length) return clearBanner('sync');
      if (list.length <= dismissedConflicts) return;
      showBanner('sync', 'warn', `${list.length} mögliche Konfliktkopie${list.length > 1 ? 'n' : ''} durch die Cloud-Synchronisierung gefunden.`, [
        { label: 'Anzeigen', run: showSyncInfo },
        { label: 'Ausblenden', run: () => { dismissedConflicts = list.length; clearBanner('sync'); } },
      ]);
    } catch {
      /* ignore */
    }
  }

  async function showSyncInfo() {
    if (!state.nb) return;
    let conflicts = [];
    try {
      conflicts = await invoke('sync:conflicts');
    } catch {
      /* ignore */
    }
    NW.dialogs.syncInfo(state.nb, conflicts, {
      onSetup: () => app.syncSetup(),
      onOpen: (id) => {
        NW.$('#layer .overlay .modal-head .icon-btn')?.click();
        app.openPage(id);
      },
      onRescan: rescanNow,
    });
  }

  async function rescanNow() {
    const d = await invoke('idx:rescan');
    await refreshIndex();
    toast(d.added.length + d.changed.length + d.removed.length ? 'Änderungen übernommen.' : 'Alles aktuell.');
  }

  // Einmaliger Hinweis für Notizbücher, die nur auf diesem Gerät liegen
  function maybeSyncHint() {
    // Local-First: kein ungefragter Sync-Hinweis. Wer synchronisieren will, nutzt Datei → Synchronisierung.
    return;
    // eslint-disable-next-line no-unreachable
    if (!state.nb || state.nb.provider || state.settings.syncHintDismissed) return;
    showBanner('synchint', 'hint', 'Dieses Notizbuch liegt nur auf diesem Gerät. Möchtest du es mit deinen anderen Geräten abgleichen?', [
      { label: 'Synchronisierung einrichten', run: () => { clearBanner('synchint'); app.syncSetup(); } },
      { label: 'Nicht mehr fragen', run: () => { clearBanner('synchint'); app.setSetting({ syncHintDismissed: true }); } },
    ]);
  }

  /* ------------------------------------------------------------ Banner */

  function showBanner(id, kind, text, actions = []) {
    clearBanner(id);
    const el = h(
      'div',
      { class: 'banner ' + kind, dataset: { id } },
      iconEl(kind === 'error' ? 'alert' : 'alert', 16),
      h('span', { class: 'banner-text' }, text),
      actions.map((a) => h('button', { class: 'btn small', onclick: a.run }, a.label)),
      h('button', { class: 'icon-btn', title: 'Schließen', onclick: () => el.remove() }, iconEl('x', 14))
    );
    $('#banners').append(el);
  }
  function clearBanner(id) {
    for (const b of $$(`#banners .banner[data-id="${id}"]`)) b.remove();
  }

  /* ------------------------------------------------------------ Seiten öffnen */

  app.openPage = async function openPage(id, opts = {}) {
    if (!state.nb) return;
    const { line, anchor, push = true } = opts;
    const same = state.cur && P.key(state.cur.id) === P.key(id);
    if (same && !opts.force) {
      jump(line, anchor);
      return;
    }
    await flushSave();
    let p;
    try {
      p = await invoke('page:read', id);
    } catch (e) {
      return toast(e.message, { kind: 'error' });
    }
    state.cur = { id: p.id, exists: p.exists, content: p.content, hash: p.hash, dirty: false };
    editor.value = p.content;
    editor.resetView();
    if (push) navPush(p.id);
    app.setSetting({ lastPage: { ...(state.settings.lastPage || {}), [state.nb.root]: p.id } });
    sidebar.revealCurrent();
    sidebar.refresh();
    renderAll();
    if (line != null || anchor) setTimeout(() => jump(line, anchor), 30);
    else if (!p.exists || !p.content) editor.focus();
  };

  app.createAndOpen = async (id) => {
    try {
      await flushSave();
      const r = await invoke('page:create', { id });
      await refreshIndex();
      await app.openPage(r.id);
      if (r.created) editor.focus();
    } catch (e) {
      toast(e.message, { kind: 'error' });
    }
  };

  app.followLink = async (target) => {
    if (!state.cur) return;
    const r = state.resolver.resolve(target, state.cur.id);
    if (r.id) return app.openPage(r.id, { anchor: r.anchor });
    try {
      await flushSave();
      const made = await invoke('page:openLink', { target, from: state.cur.id });
      await refreshIndex();
      await app.openPage(made.id, { anchor: made.anchor });
      if (made.created) toast(`Neue Seite „${made.id.split(':').pop()}“ angelegt.`);
    } catch (e) {
      toast(e.message, { kind: 'error' });
    }
  };

  function navPush(id) {
    const n = state.nav;
    if (n.stack[n.i] && P.key(n.stack[n.i]) === P.key(id)) return;
    n.stack = n.stack.slice(0, n.i + 1);
    n.stack.push(id);
    if (n.stack.length > 100) n.stack.shift();
    n.i = n.stack.length - 1;
    updateNavButtons();
  }
  function go(delta) {
    const n = state.nav;
    const i = n.i + delta;
    if (i < 0 || i >= n.stack.length) return;
    n.i = i;
    updateNavButtons();
    app.openPage(n.stack[i], { push: false });
  }
  function updateNavButtons() {
    $('#btnBack').disabled = state.nav.i <= 0;
    $('#btnForward').disabled = state.nav.i >= state.nav.stack.length - 1;
  }

  app.searchTag = (tag) => {
    sidebar.setSearch('#' + tag);
  };

  /* ------------------------------------------------------------ Rendern */

  function renderAll(opts = {}) {
    renderEmptyState();
    renderPreview();
    updateStats();
    updateSaveState();
    updateNavButtons();
    if (panel) panel.render();
    if (state.cur) document.title = `${state.cur.id.split(':').pop()} – ${state.nb ? state.nb.name : ''} – Lacuna Notes`;
  }

  function renderEmptyState() {
    const el = $('#emptyState');
    const empty = !state.cur;
    el.hidden = !empty;
    $('#editorPane').hidden = empty;
    $('#previewPane').hidden = empty;
    $('#toolbar').hidden = empty;
    if (empty) {
      el.replaceChildren(
        h(
          'div',
          { class: 'empty-card' },
          iconEl('book', 40),
          h('h2', null, state.pages.length ? 'Wähle eine Seite aus' : 'Dein Notizbuch ist noch leer'),
          h('p', null, 'Lege eine neue Seite an oder suche mit Strg+P.'),
          h(
            'div',
            { class: 'welcome-actions' },
            h('button', { class: 'btn primary', onclick: () => app.newPage() }, iconEl('plus', 15), ' Neue Seite'),
          )
        )
      );
    }
  }


  const viewMode = () => (state.settings.view === 'source' ? 'source' : 'live');

  function setView(v, { silent } = {}) {
    const prev = state.settings.view === 'source' ? 'source' : 'live';
    if (state.cur && prev !== v && !silent) {
      if (v === 'source') {
        const line = live.currentLine();
        src.value = live.getText();
        state.settings.view = v;
        $('#content').classList.replace('view-live', 'view-source');
        src.goToLine(line);
      } else {
        const line = src.ta.value.slice(0, src.ta.selectionStart).split('\n').length - 1;
        live.setText(src.value);
        state.settings.view = v;
        $('#content').classList.replace('view-source', 'view-live');
        live.render();
        live.scrollToLine(line, false);
      }
    }
    state.settings.view = v;
    const c = $('#content');
    c.classList.remove('view-live', 'view-source');
    c.classList.add('view-' + v);
    $('#btnSource').classList.toggle('active', v === 'source');
    if (!silent) app.setSetting({ view: v });
  }
  function cycleView() {
    setView(viewMode() === 'live' ? 'source' : 'live');
  }
  function togglePanel() {
    const on = !state.settings.panel;
    app.setSetting({ panel: on });
    $('#app').classList.toggle('no-panel', !on);
    if (on) panel.render();
  }

  function renderPreview() {
    if (live && state.cur && viewMode() === 'live') live.rerender();
  }

  function updateStats() {
    const c = state.cur ? state.cur.content : '';
    const words = (c.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || []).length;
    $('#statWords').textContent = state.cur ? `${words} ${words === 1 ? 'Wort' : 'Wörter'}` : '';
    if (!state.cur) $('#statPos').textContent = '';
  }

  function updateSaveState(kind) {
    const el = $('#saveState');
    const cur = state.cur;
    let k = kind;
    if (!k) k = !cur ? 'none' : cur.dirty ? 'dirty' : 'saved';
    const map = {
      none: ['', ''],
      saved: ['check', 'Gespeichert'],
      dirty: ['refresh', 'Ungespeichert …'],
      saving: ['refresh', 'Speichert …'],
      conflict: ['alert', 'Konflikt'],
      error: ['alert', 'Fehler beim Speichern'],
    };
    const [ic, text] = map[k];
    el.className = 'status-item save-' + k;
    el.replaceChildren(...(ic ? [iconEl(ic, 13), h('span', null, text)] : []));
  }

  /* ------------------------------------------------------------ Bearbeiten & Speichern */

  function onEditorInput() {
    if (!state.cur) return;
    state.cur.content = editor.value;
    state.cur.dirty = true;
    updateSaveState();
    updateStats();
    if (panel) panel.renderLive();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => save(), 700);
  }

  async function flushSave() {
    clearTimeout(saveTimer);
    saveTimer = null;
    while (saving) await new Promise((r) => setTimeout(r, 30));
    if (state.cur && state.cur.dirty && !blockSave) await save();
  }
  app.flushSave = flushSave;

  async function save() {
    const cur = state.cur;
    if (!cur || !cur.dirty || blockSave) return;
    if (saving) {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(save, 150);
      return;
    }
    saving = true;
    updateSaveState('saving');
    const id = cur.id;
    const content = cur.content;
    try {
      const r = await invoke('page:write', { id, content, baseHash: cur.hash });
      if (r.conflict) {
        saving = false;
        await handleConflict(cur, content, r);
        return;
      }
      cur.hash = r.hash;
      cur.exists = true;
      if (cur.content === content) cur.dirty = false;
      if (r.created) {
        await refreshIndex();
      } else {
        derivedRefresh();
      }
      updateSaveState();
    } catch (e) {
      updateSaveState('error');
      toast('Speichern fehlgeschlagen: ' + e.message, { kind: 'error', ms: 6000 });
    } finally {
      saving = false;
      if (state.cur === cur && cur.dirty && !blockSave && !saveTimer) saveTimer = setTimeout(save, 700);
    }
  }

  const derivedRefresh = debounce(() => {
    invoke('idx:list')
      .then((pages) => {
        state.pages = pages;
        if (sidebar.tab !== 'pages' || sidebar.query) sidebar.refresh();
        if (panel) panel.render();
      })
      .catch(() => {});
  }, 800);

  async function handleConflict(cur, mine, r) {
    blockSave = true;
    updateSaveState('conflict');
    let choice;
    try {
      choice = await NW.dialogs.conflict({ id: cur.id, mine, disk: r.diskContent });
    } finally {
      blockSave = false;
    }
    try {
      if (choice === 'mine') {
        const w = await invoke('page:write', { id: cur.id, content: mine, baseHash: r.diskHash, force: true });
        cur.hash = w.hash;
        cur.dirty = cur.content !== mine;
        toast('Deine Version wurde gespeichert.');
      } else if (choice === 'both') {
        const c = await invoke('page:conflictCopy', { id: cur.id, content: mine });
        toast(`Deine Version liegt jetzt als „${c.id.split(':').pop()}“ vor.`, { ms: 7000 });
        loadDisk(cur, r);
        await refreshIndex();
      } else {
        loadDisk(cur, r);
      }
    } catch (e) {
      toast(e.message, { kind: 'error' });
    }
    updateSaveState();
    if (cur.dirty && state.cur === cur) save();
  }

  function loadDisk(cur, r) {
    cur.content = r.diskContent;
    cur.hash = r.diskHash;
    cur.dirty = false;
    cur.exists = true;
    editor.value = r.diskContent;
    renderAll({ keepScroll: true });
  }

  async function attachFile(file) {
    if (!state.cur) return null;
    if (file.size > 80 * 1024 * 1024) throw new Error('Datei ist größer als 80 MB');
    const data = new Uint8Array(await file.arrayBuffer());
    // Seite muss existieren, damit der Anhang-Ordner einen Besitzer hat
    await flushSave();
    if (!state.cur.exists) {
      state.cur.dirty = true;
      await save();
    }
    return invoke('attach:save', { id: state.cur.id, name: file.name, data });
  }

  let linking = null; // markierter Text, der zur Verknüpfung wird
  app.markLink = () => {
    linking = null;
    if (!state.cur || !pickText()) return;
    const source = state.settings.view === 'source';
    const ta = source ? src.ta : live.active.ta;
    const raw = ta.value.slice(ta.selectionStart, ta.selectionEnd);
    const text = raw.trim();
    if (!text || /[\n\[\]|]/.test(text)) return;
    const end = (source ? ta.selectionEnd : live.offset()) - (raw.length - raw.trimEnd().length);
    linking = { id: state.cur.id, before: editor.value, start: end - text.length, end, text };
  };
  app.insertLink = (target) => {
    const l = linking;
    linking = null;
    if (l && state.cur && state.cur.id === l.id) {
      editor.value = `${l.before.slice(0, l.start)}[[${target}${target === l.text ? '' : '|' + l.text}]]${l.before.slice(l.end)}`;
      return onEditorInput();
    }
    editor.focus();
    editor.insertWikiLink(target);
  };
  app.linkTextFor = (p) => {
    const same = state.pages.filter((x) => P.key(x.name) === P.key(p.name)).length;
    return same === 1 ? p.name : ':' + p.id;
  };

  /* ------------------------------------------------------------ Vorschau-Interaktion */

  function onPreviewClick(e) {
    const a = e.target.closest('a');
    if (a) {
      e.preventDefault();
      if (a.classList.contains('wikilink')) return app.followLink(a.dataset.target);
      if (a.dataset.external) return invoke('open:external', a.getAttribute('href'));
      if (a.dataset.anchor != null) return scrollToAnchor(a.dataset.anchor);
      if (a.dataset.file) return invoke('open:file', a.dataset.file).catch((err) => toast(err.message, { kind: 'error' }));
      return;
    }
    const tag = e.target.closest('.tag');
    if (tag) return app.searchTag(tag.dataset.tag);
    const img = e.target.closest('img');
    if (img && img.dataset.rel) invoke('open:file', img.dataset.rel).catch(() => {});
  }

  function scrollToAnchor(anchor) {
    const slug = NW.md.slug(decodeURIComponent(anchor));
    const el = $('#h-' + CSS.escape(slug), $('#preview'));
    if (el) el.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }

  function jump(line, anchor) {
    if (!state.cur) return;
    if (anchor) {
      const slug = NW.md.slug(anchor);
      const heads = P.parsePage(state.cur.content).headings;
      const hd = heads.find((x) => NW.md.slug(x.text) === slug);
      if (viewMode() === 'live') scrollToAnchor(anchor);
      else if (hd) src.goToLine(hd.line);
      return;
    }
    if (line == null) return;
    if (viewMode() === 'live') live.scrollToLine(line);
    else src.goToLine(line);
  }
  app.jumpToHeading = (hd) => {
    if (viewMode() !== 'live') return src.goToLine(hd.line);
    const slugs = P.parsePage(state.cur.content).headings;
    const same = slugs.filter((x) => NW.md.slug(x.text) === NW.md.slug(hd.text));
    const n = same.indexOf(slugs.find((x) => x.line === hd.line));
    const els = $$('#preview h1,#preview h2,#preview h3,#preview h4,#preview h5,#preview h6').filter((el) => el.id.startsWith('h-' + NW.md.slug(hd.text)));
    const el = els[Math.max(0, n)] || els[0];
    if (el) el.scrollIntoView({ block: 'start', behavior: 'smooth' });
  };

  /* ------------------------------------------------------------ Seiten verwalten */

  app.newPage = async (prefill = '') => {
    if (!state.nb) return;
    // Bei „Eltern:“ steht die Elternseite fest; getippt wird nur der neue Name
    const parent = prefill.endsWith(':') ? prefill.slice(0, -1) : '';
    const name = await NW.prompt({
      title: prefill ? 'Neue Unterseite' : 'Neue Seite',
      label: 'Name der Seite',
      value: parent ? '' : prefill,
      placeholder: 'z. B. Projekte:Alpha',
      hint: parent ? '↳ ' + parent.split(':').join(' › ') : 'Mit „:“ legst du Namensräume an (Projekte:Alpha liegt unter „Projekte“).',
      okText: 'Anlegen',
      validate: (v) => (P.sanitizeId(v) ? null : 'Bitte einen Namen eingeben.'),
    });
    if (name == null) return;
    app.createAndOpen(P.sanitizeId(parent ? parent + ':' + name : name));
  };

  app.renamePage = async (id) => {
    id = id || (state.cur && state.cur.id);
    if (!id) return;
    const leaf = P.leafOf(id);
    const name = await NW.prompt({
      title: 'Seite umbenennen',
      label: 'Neuer Name',
      value: leaf,
      okText: 'Umbenennen',
      hint: 'Links auf diese Seite werden automatisch angepasst.',
      validate: (v) => (v.includes(':') ? 'Der Name darf kein „:“ enthalten (zum Verschieben „Verschieben nach …“ nutzen).' : P.sanitizeName(v) ? null : 'Bitte einen Namen eingeben.'),
    });
    if (name == null || P.sanitizeName(name) === leaf) return;
    const parent = P.parentOf(id);
    app.moveTo(id, (parent ? parent + ':' : '') + P.sanitizeName(name));
  };

  app.movePrompt = async (id) => {
    const target = await NW.prompt({
      title: 'Seite verschieben',
      label: 'Neuer vollständiger Name',
      value: id,
      okText: 'Verschieben',
      hint: 'Beispiel: Archiv:2026:' + P.leafOf(id),
      validate: (v) => (P.sanitizeId(v) ? null : 'Bitte einen Namen eingeben.'),
    });
    if (target != null) app.moveTo(id, P.sanitizeId(target));
  };

  app.moveTo = async (oldId, newId) => {
    try {
      await flushSave();
      const r = await invoke('page:move', { from: oldId, to: newId });
      if (!r.moved.length) return;
      const map = new Map(r.moved);
      state.nav.stack = state.nav.stack.map((x) => map.get(x) || x);
      let curTouched = false;
      if (state.cur) {
        const to = map.get(state.cur.id);
        if (to) {
          state.cur.id = to;
          curTouched = true;
        }
        if (r.rewritten.some((x) => P.key(x) === P.key(state.cur.id))) curTouched = true;
      }
      for (const [, to] of r.moved) {
        const parts = to.split(':');
        for (let i = 1; i < parts.length; i++) app.expanded.add(parts.slice(0, i).join(':'));
      }
      app.persistExpanded();
      await refreshIndex();
      if (curTouched) await reloadCurrent();
      renderAll({ keepScroll: true });
      toast(r.rewritten.length ? `Verschoben – ${r.rewritten.length} Seite${r.rewritten.length > 1 ? 'n' : ''} mit angepassten Links.` : 'Verschoben.');
    } catch (e) {
      toast(e.message, { kind: 'error', ms: 6000 });
    }
  };

  app.deletePage = async (id) => {
    id = id || (state.cur && state.cur.id);
    if (!id) return;
    const node = sidebar.findNode(state.tree, id);
    const hasChildren = !!(node && node.children.length);
    const cb = h('input', { type: 'checkbox', checked: true });
    const body = h(
      'div',
      null,
      h('p', { class: 'confirm-msg' }, `Seite „${id.split(':').join(' › ')}“ in den Papierkorb verschieben?`),
      hasChildren ? h('label', { class: 'opt' }, cb, 'Unterseiten ebenfalls verschieben') : null,
      h('p', { class: 'field-hint' }, 'Aus dem Papierkorb kannst du die Seite jederzeit wiederherstellen.')
    );
    const ok = await NW.modal({ title: 'Seite löschen', body, buttons: [{ label: 'Abbrechen', value: null }, { label: 'In den Papierkorb', kind: 'danger', value: 'ok' }] });
    if (ok !== 'ok') return;
    try {
      await flushSave();
      const withChildren = hasChildren && cb.checked;
      await invoke('page:delete', { id, withChildren });
      const gone = state.cur && (state.cur.id === id || (withChildren && state.cur.id.startsWith(id + ':')));
      await refreshIndex();
      if (gone) {
        state.cur = null;
        const parent = P.parentOf(id);
        const fallback = parent && state.resolver.find(parent);
        if (fallback) await app.openPage(fallback);
        else {
          editor.value = '';
          renderAll();
        }
      }
      toast('In den Papierkorb verschoben.', { ms: 4000 });
    } catch (e) {
      toast(e.message, { kind: 'error' });
    }
  };

  async function afterRestore(id) {
    await refreshIndex();
    app.openPage(id);
  }

  app.copyLink = async (id) => {
    const text = `[[:${id}]]`;
    try {
      await navigator.clipboard.writeText(text);
      toast('Link kopiert: ' + text);
    } catch {
      toast('Kopieren nicht möglich', { kind: 'error' });
    }
  };

  app.persistExpanded = () => {
    if (!state.nb) return;
    const by = { ...(state.settings.expandedByNb || {}) };
    by[state.nb.root] = [...app.expanded].slice(0, 500);
    app.setSetting({ expandedByNb: by });
  };

  /* ------------------------------------------------------------ Menüs & Befehle */

  function moreMenu(anchor) {
    const r = anchor.getBoundingClientRect();
    const has = !!state.cur;
    NW.contextMenu(r.right - 220, r.bottom + 4, [
      { label: 'Umbenennen …', icon: 'edit', hint: 'F2', disabled: !has, action: () => app.renamePage() },
      { label: 'Verschieben nach …', icon: 'corner', disabled: !has, action: () => app.movePrompt(state.cur.id) },
      { label: 'Link kopieren', icon: 'link', disabled: !has, action: () => app.copyLink(state.cur.id) },
      { label: 'Versionsverlauf …', icon: 'clock', disabled: !has, action: () => app.showHistory() },
      { label: 'Im Dateimanager zeigen', icon: 'folder', disabled: !has, action: () => invoke('page:reveal', state.cur.id) },
      '-',
      { label: 'Alles exportieren (Word, LibreOffice, PDF) …', icon: 'download', action: () => cmdExport() },
      { label: 'Board …', icon: 'panel', action: () => NW.board() },
      { label: 'Schnell notieren …', icon: 'inbox', action: () => cmdCapture() },
      { label: 'Neue Seite aus Vorlage …', icon: 'plus', action: () => cmdFromTemplate() },
      { label: 'Seiten ohne Verknüpfung …', icon: 'link', action: () => cmdOrphans() },
      { label: 'Anleitung', icon: 'book', hint: 'F1', action: () => NW.dialogs.manual() },
      { label: 'Tastenkürzel', icon: 'code', action: () => NW.dialogs.help() },
      { label: 'Über Lacuna Notes', icon: 'book', action: () => NW.dialogs.about(state.version) },
      '-',
      { label: 'Löschen …', icon: 'trash', danger: true, disabled: !has, action: () => app.deletePage() },
    ]);
  }

  async function notebookMenu(anchor) {
    const s = await invoke('state:get');
    state.settings = { ...state.settings, recent: s.settings.recent };
    const r = anchor.getBoundingClientRect();
    const items = [];
    for (const rec of (s.settings.recent || []).slice(0, 6)) {
      items.push({
        label: rec.name + (state.nb && rec.root === state.nb.root ? '  ✓' : ''),
        icon: 'book',
        hint: '',
        action: async () => {
          if (state.nb && rec.root === state.nb.root) return;
          try {
            await flushSave();
            enterNotebook(await invoke('nb:open', rec.root));
          } catch (e) {
            toast(e.message, { kind: 'error' });
          }
        },
      });
    }
    if (items.length) items.push('-');
    items.push(
      { label: 'Neues Notizbuch …', icon: 'plus', action: cmdNewNotebook },
      { label: 'Notizbuch öffnen …', icon: 'folder', action: cmdOpenNotebook },
      { label: 'Notizen importieren …', icon: 'download', action: cmdImport },
      '-',
      { label: 'Ordner im Dateimanager zeigen', icon: 'folder', action: () => invoke('open:root') },
      { label: 'Dieses Notizbuch löschen …', icon: 'trash', disabled: !state.nb, action: () => cmdDeleteNotebook() }
    );
    NW.contextMenu(r.left, r.bottom + 4, items);
  }

  app.commands = () => [
    { label: 'Neue Seite', hint: 'Strg+N', run: () => app.newPage() },
    { id: 'template', label: 'Neue Seite aus Vorlage …', hint: 'Strg+Umschalt+T', run: cmdFromTemplate },
    { id: 'orphans', label: 'Seiten ohne Verknüpfung anzeigen (verwaist)', run: cmdOrphans },
    { label: 'Neue Unterseite der aktuellen Seite', hint: 'Strg+Umschalt+N', run: () => state.cur && app.newPage(state.cur.id + ':') },
    { label: 'Datum einfügen (erscheint im Kalender)', hint: 'Strg+J', run: () => insertDate() },
    { label: 'Im Notizbuch suchen', hint: 'Strg+Umschalt+F', run: () => sidebar.focusSearch() },
    { label: 'Quelltext ein-/ausblenden', hint: 'Strg+E', run: cycleView },
    { label: 'Seitenpanel ein/aus', hint: 'Strg+Umschalt+B', run: togglePanel },
    { label: 'Seite umbenennen', hint: 'F2', run: () => app.renamePage() },
    { id: 'history', label: 'Seite: Versionsverlauf (frühere Stände)', hint: 'Strg+Umschalt+H', run: () => app.showHistory() },
    { label: 'Seite löschen', run: () => app.deletePage() },
    { label: 'Link auf andere Seite einfügen', hint: 'Strg+L', run: () => palette.open({ mode: 'insert' }) },
    { label: 'Aufgaben anzeigen', run: () => sidebar.setTab('tasks') },
    { label: 'Tags anzeigen', run: () => sidebar.setTab('tags') },
    { label: 'Kalender anzeigen', run: () => sidebar.setTab('journal') },
    { label: 'Seitenbaum anzeigen', run: () => sidebar.setTab('pages') },
    { label: 'Design: hell', run: () => setTheme('light') },
    { label: 'Design: dunkel', run: () => setTheme('dark') },
    { label: 'Design: wie System', run: () => setTheme('system') },
    { label: 'Notizbuch: neu …', run: cmdNewNotebook },
    { label: 'Notizbuch: öffnen …', run: cmdOpenNotebook },
    { id: 'import', label: 'Notizen importieren (Markdown, Obsidian, Joplin, Word, LibreOffice)', run: cmdImport },
    { id: 'export-docx', label: 'Exportieren: alles als Word-Dokument (.docx)', run: () => cmdExport('docx') },
    { id: 'export-odt', label: 'Exportieren: alles als LibreOffice-Datei (.odt)', run: () => cmdExport('odt') },
    { id: 'export-pdf', label: 'Exportieren: als PDF drucken', run: () => cmdExport('pdf') },
    { label: 'Board öffnen', run: () => NW.board() },
    { label: 'Schnell notieren …', run: () => cmdCapture() },
    { id: 'inbox', label: 'Inbox sortieren (schnell erfasste Notizen)', run: cmdInbox },
    { id: 'trash', label: 'Papierkorb öffnen', run: () => NW.dialogs.trash((id) => afterRestore(id)) },
    { label: 'Notizbuch öffnen …', run: cmdOpenNotebook },
    { label: 'Neues Notizbuch …', run: cmdNewNotebook },
    { label: 'Notizbuch löschen …', run: () => cmdDeleteNotebook() },
    { label: 'Synchronisierung einrichten …', run: () => app.syncSetup() },
    { label: 'Synchronisierung: Status & Konflikte', run: showSyncInfo },
    { label: 'Synchronisierung: jetzt auf Änderungen prüfen', run: rescanNow },
    { label: 'Einstellungen', run: () => $('#btnSettings').click() },
    { label: 'Anleitung öffnen (Hilfe)', hint: 'F1', run: () => NW.dialogs.manual() },
    { label: 'Tastenkürzel anzeigen', run: () => NW.dialogs.help() },
  ];

  function setTheme(t) {
    app.setSetting({ theme: t });
    applySettings();
  }

  async function onCmd(name) {
    if (name.startsWith('theme:')) return setTheme(name.slice(6));
    if (name.startsWith('export-nb:')) return state.nb && cmdExport(name.slice(10));
    if (name === 'export-dialog') return state.nb && cmdExport();
    if (name === 'inbox-changed') {
      await refreshIndex();
      if (state.cur && state.cur.id === 'Inbox' && !state.cur.dirty) await reloadCurrent();
      return updateInboxBadge();
    }
    const map = {
      'new-page': () => app.newPage(),
      'new-notebook': cmdNewNotebook,
      'open-notebook': cmdOpenNotebook,
      import: cmdImport,
      'export-notebook': cmdExportNotebook,
      palette: () => palette.open(),
      search: () => sidebar.focusSearch(),
      'view-cycle': cycleView,
      'toggle-panel': togglePanel,
      history: () => app.showHistory(),
      template: cmdFromTemplate,
      orphans: cmdOrphans,
      inbox: cmdInbox,
      'open-root': () => invoke('open:root'),
      'delete-notebook': () => cmdDeleteNotebook(),
      'sync-setup': () => app.syncSetup(),
      'sync-status': showSyncInfo,
      'sync-scan': rescanNow,
      'sync-google': () => invoke('gdrive:syncNow').then(() => toast('Synchronisiert.', { ms: 1500 })).catch((e) => toast(e.message, { kind: 'error' })),
      help: () => NW.dialogs.help(),
      manual: () => NW.dialogs.manual(),
      about: () => NW.dialogs.about(state.version),
      'flush-and-close': async () => {
        await flushSave();
        invoke('app:closeNow').catch(() => {});
      },
    };
    if (map[name] && (state.nb || ['new-notebook', 'open-notebook', 'import', 'sync-setup', 'help', 'manual', 'about', 'flush-and-close'].includes(name))) map[name]();
  }

  function cmdCapture() {
    const text = h('textarea', { class: 'field', rows: 6, style: { width: '100%' }, placeholder: 'Gedanke festhalten …' });
    return NW.modal({
      title: 'Schnell notieren',
      width: 520,
      body: text,
      buttons: [
        { label: 'Abbrechen', value: null },
        {
          label: 'In die Inbox',
          kind: 'primary',
          value: 'ok',
          onclick: async () => {
            if (!text.value.trim()) return false;
            await flushSave();
            await invoke('inbox:capture', text.value);
            await onCmd('inbox-changed');
          },
        },
      ],
    });
  }
  app.flush = () => flushSave();

  function onGlobalKey(e) {
    if (NW.modalOpen() || palette.isOpen()) return;
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    if (!state.nb) return;
    if (mod && !e.altKey) {
      if (k === 'n') {
        e.preventDefault();
        return e.shiftKey ? state.cur && app.newPage(state.cur.id + ':') : app.newPage();
      }
      if (k === 'p') {
        e.preventDefault();
        return palette.open({ mode: e.shiftKey ? 'commands' : 'pages' });
      }
      if (k === 'f' && e.shiftKey) {
        e.preventDefault();
        return sidebar.focusSearch();
      }
      if (k === 'j' && !e.shiftKey) {
        // Im Editor hat die Taste das Datum schon eingefügt (defaultPrevented) – sonst hier nachholen.
        const handled = e.defaultPrevented;
        e.preventDefault();
        if (!handled && state.cur) insertDate();
        return;
      }
      if (k === 'e' && !e.shiftKey) {
        e.preventDefault();
        return cycleView();
      }
      if (k === 's' && !e.shiftKey) {
        e.preventDefault();
        return flushSave().then(() => state.cur && toast('Gespeichert', { ms: 1200 }));
      }
      if (k === 't' && e.shiftKey) {
        e.preventDefault();
        return cmdFromTemplate();
      }
      if (k === 'h' && e.shiftKey && state.cur) {
        e.preventDefault();
        return app.showHistory();
      }
      if (k === 'b' && e.shiftKey) {
        e.preventDefault();
        return togglePanel();
      }
      if (k === 'l' && !e.shiftKey && state.cur) {
        e.preventDefault();
        return palette.open({ mode: 'insert' });
      }
    }
    if (e.altKey && !mod && e.key === 'ArrowLeft') {
      e.preventDefault();
      return go(-1);
    }
    if (e.altKey && !mod && e.key === 'ArrowRight') {
      e.preventDefault();
      return go(1);
    }
    if (e.key === 'F1') {
      e.preventDefault();
      return NW.dialogs.manual();
    }
    if (e.key === 'F2' && state.cur) {
      e.preventDefault();
      app.renamePage();
    }
  }

  window.addEventListener('beforeunload', () => flushSave());

  boot().catch((e) => {
    document.body.append(h('pre', { style: { padding: '20px', color: 'crimson' } }, 'Startfehler: ' + (e && e.stack ? e.stack : e)));
  });
})();
