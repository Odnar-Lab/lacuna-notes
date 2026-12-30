/* Board: Karten, Verbindungen und Spalten. Gespeichert unter Boards/<Name>.board.json im Notizbuch. */
window.NW = window.NW || {};
(function (NW) {
  'use strict';
  const { h, toast } = NW;
  const invoke = (c, p) => window.electron.invoke(c, p);
  const SVG = 'http://www.w3.org/2000/svg';
  const COLORS = [['Gelb', 'yellow', '#e8b923'], ['Orange', 'orange', '#e8792b'], ['Rot', 'red', '#d9484f'], ['Lila', 'purple', '#8e63ce'], ['Blau', 'blue', '#3b82c4'], ['Grün', 'green', '#1fa870']];

  NW.board = async function board() {
    if (document.querySelector('.board')) return;
    let name = null;
    let data = { cards: [], links: [], hash: null };
    let selected = null; // { card } oder { link }
    let pan = { x: 0, y: 0 };
    let timer = null;
    let chain = Promise.resolve();
    let tasks = []; // alle Aufgaben aus den Notizen

    const select = h('select', { class: 'field board-select', onchange: (e) => open(e.target.value) });
    const world = h('div', { class: 'board-world' });
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('class', 'board-lines');
    const surface = h('div', { class: 'board-surface' }, world);
    const HINT = 'Doppelklick: neu oder umbenennen · Punkt ziehen: verbinden · Ecke ziehen: Größe · Entf: löschen';
    const hint = h('div', { class: 'board-hint' }, HINT);
    const bar = h(
      'div',
      { class: 'board-bar' },
      h('strong', null, 'Board'),
      select,
      h('button', { class: 'btn small', onclick: () => create() }, 'Neues Board'),
      h('button', { class: 'btn small', onclick: () => deleteBoard() }, 'Board löschen'),
      h('button', { class: 'btn small', onclick: () => add({ text: '' }) }, 'Karte'),
      h('button', { class: 'btn small', onclick: () => pick() }, 'Aufgabe holen'),
      h('button', { class: 'btn small', onclick: () => column() }, 'Spalte'),
      h('button', { class: 'btn small', onclick: (e) => colour(e) }, 'Farbe'),
      h('button', { class: 'btn small', onclick: () => remove() }, 'Löschen'),
      hint,
      h('button', { class: 'btn small primary board-close', onclick: () => close() }, 'Schließen')
    );
    const root = h('div', { class: 'board', tabindex: '-1' }, bar, surface);
    document.body.append(root);
    root.focus();

    const uid = () => Math.random().toString(36).slice(2, 10);

    function save(delay = 500) {
      clearTimeout(timer);
      timer = setTimeout(flush, delay);
    }
    function flush() {
      clearTimeout(timer);
      if (!name || !timer) return chain;
      timer = null;
      const target = name;
      const snapshot = data;
      chain = chain.then(async () => {
        try {
          const r = await invoke('board:write', { name: target, cards: snapshot.cards, links: snapshot.links, baseHash: snapshot.hash });
          snapshot.hash = r.hash;
        } catch (e) {
          toast(e.message, { kind: 'error' });
        }
      });
      return chain;
    }

    async function refreshList() {
      const names = await invoke('board:list');
      if (name && !names.includes(name)) names.push(name);
      select.replaceChildren(...names.map((n) => h('option', { value: n }, n)));
      if (name) select.value = name;
      return names;
    }
    async function open(n) {
      await flush();
      name = n;
      data = await invoke('board:read', n);
      await NW.app.flushSave();
      await loadTasks();
      // Spalten behalten ihre Farbe, auch wenn man sie umsortiert
      columnsOf().sort((a, b) => a.x - b.x).forEach((c, i) => (c.tone = c.tone ?? i % 3));
      selected = null;
      pan = { x: 0, y: 0 };
      await refreshList();
      draw();
    }
    async function create() {
      const n = await NW.prompt({ title: 'Neues Board', label: 'Name', value: 'Projekt' });
      if (!n) return;
      await open(n.replace(/[\\/:*?"<>|]/g, '-').trim() || 'Board');
      save(0);
      await flush();
      await refreshList();
    }
    async function deleteBoard() {
      const gone = name;
      const ok = await NW.confirm({ title: 'Board löschen?', message: `Das Board „${gone}“ kommt in den Papierkorb.`, detail: 'Deine Aufgaben in den Notizen bleiben erhalten.', okText: 'Löschen', danger: true });
      if (!ok) return;
      clearTimeout(timer); // nichts mehr in das gelöschte Board schreiben
      timer = null;
      try {
        await chain;
        await invoke('board:delete', gone);
      } catch (e) {
        return toast(e.message, { kind: 'error' });
      }
      name = '';
      const names = await invoke('board:list');
      await open(names[0] || 'Projekt');
    }
    async function close() {
      await flush();
      unsubscribe();
      root.remove();
    }

    const free = () => {
      const n = data.cards.length;
      return { x: 40 - pan.x + (n % 5) * 30, y: 40 - pan.y + (n % 8) * 30 };
    };
    // nächster freier Platz in einer Reihe untereinander
    function below() {
      const x = 40 - pan.x;
      let y = 40 - pan.y;
      const taken = (c) => c.kind !== 'column' && Math.abs(c.x - x) < 200 && y < c.y + heightOf(c) + 12 && c.y < y + 90;
      let hit;
      while ((hit = data.cards.find(taken))) y = hit.y + heightOf(hit) + 16;
      return { x, y };
    }
    function add(card, at) {
      if (!name) return create();
      const c = { id: uid(), w: 180, color: '', ...(at || free()), ...card };
      data.cards.push(c);
      selected = { card: c.id };
      draw();
      save();
      if (c.text === '') edit(c.id);
    }
    const columnsOf = () => data.cards.filter((c) => c.kind === 'column');
    const newColumn = (title, x, y, tone) => ({ id: uid(), kind: 'column', text: title, x, y, w: 240, h: 440, tone, color: '' });
    function column() {
      if (!name) return create();
      const all = columnsOf();
      const last = all.sort((a, b) => a.x - b.x)[all.length - 1];
      const c = newColumn('Spalte', last ? last.x + last.w + 20 : 20 - pan.x, last ? last.y : 20 - pan.y, all.length % 3);
      data.cards.push(c);
      selected = { card: c.id };
      draw();
      save();
      edit(c.id);
    }

    function link(from, to) {
      if (from === to || data.links.some((l) => (l.from === from && l.to === to) || (l.from === to && l.to === from))) return;
      data.links.push({ from, to });
      save();
    }

    // Spalte, in der die Karte liegt (nach ihrer Mitte)
    function home(card, height) {
      const x = card.x + card.w / 2;
      const y = card.y + height / 2;
      return columnsOf().find((k) => x >= k.x && x <= k.x + k.w && y >= k.y && y <= k.y + (k.h || 440));
    }
    const heightOf = (c) => world.querySelector(`[data-id="${CSS.escape(c.id)}"]`)?.offsetHeight || c.h || 56;

    function colour(ev) {
      const c = selected && data.cards.find((x) => x.id === selected.card);
      if (!c) return toast('Erst eine Karte oder Spalte anklicken.');
      const r = ev.currentTarget.getBoundingClientRect();
      ev.stopPropagation();
      const paint = (value) => {
        c.color = value;
        draw();
        save();
        root.focus();
      };
      NW.contextMenu(r.left, r.bottom + 4, [
        ...COLORS.map(([label, id, swatch]) => ({ label, swatch, action: () => paint(id) })),
        '-',
        { label: 'Ohne Farbe', action: () => paint('') },
      ]);
    }
    function remove() {
      if (!selected) return;
      if (selected.card) {
        data.cards = data.cards.filter((c) => c.id !== selected.card);
        data.links = data.links.filter((l) => l.from !== selected.card && l.to !== selected.card);
      } else data.links.splice(selected.link, 1);
      selected = null;
      draw();
      save();
    }

    /* ---------- Aufgaben: die Notiz ist das Original, die Karte zeigt sie nur ---------- */
    const DUE = /\s*(?:\[d:\s*\d{4}-\d{2}-\d{2}\]|📅\s*\d{4}-\d{2}-\d{2}|\[t:\s*[\d.-]+\]|\[g:\s*(?:klein|mittel|groß)\]|\[o:[^\[\]]*\])/g;
    const core = (text) => text.replace(DUE, '').trim();
    const german = (iso) => iso.split('-').reverse().join('.');
    const pageName = (id) => {
      const day = /^Journal:(\d{4}):(\d{2}):(\d{2})$/.exec(id);
      return day ? `Journal ${day[3]}.${day[2]}.${day[1]}` : id.split(':').join(' › ');
    };
    const today = () => new Date().toLocaleDateString('sv-SE'); // JJJJ-MM-TT in Ortszeit

    async function loadTasks() {
      tasks = await invoke('tasks:list', { includeDone: true });
    }
    // Größen mit Dauer in Stunden (von, bis); bei Aufgaben steht die Größe in der Notiz
    const SIZES = { klein: [1, 2], mittel: [4, 4], 'groß': [8, 16] };
    const sizeIn = (text) => (/\[g:\s*(klein|mittel|groß)\]/.exec(text) || [])[1] || '';
    const sizeOf = (c) => (c.task ? sizeIn((find(c) || { text: '' }).text) : SIZES[c.size] ? c.size : '');
    const span = ([a, b]) => (a === b ? `${a} h` : `${a}–${b} h`);
    function setSize(c, size) {
      if (c.task) {
        const t = find(c);
        if (t) write(async () => (await invoke('task:setSize', { ...ref(t), size }), t.id));
        return;
      }
      c.size = size;
      draw();
      save();
    }
    function sizeMenu(c, ev) {
      const r = ev.currentTarget.getBoundingClientRect();
      ev.stopPropagation();
      NW.contextMenu(r.left, r.bottom + 4, [
        ...Object.entries(SIZES).map(([name, hours]) => ({ label: name, hint: span(hours), action: () => setSize(c, name) })),
        '-',
        { label: 'Ohne Größe', action: () => setSize(c, '') },
      ]);
    }
    // Summe am Ende jeder Kette: alles, was dorthin führt. Getrennte Linien zählen nicht durch,
    // erledigte Karten nicht mehr mit.
    function sums() {
      world.querySelectorAll('.board-sum').forEach((x) => x.remove());
      const cards = new Map(data.cards.filter((c) => c.kind !== 'column').map((c) => [c.id, c]));
      const links = data.links.filter((l) => cards.has(l.from) && cards.has(l.to));
      const before = new Map();
      const goesOn = new Set();
      for (const l of links) {
        if (l.cut) continue;
        (before.get(l.to) || before.set(l.to, []).get(l.to)).push(l.from);
        goesOn.add(l.from);
      }
      const done = (c) => !!(c.task && find(c)?.done);
      const hours = (c) => (!done(c) && sizeOf(c) ? SIZES[sizeOf(c)] : [0, 0]);
      const linked = new Set(links.flatMap((l) => [l.from, l.to]));
      for (const id of linked) {
        if (goesOn.has(id)) continue; // nur am Ende
        const all = new Set([id]);
        for (const x of all) for (const y of before.get(x) || []) all.add(y);
        const members = [...all].map((x) => cards.get(x));
        if (!members.some(sizeOf)) continue;
        const total = members.reduce((t, c) => [t[0] + hours(c)[0], t[1] + hours(c)[1]], [0, 0]);
        const memo = new Map();
        const way = (x, path) => {
          if (memo.has(x)) return memo.get(x);
          path.add(x);
          let best = [0, 0];
          for (const y of before.get(x) || []) {
            if (path.has(y)) continue; // Kreis
            const w = way(y, path);
            best = [Math.max(best[0], w[0]), Math.max(best[1], w[1])];
          }
          path.delete(x);
          const own = hours(cards.get(x));
          const out = [own[0] + best[0], own[1] + best[1]];
          memo.set(x, out);
          return out;
        };
        const longest = way(id, new Set());
        const unsized = members.filter((c) => !sizeOf(c) && !done(c)).length;
        const end = cards.get(id);
        const badge = h(
          'div',
          { class: 'board-sum' },
          h('strong', null, 'Σ ' + span(total)),
          longest[1] < total[1] ? h('span', null, ` · ${document.documentElement.lang === 'en' ? 'longest path' : 'längster Weg'} ${span(longest)}`) : null,
          unsized ? h('span', null, ` · ${unsized} ${document.documentElement.lang === 'en' ? 'without size' : 'ohne Größe'}`) : null
        );
        badge.style.left = end.x + 'px';
        badge.style.top = end.y + heightOf(end) + 6 + 'px';
        world.append(badge);
      }
    }
    function find(c) {
      const same = (t) => core(t.text) === c.task.core;
      let list = tasks.filter((t) => t.id === c.task.page && same(t));
      if (!list.length) {
        const all = tasks.filter(same); // Seite umbenannt oder Zeile verschoben
        if (all.length === 1) list = all;
      }
      if (!list.length) return null;
      const t = list.reduce((a, b) => (Math.abs(b.line - c.task.line) < Math.abs(a.line - c.task.line) ? b : a));
      c.task = { page: t.id, line: t.line, core: core(t.text) };
      c.text = c.task.core;
      return t;
    }
    // In die Notiz schreiben; vorher sichert der Editor, danach lädt er neu
    async function write(change) {
      try {
        await NW.app.flushSave();
        const page = await change();
        await NW.app.refreshIndex();
        await NW.app.afterExternalWrite(page);
      } catch (e) {
        toast(e.message, { kind: 'error' });
      }
      await loadTasks();
      draw();
      save();
    }
    const ref = (t) => ({ id: t.id, line: t.line, text: t.text });
    function toggle(c) {
      const t = find(c);
      if (t) write(async () => (await invoke('page:toggleTask', ref(t)), t.id));
    }
    // Aus einer freien Karte wird eine Aufgabe in einem Ordner
    function makeTask(c, due, folder) {
      const text = core(c.text.replace(/\s+/g, ' '));
      if (!text) return toast('Die Karte braucht zuerst einen Text.');
      return write(async () => {
        const iso = today();
        const page = folder || 'Aufgaben:Allgemein';
        await invoke('task:add', { id: page, text });
        await loadTasks();
        const t = tasks.filter((x) => x.id === page && core(x.text) === text).pop();
        c.task = { page, line: t.line, core: text };
        c.text = text;
        if (due) await invoke('task:setDue', { ...ref(t), due });
        if (c.size) {
          await loadTasks();
          await invoke('task:setSize', { ...ref(find(c)), size: c.size });
          delete c.size;
        }
        toast('Als Aufgabe gespeichert.');
        return page;
      });
    }
    // Wohin mit der neuen Aufgabe? Ohne eigene Ordner direkt nach „Allgemein“
    function chooseFolder(c, ev) {
      const root = NW.app.state.tree.find((n) => n.id === 'Aufgaben');
      const folders = root ? root.children.filter((n) => n.exists) : [];
      if (!folders.length) return makeTask(c);
      const r = ev.currentTarget.getBoundingClientRect();
      ev.stopPropagation();
      NW.contextMenu(r.left, r.bottom + 4, [
        ...folders.map((n) => ({ label: n.name, icon: 'folder', action: () => makeTask(c, null, n.id) })),
        ...(folders.some((n) => n.id === 'Aufgaben:Allgemein') ? [] : [{ label: 'Allgemein', icon: 'folder', action: () => makeTask(c) }]),
      ]);
    }
    function setDue(c, due) {
      if (!c.task) return makeTask(c, due);
      const t = find(c);
      if (t) write(async () => (await invoke('task:setDue', { ...ref(t), due }), t.id));
    }
    // Schnellwahl; „Datum wählen“ öffnet direkt den Kalender
    function dateMenu(c, el, ev) {
      const r = ev.currentTarget.getBoundingClientRect();
      ev.stopPropagation();
      const current = c.task && find(c)?.due;
      const inDays = (n) => new Date(Date.now() + n * 864e5).toLocaleDateString('sv-SE');
      NW.contextMenu(r.left, r.bottom + 4, [
        ...[['Heute', 0], ['Morgen', 1], ['In einer Woche', 7]].map(([label, n]) => ({ label, icon: 'calendar', hint: german(inDays(n)), action: () => setDue(c, inDays(n)) })),
        '-',
        { label: 'Datum wählen …', action: () => askDate(c, el) },
        ...(current ? [{ label: 'Datum entfernen', action: () => setDue(c, null) }] : []),
      ]);
    }
    function askDate(c, el) {
      el.querySelector('.board-date')?.remove();
      const current = (c.task && find(c)?.due) || '';
      const input = h('input', { type: 'date', value: current || today() });
      const apply = () => {
        if (input.value >= '2000' && input.value !== current) setDue(c, input.value);
        else draw();
      };
      let typed = false; // beim Tippen erst mit Enter übernehmen, im Kalender sofort
      input.addEventListener('keydown', (e) => {
        e.stopPropagation();
        typed = true;
        if (e.key === 'Enter') apply();
        if (e.key === 'Escape') draw();
      });
      input.addEventListener('change', () => !typed && apply());
      const box = h('div', { class: 'board-date' }, input, h('button', { class: 'btn small primary', onclick: () => apply() }, 'OK'));
      box.addEventListener('pointerdown', (e) => e.stopPropagation());
      box.addEventListener('dblclick', (e) => e.stopPropagation());
      el.append(box);
      input.focus();
      try {
        input.showPicker();
      } catch {
        /* ältere Browser: Feld bleibt zum Tippen */
      }
    }
    async function pick() {
      if (!name) return create();
      await NW.app.flushSave();
      await loadTasks();
      const taken = new Set(data.cards.filter((c) => c.task).map((c) => c.task.page + '\n' + c.task.core));
      const open_ = tasks.filter((t) => !t.done && core(t.text) && !taken.has(t.id + '\n' + core(t.text)));
      const rank = (t) => (t.id.startsWith('Aufgaben:') ? '0' : '1') + t.id;
      open_.sort((x, y) => rank(x).localeCompare(rank(y)) || x.line - y.line);
      let group = null;
      const list = h(
        'div',
        { class: 'board-pick' },
        open_.length ? null : h('p', { class: 'field-hint' }, 'Keine weiteren offenen Aufgaben in deinen Notizen.'),
        ...open_.flatMap((t) => {
          const row = h(
            'button',
            {
              onclick: () => {
                data.cards.push({ id: uid(), w: 220, color: '', text: core(t.text), task: { page: t.id, line: t.line, core: core(t.text) }, ...below() });
                row.remove();
                draw();
                save();
              },
            },
            h('span', null, core(t.text)),
            t.due ? h('small', null, german(t.due)) : null
          );
          if (t.id === group) return row;
          group = t.id;
          return [h('strong', { class: 'board-group' }, t.folder ? '📁 ' + t.folder : t.id.startsWith('Aufgaben:') ? '📁 ' + t.id.slice(9) : pageName(t.id)), row];
        })
      );
      await NW.modal({ title: 'Aufgabe holen', body: list, buttons: [{ label: 'Fertig', kind: 'primary', value: 'ok' }] });
      root.focus();
    }

    function edit(id) {
      const c = data.cards.find((x) => x.id === id);
      const el = world.querySelector(`[data-id="${CSS.escape(id)}"]`);
      if (!c || !el) return;
      const one = c.kind === 'column';
      const area = h(one ? 'input' : 'textarea', { class: 'board-edit' });
      area.value = c.text;
      el.querySelector('.board-text').replaceWith(area);
      area.focus();
      area.select();
      area.addEventListener('pointerdown', (e) => e.stopPropagation());
      area.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Escape' || (e.key === 'Enter' && !e.shiftKey)) {
          e.preventDefault();
          area.blur();
        }
      });
      area.addEventListener('dblclick', (e) => e.stopPropagation());
      area.addEventListener('blur', () => {
        const t = c.task && find(c);
        const value = core(area.value.replace(/\s+/g, ' '));
        if (t && value && value !== c.task.core) {
          write(async () => {
            await invoke('task:setText', { ...ref(t), value });
            c.task.core = value;
            c.text = value;
            return t.id;
          });
        } else {
          if (!c.task) c.text = area.value;
          draw();
          save();
        }
        root.focus();
      });
    }

    async function follow(target) {
      await close();
      NW.app.followLink(target);
    }

    const seen = new Set();

    function cardEl(c) {
      const task = c.task ? find(c) : null;
      const link = /\[\[([^\[\]|]+)/.exec(c.text || '');
      const column = c.kind === 'column';
      const tool = (title, content, action) => h('button', { title, onclick: action }, content);
      const text = h('div', { class: 'board-text' }, c.text);
      let el;
      el = h(
        'div',
        {
          class: 'board-card' + (column ? ' column' : '') + (c.task ? ' task' : '') + (task && task.done ? ' done' : '') + (c.color ? ' painted ' + c.color : '') + (selected && selected.card === c.id ? ' sel' : ''),
          dataset: { id: c.id },
        },
        c.task ? h('div', { class: 'board-row' }, h('input', { type: 'checkbox', checked: !!(task && task.done), disabled: !task, title: 'Erledigt', onchange: () => toggle(c) }), text) : text,
        c.task
          ? h(
              'div',
              { class: 'board-meta' },
              task ? h('button', { title: 'Seite öffnen', onclick: async () => { await close(); NW.app.openPage(task.id, { push: true }); } }, pageName(task.id)) : h('span', null, 'Aufgabe nicht mehr gefunden'),
              task ? h('button', { class: 'board-due' + (!task.done && task.due && task.due < today() ? ' late' : ''), onclick: (ev) => dateMenu(c, el, ev) }, task.due ? german(task.due) : '+ Datum') : null,
              task ? h('button', { class: 'board-due', onclick: (ev) => sizeMenu(c, ev) }, sizeOf(c) || '+ Größe') : null
            )
          : !column && sizeOf(c)
          ? h('div', { class: 'board-meta' }, h('button', { class: 'board-due', onclick: (ev) => sizeMenu(c, ev) }, sizeOf(c)))
          : null,
        h(
          'div',
          { class: 'board-tools' },
          column
            ? h(
                'button',
                {
                  class: 'board-mode' + (c.alone ? '' : ' on'),
                  title: 'Beim Ziehen der Spalte: Karten mitnehmen oder liegen lassen',
                  onclick: () => {
                    c.alone = !c.alone;
                    draw();
                    save();
                  },
                },
                document.documentElement.lang === 'en' ? (c.alone ? 'without cards' : 'with cards') : (c.alone ? 'ohne Karten' : 'mit Karten')
              )
            : null,
          link ? tool('Seite öffnen', '↗', () => follow(link[1])) : null,
          column || c.task ? null : tool('Als Aufgabe speichern', NW.iconEl('checkSquare', 14), (ev) => chooseFolder(c, ev)),
          column || (c.task && !task) ? null : tool('Größe', '⏱', (ev) => sizeMenu(c, ev)),
          column || (c.task && !task) ? null : tool('Datum für den Kalender', NW.iconEl('calendar', 14), (ev) => dateMenu(c, el, ev)),
          tool('Umbenennen (F2)', '✎', () => edit(c.id))
        ),
        ...(column ? [] : ['r', 'l', 't', 'b'].map((side) => h('span', { class: 'board-dot ' + side, title: 'Zum Verbinden ziehen' }))),
        h('span', { class: 'board-size', title: 'Größe ändern' })
      );
      el.style.left = c.x + 'px';
      el.style.top = c.y + 'px';
      el.style.width = c.w + 'px';
      if (c.kind === 'column') el.style.height = (c.h || 440) + 'px';
      else if (c.h) el.style.minHeight = c.h + 'px';
      return el;
    }

    function lines() {
      svg.replaceChildren();
      world.querySelectorAll('.board-unlink, .board-split, .board-mark').forEach((x) => x.remove());
      const defs = document.createElementNS(SVG, 'defs');
      defs.innerHTML = '<marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0L10 5L0 10z"/></marker>';
      svg.append(defs);
      data.links.forEach((l, i) => {
        const a = world.querySelector(`[data-id="${CSS.escape(l.from)}"]`);
        const b = world.querySelector(`[data-id="${CSS.escape(l.to)}"]`);
        if (!a || !b) return;
        const mid = (el) => [el.offsetLeft + el.offsetWidth / 2, el.offsetTop + el.offsetHeight / 2];
        const [ax, ay] = mid(a);
        const [bx, by] = mid(b);
        // Geschwungene Linie von Kartenrand zu Kartenrand, waagrecht oder senkrecht je nach Lage
        const flat = Math.abs(bx - ax) - (a.offsetWidth + b.offsetWidth) / 2 > Math.abs(by - ay) - (a.offsetHeight + b.offsetHeight) / 2;
        const sign = Math.sign(flat ? bx - ax : by - ay) || 1;
        const from = flat ? [ax + (sign * a.offsetWidth) / 2, ay] : [ax, ay + (sign * a.offsetHeight) / 2];
        const to = flat ? [bx - sign * (b.offsetWidth / 2 + 3), by] : [bx, by - sign * (b.offsetHeight / 2 + 3)];
        const bend = sign * Math.max(30, Math.abs(flat ? to[0] - from[0] : to[1] - from[1]) / 2);
        const c1 = flat ? [from[0] + bend, from[1]] : [from[0], from[1] + bend];
        const c2 = flat ? [to[0] - bend, to[1]] : [to[0], to[1] - bend];
        const d = `M${from} C${c1} ${c2} ${to}`;
        const path = (cls) => {
          const p = document.createElementNS(SVG, 'path');
          p.setAttribute('d', d);
          p.setAttribute('class', cls + (selected && selected.link === i ? ' sel' : ''));
          svg.append(p);
          return p;
        };
        path('line').setAttribute('marker-end', 'url(#arrow)');
        path('flow');
        const hit = path('hit');
        hit.addEventListener('pointerdown', (e) => {
          e.stopPropagation();
          e.preventDefault(); // sonst wandert der Fokus weg und „Entf“ kommt nicht an
          selected = { link: i };
          draw();
          root.focus();
        });
        const picked = selected && selected.link === i;
        if (!picked && !l.cut) return;
        const half = hit.getPointAtLength(hit.getTotalLength() / 2);
        const place = (el, dx) => {
          el.style.left = half.x + dx + 'px';
          el.style.top = half.y + 'px';
          world.append(el);
        };
        if (!picked) return place(h('span', { class: 'board-mark', title: 'Summe ist hier getrennt' }), 0);
        const split = h('button', {
          class: 'board-split' + (l.cut ? ' on' : ''),
          title: l.cut ? 'Summe wieder verbinden' : 'Summe hier trennen',
          onpointerdown: (e) => e.stopPropagation(),
          onclick: () => {
            l.cut = !l.cut;
            selected = null;
            draw();
            save();
          },
        });
        place(split, -15);
        place(h('button', { class: 'board-unlink', title: 'Verbindung löschen', onpointerdown: (e) => e.stopPropagation(), onclick: () => remove() }, '✕'), 15);
      });
      sums();
    }

    // Karten übernehmen die Farbe der Spalte, in der sie liegen
    function tones() {
      const tone = new Map(columnsOf().map((c) => [c.id, c.tone || 0]));
      const count = new Map(columnsOf().map((c) => [c.id, 0]));
      for (const c of data.cards) {
        if (c.kind === 'column') continue;
        const k = home(c, c.h || 56);
        if (!k) continue;
        count.set(k.id, count.get(k.id) + 1);
        tone.set(c.id, k.color || tone.get(k.id));
      }
      return { tone, count };
    }

    function draw() {
      // Spalten liegen unter den Karten
      const ordered = [...data.cards].sort((a, b) => (a.kind === 'column' ? 0 : 1) - (b.kind === 'column' ? 0 : 1));
      const { tone, count } = tones();
      world.replaceChildren(svg, ...ordered.map((c) => {
        const el = cardEl(c);
        const shade = tone.get(c.id);
        if (shade !== undefined) el.classList.add(typeof shade === 'number' ? 'tone-' + shade : 'shade-' + shade);
        if (count.has(c.id)) el.querySelector('.board-text').dataset.count = count.get(c.id);
        if (!seen.has(c.id)) {
          el.classList.add('pop');
          el.style.animationDelay = Math.min(12, seen.size) * 40 + 'ms';
          el.addEventListener('animationend', () => el.classList.remove('pop'), { once: true });
          seen.add(c.id);
        }
        return el;
      }));
      world.style.transform = `translate(${pan.x}px, ${pan.y}px)`;
      lines();
    }

    const point = (ev) => {
      const r = surface.getBoundingClientRect();
      return { x: ev.clientX - r.left - pan.x, y: ev.clientY - r.top - pan.y };
    };
    const cardAt = (ev, except) =>
      // auch knapp daneben losgelassen zählt; ins Leere gezogen passiert nichts
      [[0, 0], [-28, 0], [28, 0], [0, -28], [0, 28]]
        .flatMap(([x, y]) => document.elementsFromPoint(ev.clientX + x, ev.clientY + y))
        .find((x) => x.classList.contains('board-card') && !x.classList.contains('column') && x.dataset.id !== except);

    surface.addEventListener('dblclick', (e) => {
      if (e.target.closest('textarea, input, button, svg, .board-size, .board-dot')) return;
      const el = e.target.closest('.board-card');
      // In einer Spalte: oben umbenennen, darunter neue Karte
      if (el && (!el.classList.contains('column') || e.clientY - el.getBoundingClientRect().top < 64)) return edit(el.dataset.id);
      const at = point(e);
      add({ text: '' }, { x: at.x - 90, y: at.y - 20 });
    });

    surface.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target.closest('textarea, input, button')) return;
      const el = e.target.closest('.board-card');
      const card = el && data.cards.find((c) => c.id === el.dataset.id);
      const connect = card && e.target.classList.contains('board-dot');
      const resize = card && e.target.classList.contains('board-size');

      // Verbinden per Klick: mit Umschalt auf die zweite Karte
      if (card && card.kind !== 'column' && !connect && !resize) {
        const first = e.shiftKey && selected && selected.card;
        const source = first && data.cards.find((c) => c.id === first && c.kind !== 'column');
        if (source && source !== card) {
          link(source.id, card.id);
          selected = { card: card.id };
          return draw();
        }
      }

      const start = { x: e.clientX, y: e.clientY, cx: card ? card.x : pan.x, cy: card ? card.y : pan.y, w: card && card.w, h: card && heightOf(card) };
      // Karten wandern mit ihrer Spalte, außer der Schalter steht auf „ohne“; Umschalt dreht das um
      const members = card && card.kind === 'column' && !resize && !card.alone !== e.shiftKey
        ? data.cards.filter((c) => c.kind !== 'column' && home(c, heightOf(c)) === card).map((c) => ({ c, x: c.x, y: c.y }))
        : [];
      let moved = false;
      if (card) {
        selected = { card: card.id };
        world.querySelectorAll('.sel').forEach((x) => x.classList.remove('sel'));
        el.classList.add('sel');
      } else selected = null;
      root.focus();
      const rubber = document.createElementNS(SVG, 'line');
      let target = null;
      const place = (c) => {
        const node = world.querySelector(`[data-id="${CSS.escape(c.id)}"]`);
        node.style.left = c.x + 'px';
        node.style.top = c.y + 'px';
      };
      const move = (ev) => {
        const dx = ev.clientX - start.x;
        const dy = ev.clientY - start.y;
        moved = moved || Math.abs(dx) + Math.abs(dy) > 3;
        if (!moved) return;
        if (connect) {
          const at = point(ev);
          rubber.setAttribute('x1', card.x + el.offsetWidth / 2);
          rubber.setAttribute('y1', card.y + el.offsetHeight / 2);
          rubber.setAttribute('x2', at.x);
          rubber.setAttribute('y2', at.y);
          svg.append(rubber);
          if (target) target.classList.remove('target');
          target = cardAt(ev, card.id);
          if (target) target.classList.add('target');
        } else if (resize) {
          const column = card.kind === 'column';
          card.w = Math.max(column ? 160 : 120, start.w + dx);
          card.h = Math.max(column ? 120 : 56, start.h + dy);
          el.style.width = card.w + 'px';
          el.style[column ? 'height' : 'minHeight'] = card.h + 'px';
          lines();
        } else if (card) {
          card.x = start.cx + dx;
          card.y = start.cy + dy;
          place(card);
          for (const m of members) {
            m.c.x = m.x + dx;
            m.c.y = m.y + dy;
            place(m.c);
          }
          lines();
        } else {
          pan = { x: start.cx + dx, y: start.cy + dy };
          world.style.transform = `translate(${pan.x}px, ${pan.y}px)`;
        }
      };
      const up = (ev) => {
        document.removeEventListener('pointermove', move);
        document.removeEventListener('pointerup', up);
        if (connect && moved) {
          const hit = cardAt(ev, card.id);
          if (hit) link(card.id, hit.dataset.id);
          draw();
        } else if (card && moved) {
          draw();
          save();
        } else if (!card) draw();
      };
      document.addEventListener('pointermove', move);
      document.addEventListener('pointerup', up);
    });

    root.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.target !== root) return;
      if (e.key === 'Delete' || e.key === 'Backspace') remove();
      else if (e.key === 'Escape') close();
      else if (e.key === 'F2' && selected && selected.card) edit(selected.card);
      else if (e.key === 'Enter' && selected && selected.card) {
        e.preventDefault();
        edit(selected.card);
      }
    });

    const unsubscribe = window.electron.on('index-changed', async () => {
      await loadTasks();
      if (!world.querySelector('.board-edit, .board-date')) draw();
    });

    const names = await refreshList();
    if (names.length) await open(names[0]);
    else await create();
  };
})(window.NW);
