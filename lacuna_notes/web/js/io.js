/* Import-Dialog (Markdown/Obsidian/Logseq, Dokumente, Word aufteilen) und Export-Dialog (Word / SQLite). */
window.NW = window.NW || {};
(function (NW) {
  const { h, iconEl, modal, toast, escapeHtml } = NW;
  const invoke = (c, p) => window.electron.invoke(c, p);

  /* ------------------------------------------------------------ Import */

  async function importDialog({ hasNotebook, notebookName }) {
    const sources = await invoke('import:list');
    const state = { type: null, paths: [], mode: hasNotebook ? 'current' : 'new', picker: null };
    const grid = h('div', { class: 'imp-grid' });
    const detail = h('div', { class: 'imp-detail' });
    const err = h('div', { class: 'field-error' });
    let result = null;
    const closeDialog = () => grid.closest('.modal').querySelector('.modal-foot .btn').click();

    const cards = sources.map((s) => ({ id: s.id, label: s.label, description: s.description, src: s }));
    let previewInfo = null; // { text, error }

    const drawGrid = () =>
      grid.replaceChildren(
        ...cards.map((c) =>
          h(
            'button',
            {
              class: 'imp-card' + (state.type === c.id ? ' sel' : ''),
              type: 'button',
              dataset: { src: c.id },
              onclick: () => {
                state.type = c.id;
                state.paths = [];
                previewInfo = null;
                drawGrid();
                drawDetail();
              },
            },
            h('b', null, c.label),
            h('small', null, c.description)
          )
        )
      );

    const nameInput = h('input', { class: 'field', type: 'text', placeholder: 'Name', spellcheck: 'false' });
    const nsInput = h('input', { class: 'field', type: 'text', spellcheck: 'false' });

    async function pick(kind, s) {
      const paths = await invoke('dialog:pick', {
        title: kind === 'folder' ? `${s.label}: Ordner wählen` : `${s.label}: Datei wählen`,
        kind,
        exts: s.exts,
        multi: !!s.multi && kind === 'file',
      });
      if (!paths.length) return;
      state.paths = paths;
      err.textContent = '';
      if (!nameInput.value) nameInput.value = s.label + '-Import';
      previewInfo = { text: 'Prüfe Quelle …' };
      drawDetail();
      try {
        const pv = await invoke('import:preview', { type: s.id, paths });
        const mb = pv.bytes >= 1e6 ? ` (${(pv.bytes / 1e6).toLocaleString('de-DE', { maximumFractionDigits: 0 })} MB)` : '';
        previewInfo = { text: `Vorschau: ${pv.pages} Seiten, ${pv.files} weitere Dateien${mb}${''}.`, empty: pv.pages === 0 };
      } catch (e) {
        previewInfo = { text: e.message, error: true };
      }
      drawDetail();
    }

    function drawDetail() {
      const card = cards.find((c) => c.id === state.type);
      if (!card) {
        detail.replaceChildren(h('p', { class: 'field-hint' }, 'Wähle oben das Programm, aus dem du wechselst.'));
        return;
      }
      const s = card.src;
      if (!nsInput.value || nsInput.dataset.auto === '1') {
        nsInput.value = s.base;
        nsInput.dataset.auto = '1';
      }
      const pickers = s.pick.map((k) => h('button', { class: 'btn', type: 'button', onclick: () => pick(k, s) }, iconEl('folder', 14), k === 'folder' ? ' Ordner wählen …' : s.multi ? ' Dateien wählen …' : ' Datei wählen …'));
      detail.replaceChildren(
        h('p', { class: 'field-hint', style: { marginTop: 0 } }, s.help),
        h('div', { class: 'imp-pick' }, ...pickers),
        state.paths.length
          ? h('div', { class: 'imp-paths' }, ...state.paths.slice(0, 6).map((p) => h('div', { class: 'src-label' }, p)), state.paths.length > 6 ? h('small', { class: 'muted' }, `… und ${state.paths.length - 6} weitere`) : null)
          : h('div', { class: 'src-label muted' }, 'Noch nichts gewählt'),
        previewInfo ? h('div', { class: 'imp-preview' + (previewInfo.error || previewInfo.empty ? ' bad' : ''), dataset: { role: 'preview' } }, previewInfo.text) : null,
        h('label', { class: 'field-label', style: { marginTop: '14px' } }, 'Ziel'),
        hasNotebook
          ? h(
              'div',
              { class: 'imp-targets' },
              h('label', { class: 'loc-item' + (state.mode === 'current' ? ' sel' : '') }, h('input', { type: 'radio', name: 'tmode', checked: state.mode === 'current', onchange: () => ((state.mode = 'current'), drawDetail()) }), h('span', { class: 'loc-text' }, h('b', null, `In „${notebookName}“ importieren`), h('small', null, 'Die Seiten landen in einem eigenen Namensraum – nichts wird überschrieben.'))),
              h('label', { class: 'loc-item' + (state.mode === 'new' ? ' sel' : '') }, h('input', { type: 'radio', name: 'tmode', checked: state.mode === 'new', onchange: () => ((state.mode = 'new'), drawDetail()) }), h('span', { class: 'loc-text' }, h('b', null, 'Als neues Notizbuch anlegen'), h('small', null, 'Ordnerstruktur bleibt wie in der Quelle.')))
            )
          : null,
        state.mode === 'current'
          ? h('div', null, h('label', { class: 'field-label', style: { marginTop: '10px' } }, 'Namensraum für den Import'), nsInput)
          : h('div', null, h('label', { class: 'field-label', style: { marginTop: '10px' } }, 'Name des neuen Notizbuchs'), nameInput, h('label', { class: 'field-label', style: { marginTop: '14px' } }, 'Speicherort'), state.picker ? state.picker.el : h('div', { class: 'muted' }, 'Lade …'))
      );
    }

    nsInput.addEventListener('input', () => (nsInput.dataset.auto = '0'));
    NW.dialogs.locationPicker().then((p) => {
      state.picker = p;
      drawDetail();
    });

    drawGrid();
    drawDetail();
    await modal({
      title: 'Notizen importieren',
      width: 700,
      body: h('div', null, h('p', { class: 'field-hint', style: { marginTop: 0 } }, 'Wechsle von einem anderen Programm. Deine Originaldaten bleiben unverändert.'), grid, detail, err),
      buttons: [
        { label: 'Abbrechen', value: null },
        {
          label: 'Importieren',
          kind: 'primary',
          value: 'ok',
          onclick: async (a) => {
            if (!state.type) {
              err.textContent = 'Bitte zuerst ein Programm wählen.';
              return false;
            }
            if (!state.paths.length) {
              err.textContent = 'Bitte zuerst die Quelle (Datei oder Ordner) wählen.';
              return false;
            }
            if (state.mode === 'new' && !nameInput.value.trim()) {
              err.textContent = 'Bitte einen Namen für das neue Notizbuch eingeben.';
              return false;
            }
            const btn = a.el.querySelector('.btn.primary');
            btn.disabled = true;
            btn.textContent = 'Importiere …';
            try {
              const target = state.mode === 'new' ? { mode: 'new', name: nameInput.value, location: state.picker && state.picker.value } : { mode: 'current', namespace: nsInput.value.trim() };
              result = await invoke('import:run', { type: state.type, paths: state.paths, target });
            } catch (e) {
              err.textContent = e.message;
              btn.disabled = false;
              btn.textContent = 'Importieren';
              return false;
            }
          },
        },
      ],
    });
    return result;
  }

  async function report(stats, title = 'Import abgeschlossen') {
    const w = stats.warnings || [];
    await modal({
      title,
      width: 560,
      body: h(
        'div',
        null,
        h('p', { style: { marginTop: 0 } }, `${stats.pages} Seiten und ${stats.files} weitere Dateien wurden übernommen.`),
        w.length ? h('p', { class: 'field-hint' }, `${w.length} Hinweis${w.length === 1 ? '' : 'e'}:`) : h('p', { class: 'field-hint' }, 'Es gab keine Probleme.'),
        w.length ? h('pre', { class: 'imp-warn' }, w.join('\n')) : null
      ),
      buttons: [{ label: 'Fertig', kind: 'primary', value: 'ok' }],
    });
  }

  /* ------------------------------------------------------------ Export */

  // Jeweils das ganze Notizbuch in EINER Datei
  const FORMATS = [
    { id: 'docx', label: 'Word-Dokument (.docx)', description: 'Der ganze Seitenbaum als Überschriften in einer Datei.' },
    { id: 'odt', label: 'LibreOffice-Dokument (.odt)', description: 'Dasselbe für LibreOffice Writer.' },
    { id: 'pdf', label: 'PDF', description: 'Öffnet die Druckansicht. Dort „Als PDF speichern“ wählen.' },
  ];

  // Liefert { fmt } oder null
  async function exportDialog({ pageCount = 0 } = {}) {
    let chosen = null;
    const cards = h(
      'div',
      { class: 'imp-grid one' },
      ...FORMATS.map((f) =>
        h(
          'button',
          {
            class: 'imp-card',
            type: 'button',
            dataset: { fmt: f.id },
            onclick: (e) => {
              chosen = { fmt: f.id };
              e.currentTarget.closest('.modal').querySelector('.modal-foot .btn').click();
            },
          },
          h('b', null, f.label),
          h('small', null, f.description)
        )
      )
    );
    await modal({
      title: `Notizbuch exportieren (${pageCount} Seiten)`,
      width: 560,
      body: cards,
      buttons: [{ label: 'Abbrechen', value: null }],
    });
    return chosen;
  }

  NW.io = { importDialog, exportDialog, report, FORMATS };
})(window.NW);
