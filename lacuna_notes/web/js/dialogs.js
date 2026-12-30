/* Dialoge: Notizbuch anlegen / Papierkorb / Konflikte / Einstellungen / Hilfe. */
window.NW = window.NW || {};
(function (NW) {
  const { h, iconEl, modal, confirm, toast } = NW;
  const invoke = (c, p) => window.electron.invoke(c, p);

  /* ------------------------------------------------- Speicherort wählen */

  async function locationPicker() {
    const { folders } = await invoke('nb:suggest');
    const state = { value: null, custom: null };
    const list = h('div', { class: 'loc-list' });
    const entries = folders.map((f) => ({ path: f.path, label: f.label, provider: f.provider }));
    const preferred = entries.findIndex((e) => e.provider === 'OneDrive' || (e.provider && e.provider.startsWith('Google')));
    state.value = (entries[preferred >= 0 ? preferred : 0] || {}).path || null;

    const render = () => {
      list.replaceChildren(
        ...entries.map((e) =>
          h(
            'label',
            { class: 'loc-item' + (state.value === e.path ? ' sel' : '') },
            h('input', {
              type: 'radio',
              name: 'loc',
              checked: state.value === e.path,
              onchange: () => {
                state.value = e.path;
                render();
              },
            }),
            iconEl(e.provider ? 'cloud' : 'folder', 18),
            h('span', { class: 'loc-text' }, h('b', null, e.label), h('small', null, e.path)),
            e.provider ? h('span', { class: 'chip ok' }, 'Cloud-Sync') : null
          )
        ),
        h(
          'button',
          {
            class: 'btn small',
            type: 'button',
            onclick: async () => {
              const p = await invoke('dialog:folder', 'Speicherort wählen');
              if (!p) return;
              if (!entries.some((e) => e.path === p)) entries.push({ path: p, label: p.split(/[\\/]/).pop() || p, provider: null });
              state.value = p;
              render();
            },
          },
          iconEl('folder', 14),
          ' Anderen Ort wählen …'
        )
      );
    };
    render();
    return { el: list, get value() { return state.value; } };
  }

  /* ------------------------------------------------- Neues Notizbuch */

  async function newNotebook() {
    const picker = await locationPicker();
    const name = h('input', { class: 'field', type: 'text', value: 'Notizen', autofocus: true, spellcheck: 'false' });
    const err = h('div', { class: 'field-error' });
    const body = h(
      'div',
      null,
      h('label', { class: 'field-label' }, 'Name des Notizbuchs'),
      name,
      h('label', { class: 'field-label', style: { marginTop: '14px' } }, 'Speicherort'),
      picker.el,
      h('div', { class: 'field-hint' }, 'Tipp: Wähle einen Ordner, den OneDrive oder Google Drive auf deinem Rechner synchronisiert – dann ist das Notizbuch automatisch auf allen Geräten verfügbar. ', h('a', { href: '#', onclick: (e) => { e.preventDefault(); NW.dialogs._wantSetup = true; document.querySelector('#layer .overlay .modal-head .icon-btn')?.click(); } }, 'Hilfe bei der Einrichtung')),
      err
    );
    let result = null;
    await modal({
      title: 'Neues Notizbuch',
      body,
      width: 560,
      buttons: [
        { label: 'Abbrechen', value: null },
        {
          label: 'Notizbuch anlegen',
          kind: 'primary',
          value: 'ok',
          onclick: async () => {
            if (!name.value.trim()) {
              err.textContent = 'Bitte einen Namen eingeben.';
              return false;
            }
            if (!picker.value) {
              err.textContent = 'Bitte einen Speicherort wählen.';
              return false;
            }
            try {
              result = await invoke('nb:create', { name: name.value, location: picker.value });
            } catch (e) {
              err.textContent = e.message;
              return false;
            }
          },
        },
      ],
    });
    if (!result && NW.dialogs._wantSetup) {
      NW.dialogs._wantSetup = false;
      NW.app.syncSetup();
    }
    return result;
  }

  /* ------------------------------------------------- Notizbuch löschen */

  // Liefert { root, mode, alsoDrive } oder null
  async function deleteNotebook({ name, root, direct }) {
    let mode = 'trash';
    const typed = h('input', { class: 'field', type: 'text', placeholder: name, spellcheck: 'false', autocomplete: 'off' });
    const drive = h('input', { type: 'checkbox' });
    const err = h('div', { class: 'field-error' });
    const typedBox = h('div', null, h('label', { class: 'field-label', style: { marginTop: '12px' } }, `Zur Bestätigung den Namen „${name}“ eingeben`), typed);
    const opt = (value, label, small) =>
      h('label', { class: 'loc-item' + (mode === value ? ' sel' : ''), dataset: { mode: value } }, h('input', { type: 'radio', name: 'delmode', checked: mode === value, onchange: () => { mode = value; refresh(); } }), h('span', { class: 'loc-text' }, h('b', null, label), h('small', null, small)));
    const list = h('div', { class: 'loc-list' });
    const refresh = () => {
      list.replaceChildren(
        opt('trash', 'Notizbuch löschen', 'Der Ordner wird in den Papierkorb deines Computers verschoben und kann dort wiederhergestellt werden.'),
        opt('forget', 'Nur aus der Liste entfernen', 'Die Dateien bleiben unverändert im Ordner; du kannst das Notizbuch später wieder öffnen.')
      );
      typedBox.hidden = mode !== 'trash';
    };
    refresh();
    const body = h(
      'div',
      null,
      h('p', { class: 'confirm-msg' }, `Was soll mit dem Notizbuch „${name}“ geschehen?`),
      h('p', { class: 'field-hint', style: { marginTop: 0 } }, root),
      list,
      typedBox,
      direct ? h('label', { class: 'opt', style: { marginTop: '12px', display: 'flex', gap: '8px', alignItems: 'center' } }, drive, 'Auch die Kopie in Google Drive in den Papierkorb legen') : null,
      h('div', { class: 'note warn' }, 'Befindet sich das Notizbuch in einem Cloud-Ordner (OneDrive, Dropbox …), wird die Löschung von dessen Sync-Programm auf deine anderen Geräte übertragen.'),
      err
    );
    let result = null;
    await modal({
      title: 'Notizbuch löschen',
      body,
      width: 540,
      buttons: [
        { label: 'Abbrechen', value: null },
        {
          label: 'Fortfahren',
          kind: 'danger',
          value: 'ok',
          onclick: () => {
            if (mode === 'trash' && typed.value.trim() !== name) {
              err.textContent = 'Der eingegebene Name stimmt nicht überein.';
              return false;
            }
            result = { root, mode, alsoDrive: !!drive.checked };
          },
        },
      ],
    });
    return result;
  }

  /* ------------------------------------------------- Papierkorb */

  async function trash(onRestored) {
    const items = await invoke('trash:list');
    const list = h('div', { class: 'trash-list' });
    const draw = (rows) => {
      list.replaceChildren(
        ...(rows.length
          ? rows.map((it) =>
              h(
                'div',
                { class: 'trash-row' },
                iconEl('file', 16),
                h('div', { class: 'trash-text' }, h('b', null, it.id.split(':').join(' › ')), h('small', null, `${NW.fmtDate(Date.parse(it.deletedAt))}${it.withChildren ? ' · mit Unterseiten' : ''}`)),
                h(
                  'button',
                  {
                    class: 'btn small',
                    onclick: async () => {
                      try {
                        const r = await invoke('trash:restore', it.stamp);
                        toast(`„${r.id.split(':').pop()}“ wiederhergestellt`);
                        const left = rows.filter((x) => x.stamp !== it.stamp);
                        rows.length = 0;
                        rows.push(...left);
                        draw(rows);
                        onRestored && onRestored(r.id);
                      } catch (e) {
                        toast(e.message, { kind: 'error' });
                      }
                    },
                  },
                  'Wiederherstellen'
                )
              )
            )
          : [h('div', { class: 'empty-note' }, 'Der Papierkorb ist leer.')])
      );
    };
    draw(items);
    await modal({
      title: 'Papierkorb',
      body: list,
      width: 560,
      buttons: [
        {
          label: 'Papierkorb leeren',
          kind: 'danger',
          value: 'empty',
          onclick: async () => {
            if (!items.length) return false;
            const ok = await confirm({ title: 'Papierkorb leeren?', message: 'Alle Seiten im Papierkorb werden endgültig gelöscht.', okText: 'Endgültig löschen', danger: true });
            if (!ok) return false;
            await invoke('trash:empty');
            toast('Papierkorb geleert');
          },
        },
        { label: 'Schließen', value: null, kind: 'primary' },
      ],
    });
  }

  /* ------------------------------------------------- Versionsverlauf */

  // Zeilenweiser Vergleich (LCS); bei sehr langen Seiten ohne Hervorhebung
  function lineDiff(oldText, newText) {
    const a = oldText.split('\n');
    const b = newText.split('\n');
    if (a.length * b.length > 4e6) return b.map((t) => ({ t, k: '=' }));
    const m = a.length;
    const n = b.length;
    const L = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
    for (let i = m - 1; i >= 0; i--) for (let j = n - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    const out = [];
    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (a[i] === b[j]) (out.push({ t: a[i], k: '=' }), i++, j++);
      else if (L[i + 1][j] >= L[i][j + 1]) (out.push({ t: a[i], k: '-' }), i++);
      else (out.push({ t: b[j], k: '+' }), j++);
    }
    while (i < m) out.push({ t: a[i++], k: '-' });
    while (j < n) out.push({ t: b[j++], k: '+' });
    return out;
  }

  // Zeigt frühere Stände einer Seite. Vergleich: gelöscht (rot) = in der alten Version, hinzugefügt (grün) = nur in der aktuellen.
  async function history({ id, current, onRestore }) {
    const items = await invoke('page:history', id);
    const list = h('div', { class: 'hist-list' });
    const view = h('pre', { class: 'hist-view', dataset: { role: 'hist-view' } }, items.length ? 'Wähle links einen früheren Stand.' : '');
    let sel = null;
    const draw = () =>
      list.replaceChildren(
        ...(items.length
          ? items.map((it) =>
              h(
                'button',
                { class: 'hist-item' + (sel === it ? ' sel' : ''), type: 'button', dataset: { ts: String(it.ts) }, onclick: () => choose(it) },
                h('b', null, NW.fmtDate(it.ts)),
                h('small', null, `${Math.max(1, Math.round(it.size / 100) / 10)} kB`)
              )
            )
          : [h('div', { class: 'empty-note' }, 'Für diese Seite gibt es noch keine früheren Stände. Sie entstehen automatisch beim Speichern (höchstens alle 5 Minuten) und bei Änderungen von außen, z. B. durch die Synchronisierung.')])
      );
    async function choose(it) {
      sel = it;
      draw();
      const text = await invoke('page:historyRead', { id, ts: it.ts });
      it.text = text;
      const d = lineDiff(text, current || '');
      view.replaceChildren(...d.map((l) => h('div', { class: 'hist-line ' + (l.k === '-' ? 'del' : l.k === '+' ? 'add' : '') }, l.t || ' ')));
    }
    draw();
    await modal({
      title: `Versionsverlauf – ${id.split(':').pop()}`,
      width: 820,
      body: h('div', null, h('p', { class: 'field-hint', style: { marginTop: 0 } }, 'Verglichen mit der aktuellen Seite: grün = seitdem hinzugefügt, rot durchgestrichen = damals vorhanden, jetzt entfernt.'), h('div', { class: 'hist' }, list, view)),
      buttons: [
        {
          label: 'Diesen Stand wiederherstellen',
          kind: 'primary',
          value: 'restore',
          onclick: async () => {
            if (!sel || sel.text == null) {
              toast('Bitte zuerst einen Stand wählen.');
              return false;
            }
            await onRestore(sel.text);
            toast('Stand vom ' + NW.fmtDate(sel.ts) + ' wiederhergestellt – der bisherige bleibt im Verlauf.');
          },
        },
        { label: 'Schließen', value: null },
      ],
    });
  }

  /* ------------------------------------------------- Inbox */

  // Schnell erfasste Einträge einsortieren (an eine Seite anhängen) oder verwerfen
  async function inbox({ pageIds, onChanged }) {
    let items = await invoke('inbox:list');
    const list = h('div', { class: 'inbox-list', dataset: { role: 'inbox-list' } });
    const dl = h('datalist', { id: 'inbox-targets' }, ...pageIds.slice(0, 3000).map((id) => h('option', { value: id })));
    const draw = () =>
      list.replaceChildren(
        ...(items.length
          ? items.map((it) => {
              const target = h('input', { class: 'field', type: 'text', list: 'inbox-targets', placeholder: 'Zielseite, z. B. Projekte:Haus', spellcheck: 'false', dataset: { role: 'target' } });
              const run = async (to) => {
                try {
                  await invoke('inbox:resolve', { index: it.index, target: to });
                  items = await invoke('inbox:list');
                  draw();
                  onChanged && onChanged(to);
                } catch (e) {
                  toast(e.message, { kind: 'error' });
                }
              };
              return h(
                'div',
                { class: 'inbox-row', dataset: { idx: String(it.index) } },
                h('div', { class: 'inbox-meta' }, it.title),
                h('div', { class: 'inbox-text' }, it.text),
                h(
                  'div',
                  { class: 'inbox-act' },
                  target,
                  h('button', { class: 'btn small', type: 'button', dataset: { role: 'sort' }, onclick: () => (target.value.trim() ? run(target.value.trim()) : toast('Bitte eine Zielseite eingeben.')) }, 'Einsortieren'),
                  h('button', { class: 'icon-btn', type: 'button', title: 'Verwerfen', dataset: { role: 'drop' }, onclick: () => run('') }, iconEl('trash', 15))
                )
              );
            })
          : [h('div', { class: 'empty-note' }, 'Die Inbox ist leer. Mit „Schnell notieren“ im Menü „⋯“ erfasst du einen Gedanken.')])
      );
    draw();
    await modal({ title: 'Inbox sortieren', width: 680, body: h('div', null, dl, list), buttons: [{ label: 'Schließen', kind: 'primary', value: null }] });
  }

  /* ------------------------------------------------- Vorlagen */

  // Wählt eine Vorlage und einen Seitennamen; erzeugt die Seite und liefert { id } oder null
  async function fromTemplate({ defaultName = '' } = {}) {
    let templates = await invoke('tpl:list');
    let chosen = templates[0] ? templates[0].id : null;
    let result = null;
    const list = h('div', { class: 'tpl-list' });
    const name = h('input', { class: 'field', type: 'text', placeholder: 'Name der neuen Seite', spellcheck: 'false', value: defaultName, dataset: { role: 'tpl-name' } });
    const err = h('div', { class: 'field-error' });
    const draw = () =>
      list.replaceChildren(
        ...(templates.length
          ? templates.map((t) =>
              h('button', { class: 'imp-card' + (chosen === t.id ? ' sel' : ''), type: 'button', dataset: { tpl: t.id }, onclick: () => ((chosen = t.id), draw()) }, h('b', null, t.name), h('small', null, t.preview || 'leer'))
            )
          : [
              h('div', { class: 'empty-note' }, 'Es gibt noch keine Vorlagen. Vorlagen sind Seiten im Namensraum „Vorlagen“ – mit Platzhaltern wie {{datum}}, {{kalender}}, {{wochentag}}, {{uhrzeit}} und {{titel}}.'),
              h(
                'button',
                {
                  class: 'btn',
                  type: 'button',
                  dataset: { role: 'tpl-install' },
                  onclick: async () => {
                    await invoke('tpl:install');
                    templates = await invoke('tpl:list');
                    chosen = templates[0] ? templates[0].id : null;
                    draw();
                  },
                },
                'Beispiel-Vorlagen anlegen'
              ),
            ])
      );
    draw();
    await modal({
      title: 'Neue Seite aus Vorlage',
      width: 560,
      body: h('div', null, list, h('label', { class: 'field-label', style: { marginTop: '12px' } }, 'Seitenname'), name, err),
      buttons: [
        { label: 'Abbrechen', value: null },
        {
          label: 'Anlegen',
          kind: 'primary',
          value: 'ok',
          onclick: async () => {
            if (!chosen) {
              err.textContent = 'Bitte eine Vorlage wählen.';
              return false;
            }
            if (!name.value.trim()) {
              err.textContent = 'Bitte einen Seitennamen eingeben.';
              return false;
            }
            try {
              result = await invoke('tpl:create', { template: chosen, name: name.value.trim() });
            } catch (e) {
              err.textContent = e.message;
              return false;
            }
          },
        },
      ],
    });
    return result;
  }

  // Seiten ohne Verbindung zu anderen Seiten
  async function orphans({ onOpen }) {
    const items = await invoke('orphans:list');
    const body = items.length
      ? h('div', { class: 'orph-list', dataset: { role: 'orphans' } }, ...items.map((p) => h('button', { class: 'list-row', type: 'button', onclick: () => onOpen(p.id) }, iconEl('file', 14), h('span', null, h('b', null, p.name), p.id.includes(':') ? h('small', null, p.id.split(':').slice(0, -1).join(' › ')) : null))))
      : h('div', { class: 'empty-note' }, 'Alle Seiten sind mit mindestens einer anderen Seite verlinkt.');
    await modal({ title: `Seiten ohne Verknüpfung (${items.length})`, width: 520, body: h('div', null, h('p', { class: 'field-hint', style: { marginTop: 0 } }, 'Diese Seiten verlinken nirgends hin und werden nirgends verlinkt – gut zum Aufräumen oder Verknüpfen.'), body), buttons: [{ label: 'Schließen', kind: 'primary', value: null }] });
  }

  /* ------------------------------------------------- Speicherkonflikt */

  function preview(text) {
    const lines = text.split('\n');
    return h('pre', { class: 'conflict-pre' }, lines.slice(0, 18).join('\n') + (lines.length > 18 ? `\n… (${lines.length - 18} weitere Zeilen)` : ''));
  }

  // -> 'mine' | 'disk' | 'both' | null
  async function conflict({ id, mine, disk }) {
    const body = h(
      'div',
      null,
      h('p', { class: 'confirm-msg' }, `Die Seite „${id.split(':').pop()}“ wurde außerhalb von Lacuna Notes geändert (z. B. durch die Cloud-Synchronisierung eines anderen Geräts) – während du sie bearbeitet hast.`),
      h('div', { class: 'conflict-cols' }, h('div', null, h('h3', null, 'Deine Version'), preview(mine)), h('div', null, h('h3', null, 'Version auf dem Datenträger'), preview(disk)))
    );
    return modal({
      title: 'Konflikt beim Speichern',
      body,
      width: 780,
      dismissable: false,
      buttons: [
        { label: 'Meine Version behalten', value: 'mine' },
        { label: 'Externe Version laden', value: 'disk' },
        { label: 'Beide behalten', kind: 'primary', value: 'both' },
      ],
    });
  }

  /* ------------------------------------------------- Sync */

  async function syncInfo(info, conflicts, { onOpen, onRescan, onSetup }) {
    const rows = conflicts.map((c) =>
      h(
        'div',
        { class: 'trash-row' },
        iconEl('alert', 16),
        h('div', { class: 'trash-text' }, h('b', null, c.id.split(':').join(' › ')), h('small', null, 'vermutlich Konfliktkopie von „' + c.baseId.split(':').pop() + '“')),
        h('button', { class: 'btn small', onclick: () => { onOpen(c.id); } }, 'Öffnen')
      )
    );
    const warn =
      info.warning === 'gvfs'
        ? h('div', { class: 'note warn' }, 'Dieser Ordner liegt in einem GVfs-Online-Konto (Linux). Solche Pfade melden Änderungen unzuverlässig. Besser: einen echten Sync-Ordner verwenden, z. B. mit dem „onedrive“-Client, Insync oder rclone mount.')
        : null;
    const body = h(
      'div',
      null,
      h('p', { class: 'confirm-msg' }, info.provider ? `Dieses Notizbuch liegt in einem ${info.provider}-Ordner. Änderungen anderer Geräte erscheinen automatisch, sobald der Sync-Client sie heruntergeladen hat.` : 'Dieses Notizbuch liegt lokal. Wenn du es in einem OneDrive- oder Google-Drive-Ordner ablegst, wird es automatisch auf allen Geräten synchronisiert.'),
      h('p', { class: 'field-hint' }, 'Ordner: ' + info.root),
      warn,
      rows.length ? h('h3', { style: { margin: '16px 0 6px' } }, 'Mögliche Konfliktkopien') : null,
      rows.length ? h('div', { class: 'trash-list' }, rows) : null
    );
    const res = await modal({
      title: 'Synchronisierung',
      body,
      width: 560,
      buttons: [{ label: 'Jetzt auf Änderungen prüfen', value: 'scan', onclick: () => { onRescan(); } }, { label: 'Einrichtung …', value: 'setup' }, { label: 'Schließen', kind: 'primary', value: null }],
    });
    if (res === 'setup' && onSetup) onSetup();
  }

  /* ------------------------------------------------- Einstellungen */

  async function settings(s, apply, version) {
    // Grün (Standard), Blau, Orange, Rot, Gold und eine eigene Farbe
    const COLOURS = ['#00b96b', '#2f7de1', '#e8590c', '#e03131', '#c9971c'];
    let accent = s.accent || '';
    const swatches = COLOURS.map((c, i) => {
      const el = h('button', { type: 'button', class: 'accent-swatch', title: i ? c : 'Standard (Grün)', onclick: () => pickAccent(i ? c : '') });
      el.style.background = c;
      return el;
    });
    const own = h('input', { type: 'color', class: 'accent-own', title: 'Eigene Farbe wählen', value: accent || COLOURS[0], onchange: (e) => pickAccent(e.target.value) });
    const mark = () => swatches.forEach((el, i) => el.classList.toggle('on', (accent || COLOURS[0]) === COLOURS[i]));
    function pickAccent(c) {
      accent = c;
      own.value = c || COLOURS[0];
      mark();
      apply({ accent: c });
    }
    mark();

    const found = h('span', { class: 'muted' });
    const page = h('button', { class: 'btn small', hidden: true, onclick: () => invoke('update:open') }, 'Release-Seite öffnen');
    const check = h(
      'button',
      {
        class: 'btn small',
        onclick: async () => {
          check.disabled = true;
          page.hidden = true;
          found.textContent = 'Prüfe …';
          const r = await invoke('update:check').catch(() => ({ state: 'error' }));
          found.textContent = { current: 'Du hast die neueste Version', none: 'Noch keine veröffentlichte Version', error: 'Die Prüfung ist nicht gelungen (kein Netz?)', newer: 'Neue Version verfügbar:' }[r.state] + (r.state === 'newer' ? ' ' + r.latest : '');
          page.hidden = r.state !== 'newer';
          check.disabled = false;
        },
      },
      'Nach Updates suchen'
    );
    const radio = (name, value, label, cur, onchange) =>
      h('label', { class: 'opt' }, h('input', { type: 'radio', name, value, checked: cur === value, onchange: () => onchange(value) }), label);
    const fontVal = h('span', { class: 'muted' }, s.fontSize + ' px');
    const body = h(
      'div',
      { class: 'settings' },
      h('h3', null, 'Design'),
      h('div', { class: 'opt-row' }, ['system', 'light', 'dark'].map((t) => radio('theme', t, { system: 'Wie System', light: 'Hell', dark: 'Dunkel' }[t], s.theme, (v) => apply({ theme: v })))),
      h('h3', null, 'Akzentfarbe'),
      h('div', { class: 'opt-row accent-row' }, swatches, own),
      h('h3', null, 'Schriftgröße im Editor'),
      h(
        'div',
        { class: 'opt-row' },
        h('input', {
          type: 'range',
          min: '12',
          max: '22',
          value: String(s.fontSize),
          oninput: (e) => {
            fontVal.textContent = e.target.value + ' px';
            apply({ fontSize: Number(e.target.value) });
          },
        }),
        fontVal
      ),
      h('h3', null, 'Sprache / Language'),
      h('div', { class: 'opt-row' }, ['de', 'en'].map((t) => radio('lang', t, { de: 'Deutsch', en: 'English' }[t], s.lang || 'de', (v) => apply({ lang: v })))),
      h('h3', null, 'Editor-Schrift'),
      h('div', { class: 'opt-row' }, ['sans', 'mono'].map((t) => radio('efont', t, { sans: 'Proportional', mono: 'Festbreite' }[t], s.editorFont || 'sans', (v) => apply({ editorFont: v })))),
      h('h3', null, 'Version ' + (version || '')),
      h('div', { class: 'opt-row' }, check, found, page),
      h('p', { class: 'field-hint' }, 'Fragt nur auf Klick bei api.github.com nach. Es werden keine Daten von dir gesendet und nichts wird installiert.')
    );
    await modal({ title: 'Einstellungen', body, width: 440, buttons: [{ label: 'Fertig', kind: 'primary', value: null }] });
  }

  /* ------------------------------------------------- Hilfe */

  const SHORTCUTS = [
    ['Strg+N', 'Neue Seite'],
    ['Strg+Umschalt+N', 'Neue Unterseite der aktuellen Seite'],
    ['Strg+P', 'Seite suchen und öffnen (mit > Befehle)'],
    ['Strg+Umschalt+F', 'Im ganzen Notizbuch suchen'],
    ['Strg+J', 'Datum einfügen'],
    ['Strg+L', 'Link auf andere Seite einfügen'],
    ['Strg+E', 'Quelltext ein-/ausblenden'],
    ['Strg+Umschalt+B', 'Seitenpanel ein/aus'],
    ['Strg+Umschalt+H', 'Versionsverlauf der Seite'],
    ['Strg+Umschalt+T', 'Neue Seite aus Vorlage'],
    ['Alt+← / Alt+→', 'Zurück / Vor'],
    ['F1', 'Handbuch'],
    ['F5', 'Fenster neu laden'],
    ['Strg+Umschalt+P', 'Befehle suchen'],
    ['F2', 'Seite umbenennen'],
    ['Strg+S', 'Jetzt speichern'],
    ['Strg+B / Strg+I', 'Fett / Kursiv'],
    ['Strg+Umschalt+X', 'Durchgestrichen'],
    ['Strg+K', 'Link ins Internet'],
    ['Strg+Leertaste', 'Aufgabe anlegen / abhaken'],
    ['[[', 'Seiten verknüpfen (mit Vorschlägen)'],
    ['Tab / Umschalt+Tab', 'Listenpunkt ein-/ausrücken'],
  ];
  async function help() {
    const body = h(
      'table',
      { class: 'keys' },
      SHORTCUTS.map(([k, d]) => h('tr', null, h('td', null, h('kbd', null, k)), h('td', null, d)))
    );
    await modal({ title: 'Tastenkürzel', body, width: 560, buttons: [{ label: 'Schließen', kind: 'primary', value: null }] });
  }

  async function manual() {
    let text = '';
    try {
      text = await window.electron.invoke('help:manual');
    } catch (e) {
      text = '# Anleitung\n\nDie Anleitung konnte nicht geladen werden: ' + e.message;
    }
    const doc = h('div', { class: 'md manual-doc' });
    NW.md.render(doc, text, { pageId: '' });
    for (const a of doc.querySelectorAll('a[href]')) a.removeAttribute('href');
    const heads = [...doc.querySelectorAll('h2')];
    const nav = h(
      'nav',
      { class: 'manual-nav' },
      heads.map((hd) => h('button', { class: 'manual-link', onclick: () => hd.scrollIntoView({ block: 'start' }) }, hd.textContent))
    );
    const body = h('div', { class: 'manual' }, nav, doc);
    await modal({ title: 'Anleitung', body, width: 980, buttons: [{ label: 'Schließen', kind: 'primary', value: null }] });
  }

  async function about(version) {
    await modal({
      title: 'Über Lacuna Notes',
      width: 420,
      body: h('div', null, h('p', { class: 'confirm-msg' }, `Lacuna Notes ${version}`), h('p', { class: 'field-hint' }, 'Ein Wiki-Notizbuch im Stil von Zim Desktop Wiki mit moderner Oberfläche. Notizen sind einfache Markdown-Dateien in einem Ordner – die Sie mit jedem Sync-Programm abgleichen können.')),
      buttons: [{ label: 'Schließen', kind: 'primary', value: null }],
    });
  }

  NW.dialogs = { locationPicker, newNotebook, deleteNotebook, fromTemplate, orphans, inbox, history, lineDiff, trash, conflict, syncInfo, settings, help, manual, about };
})(window.NW);
